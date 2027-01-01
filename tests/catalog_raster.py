"""Compare bundled tile logos with native images in an offline, disposable extension."""
import argparse
from pathlib import Path

from directory import open_page
from integration import ROOT, VIEW, sync_playwright


def populate(page):
    page.evaluate("""async()=>{
      await view(false)
      await ensureCatalog()
      state.motion=state.onlineIcons=state.enhanceIcons=false
      state.tileDesktopPinned=true
      Core.setEnabled(state,'tiles',true)
      const ids=['youtube','amazon','github'],refs={},sources=[],reads={}
      for(const id of ids){
        const image=refs[id]=new Image()
        image.src=builtin[id].icon
        await image.decode()
      }
      // Count only the two packaged PNGs, not wallpaper or other plugin work.
      const native=createImageBitmap.bind(window)
      window.createImageBitmap=async(input,...args)=>{
        const image=await native(input,...args)
        if(input instanceof Blob&&input.type==='image/png'){
          const id=ids.find(key=>input.size===atob(refs[key].src.split(',')[1]).length&&
            image.width===refs[key].naturalWidth&&image.height===refs[key].naturalHeight)
          if(id){
            reads[id]=(reads[id]||0)+1
            sources.push(image)
          }
        }
        return image
      }
      const nodes=Array.from({length:480},(_,i)=>{
        const id=ids[i%ids.length]
        return {title:id+' '+i,url:new URL('/catalog-test/'+i,builtin[id].url).href}
      })
      const data=Core.copyBook(state,{id:'rastertest',name:'Catalog'},nodes,['tiles'],TARGET_INDEX)
      state=data.state
      const key=data.results[0].key,items=state.siteLibraries[key].pages[0].items
      const pins=items.map(item=>({uid:item.uid,size:'m'}))
      state.desktopData={['tiles-'+key]:JSON.stringify({auto:false,columns:4,lanes:1,
        timeCard:'off',searchCard:'off',groups:[{lane:0,name:'Catalog',pins}]})}
      function pixels(icon,ref){
        const w=ref.naturalWidth,h=ref.naturalHeight
        if((icon.naturalWidth??icon.width)!==w||(icon.naturalHeight??icon.height)!==h)
          throw Error('changed source dimensions')
        const canvas=document.createElement('canvas')
        canvas.width=w;canvas.height=h
        const g=canvas.getContext('2d',{willReadFrequently:true})
        function read(source){
          g.clearRect(0,0,w,h)
          g.drawImage(source,0,0)
          return g.getImageData(0,0,w,h).data
        }
        const a=read(ref),b=read(icon)
        let ink=false,transparent=false
        for(let i=0;i<a.length;i+=4){
          const alpha=a[i+3],other=b[i+3]
          if(alpha===255)ink=true
          if(alpha===0)transparent=true
          if(Math.abs(alpha-other)>1)throw Error('alpha changed at pixel '+i/4)
          // Compare premultiplied color so invisible RGB does not count.
          for(let n=i;n<i+3;n++)if(Math.abs(a[n]*alpha-b[n]*other)>255)
            throw Error('changed logo color at pixel '+i/4)
        }
        if(!ink||!transparent)throw Error('expected a nonempty transparent reference image')
      }
      const marks=id=>[...document.querySelectorAll(
        '.t-board .t-pin[aria-label^="'+id+' "] .t-mark > .mini')]
      window.catalogCase={native,reads,sources,refs,marks,pixels}
      await view(true,'tiles')
    }""")


def compare(page):
    page.wait_for_function("""()=>{
      const {marks}=catalogCase
      return ['youtube','amazon'].every(id=>{
        const nodes=marks(id)
        return nodes.length>=2&&nodes.every(n=>n.matches('canvas')&&n.width&&n.height)
      })
    }""")
    counts = page.evaluate("""()=>{
      const {refs,reads,marks,pixels}=catalogCase
      for(const id of ['youtube','amazon']){
        const nodes=marks(id)
        for(const el of [nodes[0],nodes[1],nodes.at(-1)])pixels(el,refs[id])
      }
      const vector=marks('github')[0]
      if(!vector?.matches('img.darkMark')||vector.src!==refs.github.src)throw Error('vector replaced')
      return reads
    }""")
    assert counts == {'youtube': 1, 'amazon': 1}, counts


def board(page):
    populate(page)
    compare(page)
    # Keep the same CSS viewport on a second display. The PNGs must retain
    # their intrinsic pixel dimensions as entirely new rows enter the board.
    dev = page.context.new_cdp_session(page)
    dev.send('Emulation.setDeviceMetricsOverride', dict(**page.viewport_size, deviceScaleFactor=2, mobile=False))
    page.evaluate("""()=>{
      const s=document.querySelector('.t-scroll')
      s.scrollTop=s.scrollHeight
    }""")
    page.wait_for_function("""()=>devicePixelRatio===2&&document.querySelector('[aria-label="amazon 478"]')
      &&!document.querySelector('.t-board [aria-label="youtube 0"]')""")
    compare(page)
    assert page.evaluate("""async()=>{
      const old=desktopSession.controller.signal
      await view(false)
      return old.aborted&&!document.querySelector('.t-board')
    }""")
    page.evaluate("()=>view(true,'tiles')")
    compare(page)
    # Standby closes shared handles. Visible transferred pixels are independent.
    assert page.evaluate("""()=>{
      const {sources,marks,pixels,refs}=catalogCase
      const kept=marks('youtube').find(el=>el.getBoundingClientRect().top>=0&&
        el.getBoundingClientRect().bottom<=innerHeight)
      if(!kept||sources.length!==2||!sources.every(b=>b.width))return false
      document.dispatchEvent(new Event('freeze'))
      if(!PageStandby.asleep||!kept.isConnected||sources.some(b=>b.width||b.height))return false
      pixels(kept,refs.youtube)
      document.dispatchEvent(new Event('visibilitychange'))
      return !PageStandby.asleep
    }""")
    page.evaluate("""async()=>{
      await view(false)
      // Wake can have loaded new overscan rows in an idle callback. Start
      // the failing-decode test with no previous source for this URL.
      document.dispatchEvent(new Event('freeze'))
      document.dispatchEvent(new Event('visibilitychange'))
    }""")


def failures(page):
    # Use the production renderer with one controlled alias per fault. No
    # synthetic logo or altered browser capability crosses the test profile.
    page.evaluate("""async()=>{
      const {native,refs,pixels}=catalogCase
      const id='youtube',ref=refs[id],url=new URL('/test-alias',builtin[id].url).href
      const next=()=>new Promise(done=>requestAnimationFrame(done))
      async function run(mode){
        const root=document.createElement('div'),controller=new AbortController()
        const {bookmarks,enhanceIcons}=state
        const deadline=performance.now()+3500
        async function until(ready){
          while(!ready()){
            if(performance.now()>deadline)throw Error('timed out waiting for '+mode)
            await next()
          }
        }
        root.style.cssText='position:fixed;top:0;left:0;width:48px;height:48px'
        document.body.append(root)
        try{
          if(mode==='enhanced')state.bookmarks=state.enhanceIcons=true
          const append=siteIcon.renderer(root,controller.signal)
          append.setLargeBoard(mode!=='small',root,48)
          let failed,release,pending
          if(mode==='unsupported')window.createImageBitmap=undefined
          if(mode==='invalid')window.createImageBitmap=input=>{
            if(input instanceof Blob){
              failed=true
              return native(new Blob(['not a PNG'],{type:input.type}))
            }
            return native(input)
          }
          if(mode==='detach')window.createImageBitmap=async input=>{
            const bitmap=await native(input)
            if(input instanceof Blob)return bitmap
            pending=bitmap
            return new Promise(done=>{release=()=>done(bitmap)})
          }
          append(root,{uid:'test-'+mode,name:'Test',id,url,bookmarkId:mode==='bookmark'?'42':undefined})
          const icon=root.firstElementChild
          if(['bookmark','enhanced','small','unsupported'].includes(mode)){
            if(!icon.matches('img.mini')||icon.src!==ref.src)throw Error(mode+' selection changed')
            if((mode==='bookmark'||mode==='enhanced')&&!icon.hasAttribute('data-resolve'))
              throw Error(mode+' refinement bypassed')
            return
          }
          if(!icon.matches('canvas.mini')||icon.width||icon.height)throw Error('pending icon counted as ready')
          if(mode==='transfer')icon.getContext=()=>({transferFromImageBitmap(image){
            failed=image
            throw Error('simulated transfer failure')
          }})
          if(mode==='detach'){
            await until(()=>release)
            controller.abort()
            root.remove()
            release()
            await next()
            if(pending.width||icon.width||icon.isConnected)throw Error('late alias was not retired')
            return
          }
          await until(()=>root.querySelector('img')?.naturalWidth)
          const fallback=root.querySelector('img')
          await fallback.decode()
          if(!failed||failed.width||fallback.src!==ref.src)throw Error('failed '+mode+' fallback')
          pixels(fallback,ref)
        }finally{
          window.createImageBitmap=native
          Object.assign(state,{bookmarks,enhanceIcons})
          controller.abort()
          root.remove()
        }
      }
      for(const mode of ['invalid','transfer','detach','unsupported','small','bookmark','enhanced'])await run(mode)
    }""")


def verify(pw, target, build):
    edge = target == 'edge'
    with pw.chromium.launch_persistent_context(
        '', headless=True, offline=True, viewport=VIEW, reduced_motion='reduce',
        channel='msedge' if edge else 'chromium',
        args=[f'--disable-extensions-except={build}', f'--load-extension={build}'],
    ) as ctx:
        page, errors = open_page(ctx, 'edge://newtab/' if edge else 'chrome://newtab/')
        board(page)
        failures(page)
        assert not errors, errors
        print(target, 'catalog PNG pixels, shared decodes, DPR, standby and fallback OK')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--build', type=Path, help='Path to an unpacked Full extension')
    parser.add_argument('targets', nargs='*', help='edge or extension (Chromium)')
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets or ['edge']:
            if target not in ('edge', 'extension'):
                parser.error('Expected edge or extension')
            build = (args.build or ROOT/'dist'/('edge' if target == 'edge' else 'chrome')).resolve()
            if not (build/'manifest.json').is_file():
                parser.error(f'Expected unpacked Full package at {build}')
            verify(pw, target, build)
