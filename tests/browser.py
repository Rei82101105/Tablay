"""Run after node build.cjs. Uses clean profiles and local test data."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from integration import desktop_menu, drag_test, plugin_list, plugin_nav, toggle
import sys
root=Path(__file__).resolve().parents[1]
dist=root/'dist'
capture=dist/'screens'
capture.mkdir(exist_ok=True)

def open_settings(p):
    desktop_menu(p)
    p.click('#settings')

def interact(p, browser):
    p.set_default_timeout(3800)
    errors=[]
    p.on('pageerror',lambda e: (errors.append(str(e)),print('ERROR',str(e)[:180])))
    p.goto((dist/browser/'index.html').as_uri())
    p.wait_for_timeout(290)
    assert not errors
    p.evaluate("()=>{Core.setEnabled(state,'omni',false);draw()}")
    def shot(name):
        if browser=='edge':
            p.mouse.move(0,0)
            p.wait_for_timeout(300)
            p.screenshot(path=capture/(name+'.png'))
    def tile(name):
        return p.locator('.sheet:first-child .launch').filter(has_text=name).first
    assert not p.locator('#pages').is_visible()
    shot('minimal')
    open_settings(p)
    plugin_nav(p, 'clock', True)
    plugin_nav(p, 'omni', False)
    shot('settings')
    p.click('#studioNav [data-section=home]')
    p.click('[data-style=directory]')
    p.wait_for_selector('#directory .siteLink')
    plugin_nav(p, 'omni', False)
    plugin_list(p)
    toggle(p, 'omni', True)
    p.fill('#findSetting','站内搜索')
    p.press('#findSetting','Enter')
    p.select_option('[name=desktopSearch]', label='站内搜索')
    p.click('#studioClose')
    p.fill('#q','ResizeObserver')
    p.evaluate("document.querySelector('#msg').hidden=true")
    p.keyboard.press('Escape')
    shot('directory')
    p.click('#directory .siteLink:has-text("编程开发")')
    assert p.locator('.choice').count()==3
    p.locator('.choice').last.click()
    assert '2' in p.inner_text('#run')
    shot('plan')
    p.keyboard.press('Escape')
    p.click('#directory .siteLink:has-text("编程开发")')
    assert '3' in p.inner_text('#run')
    p.evaluate("() => {window.testTabs=[]; Platform.open=async url=>window.testTabs.push(url)}")
    p.locator('.choice').last.click()
    p.click('#run')
    assert len(p.evaluate('testTabs'))==2
    p.click('#close')
    open_settings(p)
    plugin_nav(p, 'omni', True)
    plugin_nav(p, 'full', True)
    p.click('#studioNav [data-section=home]')
    p.click('[data-style=tablet]')
    p.wait_for_selector('#pages .launch')
    p.click('#studioClose')
    p.wait_for_timeout(250)
    assert 'ResizeObserver' in tile('GitHub').get_attribute('href')
    p.fill('#q','  ')
    assert tile('GitHub').get_attribute('href')=='https://github.com/'
    p.fill('#q','')
    shot('tablet')
    drag_test(p)
    tile('编程开发').click()
    p.locator('#inside .launch').last.click(button='right')
    p.locator('#dirMenu').get_by_text('编辑网址').click()
    p.select_option('#dest',index=0)
    p.click('#ok')
    p.fill('#q','C++ # &')
    p.keyboard.press('Escape')
    tile('编程开发').click()
    assert '2' in p.inner_text('#run')
    p.click('#close')
    plugin_list(p)
    toggle(p, 'omni', False)
    p.click('#studioClose')
    assert tile('GitHub').get_attribute('href')=='https://github.com/'
    tile('编程开发').click()
    assert p.locator('#inside .app').count()==2
    p.click('#folderClose')
    open_settings(p)
    p.click('[data-section=data]')
    p.set_input_files('#backup',root/'tests/full.json')
    p.click('#apply')
    assert p.locator('.launch:has-text("文档查找")').count()==1
    open_settings(p)
    p.click('[data-section=data]')
    p.set_input_files('#backup',root/'tests/conflict.json')
    p.wait_for_selector('h2:has-text("无法导入")')
    p.click('#close')
    p.click('#studioClose')
    p.keyboard.press('Alt+m')
    open_settings(p)
    plugin_nav(p, 'full', True)
    assert not p.evaluate('state.full')
    plugin_list(p)
    p.click('#studioContent [data-plugin=clock]')
    p.click('#moduleBody [data-toggle=clock]')
    plugin_nav(p, 'clock', True)  # Date is still visible.
    p.click('#moduleBody [data-toggle=date]')
    plugin_nav(p, 'clock', False)
    p.click('#studioClose')
    assert p.locator('#brand').is_hidden()
    assert not errors,errors
    print(browser,'interaction passed')

def verify_extension(pw,channel,package):
    folder=dist/package
    ctx=pw.chromium.launch_persistent_context('',headless=True,channel=channel,
      args=[f'--disable-extensions-except={folder}',f'--load-extension={folder}'])
    try:
        p=ctx.pages[0]
        p.goto('chrome://newtab/')
        p.wait_for_timeout(650)
        if p.title()!='Tablay · 新标签页':
            raise AssertionError(channel+' newtab override not loaded')
        assert p.evaluate("typeof chrome.search.query")== 'function'
        assert p.evaluate("typeof chrome.tabs.create")== 'function'
        p.click('#clock',timeout=3000)
        p.wait_for_selector('.launch',timeout=3000)
        open_settings(p)
        plugin_list(p)
        toggle(p, 'omni', True)
        p.fill('#findSetting','站内搜索')
        p.press('#findSetting','Enter')
        p.select_option('[name=desktopSearch]', label='站内搜索')
        p.click('#studioClose')
        p.fill('#q','C++ # &')
        p.keyboard.press('Escape')
        p.locator('.launch').filter(has_text='编程开发').first.click()
        p.locator('.choice').last.click()
        # Observe options at the API boundary. Create real tabs with local blank
        # documents so no test phrase leaves the browser, even on first load.
        p.evaluate("""() => {
           const create=chrome.tabs.create.bind(chrome.tabs)
           window.intents=[]
           chrome.tabs.create=opts=>{
             window.intents.push(opts)
             return create({...opts,url:'about:blank'})
           }
        }""")
        before=len(ctx.pages)
        p.click('#run')
        p.wait_for_selector('#report:has-text("打开 2 个")',timeout=4000)
        p.wait_for_timeout(600)
        assert len(ctx.pages)==before+2
        intents=p.evaluate('window.intents')
        assert len(intents)==2 and all(not t['active'] for t in intents)
        requested=[t['url'] for t in intents]
        assert any('github.com/search?q=C%2B%2B%20%23%20%26' in u for u in requested), requested[:4]
        assert any('stackoverflow.com/search?q=C%2B%2B%20%23%20%26' in u for u in requested)
        assert p.input_value('#q')=='C++ # &'
        print(channel,'extension loaded')
    finally:
        ctx.close()

with sync_playwright() as pw:
    for browser in sys.argv[1:] or ['edge','chrome','firefox']:
        if browser=='extension':
            for channel,package in [('chromium','chrome'),('msedge','edge')]:
                verify_extension(pw,channel,package)
            continue
        if browser=='firefox':
            exe=next((dist/'test-browsers').glob('firefox-*/firefox/firefox.exe'),None)
            b=pw.firefox.launch(executable_path=exe)
        else:
            b=pw.chromium.launch(channel='msedge' if browser=='edge' else 'chrome')
        print(browser,b.version)
        try:
            p=b.new_page(viewport={'width':1440,'height':900})
            interact(p,browser)
        finally:
            b.close()
