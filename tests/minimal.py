"""Offline regression for the independent minimal and desktop positions.

python -X utf8 tests/minimal.py [edge chrome firefox extension]
"""

import argparse
import re
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from widget_resize import move, resize, start_edit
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
    plugin_nav(p, 'full', True)
    assert not p.evaluate('state.full')
    expect(p.locator('#miniPreview, [data-section=minimal]')).to_have_count(0)
    if not p.locator('#pluginNav').is_visible():
        p.click('#studioNav [data-section=plugins]')
    p.click('#pluginNav [data-section=clock]')


def customize(p):
    editor(p)
    p.select_option('#timeFont', 'serif')
    p.select_option('#dateFont', 'mono')
    p.click('#studioNav [data-section=search]')
    p.click('#editSearch')
    expect(p.locator('#doneEditing')).to_be_visible()
    move(p,'#clock',518,140)
    move(p,'main form',878,361)
    resize(p,'#clock','se',34,14)
    resize(p,'main form','se',60,5)
    p.click('#doneEditing')
    return dict(time=1,date=1,width=1,height=1)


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
    expect(p.locator('#mini, #full')).to_have_count(0)
    p.keyboard.press('Alt+m')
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
    default_desktop = switch_view(p, True)
    inside_viewport(p, default_desktop)
    for part in ('clock', 'search'):
        assert default_desktop[part]['y'] < original[part]['y']
    assert p.evaluate("!document.querySelector('#clock').getAnimations().length")
    same_layout(switch_view(p, False), original)
    transitions = p.evaluate('window.layoutTransitions')
    assert not transitions, transitions

    directions = customize(p)
    changed = layout(p)
    inside_viewport(p, changed)
    verify_changes(original, changed, directions)
    studio(p)
    expect(p.locator('[data-style=minimal]')).to_have_attribute('aria-pressed', 'true')
    p.click('[data-style=tablet]')
    leave_studio(p)
    # Windows edits widgets in place. A cancelled drag must not change either
    # desktop's positions. Switch styles explicitly before testing phone cards.
    expect(p.locator('body.windowsDesktop')).to_have_count(1)
    start_edit(p)
    expect(p.locator('.editingCurrent')).to_have_count(0)
    move(p,'#clock',.63*VIEW['width'],.25*VIEW['height'],cancel=True)
    if p.locator('#doneEditing').is_visible():
        p.click('#doneEditing')
    same_layout(layout(p),default_desktop)
    p.evaluate("settings('full')")
    p.locator('[name=snapGrid]').select_option(label='手机桌面')
    leave_studio(p)
    start_edit(p)
    # The phone editor scales the entire desktop. Aim at the same relative
    # coordinates in the live card, then verify unscaled positions below.
    card = p.locator('.editingCurrent').bounding_box()
    for part, x, y in [('#clock', .64, .18), ('main form', .44, .36)]:
        move(p, part, card['x'] + card['width']*x, card['y'] + card['height']*y)
    p.click('#doneEditing')
    studio(p)
    p.click('[data-style=minimal]')
    leave_studio(p)
    same_layout(layout(p), changed)
    desktop = switch_view(p, True)
    for part in ('time', 'date', 'input'):
        assert desktop[part]['size'] == default_desktop[part]['size']
        assert desktop[part]['font'] == default_desktop[part]['font']
    for part, x, y in [('clock', .64, .18), ('search', .44, .36)]:
        assert abs(desktop[part]['x'] - x * VIEW['width']) < 2
        assert abs(desktop[part]['y'] - y * VIEW['height']) < 2
    assert desktop['search']['width'] == default_desktop['search']['width']
    p.reload()
    same_layout(layout(p), desktop)
    same_layout(switch_view(p, False), changed)
    p.reload()
    same_layout(layout(p), changed)
    print(target, 'independent widget positions, sizes, fonts and persistence')

    # Several switches in the same frame should leave no stale animation or grid.
    p.emulate_media(reduced_motion='no-preference')
    motion = p.evaluate("""async () => {
        const clock = document.getElementById('clock')
        const field = document.querySelector('main form')
        // Cold expansion now loads the catalog on demand (covered by startup.py).
        // Exercise three synchronous interruptions once the desktop is available.
        await ensureCatalog()
        const flip = () => clock.click()
        flip()
        const duration = el => el.getAnimations().map(a => a.effect.getTiming().duration)
        const active = [duration(clock),duration(field)]
        flip()
        flip()
        await Promise.allSettled(document.getAnimations().map(a=>a.finished))
        return active
    }""")
    assert all(any(0 < n <= 220 for n in times) for times in motion), motion
    same_layout(layout(p), desktop)
    p.emulate_media(reduced_motion='reduce')
    same_layout(switch_view(p, False), changed)
    studio(p)
    p.click('[data-toggle=motion]')
    expect(p.locator('[data-toggle=motion]')).not_to_be_checked()
    leave_studio(p)
    p.emulate_media(reduced_motion='no-preference')
    same_layout(switch_view(p, True), desktop)
    same_layout(switch_view(p, False), changed)
    assert p.evaluate("!document.querySelector('#clock').getAnimations().length")
    print(target, 'interruption, reduced motion and manual opt-out')

    p.set_viewport_size({'width': 390, 'height': 720})
    inside_viewport(p, layout(p))
    p.set_viewport_size(VIEW)
    same_layout(layout(p), changed)
    editor(p)
    expect(p.locator('#timeFont')).to_have_value('serif')
    expect(p.locator('#dateFont')).to_have_value('mono')
    p.select_option('#timeFont','system')
    p.select_option('#dateFont','system')
    leave_studio(p)
    start_edit(p)
    for part in ('#clock','main form'):
        p.locator(part+' > .sizeEdge.se').dblclick()
    move(p,'#clock',720,198)
    move(p,'main form',720,288)
    p.click('#doneEditing')
    p.reload()
    same_layout(layout(p), original)
    editor(p)
    p.select_option('#timeFont', 'custom')
    p.fill('#timeFamily', 'Arial')
    p.locator('#timeFamily').blur()
    leave_studio(p)
    start_edit(p)
    move(p,'main form',720,864)
    p.click('#doneEditing')
    plugin_list(p)
    plugin_nav(p, 'omni', p.evaluate('TablayBundle.fullEdition'))
    toggle(p, 'omni', True)
    leave_studio(p)
    p.reload()
    assert 'Arial' in layout(p)['time']['font']
    p.fill('#q', 'custom layout')
    expect(p.locator('#suggest')).to_be_visible()
    box = p.locator('#suggest').bounding_box()
    assert box['y'] >= 0 and box['y'] + box['height'] <= p.locator('form').bounding_box()['y']
    p.keyboard.press('ArrowDown')
    expect(p.locator('#suggest > div').first.locator('.result').first).to_be_focused()
    p.keyboard.press('ArrowRight')
    expect(p.locator('#suggest [data-tab=engines]')).to_have_attribute('aria-pressed', 'true')
    expect(p.locator('#suggest .result').first).to_be_focused()
    p.keyboard.press('Escape')
    expect(p.locator('#q')).to_be_focused()
    expect(p.locator('#suggest')).to_be_hidden()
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
