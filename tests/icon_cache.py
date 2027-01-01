"""Use an isolated extension and synthetic icons. Never contact a real host."""
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]


def check(pw,target):
    path=str(ROOT/'dist'/target)
    edge=target=='edge'
    url='edge://newtab/' if edge else 'chrome://newtab/'
    ctx=pw.chromium.launch_persistent_context('',headless=True,
        channel='msedge' if edge else 'chromium',
        args=['--disable-extensions-except='+path,'--load-extension='+path])
    requests=[]
    def respond(route):
        requests.append(route.request.url)
        route.fulfill(path=ROOT/'assets'/'128.png',content_type='image/png',
            headers={'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'})
    ctx.route('https://**/*',respond)
    try:
        p=ctx.pages[0] if ctx.pages else ctx.new_page()
        p.goto(url)
        p.wait_for_function('ready')
        p.evaluate("""()=>{
            const s=Core.initial()
            s.full=s.initialized=s.bookmarks=s.onlineIcons=true
            s.pages[0].items=Array.from({length:2},(_,i)=>({
                name:'Example',uid:'a'+i,slot:i,bookmarkId:String(i),
                url:'https://icon.example/private?id=local'
            }))
            localStorage.setItem(storeKey,JSON.stringify(s))
        }""")
        p.reload()
        def resolved():
            images=p.locator('#pages .glyph > img')
            expect(images).to_have_count(2)
            expect(images.first).to_have_js_property('naturalWidth',128)
            assert p.evaluate('document.readyState')=='complete'
        resolved()
        assert requests==['https://icon.example/apple-touch-icon.png'],requests
        # Observe the first desktop frame. Checking the final image alone
        # also passes on builds that briefly display placeholder initials.
        first_tab=p
        p=ctx.new_page()
        p.add_init_script("""(()=>{
            const sample=()=>{
                const el=document.getElementById('extras')
                if(!el?.querySelector('.app'))return requestAnimationFrame(sample)
                window.firstDesktop=[getComputedStyle(el).opacity,
                    el.querySelectorAll('.pendingIcon').length,
                    el.querySelectorAll('.glyph > img[src^="data:image/png"]').length]
            }
            requestAnimationFrame(sample)
        })()""")
        p.goto(url)
        resolved()
        first=p.evaluate("""async()=>{
            await new Promise(resolve=>requestAnimationFrame(resolve))
            return window.firstDesktop
        }""")
        assert first==['1',0,2],first
        assert p.locator('#pages .glyph > img').first.evaluate("el=>el.src.startsWith('data:image/png')")
        assert len(requests)==1,requests
        assert not p.evaluate("saved.includes('data:image')")
        print(target,'two bookmarks, two tabs, one remote icon request, no image in config')
        # Prevent the other tab from racing this measurement on settings sync.
        first_tab.close()
        # Use an isolated low resolution source. Duplicate bookmarks share
        # one enhanced bitmap; a fresh document must not run the filter again.
        p.add_init_script("""{
            window.iconReads={}
            const get=IDBObjectStore.prototype.get
            IDBObjectStore.prototype.get=function(...args){
                const name=this.transaction.db.name
                iconReads[name]=(iconReads[name]||0)+1
                return get.apply(this,args)
            }
            window.enhancements=0
            const put=CanvasRenderingContext2D.prototype.putImageData
            CanvasRenderingContext2D.prototype.putImageData=function(...args){
                if(this.canvas.width===128)enhancements++
                return put.apply(this,args)
            }
        }""")
        p.evaluate("""async()=>{
            state.enhanceIcons=true
            state.onlineIcons=false
            const c=document.createElement('canvas')
            c.width=c.height=16
            c.getContext('2d').fillRect(0,0,16,16)
            const u=new URL(chrome.runtime.getURL('/_favicon/'))
            // Different bookmarks with the same pixels share one enhancement.
            current().items[1].url='https://icon.example/other'
            for(const item of current().items){
                u.searchParams.set('pageUrl',item.url)
                u.searchParams.set('size','128')
                const {key}=await iconStore.lookup(u.href)
                await iconStore.put(key,c.toDataURL(),16,600000,false)
            }
            save()
        }""")
        p.reload()
        resolved()
        expect(p.locator('#pages .glyph > img').last).to_have_js_property('naturalWidth',128)
        assert p.evaluate('enhancements')==1,p.evaluate('enhancements')
        p.wait_for_function('!!window.firstDesktop')
        assert p.evaluate('firstDesktop')==['1',0,2]
        reads=p.evaluate('iconReads')
        assert reads=={'tablay.icons':2,'tablay.enhanced':1},reads
        p.reload()
        resolved()
        assert p.evaluate('enhancements')==0
        assert p.evaluate('iconReads')==reads
        # Concurrent requests on pages outside the warm set share a read.
        delta=p.evaluate("""async()=>{
            const before=iconReads['tablay.icons']
            await Promise.all(Array.from({length:10},()=>iconStore.lookup('unseen')))
            return iconReads['tablay.icons']-before
        }""")
        assert delta==1,delta
        p.evaluate("async()=>{await view(false);await view(true)}")
        resolved()
        assert p.evaluate('enhancements')==0
        p.evaluate("()=>{state.enhanceIcons=false;draw()}")
        expect(p.locator('#pages .glyph > img').first).to_have_js_property('naturalWidth',16)
        assert p.evaluate("""async()=>{
            const db=await new Promise(resolve=>{
                const req=indexedDB.open('tablay.enhanced')
                req.onsuccess=()=>resolve(req.result)
            })
            return new Promise(resolve=>{
                const req=db.transaction('icons').objectStore('icons').count()
                req.onsuccess=()=>{db.close();resolve(req.result)}
            })
        }""")==0
        assert len(requests)==1,requests
        print(target,'enhance once, reuse after reload, clear only enhanced icons')
    finally:
        ctx.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome']:
            check(pw,target)
