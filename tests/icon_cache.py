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
                url:'https://icon.invalid/private?id=local'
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
        assert requests==['https://icon.invalid/apple-touch-icon.png'],requests
        # Observe the first desktop frame. Checking the final image alone
        # also passes on builds that briefly display placeholder initials.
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
    finally:
        ctx.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome']:
            check(pw,target)
