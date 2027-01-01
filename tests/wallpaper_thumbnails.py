"""Offline catalogue races with generated images and deliberately slow file handles."""
import argparse
from pathlib import Path

from directory import ROOT, expect, isolated, open_page, sync_playwright
from wallpaper_local import wait


def check(ctx, url):
    page, errors = open_page(ctx, url)
    page.evaluate("""async()=>{
      const canvas=document.createElement('canvas')
      canvas.width=canvas.height=16
      const blob=await new Promise(resolve=>canvas.toBlob(resolve))
      const p=window.thumbs={names:[],active:0,peak:0,observed:0,urls:new Map()}
      p.hold=()=>p.gate=new Promise(resolve=>p.release=resolve)
      p.hold()
      const create=URL.createObjectURL,revoke=URL.revokeObjectURL
      URL.createObjectURL=file=>{
        const url=create(file)
        if(file.name?.startsWith('Cover '))p.urls.set(url,file.name)
        return url
      }
      URL.revokeObjectURL=url=>{p.urls.delete(url);revoke(url)}
      const Observer=IntersectionObserver
      window.IntersectionObserver=class extends Observer{
        constructor(fn,options){
          super((entries,io)=>{
            fn(entries,io)
            if(entries.some(e=>e.isIntersecting&&e.target.closest('#weGrid')))p.observed++
          },options)
        }
      }
      const items=Array.from({length:12},(_,i)=>{
        const title=(i<6?'Blue ':'Green ')+(i%6+1)
        const cover=new File([blob],'Cover '+title,{type:'image/png'})
        const preview={kind:'file',async getFile(){
          p.names.push(title)
          p.peak=Math.max(p.peak,++p.active)
          await p.gate
          p.active--
          return cover
        }}
        const file=new File([blob],title+'.png',{type:'image/png'})
        return {id:title,title,folder:title,source:'local',kind:'image',ready:true,
                cover:true,preview,file,historyKey:(i+1).toString().padStart(32,'0')}
      })
      // No picker or actual folders. Only the temporary page sees this catalogue.
      window.showDirectoryPicker=()=>{throw Error('unexpected picker')}
      SteamWallpapers.access=async()=>'unsupported'
      WallpaperProjects.handles=async()=>[{handle:{name:'Generated',queryPermission:async()=>'granted'}}]
      WallpaperProjects.directory=async()=>({items,skipped:0})
      settings('wallengine')
    }""")
    wait(page, "thumbs.active===3")
    cards = page.locator('#weGrid .weTile')

    def search(term, count):
        last = page.evaluate('thumbs.observed')
        page.fill('#weSearch', term)
        expect(cards).to_have_count(count)
        wait(page, "s=>thumbs.observed>s||Array.from($('#weGrid').children).every(c=>c.querySelector('img'))", last)

    def loaded():
        wait(page, """Array.from(document.querySelectorAll('#weGrid .weTile')).every(card=>{
          const img=card.querySelector('img')
          return img?.naturalWidth && card.querySelectorAll('img').length===1 &&
            thumbs.urls.get(img.src)==='Cover '+card.project.title
        })""")

    search('Blue', 6)
    search('Blue 1', 1)
    search('Blue', 6)
    # A real background tab throttles animation frames. Override just the
    # visibility flag so the test can still observe pending image decodes.
    page.evaluate("""()=>{
      Object.defineProperty(document,'hidden',{configurable:true,value:true})
      document.dispatchEvent(new Event('visibilitychange'))
      const watch=new MutationObserver(()=>{})
      watch.observe($('#weGrid'),{attributes:true,subtree:true,attributeFilter:['aria-pressed']})
      ProjectLibrary.changed()
      thumbs.rewrites=watch.takeRecords().length
      watch.disconnect()
      thumbs.release()
    }""")
    wait(page, "thumbs.active===0&&document.querySelectorAll('#weGrid .weTile img').length>=3")
    assert page.evaluate('thumbs.names.length===3'), 'started more reads in a hidden tab'
    assert page.evaluate('thumbs.rewrites===0'), 'repainted a hidden catalogue'
    page.evaluate("""()=>{
      delete document.hidden
      document.dispatchEvent(new Event('visibilitychange'))
    }""")
    loaded()
    peak, names = page.evaluate('[thumbs.peak, thumbs.names]')
    assert peak <= 3, ('parallel thumbnail reads during search', peak, names)
    assert len(names) == len(set(names)), ('duplicate thumbnail handles', names)
    assert page.evaluate("""()=>{
      const img=$('#weGrid .weTile img'), field=$('#weSearch')
      field.value='Blue 1';field.dispatchEvent(new Event('input'))
      return img.isConnected && img.naturalWidth && img===$('#weGrid .weTile img')
    }"""), 'search removed a still-visible thumbnail'
    page.evaluate('()=>{thumbs.hold()}')
    search('Green', 6)
    wait(page, 'thumbs.active===3')
    page.click('#weTune')
    page.evaluate('thumbs.release()')
    wait(page, 'thumbs.active===0')
    assert page.evaluate("thumbs.names.filter(n=>n.startsWith('Green')).length") == 3, 'queued hidden cards'
    page.click('#weBrowse')
    loaded()
    search('', 12)
    loaded()
    assert page.evaluate('thumbs.names.length===12 && thumbs.urls.size===12')

    # A late read of the first selection must not replace a newer filtered choice.
    cards.first.evaluate("""card=>{
      const file=card.project.file
      card.project.file={kind:'file',getFile:()=>new Promise(r=>thumbs.finish=()=>r(file))}
      card.click()
    }""")
    wait(page, "typeof thumbs.finish==='function'")
    search('Green 2', 1)
    cards.first.click()
    wait(page, "PaperMedia.record?.label==='Green 2'&&!document.querySelector('.weLoading')")
    page.evaluate('thumbs.finish()')
    page.click('#studioClose')
    wait(page, 'thumbs.urls.size===0')
    assert page.evaluate("PaperMedia.record.label==='Green 2'")
    # Reusing the same descriptors must never recycle revoked blob URLs.
    page.evaluate("settings('wallengine')")
    expect(cards).to_have_count(12)
    loaded()
    page.click('#studioClose')
    wait(page, 'thumbs.urls.size===0')
    # An outstanding file read can resolve after disposal.
    page.evaluate("()=>{thumbs.hold();settings('wallengine')}")
    wait(page, 'thumbs.active===3')
    page.click('#studioClose')
    expect(page.locator('#studio')).to_be_hidden()
    page.evaluate('thumbs.release()')
    wait(page, 'thumbs.active===0')
    assert page.evaluate('thumbs.urls.size===0')
    assert not errors, errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    parser.add_argument('targets', nargs='*')
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets or ['edge', 'extension']:
            with isolated(pw, target, args.dist.resolve()) as pair:
                check(*pair)
            print(target, 'bounded thumbnails, navigation, selection and release OK', flush=True)
