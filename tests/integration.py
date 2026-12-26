"""Offline regression for the Tablay plugin centre, OmniSearch and BGM.

Run after building with python -X utf8 tests/integration.py [edge chrome firefox extension].
The extension target loads Chromium with a disposable profile. No real songs,
bookmarks, search requests, user profiles or production data are required.
"""

import argparse
import json
import re
from contextlib import contextmanager
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
TERM = '中文 C++ # &'
STORE = 'tablay.config.v1'
VIEW = {'width': 1440, 'height': 900}


@contextmanager
def isolated(pw, target, dist):
    opts = dict(offline=True, viewport=VIEW, reduced_motion='reduce')
    if target == 'extension':
        ext = dist / 'chrome'
        ctx = pw.chromium.launch_persistent_context(
            '', headless=True, channel='chromium', **opts,
            args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}'])
        try:
            yield ctx, 'chrome://newtab/'
        finally:
            ctx.close()
        return
    if target == 'firefox':
        exe = next((dist / 'test-browsers').glob('firefox-*/firefox/firefox.exe'), None)
        browser = pw.firefox.launch(headless=True, executable_path=exe)
    else:
        browser = pw.chromium.launch(
            channel='msedge' if target in ('edge', 'via') else target, headless=True)
    # Via is a standalone page. Use Edge for pointer tests on its HTML build.
    page = dist / target / ('Tablay.html' if target == 'via' else 'index.html')
    try:
        yield browser.new_context(**opts), page.as_uri()
    finally:
        browser.close()


def desktop_menu(p):
    expect(p.locator('#settings')).to_be_hidden()
    p.mouse.click(8, 80, button='right')
    expect(p.locator('#settings')).to_be_visible()


def studio(p):
    desktop_menu(p)
    p.click('#settings')
    panel = p.locator('#studio')
    expect(panel).to_be_visible()
    assert panel.evaluate('d => d.matches(":modal")'), 'Studio must be modal'
    size = panel.bounding_box()
    assert size['width'] >= 900 and size['height'] >= 550, size
    assert size['width'] <= VIEW['width'] and size['height'] <= VIEW['height'], size
    expect(panel.locator('[data-toggle=glass], [data-key=glass]')).to_have_count(0)
    return panel


def plugin_list(p):
    if not p.locator('#studio').is_visible():
        studio(p)
    p.click('#studioNav [data-section="plugins"]')
    expect(p.locator('#studioContent [data-toggle="omni"]')).to_have_count(1)


def plugin_nav(p, key, enabled):
    expect(p.locator(f'#studioNav:not(.results) [data-section="{key}"]')).to_have_count(int(enabled))
    if not p.locator('#pluginNav').is_visible():
        assert p.evaluate("key=>enabled(key)",key) == enabled
        return
    link = p.locator(f'#pluginNav [data-section="{key}"]')
    if enabled:
        expect(link).to_be_visible()
    else:
        expect(link).to_have_count(0)


def toggle(p, key, enabled, container='#studioContent'):
    switch = p.locator(f'{container} [data-toggle="{key}"]')
    plugin_nav(p, key, switch.is_checked())
    if switch.is_checked() != enabled:
        switch.click()
    if enabled:
        expect(switch).to_be_checked()
    else:
        expect(switch).not_to_be_checked()
    plugin_nav(p, key, enabled)


def leave_studio(p):
    if p.locator('#studio').is_visible():
        p.click('#studioClose')
    expect(p.locator('#studio')).to_be_hidden()


def pure_search(p):
    # Seed exactly the pre-plugin schema to catch migrations that require new flags.
    legacy = dict(schemaVersion=1, mode='sky', clock=False, date=False, full=False,
                  layout='tablet', omni=False, bookmarks=False, engine='browser',
                  page=0, pages=[dict(uid='test', name='主屏幕', items=[])], custom=[])
    p.evaluate('([name,data]) => localStorage.setItem(name, data)', [STORE, json.dumps(legacy)])
    p.reload()
    expect(p.locator('#brand')).to_be_hidden()
    expect(p.locator('#q')).to_be_visible()
    for ident in ('#pages', '#clock', '#quickOpen', '#nowPlaying'):
        expect(p.locator(ident)).to_be_hidden()
    expect(p.locator('#mini, #full')).to_have_count(0)
    desktop_menu(p)
    p.locator('#settings').press('Enter')
    expect(p.locator('#studio')).to_be_visible()
    # Desktop availability and the currently selected layout are independent.
    assert not p.evaluate('state.full')
    for key in ('full', 'directory'):
        plugin_nav(p, key, True)
    for key in ('clock', 'music', 'omni', 'bookmarks'):
        plugin_nav(p, key, False)
    expect(p.locator('#studioNav [data-section=plugins]')).to_be_visible()
    p.keyboard.press('Escape')
    expect(p.locator('#studio')).to_be_hidden()
    p.keyboard.press('Alt+m')
    expect(p.locator('#pages')).to_be_visible()
    expect(p.locator('#mini, #full')).to_have_count(0)


def tile(p, name):
    return p.locator('#pages .sheet:first-child .launch').filter(has_text=name).first


def free_positioning(p):
    studio(p)
    plugin_nav(p, 'full', True)
    if not p.locator('#pluginNav').is_visible():
        p.click('#studioNav [data-section=plugins]')
    p.click('#pluginNav [data-section=full]')
    grid = p.get_by_role('combobox',name='排列方式')
    expect(grid).to_be_visible()
    if grid.input_value()=='1':
        grid.select_option(label='自由摆放')
    expect(grid).to_have_value('0')
    leave_studio(p)


def desktop_actions(p):
    p.evaluate("()=>{state.menuItems.push('newPage','multi');draw()}")
    actions = ('add', 'newPage', 'multi')
    for action in actions:
        expect(p.locator('#' + action)).to_be_hidden()
    desktop_menu(p)
    for action in actions:
        expect(p.locator('#' + action)).to_be_visible()
    expect(p.locator('#manage,#adjustLayout,#quickSite')).to_have_count(0)
    expect(p.locator('#add')).to_have_text('添加')
    p.click('#editMode')
    p.click('#doneEditing')
    expect(p.locator('#doneEditing')).to_be_hidden()


def drag_test(p):
    free_positioning(p)
    git = tile(p, 'GitHub')
    sibling = tile(p, 'B站')
    original = git.bounding_box()
    stationary = sibling.bounding_box()
    # Find a genuinely free rectangle in this viewport, away from both widgets.
    end_x, end_y = git.evaluate("""link => {
        const plane = link.closest('.plane')
        const bounds = plane.getBoundingClientRect()
        const tile = link.closest('.app').getBoundingClientRect()
        const handle = link.getBoundingClientRect()
        const obstacles = [...plane.querySelectorAll('.app'),
            document.querySelector('#clock'), document.querySelector('main form')]
            .filter(node=>node.offsetWidth).map(node=>node.getBoundingClientRect())
        for (let y = Math.min(innerHeight, bounds.bottom) - tile.height - 61;
             y > bounds.top + 52; y -= 33) {
            for (let x = bounds.left + 53; x + tile.width + 55 < bounds.right; x += 37) {
                if (obstacles.every(r => x + tile.width + 12 <= r.left || x >= r.right + 12 ||
                    y + tile.height + 12 <= r.top || y >= r.bottom + 12)) {
                    return [x + handle.left - tile.left + 26, y + handle.top - tile.top + 29]
                }
            }
        }
        throw Error('No open area for a free drag')
    }""")
    p.mouse.move(original['x'] + 26, original['y'] + 29)
    p.mouse.down()
    p.mouse.move(end_x, end_y, steps=12)
    p.mouse.up()
    for reload in (False, True):
        if reload:
            p.reload()
            expect(git).to_be_visible()
        pos = git.bounding_box()
        assert abs(pos['x'] + 26 - end_x) < 3 and abs(pos['y'] + 29 - end_y) < 3, pos
        assert sibling.bounding_box() == stationary, 'A neighbour moved during free positioning'
    return pos


def music_test(p):
    assert p.evaluate("typeof window.TablayMusic") == "undefined"
    plugin_list(p)
    expect(p.locator('#studioContent [data-toggle=music]')).not_to_be_checked()
    plugin_nav(p, 'music', False)
    p.click('#studioContent [data-plugin=music]')
    expect(p.locator('#studioPower [data-toggle=music]')).not_to_be_checked()
    toggle(p, 'music', True, '#studioPower')
    expect(p.locator('#studioContent input[type=file]').first).to_be_attached()
    mode = p.locator('.bgm-modes button[data-mode=loop]')
    mode.click()
    expect(mode).to_have_attribute('aria-pressed', 'true')
    assert mode.evaluate("b=>parseFloat(getComputedStyle(b).paddingLeft)>0")
    small = p.get_by_role('button',name='仅唱片图标')
    small.click()
    expect(small).to_have_attribute('aria-pressed', 'true')
    expect(p.locator('#nowPlaying')).to_have_class(re.compile('bgm-compact'))
    leave_studio(p)
    # Enabling music makes the widget available. Only a placed player is visible.
    player = p.locator('main .miniPlayer')
    expect(player).to_have_count(0)
    desktop_menu(p)
    p.click('#editMode')
    p.click('#phoneWidgets')
    p.click('#widgetPicker [data-widget=music]')
    p.click('#doneEditing')
    expect(player).to_be_visible()
    assert p.evaluate('window.playAttempts') == 0, 'BGM tried to play without a user command'
    p.reload()
    expect(player).to_be_visible()
    assert p.evaluate('window.playAttempts') == 0
    plugin_list(p)
    expect(p.locator('#studioContent [data-toggle=music]')).to_be_checked()
    toggle(p, 'music', False)
    leave_studio(p)
    expect(p.locator('#nowPlaying')).to_be_hidden()
    expect(player).to_be_hidden()


def workspace(p, section=None):
    """Every manager entry point must use the same host inside the main dialog."""
    expect(p.locator('#studio[open]')).to_be_visible()
    manager = p.locator('#studio #tablay-omnisearch #workspace[open]')
    expect(manager).to_be_visible()
    expect(p.locator('#tablay-omnisearch')).to_have_count(1)
    expect(p.locator('dialog[open]')).to_have_count(1)
    expect(manager.get_by_role('button', name='关闭设置', exact=True)).to_have_count(0)
    expect(p.locator('#studioClose')).to_be_visible()
    page = f'section[data-page={section}]' if section else 'section[data-page]'
    expect(manager.locator(page)).to_be_visible()
    return manager


def manager_test(p):
    plugin_list(p)
    toggle(p, 'omni', True)
    p.click('#studioContent [data-plugin=omni]')
    manager = workspace(p)
    manager.locator('nav [data-page=favorites]').click()
    logos = manager.locator('.fav-list .row .logo')
    ids = logos.evaluate_all('nodes=>nodes.map(n=>n.dataset.id)')
    assert len(ids) >= 2
    manager.locator('.fav-list .row').first.get_by_role('button', name='下移', exact=True).click()
    ids[0], ids[1] = ids[1], ids[0]
    expect(logos.first).to_have_attribute('data-id', ids[0])
    for section in ('groups', 'library', 'preferences', 'keys', 'data', 'presets'):
        manager.locator(f'nav [data-page={section}]').click()
        expect(manager.locator(f'section[data-page={section}]')).to_be_visible()
        sidebar = p.locator('#studio #omniSidebar')
        if section == 'keys':
            reset = manager.get_by_role('button', name='恢复默认', exact=True)
            reset.click()
            confirm = manager.locator('.confirm')
            expect(confirm).to_be_visible()
            assert confirm.bounding_box()['width'] < 300
            confirm.get_by_role('button', name='取消').click()
            expect(confirm).to_be_hidden()
        if section == 'preferences':
            expect(sidebar).to_be_visible()
            expect(sidebar).not_to_be_checked()
            assert sidebar.evaluate('el => el.getRootNode() === document')
            for title in ('侧栏显示方式','方案推荐引擎','单个平台打开位置'):
                pair=manager.get_by_role('group',name=title)
                active=pair.locator('button[aria-pressed=true]').inner_text()
                pair.locator('button[aria-pressed=false]').click()
                expect(pair.locator('button[aria-pressed=true]')).not_to_have_text(active)
                pair.get_by_role('button',name=active,exact=True).click()
        else:
            expect(sidebar).to_be_hidden()
    shopping = manager.locator('[data-preset=shopping]')
    shopping.get_by_role('button', name='添加', exact=True).click()
    expect(shopping).to_contain_text('已添加')
    manager.locator('nav [data-page=groups]').click()
    group = manager.locator('.g-row').first
    before = group.bounding_box()
    group.locator('.g-tools .tool').click()
    expect(group.locator('.g-menu')).to_be_visible()
    assert group.bounding_box() == before
    p.keyboard.press('Escape')
    expect(group.locator('.g-menu')).to_be_hidden()
    manager.locator('nav [data-page=presets]').click()
    # Disabled plugins remain configurable via the catalogue, without enabling them.
    plugin_nav(p, 'music', False)
    plugin_list(p)
    p.click('#studioContent [data-plugin=music]')
    expect(p.locator('#studioPower [data-toggle=music]')).not_to_be_checked()
    plugin_nav(p, 'music', False)
    expect(manager).to_be_hidden()
    if not p.locator('#pluginNav').is_visible():
        p.click('#studioNav [data-section=plugins]')
    p.click('#pluginNav [data-section=omni]')
    manager = workspace(p, 'presets')
    manager.locator('nav [data-page=favorites]').click()
    expect(logos.first).to_have_attribute('data-id', ids[0])
    manager.locator('nav [data-page=presets]').click()
    expect(shopping).to_contain_text('已添加')

    # Tablay backup settings should jump straight to the embedded export page.
    p.click('#studio [data-section=data]')
    expect(manager).to_be_hidden()
    p.click('#studio #omniBackup')
    workspace(p, 'data')
    leave_studio(p)
    expect(manager).to_be_hidden()
    expect(p.locator('#quickOpen, #hint')).to_have_count(0)
    return ids


def suggestions_test(p):
    p.keyboard.press('Alt+m')
    expect(p.locator('#pages')).to_be_hidden()
    p.fill('#q', TERM)
    suggestions = p.locator('#suggest')
    expect(suggestions).to_be_visible()
    expect(suggestions.locator('.wordList .result').first).to_contain_text(TERM)
    suggestions.get_by_role('button', name='常用引擎').click()
    expect(suggestions.locator('.groupHit, .wordLine')).to_have_count(0)
    data = p.evaluate('() => window.TablayOmni.get()')
    expect(suggestions.locator('.choices .result').nth(1)).to_have_text(data['engines'][0]['name'])
    suggestions.locator('[data-tab=groups]').click()
    suggestions.get_by_role('button', name=re.compile('购物比价')).click()
    expect(p.locator('#choices .choice')).to_have_count(3)
    expect(p.locator('#modal .query')).to_contain_text(TERM)
    p.click('#close')
    p.click('#q')
    suggestions.locator('[data-tab=groups]').click()
    suggestions.get_by_role('button', name='管理搜索组', exact=True).click()
    manager = workspace(p, 'groups')
    manager.get_by_role('button', name='新建搜索组', exact=True).click()
    draft = manager.locator('input.g-name')
    draft.fill('未提交的修改')
    p.once('dialog', lambda d: d.dismiss())
    p.click('#studioNav [data-section=plugins]')
    expect(draft).to_have_value('未提交的修改')
    p.once('dialog', lambda d: d.dismiss())
    p.keyboard.press('Escape')
    expect(draft).to_have_value('未提交的修改')
    p.once('dialog', lambda d: d.accept())
    leave_studio(p)
    expect(p.locator('#q')).to_have_value(TERM)
    p.keyboard.press('Alt+m')
    expect(tile(p, 'GitHub')).to_be_visible()


def quick_manager_test(p):
    p.fill('#q', TERM)
    # The standalone quick panel is still part of the OmniSearch bridge.
    p.evaluate('() => window.TablayOmni.quick(document.querySelector("#q").value)')
    quick = p.locator('#tablay-omnisearch #quick')
    expect(quick).to_be_visible()
    pair=quick.get_by_role('group',name='单个平台打开位置')
    pair.get_by_role('button',name='新标签页',exact=True).click()
    expect(pair.locator('button[aria-pressed=true]')).to_have_text('新标签页')
    pair.get_by_role('button',name='当前标签页',exact=True).click()
    quick.get_by_role('button', name='管理中心', exact=True).click()
    manager = workspace(p)
    expect(quick).to_be_hidden()
    leave_studio(p)
    expect(manager).to_be_hidden()
    expect(quick).to_be_hidden()
    expect(p.locator('#q')).to_have_value(TERM)


def quick_test(p, expected_ids):
    data = p.evaluate('() => window.TablayOmni.get()')
    assert [e['id'] for e in data['engines']] == expected_ids
    group = next(g for g in data['groups'] if g['ids'] == ['taobao', 'jd', 'tmall'])
    p.fill('#q', TERM)
    # The standalone quick panel is still part of the OmniSearch bridge.
    p.evaluate('() => window.TablayOmni.quick(document.querySelector("#q").value)')
    quick = p.locator('#tablay-omnisearch #quick')
    expect(quick).to_be_visible()
    expect(quick.locator('#queryBox input')).to_have_value(TERM)
    expect(quick.locator('#options .choice .logo').first).to_have_attribute('data-id', expected_ids[0])
    row = quick.locator(f'.batch:has([data-group-id="{group["id"]}"])')
    expect(row).to_be_visible()
    row.get_by_role('button', name='临时选择平台').click()
    choices = quick.locator('.pick-item input')
    expect(choices).to_have_count(3)
    choices.last.uncheck()
    expect(quick.locator('#options .primary')).to_contain_text('2 个平台')
    quick.locator('#quickHeader [aria-label="关闭"]').click()
    expect(quick).to_be_hidden()
    expect(p.locator('#q')).to_have_value(TERM)


def bookmark_test(p):
    studio(p)
    p.set_viewport_size({'width':390,'height':844})
    if not p.locator('#pluginNav').is_visible():
        p.click('#studioNav [data-section=plugins]')
    p.click('#pluginNav [data-section=omni]')
    manager = workspace(p)
    manager.locator('nav [data-page=presets]').click()
    workspace(p, 'presets')
    plugin_nav(p, 'omni', True)
    plugin_nav(p, 'music', False)
    plugin_nav(p, 'bookmarks', False)
    p.set_viewport_size(VIEW)
    plugin_list(p)
    p.click('#studioContent [data-plugin=bookmarks]')
    plugin_nav(p, 'bookmarks', False)
    with p.expect_file_chooser() as chooser:
        p.click('#htmlCopy')
    chooser.value.set_files(dict(name='test.html', mimeType='text/html',
        buffer=b'<dl><dt><a href="https://example.org/">Example</a></dt></dl>'))
    row = p.locator('#studio #bookmarkPanel .bookmark')
    expect(row).to_contain_text('Example')
    row.locator('[title="添加到桌面"]').click()
    expect(p.locator('dialog[open]')).to_have_count(1)
    expect(tile(p,'Example')).to_have_count(1)
    p.locator('#bookmarkPanel #note button').click()
    expect(tile(p,'Example')).to_have_count(0)
    leave_studio(p)


def folder_test(p):
    p.fill('#q', TERM)
    expect(tile(p, 'GitHub')).to_have_attribute('href', 'https://github.com/')
    p.keyboard.press('Escape')
    tile(p, '编程开发').click()
    expect(p.locator('#inside .launch')).to_have_count(3)
    p.click('#folderClose')
    desktop_menu(p)
    p.click('#multi')
    tile(p, 'GitHub').click()
    p.click('#review')
    expect(p.locator('#choices .choice')).to_have_count(1)
    p.click('#close')
    p.click('#doneEditing')
    studio(p)
    p.fill('#findSetting','站内搜索')
    p.press('#findSetting','Enter')
    expect(p.locator('[name=desktopSearch] option:checked')).to_have_text('照常打开')
    p.select_option('[name=desktopSearch]', label='站内搜索')
    leave_studio(p)
    p.reload()
    p.fill('#q', TERM)
    expect(tile(p, 'GitHub')).to_have_attribute('href', re.compile(r'github\.com/search\?q=.*C%2B%2B'))
    if p.locator('#suggest').is_visible():
        p.keyboard.press('Escape')
    tile(p, '编程开发').click()
    expect(p.locator('#choices .choice')).to_have_count(3)
    p.locator('#choices .choice').last.click()
    expect(p.locator('#run')).to_contain_text('2 个网站')
    p.click('#close')
    if p.locator('#suggest').is_visible():
        p.keyboard.press('Escape')
    tile(p, '编程开发').click()
    expect(p.locator('#run')).to_contain_text('3 个网站')
    p.click('#close')


def run(ctx, url, target):
    errors, attempted = [], []

    def deny(route):
        attempted.append(route.request.url.split('?')[0])
        route.abort()

    ctx.route(re.compile(r'^https?://'), deny)
    ctx.add_init_script("""
       window.playAttempts=0
       HTMLMediaElement.prototype.play=function(){
         window.playAttempts++
         return Promise.resolve()
       }
    """)
    p = ctx.pages[0] if ctx.pages else ctx.new_page()
    p.set_default_timeout(5000)
    p.on('pageerror', lambda error: errors.append(str(error)))
    p.goto(url)
    expect(p.locator('#q')).to_be_visible()
    for action in ('settings', 'bookmarks', 'add', 'newPage', 'multi'):
        expect(p.locator('#' + action)).to_be_hidden()
    expect(p.locator('#nowPlaying')).to_be_hidden()
    expect(p.locator('#quickOpen')).to_be_hidden()
    assert p.evaluate('window.playAttempts') == 0
    print(target, 'offline startup')
    pure_search(p)
    first_pos = drag_test(p)
    print(target, 'legacy config, keyboard and drag')
    music_test(p)
    print(target, 'music lifecycle')
    ids = manager_test(p)
    p.reload()
    expect(p.locator('#quickOpen, #hint')).to_have_count(0)
    desktop_actions(p)
    suggestions_test(p)
    quick_manager_test(p)
    quick_test(p, ids)
    folder_test(p)
    bookmark_test(p)
    print(target, 'inline OmniSearch, plugin switching, deep links, favorites, groups and quick search')
    plugin_list(p)
    toggle(p, 'omni', False)
    leave_studio(p)
    p.reload()
    expect(p.locator('#quickOpen')).to_be_hidden()
    expect(p.locator('#nowPlaying')).to_be_hidden()
    p.fill('#q', TERM)
    expect(tile(p, 'GitHub')).to_have_attribute('href', 'https://github.com/')
    if p.locator('#suggest').is_visible():
        p.keyboard.press('Escape')
    tile(p, '编程开发').click()
    expect(p.locator('#inside .launch')).to_have_count(3)
    p.click('#folderClose')
    plugin_list(p)
    toggle(p, 'omni', True)
    leave_studio(p)
    quick_test(p, ids)
    p.fill('#q', '')
    assert tile(p, 'GitHub').bounding_box() == first_pos, 'Enabling a plugin changed a saved position'
    assert not errors, errors
    assert not attempted, attempted
    assert not p.evaluate('window.playAttempts')
    print(target, 'settings persisted, no external requests or playback')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    parser.add_argument('targets', nargs='*', default=['edge', 'extension'])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            with isolated(pw, target, args.dist.resolve()) as (ctx, url):
                run(ctx, url, target)
