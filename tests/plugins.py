"""Offline plugin lifecycle tests. Run after building, using disposable browser profiles."""
import sys

from playwright.sync_api import expect, sync_playwright

from integration import (ROOT, desktop_menu, isolated, leave_studio, plugin_list,
                         plugin_nav, studio, toggle, workspace)


PLUGINS = ('tiles', 'full', 'directory', 'bookmarks', 'omni', 'clock', 'wallpaper', 'wallengine')


def check(p, url, target):
    errors = []
    p.on('pageerror', lambda error: errors.append(str(error)))
    p.set_default_timeout(5000)
    p.goto(url)
    p.wait_for_function('ready && typeof installed === "function"')
    assert p.evaluate('ids => ids.every(id => installed(id))', PLUGINS)

    def card(key):
        return p.locator(f'#studioContent [data-module="{key}"]')

    def navigate(key):
        if key in PLUGINS:
            if not p.locator('#pluginNav').is_visible():
                p.click('#studioNav [data-section=plugins]')
            p.click(f'#pluginNav [data-section="{key}"]')
        else:
            p.click(f'#studioNav [data-section="{key}"]')

    # Check stopping an installed plugin and restarting it without reinstalling it.
    plugin_list(p)
    for key in PLUGINS:
        expect(card(key)).to_be_visible()
        toggle(p, key, True)
        toggle(p, key, False)
        assert p.evaluate('key => installed(key)', key)
        toggle(p, key, True)

    # Activating plugins alone does not select a desktop style.
    assert not p.evaluate('state.full')
    for key, name in [('full', '桌面'), ('directory', '网页导航'), ('bookmarks', '书签管理')]:
        expect(p.locator(f'#pluginNav [data-section={key}]')).to_have_text(name)
        navigate(key)
        expect(p.locator('#studioTitle')).to_have_text(name)
        expect(p.locator('#studioContent [data-style], #style')).to_have_count(0)
    navigate('home')
    p.click('[data-style=tablet]')
    expect(p.locator('#pages .launch').first).to_be_visible()
    # Change real settings in independently stored modules as well as the dashboard.
    navigate('omni')
    manager = workspace(p)
    manager.locator('nav [data-page=favorites]').click()
    logos = manager.locator('.fav-list .row .logo')
    moved = logos.nth(1).get_attribute('data-id')
    manager.locator('.fav-list .row').first.get_by_role('button', name='下移', exact=True).click()
    expect(logos.first).to_have_attribute('data-id', moved)
    navigate('clock')
    p.locator('#studioContent [data-toggle=seconds]').check()
    navigate('plugins')
    pages = p.evaluate("""() => {
        const item = state.pages[0].items[0]
        item.name = '保留的收藏夹副本'
        item.bookmarkId = '123'
        draw()
        return state.pages
    }""")
    assert pages[0]['items'][0]['bookmarkId'] == '123'

    # Remove while enabled. The first click must not remove anything.
    for key in PLUGINS:
        panel = card(key)
        trigger = panel.locator(f'[data-uninstall="{key}"]')
        # Measure after any scroll needed to reach a card outside the viewport.
        panel.scroll_into_view_if_needed()
        before = panel.bounding_box()
        trigger.click()
        confirm = panel.locator(f'[data-confirm-remove="{key}"]')
        expect(confirm).to_be_visible()
        assert panel.bounding_box() == before
        assert confirm.bounding_box()['width'] < 150
        if key == 'full':
            p.keyboard.press('Escape')
            expect(confirm).to_be_hidden()
            expect(trigger).to_be_focused()
            trigger.click()
            expect(confirm).to_be_visible()
            p.click('#studioTitle')
            expect(confirm).to_be_hidden()
            trigger.click()
        assert p.evaluate('key => installed(key)', key)
        confirm.click()
        expect(panel.locator(f'[data-install="{key}"]')).to_be_visible()
        plugin_nav(p, key, False)
        assert p.evaluate('key => !installed(key) && !Core.active(state,key)', key)
        if key == 'full':
            assert p.evaluate("!state.full && Core.active(state,'directory')")
        if key == 'directory':
            assert p.evaluate("!hasDesktop() && Core.active(state,'bookmarks')")
            plugin_nav(p, 'bookmarks', True)
            expect(card('bookmarks').locator('.barCopy')).to_have_count(0)
        if key == 'bookmarks':
            expect(panel.locator('.barCopy')).to_be_hidden()
    leave_studio(p)

    for fresh in (False, True):
        if fresh:
            p.reload()
            p.wait_for_function('ready')
            assert p.evaluate('typeof window.TablayMusic') == 'undefined'
        assert set(p.evaluate('state.uninstalled')) == set(PLUGINS)
        assert p.evaluate('state.pages') == pages
        assert p.evaluate('state.seconds && !state.date')
        for selector in ('#clock', '#nowPlaying', '#pages'):
            expect(p.locator(selector)).to_be_hidden()
        p.keyboard.press('Alt+m')
        assert not p.evaluate('state.full')
        desktop_menu(p)
        for selector in ('#switchMode', '#bookmarks', '#importToolbar', '#multi', '#add'):
            expect(p.locator(selector)).to_be_hidden()
        p.keyboard.press('Escape')
        p.fill('#q', '独立搜索')
        expect(p.locator('#suggest .tab')).to_have_text('搜索联想')
        expect(p.locator('#suggest .result').first).to_be_visible()
        p.keyboard.press('Escape')

    # Reinstall is deliberately distinct from starting. Do not request permissions,
    # resume audio or inject a sidebar as a side effect of restoring availability.
    studio(p)
    navigate('plugins')
    for key in PLUGINS:
        card(key).locator(f'[data-install="{key}"]').click()
        switch = card(key).locator(f'[data-toggle="{key}"]')
        expect(switch).to_be_visible()
        expect(switch).not_to_be_checked()
        plugin_nav(p, key, False)
    assert not p.evaluate('state.uninstalled.length')
    leave_studio(p)
    p.reload()
    p.wait_for_function('ready')
    plugin_list(p)
    for key in PLUGINS:
        expect(card(key).locator(f'[data-toggle="{key}"]')).not_to_be_checked()
        toggle(p, key, True)
    navigate('omni')
    manager = workspace(p)
    manager.locator('nav [data-page=favorites]').click()
    expect(logos.first).to_have_attribute('data-id', moved)
    assert not p.evaluate('state.full')
    navigate('home')
    p.click('[data-style=tablet]')
    expect(p.locator('#pages .launch').first).to_be_visible()
    leave_studio(p)
    expect(p.locator('#clock')).to_be_visible()
    expect(p.locator('#pages .launch').filter(has_text='保留的收藏夹副本')).to_be_visible()
    assert p.evaluate('state.pages') == pages
    assert not errors, errors
    print(target, 'plugin lifecycle, shortcut guards, standalone search and data retention OK')


def cross_tab(ctx, url):
    a, b = ctx.new_page(), ctx.new_page()
    errors = []
    for p in (a, b):
        p.on('pageerror', lambda error: errors.append(str(error)))
        p.goto(url)
        p.wait_for_function('ready')
    a.evaluate("async()=>{state.omni=true; await view(true)}")
    expect(b.locator('#pages .launch').first).to_be_visible()
    assert b.evaluate('state.omni')
    old = a.evaluate("JSON.stringify(state)")
    b.evaluate("addMenu()")
    plugin_list(a)
    for key in ('full', 'omni'):
        a.click(f'[data-uninstall={key}]')
        a.click(f'[data-confirm-remove={key}]')
        expect(a.locator(f'[data-install={key}]')).to_be_visible()
        b.wait_for_function("id => typeof ready==='boolean' && ready && !feature(id) && !installed(id)",arg=key)
        if key == 'full':
            expect(b.locator('#pages')).to_have_count(0)
        else:
            expect(b.locator('#tablay-omnisearch')).to_have_count(0)
        assert b.evaluate("id=>!installed(id)",key)
    expect(b.locator('dialog[open]')).to_have_count(0)
    expect(b.locator('#tablay-omnisearch')).to_have_count(0)
    assert not b.evaluate('state.full')
    assert b.evaluate("typeof TablayOmni === 'undefined' && typeof PhoneEdit === 'undefined'")
    for page in (a,b):
        assert not page.locator('script[src^="omni/"],script[src^="plugins/omni/"],script[src^="plugins/full/"]').count()
        assert not page.locator('script[src^="launch-"],link[href="launch.css"]').count()
    b.keyboard.press('Alt+m')
    expect(b.locator('#directory')).to_be_visible()
    expect(a.locator('#directory')).to_be_visible()
    assert a.evaluate("state.full && state.layout==='directory'")
    a.click('#studioNav [data-section=home]')
    expect(a.locator('#studioContent [data-style=tablet]')).to_have_count(0)
    expect(a.locator('#studioContent [data-style=directory]')).to_have_attribute('aria-pressed', 'true')
    a.click('#studioNav [data-section=plugins]')
    a.locator('#segments button').filter(has_text='已移除').click()
    expect(a.locator('.pluginGrid article:visible')).to_have_count(2)
    a.click('[data-section=data]')
    a.set_input_files('#backup',dict(name='old.json', mimeType='application/json',buffer=old.encode()))
    # A raw backup from an older Full build can request bookmark access.
    # The native permission sheet has no operator in headless Chromium.
    # Take the optional skip path unless this disposable profile has access.
    bookmarks = a.locator('[data-restore=bookmarks]')
    expect(bookmarks).to_be_checked()
    granted = a.evaluate("() => chrome.permissions.contains({permissions:['bookmarks']})")
    if not granted:
        bookmarks.uncheck()
        expect(a.locator('[data-restore=icons]')).to_be_disabled()
    a.click('#apply')
    expect(a.locator('#modal')).to_be_hidden()
    expect(a.locator('#msg button')).to_have_text('撤销')
    assert a.evaluate('state.bookmarks') == granted
    assert a.evaluate("!state.full&&!state.omni&&!installed('full')&&!installed('omni')")
    assert not errors, errors
    # Exercise every lifecycle transition with two live pages.
    for key in PLUGINS:
        for present, enabled in [(True,True),(True,False),(False,False),(True,False),(True,True)]:
            a.evaluate("""async ([id,present,enabled])=>{
                if(id==='full'&&enabled)await ensureCatalog()
                Core.setInstalled(state,id,present)
                if(present)Core.setEnabled(state,id,enabled)
                if(!draw())throw Error('write failed')
            }""",[key,present,enabled])
            a.wait_for_function("([id,present])=>typeof ready==='boolean'&&ready&&!PluginLifecycle.pending&&feature(id)===present",arg=[key,present])
            b.wait_for_function("""([id,present,on])=>typeof ready==='boolean'&&ready&&feature(id)===present&&installed(id)===present&&
                Core.active(state,id)===on&&saved===localStorage.getItem(storeKey)""",arg=[key,present,enabled],timeout=6000)
            assert b.evaluate("state.pages") == a.evaluate("state.pages")
    assert not errors,errors
    print('cross-tab uninstall, stale dialogs, available layouts and backup guards OK')
    a.close()
    b.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge', 'chrome', 'firefox', 'extension']:
            with isolated(pw, target, ROOT / 'dist') as (ctx, url):
                check(ctx.pages[0] if ctx.pages else ctx.new_page(), url, target)
            if target == 'extension':
                with isolated(pw, target, ROOT / 'dist') as (ctx, url):
                    cross_tab(ctx, url)
