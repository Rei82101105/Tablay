"""Offline grid and context-menu regression, using a fresh profile per target.

python -X utf8 tests/grid.py [edge chrome firefox extension]
"""

import argparse
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from integration import ROOT, STORE, desktop_menu, isolated, leave_studio, plugin_nav, studio, tile


PLANE = '#pages .sheet:first-child .plane'


def menu_test(p):
    menu = p.locator('#deskMenu')
    desktop_menu(p)
    expect(menu.locator('#gridMode')).to_have_text('切换到 Windows 桌面')
    p.keyboard.press('Escape')
    expect(menu).to_be_hidden()

    width, height = p.viewport_size['width'], p.viewport_size['height']
    for x, y in [(2, 2), (width - 2, height - 2)]:
        p.mouse.click(x, y, button='right')
        expect(menu).to_be_visible()
        box = menu.bounding_box()
        assert box['x'] >= 0 and box['x'] + box['width'] <= width, box
        assert box['y'] >= 0 and box['y'] + box['height'] <= height, box
        p.keyboard.press('ArrowDown')
        expect(menu.locator('button:focus')).to_be_visible()
        p.keyboard.press('Escape')
        expect(menu).to_be_hidden()
        expect(p.locator('#more')).to_have_count(0)

    p.mouse.click(2, 2)
    p.keyboard.press('Shift+F10')
    expect(menu.locator('button:focus')).to_be_visible()
    p.keyboard.press('Escape')
    expect(menu).to_be_hidden()

    # The clock toggles the same desktop, not a separate layout.
    p.click('#clock')
    expect(p.locator('#pages')).to_be_hidden()
    p.click('#clock')
    expect(p.locator('#pages')).to_be_visible()
    # Test the long-press timer with a touch pointer, then a moved gesture.
    for moved in (False, True):
        p.evaluate("""moved => {
            const send = (type,y) => document.querySelector('main').dispatchEvent(
              new PointerEvent(type,{pointerType:'touch',pointerId:7,isPrimary:true,bubbles:true,clientX:32,clientY:y}))
            send('pointerdown',78)
            if(moved)send('pointermove',128)
        }""",moved)
        p.wait_for_timeout(570)
        p.dispatch_event('main','pointerup',dict(pointerType='touch',pointerId=7))
        assert menu.is_visible() != moved
        p.keyboard.press('Escape')
    desktop_menu(p)
    p.click('#settings')
    plugin_nav(p, 'full', True)
    plugin_nav(p, 'omni', p.evaluate('TablayBundle.fullEdition'))
    p.fill('#findSetting','网格')
    p.press('#findSetting','Enter')
    expect(p.locator('[name=snapGrid] option:checked')).to_have_text('手机桌面')
    expect(p.locator('#gridColumns')).to_be_focused()
    p.fill('#findSetting','')
    plugin_nav(p, 'full', True)
    p.click('#studioClose')

    # Observe the real input event after document handlers; a hidden menu alone
    # would not catch an accidental preventDefault() on the browser edit menu.
    p.evaluate("""() => {
        window.addEventListener('contextmenu', e => {
            if (e.target.id === 'q') window.inputMenuAllowed = !e.defaultPrevented
        })
    }""")
    p.click('#q', button='right')
    assert p.evaluate('window.inputMenuAllowed') is True
    expect(menu).to_be_hidden()
    p.keyboard.press('Escape')


def positions(p):
    # Read the painted tiles, without querying the grid's internal slot map.
    return p.locator(PLANE + ' .app').evaluate_all("""tiles => Object.fromEntries(
        tiles.map(tile => {
            const box = tile.getBoundingClientRect()
            return [tile.querySelector('.caption').textContent,
                    [box.x + box.width / 2, box.y + box.height / 2]]
        })
    )""")


def check_positions(p, expected):
    actual = positions(p)
    assert actual.keys() == expected.keys(), (actual, expected)
    for name, target in expected.items():
        assert all(abs(a - b) < 2 for a, b in zip(actual[name], target)), (name, actual[name], target)


def geometry(p):
    """Use the same grid origin as drag previews, including the viewport margins."""
    return p.evaluate("""() => {
        const g = desktopGrid()
        const plane = document.querySelector('#pages .plane').getBoundingClientRect()
        const scale = plane.width/g.width
        const cells = Array.from({length:g.cols*g.rows}, (_,slot) => {
            const pt = point({slot}, g)
            return [plane.x + (pt.x + g.w/2)*scale, plane.y + (pt.y + g.h/2)*scale]
        })
        const rect = selector => {
            const r = document.querySelector(selector).getBoundingClientRect()
            return [r.left,r.top,r.right,r.bottom]
        }
        return {cols:g.cols, rows:g.rows, cells, blocked:[...g.blocked], w:g.w*scale, h:g.h*scale,
                clock:rect('#clock'), search:rect('main form')}
    }""")


def empty_cell(p, before):
    grid = geometry(p)
    width, height = p.viewport_size['width'], p.viewport_size['height']
    for n, (x, y) in enumerate(grid['cells']):
        if n in grid['blocked'] or not (60 < x < width - 70 and 85 < y < height - 60):
            continue
        if all(abs(x - a) > 2 or abs(y - b) > 2 for a, b in before.values()):
            return x, y
    raise AssertionError(('No draggable free cell', grid, before))


def drag_to(p, before, destination):
    glyph = tile(p, 'GitHub').locator('.glyph').bounding_box()
    x, y = glyph['x'] + glyph['width'] / 2, glyph['y'] + glyph['height'] / 2
    a, b = before['GitHub']
    p.mouse.move(x, y)
    p.mouse.down()
    p.mouse.move(x + destination[0] - a, y + destination[1] - b, steps=12)


def grid_test(p):
    before = positions(p)
    x, y = empty_cell(p, before)
    # Reordering must keep already decoded images, including folder thumbnails.
    p.evaluate("""()=>{
        window.loadedIcons=[...document.querySelectorAll('#pages .glyph img')]
            .filter(i=>i.complete&&i.naturalWidth)
    }""")
    assert p.evaluate("loadedIcons.some(i=>i.closest('.stack'))")
    # Drop off-centre. The preview and final position must both snap to centre.
    drag_to(p, before, (x + 16, y + 9))
    preview = p.locator(PLANE + ' .gridPreview')
    expect(preview).to_be_visible()
    assert preview.evaluate("""el => getComputedStyle(el).outlineStyle === 'none'
      && getComputedStyle(el, '::before').borderStyle === 'none'""")
    box = preview.bounding_box()
    assert abs(box['x'] + box['width'] / 2 - x) < 2, box
    assert abs(box['y'] + box['height'] / 2 - y) < 2, box
    p.mouse.up()
    expect(preview).to_have_count(0)
    expect(p.locator('#dragItem')).to_have_count(0)
    expect(p.locator('#msg')).to_be_hidden()
    assert p.evaluate("loadedIcons.every(i=>i.isConnected&&i.complete&&i.naturalWidth)")
    moved = {**before, 'GitHub': [x, y]}
    check_positions(p, moved)
    p.clock.install()
    p.reload()
    expect(tile(p, 'GitHub')).to_be_visible()
    check_positions(p, moved)

    desktop_menu(p)
    p.click('#tidyDesktop')
    expect(p.locator('#msg')).to_be_visible()
    p.locator('#msg').get_by_role('button', name='撤销').click()
    check_positions(p, moved)
    # This is the immediate drop. The phone layout switches to insertion
    # after a 500 ms hold (covered separately in drop_intent.py). Observe
    # both indicators and release at one instant, even on a busy runner.
    p.clock.pause_at(datetime.now(timezone.utc) + timedelta(seconds=1))
    try:
        drag_to(p, moved, moved['B站'])
        expect(p.locator(PLANE + ' .app.merge .caption')).to_have_text('B站')
        expect(preview).to_have_count(0)
        p.mouse.up()
    finally:
        p.clock.resume()
    folder = tile(p, '新文件夹')
    expect(folder.locator('.stack i')).to_have_count(2)
    remaining = {name: point for name, point in moved.items() if name not in ('GitHub', 'B站')}
    check_positions(p, {**remaining, '新文件夹': moved['B站']})
    folder.click()
    expect(p.locator('#inside .caption')).to_have_text(['B站', 'GitHub'])
    p.click('#folderClose')
    p.locator('#msg').get_by_role('button', name='撤销').click()
    expect(folder).to_have_count(0)
    check_positions(p, moved)
    p.reload()
    expect(tile(p, 'GitHub')).to_be_visible()
    check_positions(p, moved)


def desktop_flow(p):
    def action(selector):
        desktop_menu(p)
        p.click(selector)

    def config():
        return p.evaluate('k => JSON.parse(localStorage.getItem(k))', STORE)

    sheets = p.locator('#pages .sheet')
    dots = p.locator('#pager button')
    expect(sheets).to_have_count(2)
    def check_home(dot):
        expect(dots.locator('svg')).to_have_count(0)
        expect(dots.locator('b')).to_have_count(dots.count())
        assert dots.evaluate_all('''buttons => buttons.every(b => {
            const d=b.querySelector('b')
            return d.offsetWidth===7 && d.offsetHeight===7
        })''')
        expect(dots.locator('.homeMark')).to_have_count(1)
        expect(dot.locator('.homeMark')).to_have_count(1)
        desktop_menu(p)
        expect(p.locator('#setHome')).to_have_text('设为主屏')
        expect(p.locator('#setHome')).to_have_attribute('aria-checked', 'true')
        p.click('#setHome')
        expect(dot.locator('.homeMark')).to_have_count(1)

    check_home(dots.first)
    original = config()['placements']
    assert {row['type'] for row in original} == {'clock', 'search'}
    assert all(row['page'] == config()['pages'][0]['uid'] for row in original)
    action('#newPage')
    expect(p.locator('dialog[open]')).to_have_count(0)
    expect(sheets).to_have_count(3)
    expect(sheets.last).to_be_in_viewport(ratio=.99)
    assert 'name' not in config()['pages'][-1]
    action('#setHome')
    check_home(dots.last)
    assert config()['home']['part'] == 0
    assert config()['placements'] == original
    for selector in ('#clock', 'main form'):
        expect(p.locator(selector)).to_have_js_property('inert', True)
    dots.first.click()
    expect(sheets.first).to_be_in_viewport(ratio=.99)
    p.keyboard.press('Home')
    expect(sheets.last).to_be_in_viewport(ratio=.99)
    dots.first.click()
    p.reload()
    expect(sheets.last).to_be_in_viewport(ratio=.99)
    assert config()['placements'] == original
    for selector in ('#clock', 'main form'):
        expect(p.locator(selector)).to_have_js_property('inert', True)
    action('#deletePage')
    assert 'home' not in config()
    expect(sheets).to_have_count(2)
    expect(sheets.first).to_be_in_viewport(ratio=.99)
    check_home(dots.first)
    assert config()['placements'] == original
    for selector in ('#clock', 'main form'):
        expect(p.locator(selector)).to_have_js_property('inert', False)
    dots.last.click()
    expect(sheets.last).to_be_in_viewport(ratio=.99)

    def to_edge():
        glyph = sheets.nth(1).locator('.glyph').first.bounding_box()
        p.mouse.move(glyph['x'] + 25, glyph['y'] + 25)
        p.mouse.down()
        if p.evaluate('state.horizontal'):
            p.mouse.move(p.viewport_size['width'] - 10, 340, steps=10)
        else:
            p.mouse.move(480, p.viewport_size['height'] - 10, steps=10)
        expect(p.locator('#pager .draft')).to_have_count(1)
        expect(sheets.nth(2)).to_be_in_viewport(ratio=.99)
        assert len(config()['pages']) == 2

    to_edge()
    p.keyboard.press('Escape')
    p.mouse.up()
    expect(sheets).to_have_count(2)
    expect(sheets.last).to_be_in_viewport(ratio=.99)
    to_edge()
    p.mouse.move(605, 560, steps=5)
    p.mouse.up()
    expect(p.locator('#pager .draft')).to_have_count(0)
    expect(sheets.last.locator('.launch')).to_have_count(1)
    assert len(config()['pages']) == 3
    expect(p.locator('#msg')).to_be_hidden()
    p.keyboard.press('Control+z')
    expect(sheets).to_have_count(2)
    expect(sheets.last.locator('.launch')).to_have_count(6)
    dots.first.click()
    expect(sheets.first).to_be_in_viewport(ratio=.99)


def set_dimensions(p):
    studio(p)
    if not p.locator('#pluginNav').is_visible():
        p.click('#studioNav [data-section=plugins]')
    p.click('#pluginNav [data-section=full]')
    expect(p.locator('[name=snapGrid] option:checked')).to_have_text('手机桌面')
    width = p.get_by_role('combobox', name='区域宽度')
    expect(width).to_have_count(0)
    first = p.locator(PLANE).bounding_box()
    assert abs(first['x'] * 2 + first['width'] - p.viewport_size['width']) < 2
    expect(p.locator('#iconSpacing')).to_be_hidden()
    p.click('#gridControls summary')
    expect(p.locator('#iconSpacing')).to_be_visible()
    expect(p.locator('#iconSpacing')).to_have_value('balanced')
    p.select_option('#iconSpacing', 'wide')
    p.select_option('#iconSpacing', 'balanced')
    for key, value in [('gridColumns', '8'), ('gridRows', '6')]:
        control = p.locator('select#' + key)
        control.select_option(value)
        expect(control).to_have_value(value)
    leave_studio(p)
    p.reload()
    expect(tile(p, 'GitHub')).to_be_visible()
    saved = p.evaluate("""key => {
        const s = JSON.parse(localStorage.getItem(key))
        return [s.gridColumns, s.gridRows]
    }""", STORE)
    assert saved == [8, 6], saved
    grid = geometry(p)
    assert (grid['cols'], grid['rows']) == (8, 6), grid
    return grid


def check_obstacles(grid):
    # Check actual widget rectangles as well as the grid's reported occupancy.
    blocked = set(grid['blocked'])
    for widget in ('clock', 'search'):
        left, top, right, bottom = grid[widget]
        assert right > left and bottom > top
        for i, (x, y) in enumerate(grid['cells']):
            if left <= x <= right and top <= y <= bottom:
                assert i in blocked, (widget, 'unprotected centre', i, grid)
    for i in blocked:
        x, y = grid['cells'][i]
        assert any(near_widget(x, y, grid, key) for key in ('clock', 'search')), (
            'Blocked cell outside both widgets', i, grid)


def near_widget(x, y, grid, part):
    left, top, right, bottom = grid[part]
    pad_x, pad_y = grid['w'] / 2 + 20, grid['h'] / 2 + 20
    return left - pad_x <= x <= right + pad_x and top - pad_y <= y <= bottom + pad_y


def move_widget(p, before, part, x, y):
    from widget_resize import start_edit, move
    start_edit(p)
    move(p, '#clock' if part=='clock' else 'main form',
         p.viewport_size['width']*x/100, p.viewport_size['height']*y/100)
    p.click('#doneEditing')
    after = geometry(p)
    check_obstacles(after)
    # Moving a widget must release its old cells, not push down the whole grid.
    assert before['cells'] == after['cells'], (part, before, after)
    old, new = set(before['blocked']), set(after['blocked'])
    assert old - new and new - old, (part, old, new)
    for grid, changed in ((before, old - new), (after, new - old)):
        for slot in changed:
            assert near_widget(*grid['cells'][slot], grid, part), (part, slot, grid)
    return after


def overflow_test(p, grid):
    # Start with one logical desktop and enough sites for multiple screens.
    free = {i for i in range(len(grid['cells'])) if i not in grid['blocked']}
    count = len(free) * 2 + 3
    p.evaluate("""([key,count]) => {
        const config = JSON.parse(localStorage.getItem(key))
        config.page = 0
        // Give each continuation its own copies at the same physical positions.
        config.placements = [0,1,2].flatMap(part => config.placements.map(row =>
            ({...row, uid:row.type+'_'+part, page:'fixture', part})))
        config.onlineIcons = false
        const items = Array.from({length:count}, (_, i) => ({
            uid:'fixture_' + i, name:'Site ' + i, slot:i, url:'https://example.org/' + i
        }))
        config.pages = [{uid:'fixture', name:'分页测试', items}]
        localStorage.setItem(key, JSON.stringify(config))
    }""", [STORE, count])
    p.reload()
    sheets = p.locator('#pages .sheet')
    buttons = p.locator('#pager button')
    expect(sheets).to_have_count(3)
    expect(buttons).to_have_count(3)
    viewport = p.locator('#pages').bounding_box()
    seen = []
    for index in range(3):
        buttons.nth(index).click()
        expect(buttons.nth(index)).to_have_attribute('aria-current', 'true')
        sheet = sheets.nth(index)
        expect(sheet).to_be_in_viewport(ratio=.98)
        box = sheet.bounding_box()
        assert abs(box['height'] - viewport['height']) < 2, (box, viewport)
        assert abs(box['y'] - viewport['y']) < 2, (box, viewport)
        for kind in ('clock', 'search'):
            expect(p.locator(f'[data-placement="{kind}_{index}"]')).to_have_js_property('inert', False)
        blocked = sheet.evaluate('s => [...s.firstElementChild.metrics.blocked]')
        assert set(blocked) == set(grid['blocked']), (index, blocked, grid['blocked'])
        tiles = sheet.locator('.app')
        expect(tiles).to_have_count(len(free) if index < 2 else 3)
        seen.extend(tiles.locator('.caption').all_text_contents())
        centres = tiles.evaluate_all("""items => items.map(el => {
            const r = el.getBoundingClientRect()
            return [r.x + r.width/2, r.y + r.height/2]
        })""")
        occupied = set()
        for x, y in centres:
            match = {i for i in free if abs(grid['cells'][i][0] - x) < 2
                     and abs(grid['cells'][i][1] - y) < 2}
            assert len(match) == 1 and not match & occupied, (index, x, y, match)
            occupied.update(match)
        if index < 2:
            assert occupied == free
    assert len(seen) == count and set(seen) == {f'Site {i}' for i in range(count)}, seen
    # Move a shortcut onto a continuation screen of the same desktop.
    p.keyboard.press('PageUp')
    expect(sheets.nth(1)).to_be_in_viewport(ratio=.98)
    link = sheets.nth(1).locator('.launch').first
    name = link.locator('.caption').inner_text()
    link.drag_to(buttons.nth(2))
    expect(sheets.nth(2).locator('.app')).to_have_count(4)
    expect(sheets.nth(2).get_by_text(name, exact=True)).to_be_in_viewport()
    expect(p.locator('#msg')).to_be_hidden()
    p.keyboard.press('Control+z')
    expect(sheets.nth(1)).to_be_in_viewport(ratio=.98)
    expect(sheets.nth(2).locator('.app')).to_have_count(3)

    # A resize must not leave the viewport half way between two pages.
    p.set_viewport_size({'width': 390, 'height': 780})
    expect(sheets.nth(3)).to_be_attached()
    expect(sheets.nth(1)).to_be_in_viewport(ratio=.99)
    # Long grids mount their tiles on demand. Visit every sheet, then restore the active one.
    p.evaluate('()=>{for(let i=0;i<pages.childElementCount;i++)goPage(i,false);goPage(1,false)}')
    expect(p.locator('#pages .app')).to_have_count(count)
    p.set_viewport_size({'width': 1440, 'height': 900})
    expect(sheets).to_have_count(3)
    expect(sheets.nth(1)).to_be_in_viewport(ratio=.99)
    desktop_menu(p)
    p.click('#setHome')
    expect(buttons.nth(1).locator('.homeMark')).to_have_count(1)
    buttons.first.click()
    expect(sheets.first).to_be_in_viewport(ratio=.99)
    # Reopening must restore the exact continuation screen without splitting again.
    p.reload()
    expect(sheets).to_have_count(3)
    expect(p.locator('#pages .sheet .app')).to_have_count(count)
    expect(sheets.nth(1)).to_be_in_viewport(ratio=.99)
    expect(buttons.nth(1).locator('.homeMark')).to_have_count(1)
    # A widget is content in its own right. Removing the last app must
    # not fold the widget-bearing continuations back onto the first one.
    p.evaluate("()=>{current().items=[];draw()}")
    expect(sheets).to_have_count(3)
    expect(sheets.nth(1)).to_be_in_viewport(ratio=.99)
    assert p.evaluate("""()=>state.placements.every(row=>
        widgetScreen(row.uid)===pages.children[row.part])""")
    expect(p.locator('[data-placement="clock_1"]')).to_be_visible()
    expect(p.locator('[data-placement="search_1"]')).to_be_visible()


def run(ctx, url, target):
    errors, requests = [], []

    def deny(route):
        requests.append(route.request.url.split('?')[0])
        route.abort()

    ctx.route(re.compile(r'^https?://'), deny)
    p = ctx.pages[0] if ctx.pages else ctx.new_page()
    p.on('pageerror', lambda error: errors.append(str(error)))
    p.set_default_timeout(5000)
    p.goto(url)
    p.click('#clock')
    expect(tile(p, 'GitHub')).to_be_visible()
    assert p.evaluate('state.snapGrid === false')
    p.evaluate("()=>{state.snapGrid=true;state.menuItems.push('gridMode','tidyDesktop','newPage','setHome','deletePage');draw()}")
    menu_test(p)
    print(target, 'grid mode, menu boundaries, keyboard and native input context menu')
    grid_test(p)
    print(target, 'snap preview, stable neighbours, reload, stack and undo')
    desktop_flow(p)
    print(target, 'unnamed desktop, home, drag to temporary screen, cancel and undo')
    grid = set_dimensions(p)
    check_obstacles(grid)
    # The default bar can reserve the very same cells as the clock. Move it first.
    grid = move_widget(p, grid, 'search', 65, 53)
    grid = move_widget(p, grid, 'clock', 20, 73)
    overflow_test(p, grid)
    assert not errors, errors
    assert not requests, requests
    print(target, 'grid dimensions, widget occupancy and full-screen overflow pages')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    parser.add_argument('targets', nargs='*', default=['edge', 'extension'])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            with isolated(pw, target, args.dist.resolve()) as (ctx, url):
                run(ctx, url, target)
