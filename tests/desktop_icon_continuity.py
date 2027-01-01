"""Check painted local artwork through real desktop edits, without any network."""
import argparse
from pathlib import Path

from directory import ROOT, command, expect, isolated, open_page, sync_playwright
from folder_reorder import move as move_in_folder


def prepare(page, mode, *, small=False):
    page.emulate_media(reduced_motion='no-preference')
    page.evaluate("""async ({mode,small})=>{
      await view(false)
      const layout=mode==='directory'?'directory':'tablet'
      Object.assign(state,{motion:true,onlineIcons:false,enhanceIcons:small,snapGrid:mode==='grid',
        engine:'bing',hiddenWidgets:[]})
      const nodes=[],colors=[],edge=small?16:64
      const canvas=document.createElement('canvas')
      canvas.width=canvas.height=edge
      const ctx=canvas.getContext('2d')
      // The seventh colour belongs to the replacement URL, not a second link.
      for(let i=0;i<(small?7:6);i++){
        const rgb=[24+26*i,158,180-19*i]
        colors.push([...rgb,255])
        ctx.fillStyle='rgb('+rgb.join(',')+')'
        ctx.fillRect(0,0,edge,edge)
        const host='https://s'+i+'.steady.example'
        const {key}=await iconStore.lookup('book-icon/2/host/'+host)
        if(!await iconStore.put(key,canvas.toDataURL(),edge,86400000,true))throw Error('No local artwork')
        if(i<6)nodes.push({title:'Site '+i,url:host+'/'})
      }
      nodes.push({title:'Folder',children:[nodes.pop()]})
      state=Core.copyBook(state,{id:'stable'+mode,name:'Artwork'},nodes,[layout],TARGET_INDEX).state
      if(!await view(true,layout))throw Error('Desktop not mounted')
      if(layout==='tablet'){
        state.placements=[25,75].map((x,i)=>({uid:'search'+i,type:'search',page:current().uid,
          part:0,x,y:25,searchWidth:360,searchHeight:44}))
        if(!draw())throw Error('Could not save search widgets')
      }
      const links=layout==='directory'?'#directory .dirLinks .siteLink':'#pages .launch'
      const address=i=>'https://s'+i+'.steady.example/'
      const sample=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
      sample.canvas.width=sample.canvas.height=8
      let enginePixels
      function get(i){
        const widget=typeof i==='string',url=address(i)
        const tray=!layer.hidden
        const button=widget?document.querySelector(i):
          document.querySelector((tray?'#inside .launch':links)+'[href="'+url+'"]')||
          [...document.querySelectorAll((tray?'#inside':'#pages')+' .stack i')].find(el=>el.previewItem?.url===url)
        const image=button?.querySelector('img.mini,canvas.mini')
        if(!button)return {issue:'missing link'}
        if(button.querySelector('.siteLetter,.pendingIcon'))return {issue:'placeholder'}
        if(!image||!(image.localName==='img'?image.complete&&image.naturalWidth:image.width&&image.height))
          return {issue:'undecoded'}
        const r=image.getBoundingClientRect()
        if(r.width<1||r.height<1||r.right<=0||r.bottom<=0||r.top>=innerHeight||r.left>=innerWidth||
           !image.checkVisibility({opacityProperty:true,visibilityProperty:true}))return {issue:'hidden'}
        sample.clearRect(0,0,8,8)
        sample.drawImage(image,0,0,8,8)
        if(widget){
          const pixels=sample.getImageData(0,0,8,8).data
          if(!pixels.some((v,j)=>j%4===3&&v))return {issue:'blank engine logo'}
          enginePixels??=pixels
          if(!pixels.every((v,j)=>v===enginePixels[j]))return {issue:'wrong engine pixels'}
        }else{
          const pixel=sample.getImageData(4,4,1,1).data
          if(!colors[i].every((value,j)=>pixel[j]===value))return {issue:'wrong pixels '+pixel}
        }
        return {button,image}
      }
      window.artProbe={
        image:i=>get(i).image,
        async ready(ids){
          const start=performance.now()
          while(true){
            const failures=ids.map(i=>[i,get(i).issue]).filter(([,issue])=>issue)
            if(!failures.length)return
            if(performance.now()-start>4500)throw Error('Artwork not ready: '+JSON.stringify(failures))
            await new Promise(requestAnimationFrame)
          }
        },
        async start({ids,restore}){
          await this.ready(ids)
          const before=ids.map(get)
          const report=this.report={frames:0,bad:{},replaced:[],remounted:[]}
          const frame=()=>{
            report.frames++
            // Start checking a restored site as soon as it is back in the
            // model, including a frame where its image might still be missing.
            if(restore!==null&&!report.restoredAt&&current().items.some(x=>x.url===address(restore))){
              report.restoredAt=report.frames
              ids.push(restore)
            }
            ids.forEach((id,index)=>{
              const {image,button,issue}=get(id)
              if(issue){
                const row=report.bad[id]??={first:report.frames,reason:issue,frames:0}
                row.frames++
              }else if(before[index]){
                if(before[index].button!==button&&!report.remounted.includes(id))report.remounted.push(id)
                if(before[index].image!==image&&!report.replaced.includes(id))report.replaced.push(id)
              }
            })
            this.frame=requestAnimationFrame(frame)
          }
          frame()
        },
        stop(){cancelAnimationFrame(this.frame);return this.report}
      }
    }""", dict(mode=mode, small=small))


def site_link(page, mode, index):
    links = '#directory .dirLinks .siteLink' if mode == 'directory' else '#pages .launch'
    return page.locator(f'{links}[href="https://s{index}.steady.example/"]')


def finish_frames(page):
    # A fresh image may resolve after the dialog has finished closing.
    page.evaluate("""()=>new Promise(done=>{
      let left=10
      const frame=()=>--left?requestAnimationFrame(frame):done()
      requestAnimationFrame(frame)
    })""")
    return page.evaluate('artProbe.stop()')


def check(page, mode, target):
    prepare(page, mode)
    failures = []
    widgets = ['#engine'] if mode == 'directory' else ['#engine', '.engineCopy']

    def site(i):
        return site_link(page, mode, i)

    def measure(action, ids, commit, restore=None):
        page.evaluate('args=>artProbe.start(args)', dict(ids=ids + widgets, restore=restore))
        commit()
        expect(page.locator('#modal')).not_to_be_visible()
        report = finish_frames(page)
        print(target, mode, action, report, flush=True)
        assert restore is None or report.get('restoredAt'), report
        if report['bad']:
            failures.append((target, mode, action, report['bad']))

    page.evaluate('()=>artProbe.ready([0,1,2,3,4])')
    command(page, '编辑网址', site(0))
    page.fill('#title', 'Renamed')
    # A changed first letter is not a change to the artwork.
    measure('rename', [0, 1, 2, 3, 4, 5], lambda: page.click('#ok'))
    expect(site(0)).to_contain_text('Renamed')
    command(page, '编辑网址', site(1))
    expect(page.locator('#dest option').nth(1)).to_contain_text('Folder')
    page.select_option('#dest', index=1)
    # The moved link changes into a folder preview on both phone layouts.
    measure('move', [0, 1, 2, 3, 4, 5], lambda: page.click('#ok'))
    assert page.evaluate("current().items.find(x=>x.items).items.some(x=>x.name==='Site 1')")
    measure('remove', [0, 1, 3, 4, 5], lambda: command(page, '移除', site(2)))
    expect(site(2)).to_have_count(0)
    measure('undo', [0, 1, 3, 4, 5], lambda: page.keyboard.press('Control+z'), restore=2)
    expect(site(2)).to_be_visible()

    # Inside an open folder, dropping onto an existing child uses a separate
    # redraw path. Check both preview images and the untouched sibling.
    page.evaluate("""()=>{
      const parent=current().items.find(x=>x.items),[first,peer]=parent.items
      const source=current().items.find(x=>x.name==='Site 2')
      removeFrom(current(),source)
      parent.items=slots([source,{uid:Core.uid(),name:'Child',items:slots([first])},peer])
      if(!draw())throw Error('Could not create nested folder')
    }""")
    page.locator('#directory .dirHeading' if mode == 'directory' else '#pages .launch[aria-label="Folder"]').click()
    expect(page.locator('#inside .app')).to_have_count(3)
    page.evaluate('()=>Promise.allSettled(layer.getAnimations({subtree:true}).map(a=>a.finished))')
    measure('nested move', [1, 2, 5], lambda: move_in_folder(page, 0, 1))
    expect(page.locator('#inside .stack i')).to_have_count(2)
    assert page.evaluate("opened.items.find(x=>x.items).items.some(x=>x.name==='Site 2')")

    # The sixth image exists only in the open tray, outside the four-cell
    # folder preview. The directory exposes direct children, so nest it once.
    page.evaluate("""()=>{
      closeFolder()
      const collect=x=>x.items?x.items.flatMap(collect):[x]
      const items=slots(collect(current()).sort((a,b)=>a.url.localeCompare(b.url)))
      const folder={uid:Core.uid(),name:'Six',items}
      current().items=slots([state.layout==='directory'?
        {uid:Core.uid(),name:'Outer',items:slots([folder])}:folder])
      if(!draw())throw Error('Could not create six-site folder')
    }""")
    page.locator('#directory .dirLinks .siteLink' if mode == 'directory' else '#pages .launch[aria-label="Six"]').click()
    expect(page.locator('#inside .app')).to_have_count(6)
    assert page.evaluate("opened.items[5].name==='Site 5'")
    page.evaluate('()=>artProbe.ready([0,1,2,3,4,5])')
    command(page, '编辑网址', page.locator('#inside .launch[aria-label="Site 5"]'))
    page.select_option('#dest', index=0)
    measure('move out', [5], lambda: page.click('#ok'))
    expect(site(5)).to_be_visible()
    return failures


def check_delayed_enhancement(page, mode, target):
    # Block only derived artwork. Source reads, decode, edits and the eventual
    # enhancement run normally. Never depend on the speed of the local disk.
    page.evaluate("""()=>{
      const lookup=enhancedStore.lookup,requests=new Set()
      let resume
      const gate=new Promise(done=>resume=done)
      enhancedStore.lookup=async key=>{requests.add(key);await gate;return lookup(key)}
      window.artDelay={
        waiting(i){
          const image=artProbe.image(i)
          return image?.naturalWidth===16&&[...requests].some(key=>key.endsWith(image.src))
        },
        release(){enhancedStore.lookup=lookup;resume()}
      }
    }""")
    prepare(page, mode, small=True)
    page.wait_for_function('()=>artDelay.waiting(0)&&artDelay.waiting(1)')
    command(page, '编辑网址', site_link(page, mode, 0))
    page.fill('#title', 'Renamed')
    page.evaluate("""()=>{
      artDelay.original=artProbe.image(0).src
      return artProbe.start({ids:[0,1,2,3,4,5],restore:null})
    }""")
    page.click('#ok')
    expect(page.locator('#modal')).to_be_hidden()
    expect(site_link(page, mode, 0)).to_contain_text('Renamed')
    report = finish_frames(page)

    # Same site ID, different host. A pending result for the old address
    # must not transfer to the replacement, even after the gate is released.
    page.wait_for_function('()=>artDelay.waiting(1)')
    page.evaluate("""()=>{
      artDelay.old=artProbe.image(1)
      artDelay.uid=current().items[1].uid
    }""")
    command(page, '编辑网址', site_link(page, mode, 1))
    page.fill('#url', 'https://s6.steady.example/')
    page.click('#ok')
    expect(page.locator('#modal')).to_be_hidden()
    expect(site_link(page, mode, 1)).to_have_count(0)
    expect(site_link(page, mode, 6)).to_be_visible()
    page.wait_for_function('()=>artDelay.waiting(0)&&artDelay.waiting(6)')
    assert page.evaluate("""()=>!artDelay.old.isConnected&&current().items.some(x=>
      x.uid===artDelay.uid&&x.url==='https://s6.steady.example/')""")
    page.evaluate('artDelay.release()')
    # artProbe.image also checks visibility and the unique colour for each URL.
    page.wait_for_function('()=>[0,6].every(i=>artProbe.image(i)?.naturalWidth===128)')
    assert page.evaluate('()=>{state.enhanceIcons=false;return draw()}')
    page.wait_for_function('()=>[0,6].every(i=>artProbe.image(i)?.naturalWidth===16)')
    assert page.evaluate('artProbe.image(0).src===artDelay.original')
    print(target, mode, 'delayed enhancement, URL change, original restored', report, flush=True)
    return [(target, mode, 'delayed enhancement', report['bad'])] if report['bad'] else []


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    parser.add_argument('--enhancement-only', action='store_true')
    parser.add_argument('targets', nargs='*', default=['edge', 'extension'])
    args = parser.parse_args()
    failed = []
    scenarios = [check_delayed_enhancement] if args.enhancement_only else [check, check_delayed_enhancement]
    with sync_playwright() as pw:
        for scenario in scenarios:
            for target in args.targets:
                for mode in ('free', 'grid', 'directory'):
                    if scenario is check:
                        print(target, mode, 'opening isolated desktop', flush=True)
                    with isolated(pw, target, args.dist.resolve()) as (ctx, url):
                        page, errors = open_page(ctx, url)
                        failed.extend(scenario(page, mode, target))
                        assert not errors, errors
    assert not failed, failed
