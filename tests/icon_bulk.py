"""A cold pass, reload and disconnected replay across more than 1,024 hosts.

Only generated names are used. The extension fetches synthetic PNGs served by
the test route and cannot reach any public page or external icon service.
"""
import sys
from urllib.parse import urlsplit
from directory import open_page
from integration import ROOT
from playwright.sync_api import sync_playwright


def check(pw, target, count):
    ext = ROOT / 'dist' / target
    edge = target == 'edge'
    png = (ROOT / 'assets' / '48.png').read_bytes()
    with pw.chromium.launch_persistent_context('', channel='msedge' if edge else 'chromium',
            headless=True, args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}']) as ctx:
        seen = set()
        violations = []

        def respond(route):
            addr = urlsplit(route.request.url)
            name = addr.hostname
            if (not name.endswith('.batch.example') or addr.scheme != 'https' or
                    addr.path != '/apple-touch-icon.png' or addr.query or name in seen):
                violations.append(name)
                route.abort()
                return
            seen.add(name)
            route.fulfill(body=png, content_type='image/png', headers={
                'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store'})

        ctx.route('https://**/*', respond)
        ctx.route('http://**/*', respond)
        page, errors = open_page(ctx, 'edge://newtab/' if edge else 'chrome://newtab/')
        result = page.evaluate("""async n=>{
          state.onlineIcons=true
          await ensureCatalog()
          const sites=Array.from({length:n*2},(_,i)=>({name:'Example '+i,
            url:'https://h'+(i%n)+'.batch.example/path/'+i+'?p=secret'}))
          const start=performance.now()
          const stats=await siteIcon.complete(sites)
          const plan=await siteIcon.artPlan(sites,null,()=>true)
          return {stats,remaining:plan.hosts.size,ms:Math.round(performance.now()-start)}
        }""", count)
        assert len(seen) == count and not violations, (len(seen), violations[:3])
        assert result['stats'] == dict.fromkeys(['found', 'done', 'total', 'saved'], count), result
        assert result['remaining'] == 0, result
        ctx.set_offline(True)
        page.reload()
        reopened = page.evaluate("""async n=>{
          const sites=Array.from({length:n},(_,i)=>({name:'Test '+i,
            url:'https://h'+i+'.batch.example/another'}))
          const start=performance.now()
          const plan=await siteIcon.artPlan(sites,null,()=>true)
          const local=await Promise.all([0,77,n>>1,n-1].map(i=>siteIcon.local(sites[i])))
          return {hits:plan.total-plan.hosts.size,valid:local.every(x=>x.startsWith('data:image/png')),
                  ms:Math.round(performance.now()-start)}
        }""", count)
        assert reopened['hits'] == count and reopened['valid'], reopened
        # A continuous scroll must not starve local art behind the network
        # debounce. Inspect before stopping, while rows still enter the viewport.
        if count >= 400:
            page.evaluate("""async n=>{
              await view(false)
              state.tileDesktopPinned=true
              state.motion=false
              await ensureCatalog()
              const text='<DL>'+Array.from({length:n},(_,i)=>
                '<DT><A HREF="https://h'+i+'.batch.example/path">Item '+i+'</A>').join('')+'</DL>'
              const meta=await BookStore.ingest(new File([text],'batch.html'))
              const book=await BookStore.open(meta.id)
              state=Core.copyBook(state,book,book.nodes,['tiles'],TARGET_INDEX).state
              await view(true,'tiles')
            }""", min(count, 1024))
            page.wait_for_function("""()=>document.querySelector('.t-board .t-mark > canvas.mini')||
                                     document.querySelector('.t-board .t-mark > img')?.naturalWidth>0""")
            pixels = page.evaluate("""async()=>{
              const rendered=document.querySelector('.t-board .t-mark > canvas.mini')
              if(!rendered)return 'no local bitmap'
              const src=await siteIcon.local({name:'Test',url:'https://h0.batch.example/another'})
              const ref=new Image()
              ref.src=src
              await ref.decode()
              if(rendered.width!==ref.naturalWidth||rendered.height!==ref.naturalHeight)return 'resized'
              const check=document.createElement('canvas')
              check.width=rendered.width
              check.height=rendered.height
              const g=check.getContext('2d',{willReadFrequently:true})
              function read(image){
                g.clearRect(0,0,check.width,check.height)
                g.drawImage(image,0,0)
                return g.getImageData(0,0,check.width,check.height).data
              }
              const a=read(ref),b=read(rendered)
              return a.some(x=>x>0)&&a.every((x,i)=>Math.abs(x-b[i])<=1)
            }""")
            assert pixels is True, pixels
            coverage = page.evaluate("""async()=>{
              const scroll=document.querySelector('.t-scroll')
              const step=Math.max(48,Math.floor(scroll.clientHeight/10))
              async function sweep(delta,n){
                for(let i=0;i<n;i++){
                  scroll.scrollTop+=delta
                  await new Promise(r=>requestAnimationFrame(r))
                }
                const visible=[...scroll.querySelectorAll('.t-board .t-pin:not(.t-widget)')].filter(b=>{
                  const r=b.getBoundingClientRect()
                  return r.top>=0&&r.bottom<innerHeight
                })
                const ready=visible.filter(b=>b.querySelector('.t-mark > canvas.mini')?.width>0||
                                              b.querySelector('.t-mark > img')?.naturalWidth>0)
                return [visible.length,ready.length,scroll.scrollTop]
              }
              return [await sweep(step,28),await sweep(-step,20)]
            }""")
            assert coverage[0][2] > 1000 and coverage[1][2] < coverage[0][2]-800, coverage
            assert all(total >= 8 and ready >= total*.75 for total, ready, _ in coverage), coverage
            print(target, 'cached tiles during scroll', coverage)
            # Browsers without the optional decoder must still render from
            # the same local PNGs, even with the network disconnected.
            page.evaluate("""()=>{
              window.createImageBitmap=undefined
              const s=document.querySelector('.t-scroll')
              s.scrollTop=s.scrollHeight
            }""")
            page.wait_for_function("""()=>[...document.querySelectorAll('.t-board .t-mark > img')]
              .some(img=>img.src.startsWith('data:image/png')&&img.naturalWidth>=8)""")
        assert not errors and not violations, (errors, violations[:3])
        print(target, count * 2, 'URLs,', len(seen), 'mock website requests,', result['ms'],
              'ms. Offline reload:', reopened)


if __name__ == '__main__':
    with sync_playwright() as pw:
        check(pw, sys.argv[1] if len(sys.argv) > 1 else 'edge',
              int(sys.argv[2]) if len(sys.argv) > 2 else 1152)
