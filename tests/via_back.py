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
        p.evaluate("()=>{const w=window.lastWatcher;window.lastWatcher=null;w.onclose()}")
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
    # The close stack must also work with just the directory, with a
    # standalone bookmark panel, and without any desktop-specific elements.
    def uninstall(key):
        p.locator(f'[data-uninstall="{key}"]').tap()
        p.locator(f'[data-confirm-remove="{key}"]').tap()
        expect(p.locator(f'[data-install="{key}"]')).to_be_visible()
        assert p.evaluate('key=>!feature(key)', key)

    p.evaluate("settings('plugins')")
    uninstall('full')
    p.locator('#studioClose').tap()
    p.evaluate("()=>view(true,'directory')")
    heading=p.locator('.dirHeading').first
    heading.click(button='right')
    expect(p.locator('#dirMenu')).to_be_visible()
    back()
    expect(p.locator('#dirMenu')).to_be_hidden()
    heading.tap()
    expect(p.locator('#folderLayer')).to_be_visible()
    back()
    expect(p.locator('#folderLayer')).to_be_hidden()
    expect(p.locator('#pages,#pager')).to_have_count(0)
    assert p.evaluate("typeof LiveBar==='undefined' && typeof DeskBatch==='undefined'")
    p.evaluate("settings('plugins')")
    for key in p.evaluate("Core.plugins.map(m=>m.id).filter(id=>feature(id)&&id!=='bookmarks')"):
        uninstall(key)
    expect(p.locator('#directory,#folderLayer')).to_have_count(0)
    p.evaluate("ViaBookmarks.open()")
    expect(p.locator('#viaOpenBookmarks')).to_be_visible()
    expect(p.locator('#viaImport')).to_be_disabled()
    p.evaluate("settings('plugins')")
    uninstall('bookmarks')
    p.locator('#studioClose').tap()
    expect(p.locator('#dirMenu,#bookmarks')).to_have_count(0)
    p.locator('#engine').tap()
    back()
    expect(p.locator('#engineRow')).to_be_hidden()
    assert not errors,errors
    browser.close()
    print('Via close requests, directory safe area and plugin removal OK')
