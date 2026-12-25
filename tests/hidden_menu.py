"""Hidden shortcuts appear only in the current layout's blank-area menu."""
from pathlib import Path
import sys
from playwright.sync_api import expect, sync_playwright


def check(browser, path, touch, lite=False):
    ctx=browser.new_context(offline=True,has_touch=touch,is_mobile=touch,
        viewport=dict(width=360 if touch else 1280,height=800),reduced_motion='reduce')
    p=ctx.new_page()
    p.set_default_timeout(4000)
    errors=[]
    p.on('pageerror',lambda exc:errors.append(str(exc)))
    cdp=ctx.new_cdp_session(p)
    p.goto(path.as_uri())
    p.wait_for_function('ready')

    def pick(element):
        element.tap() if touch else element.click()

    def menu(in_directory=False):
        x,y=9,80
        selector='#deskMenu'
        if in_directory:
            bar=p.locator('.dirBar').bounding_box()
            x,y=bar['x']+bar['width']-7,bar['y']+5
            selector='#dirMenu'
        if touch:
            cdp.send('Input.dispatchTouchEvent',dict(type='touchStart',touchPoints=[dict(x=x,y=y)]))
            expect(p.locator(selector)).to_be_visible()
            cdp.send('Input.dispatchTouchEvent',dict(type='touchEnd',touchPoints=[]))
        else:
            p.mouse.click(x,y,button='right')
        expect(p.locator(selector)).to_be_visible()
        return p.locator(selector+' button').filter(has_text='恢复隐藏图标')

    expect(menu()).to_be_hidden()
    p.keyboard.press('Escape')
    if not lite:
        p.evaluate("""async()=>{
            await view(true,'tablet')
            current().items=[
             {...site('two','https://example.org/two'),hidden:'both'},
             {uid:Core.uid(),name:'folder',hidden:'tablet',items:[
              {...site('child','https://example.org/child'),hidden:'tablet'}]},
             {...site('dir','https://example.org/dir'),hidden:'directory'}]
            draw()
        }""")
        pick(menu())
        expect(p.locator('#restoreList button')).to_have_count(2)
        expect(p.locator('#restoreList')).not_to_contain_text('child')
        pick(p.get_by_role('button',name='恢复two',exact=True))
        expect(p.locator('#pages .launch').filter(has_text='two')).to_be_visible()
        assert p.evaluate("current().items[0].hidden==='directory'")
        pick(menu())
        pick(p.locator('#restoreEveryIcon'))
        assert p.evaluate("!current().items[1].items[0].hidden")
        expect(menu()).to_be_hidden()
        p.keyboard.press('Escape')
        p.evaluate("()=>view(true,'directory')")
        expect(p.locator('.dirBar')).to_be_visible()
        pick(menu(True))
        expect(p.locator('#restoreList button')).to_have_count(2)
        pick(p.locator('#restoreEveryIcon'))
        expect(menu(True)).to_be_hidden()
        p.keyboard.press('Escape')
        p.reload()
        p.wait_for_function('ready')
        assert p.evaluate("!Widgets.hasMissingIcons()")
    assert not errors,errors
    ctx.close()
    print('Hidden menu OK:',path,flush=True)


if __name__=='__main__':
    dist=Path(__file__).resolve().parents[1]/'dist'
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='msedge',headless=True)
        for target in sys.argv[1:] or ['edge','via','lite/edge']:
            mobile=target=='via'
            check(browser,dist/target/('Tablay.html' if mobile else 'index.html'),mobile,target.startswith('lite/'))
        browser.close()
