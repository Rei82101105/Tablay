"""Offline settings and desktop paging regression.

python -B -X utf8 tests/paging.py [edge chrome firefox extension]
"""

import argparse
import re
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from integration import ROOT, VIEW, desktop_menu, isolated, leave_studio


def corner_test(p):
    corner = p.locator('#cornerSettings')
    expect(p.locator('#mini, #more, #full')).to_have_count(0)
    expect(corner).to_have_css('opacity', '1')
    corner.click()
    p.locator('[name=pinSettings]').select_option('0')
    leave_studio(p)
    p.mouse.move(120,80)
    expect(corner).to_have_css('opacity', '0')
    # Start owns the bottom-left corner when installed. Test the adjacent
    # settings target itself and make sure the hit areas do not overlap.
    start = p.locator('#tileStart')
    if start.is_visible():
        bounds = corner.bounding_box()
        assert bounds['y'] + bounds['height'] <= start.bounding_box()['y'] + 1
    corner.hover()
    expect(corner).to_have_css('opacity', '1')
    p.mouse.move(120, 80)
    expect(corner).to_have_css('opacity', '0')
    corner.click()
    expect(p.locator('#studio[open]')).to_be_visible()
    expect(p.locator('#studioNav [data-section=home]')).to_have_attribute('aria-current', 'page')
    pin = p.locator('[name=pinSettings]')
    expect(pin).to_have_value('0')
    pin.select_option(label='始终显示')
    expect(pin).to_have_value('1')
    leave_studio(p)
    p.mouse.move(120, 80)
    expect(corner).to_have_css('opacity', '1')
    p.reload()
    expect(corner).to_have_css('opacity', '1')
    expect(p.locator('#pages')).to_be_hidden()
    p.click('#clock')
    expect(p.locator('#pages')).to_be_visible()
    expect(p.locator('#mini, #more, #full')).to_have_count(0)


def check_page(p, index, position, home=0):
    dots = p.locator('#pager button')
    sheets = p.locator('#pages .sheet')
    expect(sheets).to_have_count(2)
    expect(dots).to_have_count(2)
    expect(dots.nth(index)).to_have_attribute('aria-current', 'true')
    expect(dots.nth(home).locator('.homeMark')).to_have_count(1)
    expect(sheets.nth(index)).to_be_in_viewport(ratio=.99)
    expect(sheets.nth(1 - index)).not_to_be_in_viewport()
    rail = p.locator('#pager')
    expect(rail).to_be_visible()
    box = rail.bounding_box()
    w, h = VIEW['width'], VIEW['height']
    x, y = box['x'] + box['width']/2, box['y'] + box['height']/2
    first, last = sheets.first.bounding_box(), sheets.last.bounding_box()
    if position == 'bottom':
        expect(p.locator('#pager.horizontal')).to_be_visible()
        assert abs(x - w/2) < 2 and h - 50 < y < h, box
        assert abs(last['x'] - first['x'] - w) < 2, (first, last)
    else:
        expect(p.locator('#pager.horizontal')).to_have_count(0)
        assert abs(y - h/2) < 2 and abs(x - (0 if position == 'left' else w)) < 60, box
        assert abs(last['y'] - first['y'] - h) < 2, (first, last)


def shortcut_settings(p):
    p.click('#cornerSettings')
    if not p.locator('#pluginNav').is_visible():
        p.click('#studioNav [data-section=plugins]')
    p.click('#pluginNav [data-section=full]')


def paging_test(p):
    dots = p.locator('#pager button')
    left = p.locator('[name=dotsLeft]')
    direction = p.get_by_role('combobox', name='翻页方向')
    check_page(p, 0, 'bottom')
    shortcut_settings(p)
    expect(direction).to_have_value('1')
    expect(left).to_have_count(0)
    expect(direction.locator('option:checked')).not_to_have_text('上下翻页')
    direction.select_option(label='上下翻页')
    expect(direction).to_have_value('0')
    leave_studio(p)
    check_page(p, 0, 'right')
    shortcut_settings(p)
    expect(left).to_have_value('0')
    expect(direction).to_have_value('0')
    left.select_option(label='左侧')
    leave_studio(p)
    check_page(p, 0, 'left')
    shortcut_settings(p)
    direction.select_option(label='左右翻页')
    expect(left).to_have_count(0)
    leave_studio(p)
    check_page(p, 0, 'bottom')
    dots.last.click()
    check_page(p, 1, 'bottom')
    dots.last.click(button='right')
    p.locator('#dirMenu').get_by_text('设为主屏').click()
    dots.first.click()
    check_page(p, 0, 'bottom', home=1)
    p.keyboard.press('Home')
    check_page(p, 1, 'bottom', home=1)
    dots.first.click()
    p.reload()
    check_page(p, 1, 'bottom', home=1)

    # Use a real blank area on each page, away from icons and fixed widgets.
    def blank():
        x, y = p.evaluate("""() => {
            for (let y = innerHeight - 95; y > 70; y -= 40) {
                const x = 190, el = document.elementFromPoint(x,y)
                if (el.closest('#pages') && !el.closest('.app,button,a')) return [x,y]
            }
            throw Error('No blank desktop area')
        }""")
        p.mouse.move(x, y)
        return x, y

    blank()
    p.mouse.wheel(0, -120)
    check_page(p, 0, 'bottom', home=1)
    x, y = blank()
    p.mouse.down()
    p.mouse.move(x - 130, y, steps=8)
    p.mouse.up()
    check_page(p, 1, 'bottom', home=1)
    p.keyboard.press('PageUp')
    check_page(p, 0, 'bottom', home=1)
    p.keyboard.press('PageDown')
    check_page(p, 1, 'bottom', home=1)
    shortcut_settings(p)
    expect(direction).to_have_value('1')
    direction.select_option(label='上下翻页')
    expect(left).to_have_value('1')
    leave_studio(p)
    check_page(p, 1, 'left', home=1)
    dots.first.click()
    check_page(p, 0, 'left', home=1)
    p.reload()
    check_page(p, 1, 'left', home=1)


def follow_test(p, horizontal):
    # The mouse stays down for each intermediate assertion. An animation
    # triggered only by mouseup cannot pass these checks.
    p.emulate_media(reduced_motion='no-preference')
    p.evaluate("""horizontal=>{
        state.snapGrid=true
        state.horizontal=horizontal
        state.motion=true
        state.page=0
        draw()
    }""",horizontal)
    axis='scrollLeft' if horizontal else 'scrollTop'
    extent=p.evaluate("pages.clientWidth" if horizontal else "pages.clientHeight")
    def offset():
        return p.evaluate("pages."+axis)
    def move(distance):
        p.mouse.move(950-distance if horizontal else 120,720 if horizontal else 720-distance)
    def settled(index):
        expect(p.locator("#pages.panning")).to_have_count(0)
        expect(p.locator('#pager button').nth(index)).to_have_attribute('aria-current','true')
        expect(p.locator('#pages')).to_have_js_property(axis,index*extent)
        assert p.evaluate("getComputedStyle(pages).scrollSnapType!=='none' && !pages.style.translate")
    move(0)
    p.mouse.down()
    move(220)
    assert abs(offset()-220)<2,offset()
    move(60)
    assert abs(offset()-60)<2,offset()
    p.wait_for_timeout(150)
    p.mouse.up()
    settled(0)
    move(0)
    p.mouse.down()
    move(270)
    assert abs(offset()-270)<2
    p.mouse.up()
    settled(1)
    # Reverse, catch the settling page and drag it back to page two.
    move(350)
    p.mouse.down()
    move(110)
    assert abs(offset()-(extent-240))<2
    p.mouse.up()
    p.mouse.down()
    caught=offset()
    assert 0<caught<extent
    p.wait_for_timeout(75)
    assert abs(offset()-caught)<2
    move(290)
    assert abs(offset()-(caught+180))<2
    p.mouse.up()
    settled(1)
    move(350)
    p.mouse.down()
    move(100)
    p.keyboard.press('Escape')
    p.mouse.up()
    settled(1)
    move(0)
    p.mouse.down()
    move(130)
    p.mouse.up()
    settled(1)
    assert p.evaluate("!drag && !document.querySelector('#dragItem')")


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
    p.wait_for_function('ready')
    corner_test(p)
    # Keep page geometry independent of the number of built-in shortcuts.
    p.evaluate("""()=>{
        state.snapGrid=true
        state.pages=['First','Second'].map((name,i)=>({uid:Core.uid(),items:[
            {...site(name,'https://example.test/'+i),slot:0}
        ]}))
        state.page=0
        delete state.home
        state.placements=[]
        draw()
    }""")
    paging_test(p)
    for horizontal in [True,False]:
        follow_test(p,horizontal)
    assert not errors, errors
    assert not requests, requests
    print(target, 'corner settings, pinning, paging directions, wheel, drag and home persistence')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    parser.add_argument('targets', nargs='*', default=['edge', 'extension'])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            with isolated(pw, target, args.dist.resolve()) as (ctx, url):
                run(ctx, url, target)
