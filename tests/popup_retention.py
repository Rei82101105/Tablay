"""Large transient controls survive their exit but do not stay in a closed surface."""
import argparse
from pathlib import Path

from directory import ROOT, command, expect, isolated, open_page, sync_playwright


def engines(page):
    return page.evaluate("""async()=>{
      const before=state.engineOptions
      state.engineOptions=['browser',...Array.from({length:999},(_,i)=>({
        id:'option-'+i,name:'Search '+i,url:'https://example.invalid/'+i+'?q=%s'
      }))]
      const open=()=>engineButton.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown'}))
      const panel=engineRow.parentElement
      open()
      await settle(panel)
      if(engineRow.childElementCount!==1000)throw Error('missing options')
      closeEngines()
      const exit=panel.getAnimations().find(a=>a.transitionProperty==='display')
      if(exit&&!engineRow.firstChild)throw Error('picker emptied during its exit')
      open()
      await settle(panel)
      if(engineRow.childElementCount!==1000||document.activeElement!==engineRow.firstChild)
        throw Error('old exit cleared a reopened picker or lost focus')
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true}))
      if(document.activeElement!==engineRow.lastChild)throw Error('lost last option')
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))
      if(!engineRow.hidden||!panel.inert||document.activeElement!==engineButton)throw Error('lost return focus')
      await settle(panel)
      state.engineOptions=before
      return engineRow.childElementCount
    }""")


def quick_edit(page):
    page.evaluate("""async()=>{
      const [a,b]=Engines.list().filter(e=>e.id!=='browser')
      const closed=()=>new Promise(resolve=>dlg.addEventListener('close',resolve,{once:true}))
      Engines.quick(a.id)
      const first=closed()
      dlg.close()
      Engines.quick(b.id)
      const name=$('#quickEngines input')
      if(name.value!==b.name)throw Error('old engine leaked into the next edit')
      name.value='Second engine'
      name.dispatchEvent(new Event('input',{bubbles:true}))
      await first
      await settle(dlg)
      if(!dlg.open||!Engines.dirty()||!name.isConnected)throw Error('late close cleared the draft')
      const saved=closed()
      name.form.requestSubmit()
      if(dlg.open||!Engines.list().some(e=>e.name==='Second engine')||Engines.find(a.id)?.name!==a.name)
        throw Error('second engine could not be saved independently')
      await saved
      await settle(dlg)
    }""")


def folders(page):
    page.evaluate("""async()=>{
      await view(true,'directory')
      const page=current()
      for(let n=0;n<180;n++)page.items.push({uid:Core.uid(),slot:page.items.length,name:'Folder '+n,items:[]})
    }""")
    command(page, '添加到其他文件夹', page.locator('.dirLinks .siteLink').first)
    expect(page.locator('#folderFilter')).to_be_focused()
    return page.evaluate("""async()=>{
      const closed=()=>new Promise(done=>dlg.addEventListener('close',done,{once:true}))
      const list=$('#copyFolders')
      await settle(dlg)
      const count=list.querySelectorAll('input').length
      if(count<180)throw Error('small folder fixture')
      // A native close event can arrive after the shared dialog reopens.
      let done=closed()
      dlg.close()
      const exit=dlg.getAnimations().find(a=>a.transitionProperty==='display')
      if(exit&&!list.isConnected)throw Error('folder list emptied during its exit')
      $('#dirMenu [aria-label="添加到其他文件夹"]').click()
      await done
      await settle(dlg)
      if(!dlg.open||$('#copyFolders')===list||$('#copyFolders').querySelectorAll('input').length!==count)
        throw Error('old exit cleared a reopened folder chooser')
      const field=$('#folderFilter')
      field.value='Folder 179';field.dispatchEvent(new Event('input'))
      if($('#copyFolders').querySelectorAll('label:not([hidden])').length!==1)throw Error('filter stopped working')
      done=closed()
      dlg.close()
      await done
      await settle(dlg)
      return box.querySelectorAll('#copyFolders input,#folderFilter,#ok').length
    }""")


def check(ctx, url):
    page, errors = open_page(ctx, url)
    page.emulate_media(reduced_motion='no-preference')
    page.evaluate("""()=>{
      state.motion=true;UIMotion.sync()
      window.settle=async el=>{
        await Promise.allSettled(el.getAnimations({subtree:true}).map(a=>a.finished))
        await new Promise(requestAnimationFrame)
      }
    }""")
    retained = {'engines': engines(page)}
    quick_edit(page)
    page.emulate_media(reduced_motion='reduce')
    retained['reduced'] = engines(page)
    if page.evaluate("typeof feature==='function'&&feature('directory')"):
        page.emulate_media(reduced_motion='no-preference')
        retained['folders'] = folders(page)
    assert not errors, errors
    assert not any(retained.values()), ('closed controls still mounted', retained)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    parser.add_argument('targets', nargs='*')
    args = parser.parse_args()
    for target in args.targets or ['edge', 'lite-edge']:
        root = args.dist.resolve()
        with sync_playwright() as pw, isolated(pw, target.removeprefix('lite-'),
                                               root/'lite' if target.startswith('lite-') else root) as pair:
            check(*pair)
            print(target, 'popup cleanup, interruption and focus OK', flush=True)
