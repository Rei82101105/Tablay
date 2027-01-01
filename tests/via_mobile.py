"""Exercise the Via single file in isolation. No real browser profile or network."""
import json
import re
import shutil
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def check(browser, url):
    ctx = browser.new_context(offline=True, is_mobile=True, has_touch=True,
                              viewport=dict(width=390, height=844), reduced_motion='reduce')
    p = ctx.new_page()
    p.set_default_timeout(5000)
    errors, requests = [], []
    p.on('pageerror', lambda exc: errors.append(str(exc)))

    def observe(req):
        if req.url != url and not req.url.startswith(('blob:', 'data:')):
            requests.append(req.url[:160])
    p.on('request', observe)
    cdp = ctx.new_cdp_session(p)

    def menu():
        cdp.send('Input.dispatchTouchEvent', dict(type='touchStart', touchPoints=[dict(x=12,y=80)]))
        expect(p.locator('#deskMenu')).to_be_visible()
        cdp.send('Input.dispatchTouchEvent', dict(type='touchEnd', touchPoints=[]))

    def hold(tile, drag=False, cross_page=False):
        rect=tile.locator('.glyph').bounding_box()
        x,y=rect['x']+rect['width']/2,rect['y']+rect['height']/2
        def touch(event, dx=0, dy=0):
            cdp.send('Input.dispatchTouchEvent',dict(type='touch'+event,
                touchPoints=[] if event in ('End','Cancel') else [dict(x=x+dx,y=y+dy)]))
        touch('Start')
        p.wait_for_function('drag?.lifted')
        # Simulate a WebView contextmenu racing the 380 ms hold.
        assert tile.evaluate("""el=>!el.dispatchEvent(new PointerEvent('contextmenu',
            {bubbles:true,cancelable:true,pointerType:'touch'}))""")
        expect(p.locator('#dirMenu')).to_be_hidden()
        if cross_page:
            original=p.evaluate('state.pages')
            uid=tile.evaluate('el=>el.member.uid')
            touch('Move',380-x,660-y)
            p.wait_for_function('state.page===1 && drag?.moved')
            touch('Move',176-x,665-y)
            touch('End')
            assert p.evaluate('uid=>current().items.some(item=>item.uid===uid)',uid)
            p.keyboard.press('Control+z')
            p.wait_for_function('state.page===0')
            assert p.evaluate('state.pages')==original
        elif drag:
            touch('Move',25)
            expect(p.locator('#dragItem')).to_be_visible()
            touch('Cancel')
            expect(p.locator('#dragItem')).to_have_count(0)
        else:
            touch('End')
            expect(p.locator('#phoneTools')).to_be_visible()
            p.locator('#doneEditing').tap()
        assert p.url==url and p.evaluate('!drag && !organizing')

    def reload():
        p.reload()
        p.wait_for_function('window.document.body.classList.contains("painted") && ready')

    def check_highlight(selector):
        # Simulate the Android WebView default on an ancestor, even with a transparent UA default.
        rule = p.add_style_tag(content='html{-webkit-tap-highlight-color:rgba(0,160,230,.3)}')
        try:
            items = p.locator(selector)
            expect(items.first).to_be_visible()
            colors = items.evaluate_all("""items => [...new Set(items.flatMap(item =>
                [item,...item.querySelectorAll('*')].map(el=>getComputedStyle(el).webkitTapHighlightColor)))]""")
            assert colors == ['rgba(0, 0, 0, 0)'], (selector, colors)
        finally:
            rule.evaluate('node=>node.remove()')

    def clean_panel():
        studio = p.locator('#studio')
        expect(studio).to_be_visible()
        assert not re.search(r'OmniSearch|背景音乐|音乐播放器',studio.inner_text(),re.I),studio.inner_text()
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")

    def screens(grid):
        pager = p.locator('#pager button')
        expect(pager).to_have_count(2)
        for page in (0, 1):
            if page:
                pager.nth(page).tap()
            p.wait_for_function('i=>state.page===i', arg=page)
            sheet = p.locator('#pages .sheet').nth(page)
            expect(sheet).to_be_in_viewport(ratio=.98)
            positions = sheet.locator('.app').evaluate_all("""tiles=>tiles.map(el=>{
              const r=el.getBoundingClientRect(),button=el.querySelector('.launch')
              const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)
              return [r.left,r.top,r.right,r.bottom,button.contains(hit)]
            })""")
            assert len(positions) == p.evaluate('current().items.length') > 4
            assert all(0 <= x < right <= 390 and 0 <= y < bottom <= 844 and hit
                       for x,y,right,bottom,hit in positions), positions
            for i, (x,y,right,bottom,_) in enumerate(positions):
                assert all(x >= r or right <= a or y >= b or bottom <= t
                           for a,t,r,b,_ in positions[:i]), positions
            if grid:
                assert sum(abs(rect[1]-positions[0][1]) < 1 for rect in positions) == 4
            else:
                # Windows places icons down the column before moving right.
                origins = [rect[:2] for rect in positions]
                assert positions[0][0] == positions[1][0]
                assert origins == sorted(origins), origins
                if not page:
                    assert positions[-1][0] > positions[0][0]
        pager.first.tap()
        p.wait_for_function('state.page===0')

    try:
        p.goto(url)
        p.wait_for_function('typeof ready!=="undefined" && ready')
        assert p.evaluate("state.full && state.layout==='tablet' && state.horizontal")
        expect(p.locator('#pages .launch').first).to_be_visible()
        expect(p.locator('#nowPlaying:visible,.miniPlayer:visible,#multi:visible')).to_have_count(0)
        assert p.evaluate("!state.snapGrid && windowsDesktop()")
        screens(False)
        check_highlight('#pages .launch')
        original = p.evaluate('state.pages')
        shortcut = p.locator('#pages .launch').filter(has_text='B站').first
        icon = shortcut.bounding_box()
        x, y = icon['x']+icon['width']/2, icon['y']+icon['height']/2
        for end in ('Cancel', 'End'):
            # In free mode dragging starts directly, without a long press.
            for phase, dx in [('Start', 0), ('Move', 152)]:
                cdp.send('Input.dispatchTouchEvent', dict(type='touch'+phase, touchPoints=[dict(x=x+dx,y=y)]))
            expect(p.locator('#dragItem')).to_be_visible()
            cdp.send('Input.dispatchTouchEvent', dict(type='touch'+end, touchPoints=[]))
            expect(p.locator('#dragItem')).to_have_count(0)
            if end == 'End':
                assert shortcut.bounding_box()['x'] > icon['x']+100
                p.keyboard.press('Control+z')
            assert shortcut.bounding_box() == icon
            assert p.evaluate('state.pages') == original and p.url == url
        p.locator('#pages .launch:has(.stack)').first.tap()
        expect(p.locator('#inside .launch').first).to_be_visible()
        p.locator('#folderClose').tap()
        reload()
        assert p.evaluate('!state.snapGrid && !opened')
        p.evaluate("settings('full')")
        mode = p.get_by_role('combobox', name='桌面风格', exact=True)
        expect(mode.locator('option:checked')).to_have_text('Windows 桌面')
        mode.select_option(label='手机桌面')
        p.locator('#studioClose').tap()
        reload()
        assert p.evaluate('state.snapGrid && state.horizontal')
        screens(True)
        icons = p.locator('#pages .sheet:first-child .launch img.mini')
        expect(icons.first).to_be_visible()
        p.wait_for_function("""()=>[...document.querySelectorAll('#pages .sheet:first-child .launch img.mini')]
          .every(e=>e.complete && e.naturalWidth>0)""")

        check_highlight('#pages .launch')
        # A short stroke starting on an icon must not launch the link or enter edit mode.
        icon = shortcut.bounding_box()
        x, y = icon['x']+icon['width']/2, icon['y']+icon['height']/2
        for action, delta in [('Start',0),('Move',12),('Move',30),('Move',48),('End',0)]:
            cdp.send('Input.dispatchTouchEvent',dict(type='touch'+action,
                touchPoints=[] if action=='End' else [dict(x=x,y=y-delta)]))
        assert p.url == url and p.evaluate('!drag && !organizing && !opened')
        hold(shortcut, drag=True)
        hold(shortcut)
        hold(shortcut, cross_page=True)
        p.locator('#engine').tap()
        expect(p.locator('#engineRow [data-engine=browser]')).to_be_visible()
        p.locator('#engineRow [data-engine=bing]').tap()
        p.locator('#q').fill('离线搜索')
        expect(p.locator('#suggest')).to_be_visible()
        p.locator('#q').fill('')
        p.keyboard.press('Escape')
        p.locator('#q').blur()

        p.locator('#pages .launch:has(.stack)').first.tap()
        check_highlight('#inside .launch')
        hold(p.locator('#inside .launch[role=link]').first, drag=True)
        p.locator('#folderTitle').tap()
        p.locator('#folderRename').fill('测试收藏')
        p.locator('#folderClose').tap()
        expect(p.locator('#pages .caption').filter(has_text='测试收藏')).to_have_count(1)

        menu()
        p.locator('#add').tap()
        p.locator('#modal').get_by_role('button',name='网站',exact=True).tap()
        p.locator('#url').fill('https://example.org/via-test')
        p.locator('#title').fill('测试站点')
        p.locator('#ok').tap()
        created=p.locator('#pages .launch[role=link]').filter(has_text='测试站点')
        expect(created).to_have_count(1)
        assert created.evaluate('el=>el.member.url')=='https://example.org/via-test'
        menu()
        p.locator('#editMode').tap()
        for style in ('glass','native','soft','glass','native'):
            p.locator('#phoneIconStyle').tap()
            p.locator(f'[data-icon-choice="{style}"]').tap()
            expect(p.locator('body')).to_have_attribute('data-icon-style',style)
        p.locator('#doneEditing').tap()
        reload()
        assert p.evaluate("state.engine==='bing' && state.iconStyle==='native'")
        expect(p.locator('#pages .caption').filter(has_text='测试收藏')).to_have_count(1)

        menu()
        p.locator('#settings').tap()
        clean_panel()
        p.locator('#studioNav [data-section=plugins]').tap()
        clean_panel()
        expect(p.locator('[data-plugin=music],[data-plugin=omni],#pluginNav [data-section=music],#pluginNav [data-section=omni]')).to_have_count(0)
        for key in ('full','directory','clock','bookmarks'):
            expect(p.locator('#pluginNav [data-section='+key+']')).to_have_count(1)
        p.locator('#studioNav [data-section=home]').tap()
        expect(p.locator('[name=pinSettings]')).to_have_count(0)
        p.locator('#studioContent [data-style=directory]').tap()
        p.locator('#studioClose').tap()
        link=p.locator('#directory a[href="https://example.org/via-test"]')
        check_highlight('#directory .siteLink')
        expect(link).to_have_attribute('title','测试站点')
        reload()
        expect(link).to_be_visible()
        assert p.evaluate("state.layout==='directory' && state.full")
        # A previously pinned corner button must not reappear or reserve a touch target.
        p.evaluate("""() => {
            const config=JSON.parse(localStorage.getItem(storeKey))
            config.pinSettings=true
            localStorage.setItem(storeKey,JSON.stringify(config))
        }""")
        reload()
        expect(p.locator('#cornerSettings')).to_have_count(0)
        expect(p.locator('#directory')).to_have_css('margin-bottom','0px')
        bar=p.locator('.dirBar').bounding_box()
        touch=dict(x=bar['x']+bar['width']-6,y=bar['y']+4)
        cdp.send('Input.dispatchTouchEvent', dict(type='touchStart',touchPoints=[touch]))
        settings=p.locator('#dirMenu').get_by_role('menuitem',name='设置',exact=True)
        expect(settings).to_be_visible()
        cdp.send('Input.dispatchTouchEvent',dict(type='touchEnd',touchPoints=[]))
        settings.tap()
        clean_panel()
        p.locator('#studioNav [data-section=data]').tap()
        clean_panel()
        with p.expect_download() as event:
            p.locator('#export').tap()
        backup=event.value.path().read_bytes()
        data=json.loads(backup)
        assert data['layout']=='directory' and data['iconStyle']=='native'
        assert 'https://example.org/via-test' in json.dumps(data)
        p.set_input_files('#backup',dict(name='Tablay.json',mimeType='application/json',buffer=backup))
        p.locator('#apply').tap()
        reload()
        expect(link).to_be_visible()
        assert not requests, requests[:5]
        assert not errors, errors
    except Exception:
        print('Page errors',errors[:4],'unexpected requests',requests[:4])
        raise
    finally:
        ctx.close()


if __name__=='__main__':
    source=Path(sys.argv[1]) if len(sys.argv)>1 else ROOT/'dist'/'via'/'Tablay.html'
    with TemporaryDirectory() as folder, sync_playwright() as pw:
        isolated=shutil.copyfile(source,Path(folder)/'Tablay.html')
        browser=pw.chromium.launch(channel='msedge',headless=True)
        try:
            check(browser,isolated.as_uri())
        finally:
            browser.close()
    print('Via mobile free and grid layouts, search, folders, edits, styles, directory and JSON backup OK')
