"""Tap a Via shortcut and go back, using only a stub website and a disposable profile."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

home=(Path(__file__).resolve().parents[1]/'dist/via/Tablay.html').as_uri()
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='msedge',headless=True,ignore_default_args=['--disable-back-forward-cache'])
    ctx=browser.new_context(offline=True,is_mobile=True,has_touch=True,viewport=dict(width=390,height=844))
    visits=[]
    def stub(route):
        visits.append(route.request.url)
        route.fulfill(body='<title>Target</title>',content_type='text/html')
    ctx.route('https://**/*',stub)
    p=ctx.new_page()
    p.set_default_timeout(4000)
    errors=[]
    p.on('pageerror',lambda error:errors.append(str(error.stack)))
    p.goto(home)
    p.wait_for_function('ready')
    def round_trip(tile, desktop=True):
        expect(tile).to_be_visible()
        tile.tap(trial=True)  # Wait for the folder's opening animation before hit testing.
        target=tile.evaluate('el=>el.member.url')
        n=len(visits)
        if desktop:
            assert tile.evaluate("""el=>{
                const r=el.querySelector('.glyph').getBoundingClientRect()
                return el.matches('button[role=link]') && document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===el
            }""")
            tile.evaluate("""el=>{
              el.addEventListener('focus',()=>console.log('unexpected shortcut focus'),{once:true})
              document.addEventListener('click',()=>{
                if(document.activeElement===el) console.error('focused before navigation')
              },{once:true})
            }""")
        tile.tap()
        p.wait_for_url(target)
        assert visits[n:]==[target]
        p.go_back()
        p.wait_for_function('ready')
        assert p.url==home and not p.locator('.launch:focus').count()
    p.on('console',lambda msg:errors.append(msg.text) if msg.text in ['unexpected shortcut focus','focused before navigation'] else None)
    round_trip(p.locator('#pages .launch').filter(has_text='B站').first)
    folder=p.locator('#pages .launch:has(.stack)').first
    folder.tap()
    round_trip(p.locator('#inside .launch[role=link]').first)
    if p.locator('#folderLayer').is_visible():
        p.locator('#folderClose').tap()
    p.keyboard.press('Tab')
    first=p.locator('#pages .launch[role=link]').first
    first.focus()
    assert p.evaluate("document.activeElement.matches('.launch:focus-visible')")
    target=first.evaluate('el=>el.member.url')
    p.keyboard.press('Enter')
    p.wait_for_url(target)
    p.go_back()
    p.wait_for_function('ready')
    p.evaluate("()=>view(true,'directory')")
    round_trip(p.locator('#directory a.siteLink').first, desktop=False)
    assert not errors,errors
    browser.close()
    print('Via touch navigation: desktop, folder, directory, return focus and keyboard OK')
