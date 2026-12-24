"""Offline regression for the shared minimal and desktop layout.

python -X utf8 tests/minimal.py [edge chrome firefox extension]
"""

import argparse
import re
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from integration import ROOT, VIEW, isolated, leave_studio, plugin_list, plugin_nav, studio, toggle


def layout(p):
    """Measure the actual home page, never the smaller editor preview."""
    expect(p.locator('#clock time')).to_be_visible()
    expect(p.locator('#date')).to_be_visible()
    expect(p.locator('main form')).to_be_visible()
    return p.evaluate("""async () => {
        await document.fonts.ready
        await new Promise(requestAnimationFrame)
        const main = document.querySelector('main')
        const result = {}
        for (const [part, selector] of Object.entries({
            clock:'#clock', time:'#clock time', date:'#date', search:'form', input:'#q'
        })) {
            const el = main.querySelector(selector)
            const box = el.getBoundingClientRect()
            const style = getComputedStyle(el)
            result[part] = {
                x:box.x + box.width/2, y:box.y + box.height/2,
                width:box.width, height:box.height,
                size:parseFloat(style.fontSize), font:style.fontFamily
            }
        }
        return result
    }""")


def inside_viewport(p, current):
    view = p.viewport_size
    for name, box in current.items():
        for axis, size in [('x', 'width'), ('y', 'height')]:
            assert box[size] > 0, (name, box)
            edge = box[axis] - box[size] / 2
            assert -1 <= edge and edge + box[size] <= view[size] + 1, (name, box, view)


def same_layout(actual, expected):
    # Text widths may change when the minute rolls over during a test.
    for part in ('clock', 'time', 'date', 'search'):
        keys = ('x', 'y', 'height', 'width') if part == 'search' else ('x', 'y', 'height')
        for key in keys:
            assert abs(actual[part][key] - expected[part][key]) <= 2, (part, key, actual, expected)
    for part in ('time', 'date', 'input'):
        for key in ('font', 'size'):
            assert actual[part][key] == expected[part][key], (part, key, actual, expected)


def editor(p):
    studio(p)
    plugin_nav(p, 'clock', True)
    plugin_nav(p, 'full', False)
    p.click('#studioNav [data-section=minimal]')
    expect(p.locator('#miniPreview')).to_be_visible()


def part(p, name):
    return p.locator(f'#miniPreview [data-part={name}]')


def move_part(p, name, dx, dy):
    tile = part(p, name)
    tile.click()
    tile.scroll_into_view_if_needed()
    preview = p.locator('#miniPreview').bounding_box()
    before = tile.bounding_box()
    x = before['x'] + before['width'] / 2
    y = before['y'] + before['height'] / 2
    p.mouse.move(x, y)
    p.mouse.down()
    p.mouse.move(x + dx * preview['width'], y + dy * preview['height'], steps=12)
    p.mouse.up()
    after = tile.bounding_box()
    for axis, size, distance in [('x', 'width', dx), ('y', 'height', dy)]:
        shift = after[axis] - before[axis] + (after[size] - before[size]) / 2
        assert shift / (preview[size] * distance) > .4, (name, before, after)


def adjust(p, key):
    """Choose a non-default step without depending on particular slider limits."""
    slider = p.locator('#mini-' + key)
    expect(slider).to_be_visible()
    expect(slider).to_have_attribute('type', 'range')
    start = float(slider.input_value())
    low = float(slider.get_attribute('min') or 0)
    high = float(slider.get_attribute('max') or 100)
    step = float(slider.get_attribute('step') or 1)
    direction = 1 if high - start > start - low else -1
    value = start + direction * max(1, round((high - low) / (5 * step))) * step
    slider.fill(f'{value:g}')
    expect(slider).to_have_value(f'{value:g}')
    return direction


def customize(p):
    editor(p)
    move_part(p, 'clock', -.14, -.08)
    p.select_option('#mini-timeFont', 'serif')
    p.select_option('#mini-dateFont', 'mono')
    directions = {'time': adjust(p, 'timeSize'), 'date': adjust(p, 'dateSize')}
    # Leave enough space below the search box for the desktop icons.
    move_part(p, 'search', .11, .05)
    directions.update(width=adjust(p, 'searchWidth'), height=adjust(p, 'searchHeight'))
    leave_studio(p)
    return directions


def verify_changes(original, changed, directions):
    for axis in ('x', 'y'):
        assert changed['clock'][axis] < original['clock'][axis] - 20, changed
        assert changed['search'][axis] > original['search'][axis] + 20, changed
    for part in ('time', 'date'):
        assert changed[part]['font'] != original[part]['font'], (part, changed)
        assert (changed[part]['size'] - original[part]['size']) * directions[part] > 0, changed
    for size in ('width', 'height'):
        assert (changed['search'][size] - original['search'][size]) * directions[size] > 0, changed


def switch_view(p, full):
    current, other = ('#mini', '#full') if full else ('#full', '#mini')
    expect(p.locator(current)).to_be_hidden()
    expect(p.locator(other)).to_be_visible()
    p.click(other)
    expect(p.locator(other)).to_be_hidden()
    expect(p.locator(current)).to_be_visible()
    if full:
        expect(p.locator('#pages')).to_be_visible()
    else:
        expect(p.locator('#pages')).to_be_hidden()
    return layout(p)


def run(ctx, url, target):
    errors, requests = [], []

    def deny(route):
        requests.append(route.request.url.split('?')[0])
        route.abort()

    ctx.route(re.compile(r'^https?://'), deny)
    p = ctx.pages[0] if ctx.pages else ctx.new_page()
    p.set_default_timeout(5000)
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.goto(url)
    p.evaluate("""() => {
        window.layoutTransitions = []
        document.addEventListener('transitionrun', event => {
            if (event.target.matches('main,#clock,#clock time,#date,main form,#q') &&
                /^(transform|translate|scale|top|left|right|bottom|inset|padding|margin|width|height|font-size)/.test(event.propertyName)) {
                window.layoutTransitions.push([event.target.tagName, event.propertyName])
            }
        })
    }""")
    expect(p.locator('#pages')).to_be_hidden()
    original = layout(p)
    inside_viewport(p, original)
    for key in ('clock', 'search'):
        assert abs(original[key]['x'] - VIEW['width'] / 2) < 3, original
    clock_y, search_y = original['clock']['y'], original['search']['y']
    assert 0 < clock_y < search_y and (clock_y + search_y) / 2 < VIEW['height'] / 2, original
    same_layout(switch_view(p, True), original)
    same_layout(switch_view(p, False), original)
    transitions = p.evaluate('window.layoutTransitions')
    assert not transitions, transitions

    directions = customize(p)
    changed = layout(p)
    inside_viewport(p, changed)
    verify_changes(original, changed, directions)
    same_layout(switch_view(p, True), changed)
    same_layout(switch_view(p, False), changed)
    p.reload()
    same_layout(layout(p), changed)
    same_layout(switch_view(p, True), changed)
    same_layout(switch_view(p, False), changed)
    print(target, 'shared positions, typography, search dimensions and persistence')

    p.set_viewport_size({'width': 390, 'height': 720})
    inside_viewport(p, layout(p))
    p.set_viewport_size(VIEW)
    same_layout(layout(p), changed)
    editor(p)
    part(p, 'clock').click()
    expect(p.locator('#mini-timeFont')).to_have_value('serif')
    expect(p.locator('#mini-dateFont')).to_have_value('mono')
    p.once('dialog', lambda d: d.accept())
    p.click('#miniReset')
    leave_studio(p)
    same_layout(layout(p), original)
    p.reload()
    same_layout(layout(p), original)
    editor(p)
    p.select_option('#mini-timeFont', 'custom')
    p.fill('[data-value=timeFamily]', 'Arial')
    p.click('#mini-search')
    p.fill('#mini-searchY', '96')
    plugin_list(p)
    plugin_nav(p, 'omni', False)
    toggle(p, 'omni', True)
    leave_studio(p)
    p.reload()
    assert 'Arial' in layout(p)['time']['font']
    p.fill('#q', 'custom layout')
    expect(p.locator('#suggest')).to_be_visible()
    box = p.locator('#suggest').bounding_box()
    assert box['y'] >= 0 and box['y'] + box['height'] <= p.locator('form').bounding_box()['y']
    assert not errors, errors
    assert not requests, requests
    print(target, 'narrow viewport and persisted reset')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    parser.add_argument('targets', nargs='*', default=['edge', 'extension'])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            with isolated(pw, target, args.dist.resolve()) as (ctx, url):
                run(ctx, url, target)
