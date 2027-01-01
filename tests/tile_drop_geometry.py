"""Drag across a resized tile board in disposable, offline 125% display profiles.

python -B -X utf8 tests/tile_drop_geometry.py edge extension via firefox --dist dist
"""
import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from directory import open_page
from integration import ROOT, arrange_tiles, isolated
from tile_drag_workflow import center, clean, pin, settle, start
from tile_four_cards import seed


# At 125% the browser sidebar takes 46 CSS pixels. The destination switches
# from another column to a later group in the same column on narrow screens.
SIZES = [(2048, 1097, 4), (2002, 1097, 4), (820, 768, 2), (390, 844, 1), (320, 650, 1)]
SOURCE = '网站 0-0'


def prepare(page, width, height, lanes, material):
    seed(page, size='m', rows=4)
    page.set_viewport_size(dict(width=width, height=height))
    page.evaluate("""material=>{
        state.windowsSettings=material==='windows'
        syncMaterial()
        document.querySelector('.t-scroll').scrollTop=0
        return new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))
    }""", material)
    settle(page)
    expect(page.locator('html')).to_have_attribute('data-ui', material)
    expect(page.locator('.t-board > .t-column')).to_have_count(lanes)
    destination = f'网站 {max(1, lanes-1)}-0'
    for name in (SOURCE, destination):
        expect(pin(page, name)).to_be_in_viewport()
    return destination


def pointer(page, destination):
    source = pin(page, SOURCE)
    point = center(pin(page, destination))
    saved = page.evaluate('readDesktop()')
    icon = source.locator('.t-mark').element_handle()
    start(page, SOURCE, point)
    expect(page.locator('.t-join')).to_have_attribute('aria-label', destination)
    assert page.locator('.t-ghost .t-mark').evaluate('(node,icon)=>node===icon', icon)
    page.keyboard.press('Escape')
    page.mouse.up()
    clean(page)
    assert page.evaluate('readDesktop()') == saved
    assert source.locator('.t-mark').evaluate('(node,icon)=>node===icon', icon)
    icon.dispose()
    start(page, SOURCE, point, steps=3)
    page.mouse.up()


def touch(page, destination):
    done = page.locator('.t-rail [aria-label=完成整理]')
    if not done.is_visible():
        arrange_tiles(page, touch=True)
    expect(done).to_be_visible()
    expect(page.locator('.tileHome.editing')).to_be_visible()
    settle(page)
    x, y = center(pin(page, SOURCE))
    u, v = center(pin(page, destination))
    cdp = page.context.new_cdp_session(page)
    try:
        for i in range(8):
            point = dict(x=x+(u-x)*i/7, y=y+(v-y)*i/7, id=0)
            cdp.send('Input.dispatchTouchEvent',
                     dict(type='touchMove' if i else 'touchStart', touchPoints=[point]))
        expect(page.locator('.t-join')).to_have_attribute('aria-label', destination)
        cdp.send('Input.dispatchTouchEvent', dict(type='touchEnd', touchPoints=[]))
    finally:
        cdp.detach()


def check(context, url, drag=pointer):
    page, errors = open_page(context, url)
    assert abs(page.evaluate('devicePixelRatio')-1.25) < .01
    for width, height, lanes in SIZES:
        if drag is touch and lanes > 1:
            continue
        for material in ('modern', 'windows'):
            destination = prepare(page, width, height, lanes, material)
            sites = page.evaluate('state.pages')
            drag(page, destination)
            settle(page)
            clean(page)
            expect(page.locator('.t-content .t-label')).to_have_text([destination, SOURCE])
            assert page.evaluate('state.pages') == sites
            page.keyboard.press('Escape')
            page.keyboard.press('Control+z')
            settle(page)
            for name in (SOURCE, destination):
                expect(pin(page, name)).to_be_in_viewport()
            assert page.evaluate('state.pages') == sites
            assert not errors, errors


def run(pw, target, dist):
    options = dict(viewport=dict(width=2048, height=1097), device_scale_factor=1.25,
                   reduced_motion='reduce', offline=True)
    if target in ('extension', 'edge-extension'):
        edge = target == 'edge-extension'
        ext = dist / ('edge' if edge else 'chrome')
        with pw.chromium.launch_persistent_context(
            '', channel='msedge' if edge else 'chromium', headless=True, **options,
            args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}']
        ) as context:
            check(context, 'edge://newtab/' if edge else 'chrome://newtab/')
    else:
        with isolated(pw, target, dist) as (seed_context, url):
            with seed_context.browser.new_context(**options) as context:
                check(context, url)
            if target == 'via':
                with seed_context.browser.new_context(has_touch=True, **options) as context:
                    check(context, url, touch)
    print(target, '125% tile drag, cancel, merge and undo OK', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('targets', nargs='*')
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets or ['edge', 'extension', 'via']:
            run(pw, target, args.dist.resolve())
