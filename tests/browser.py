"""Run after node build.cjs. Uses clean profiles and local test data."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import sys
root=Path(__file__).resolve().parents[1]
dist=root/'dist'
capture=dist/'screens'
capture.mkdir(exist_ok=True)

def interact(p, browser):
    p.set_default_timeout(3800)
    errors=[]
    p.on('pageerror',lambda e: (errors.append(str(e)),print('ERROR',str(e)[:180])))
    p.goto((dist/browser/'index.html').as_uri())
    p.wait_for_timeout(290)
    assert not errors
    def shot(name):
        if browser=='edge':
            p.mouse.move(0,0)
            p.wait_for_timeout(300)
            p.screenshot(path=capture/(name+'.png'))
    def tile(name):
        return p.locator('.sheet:first-child .launch').filter(has_text=name).first
    assert not p.locator('#pages').is_visible()
    shot('minimal')
    p.click('#settings')
    shot('settings')
    p.click('[data-preset="2"]')
    p.click('#apply')
    p.wait_for_selector('#directory .siteLink')
    p.fill('#q','ResizeObserver')
    p.evaluate("document.querySelector('#msg').hidden=true")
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
    p.click('#settings')
    p.select_option('#style','tablet')
    p.click('#studioClose')
    p.wait_for_timeout(250)
    assert 'ResizeObserver' in tile('GitHub').get_attribute('href')
    p.fill('#q','  ')
    assert tile('GitHub').get_attribute('href')=='https://github.com/'
    p.fill('#q','')
    shot('tablet')
    old=tile('GitHub').bounding_box()
    p.mouse.move(old['x']+30,old['y']+30)
    p.mouse.down()
    p.mouse.move(483,650,steps=10)
    p.mouse.up()
    p.wait_for_timeout(300)
    before=tile('GitHub').bounding_box()
    assert abs(before['x']-453)<3,before
    p.reload()
    tile('GitHub').wait_for()
    assert abs(tile('GitHub').bounding_box()['x']-before['x'])<2
    tile('编程开发').click()
    p.locator('#inside .launch').last.click(button='right')
    p.select_option('#dest',index=0)
    p.click('#ok')
    p.fill('#q','C++ # &')
    tile('编程开发').click()
    assert '2' in p.inner_text('#run')
    p.click('#close')
    p.click('#settings')
    p.click('[data-section=plugins]')
    p.click('[data-key="omni"]')
    p.click('#studioClose')
    assert tile('GitHub').get_attribute('href')=='https://github.com/'
    tile('编程开发').click()
    assert p.locator('#inside .app').count()==2
    p.click('#folderClose')
    p.click('#settings')
    p.click('[data-section=data]')
    p.set_input_files('#backup',root/'tests/full.json')
    p.click('#apply')
    assert p.locator('.launch:has-text("文档查找")').count()==1
    p.click('#settings')
    p.click('[data-section=data]')
    p.set_input_files('#backup',root/'tests/conflict.json')
    p.wait_for_selector('h2:has-text("无法导入")')
    p.click('#close')
    p.click('#studioClose')
    p.click('#mini')
    p.click('#settings')
    p.click('[data-key=clock]');p.click('[data-key=date]')
    p.click('#studioClose')
    assert p.locator('#pureName').is_visible()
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
        p.click('#full',timeout=3000)
        p.wait_for_selector('.launch',timeout=3000)
        p.click('#settings')
        p.click('[data-section=plugins]')
        p.click('[data-key=omni]')
        p.click('#studioClose')
        p.fill('#q','C++ # &')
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
