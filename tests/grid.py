"""Offline grid and context-menu regression, using a fresh profile per target.

python -X utf8 tests/grid.py [edge chrome firefox extension]
"""

import argparse
import re
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from integration import ROOT, desktop_menu, isolated, plugin_nav, tile


PLANE = '#pages .sheet:first-child .plane'


def menu_test(p):
    menu = p.locator('#deskMenu')
    desktop_menu(p)
    expect(menu.locator('#gridMode')).to_have_attribute('aria-checked', 'true')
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
        expect(p.locator('#more')).to_have_attribute('aria-expanded', 'false')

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
    plugin_nav(p, 'omni', False)
    plugin_nav(p, 'music', False)
    p.fill('#findSetting','网格')
    p.press('#findSetting','Enter')
    expect(p.locator('#snapGrid')).to_be_checked()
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


def empty_cell(p, before):
    # The initial desktop ends with a partially filled row. Derive its missing
    # cell from the other column and row centres, independent of CSS tile sizes.
    xs = sorted({round(x) for x, _ in before.values()})
    ys = sorted({round(y) for _, y in before.values()})
    pages = p.locator('#pages').bounding_box()
    for y in ys:
        if y + 30 > min(pages['y'] + pages['height'], p.viewport_size['height'] - 38):
            continue
        for x in xs:
            if all(abs(x - a) > 2 or abs(y - b) > 2 for a, b in before.values()):
                return x, y
    raise AssertionError(('No visible empty cell on the initial desktop', before))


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
    # Drop off-centre. The preview and final position must both snap to centre.
    drag_to(p, before, (x + 16, y + 9))
    preview = p.locator(PLANE + ' .gridPreview')
    expect(preview).to_be_visible()
    box = preview.bounding_box()
    assert abs(box['x'] + box['width'] / 2 - x) < 2, box
    assert abs(box['y'] + box['height'] / 2 - y) < 2, box
    p.mouse.up()
    expect(preview).to_have_count(0)
    expect(p.locator('#dragItem')).to_have_count(0)
    moved = {**before, 'GitHub': [x, y]}
    check_positions(p, moved)
    p.reload()
    expect(tile(p, 'GitHub')).to_be_visible()
    check_positions(p, moved)

    drag_to(p, moved, moved['B站'])
    expect(p.locator(PLANE + ' .app.merge .caption')).to_have_text('B站')
    expect(preview).to_have_count(0)
    p.mouse.up()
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
    p.click('#full')
    expect(tile(p, 'GitHub')).to_be_visible()
    menu_test(p)
    print(target, 'default grid, menu boundaries, keyboard and native input context menu')
    grid_test(p)
    assert not errors, errors
    assert not requests, requests
    print(target, 'snap preview, stable neighbours, reload, stack and undo')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    parser.add_argument('targets', nargs='*', default=['edge', 'extension'])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            with isolated(pw, target, args.dist.resolve()) as (ctx, url):
                run(ctx, url, target)
