"""Simulate Android delivery of system close requests, separate from Escape handlers."""
from directory import ROOT, expect, open_page, sync_playwright

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='msedge')
    ctx=browser.new_context(viewport=dict(width=360,height=800),has_touch=True,is_mobile=True,
                            offline=True,reduced_motion='reduce')
    ctx.add_init_script("""window.CloseWatcher=class {
        constructor(){window.lastWatcher=this}
        destroy(){if(window.lastWatcher===this)window.lastWatcher=null}
    }""")
    p,errors=open_page(ctx,(ROOT/'dist/via/Tablay.html').as_uri())
    def back():
        p.wait_for_function("!!window.lastWatcher")
        p.evaluate("window.lastWatcher.onclose()")
    p.locator('#pages .launch:has(.stack)').first.tap()
    back()
    expect(p.locator('#folderLayer')).to_be_hidden()
    p.evaluate("organize(true)")
    expect(p.locator('#phoneTools')).to_be_visible()
    back()
    expect(p.locator('#phoneTools')).to_be_hidden()
    p.locator('#engine').tap()
    back()
    expect(p.locator('#engineRow')).to_be_hidden()
    p.evaluate("()=>view(true,'directory')")
    expect(p.locator('#directory')).to_be_visible()
    expect(p.locator('#cornerSettings')).to_have_count(0)
    expect(p.locator('#directory')).to_have_css('margin-bottom','0px')
    assert p.evaluate("()=>$('#directory').getBoundingClientRect().bottom<=innerHeight")
    p.evaluate("()=>view(false)")
    expect(p.locator('#directory')).to_be_hidden()
    cdp=ctx.new_cdp_session(p)
    cdp.send('Input.dispatchTouchEvent',dict(type='touchStart',touchPoints=[dict(x=14,y=710)]))
    expect(p.locator('#settings')).to_be_visible()
    cdp.send('Input.dispatchTouchEvent',dict(type='touchEnd',touchPoints=[]))
    p.locator('#settings').tap()
    expect(p.locator('#studio')).to_be_visible()
    assert not errors,errors
    browser.close()
    print('Via close requests and directory safe area OK')
