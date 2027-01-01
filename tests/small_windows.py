"""Constrained windows, high contrast and opaque Windows material fallbacks."""
import argparse
from pathlib import Path

from directory import ROOT, expect, isolated, open_page, sync_playwright
from theme import css


def choose_material(page, name):
    page.evaluate("settings('home')")
    page.select_option('select[name=windowsSettings]', '1' if name == 'windows' else '0')
    expect(page.locator('html')).to_have_attribute('data-ui', name)
    page.click('#studioClose')


def box(page, selector):
    element = page.locator(selector)
    expect(element).to_be_visible()
    return element.evaluate("""e=>{
      const r=e.getBoundingClientRect()
      return [r.left,r.top,r.right,r.bottom]
    }""")


def check_modes(page, width, height):
    page.set_viewport_size(dict(width=width, height=height))
    # Resizing closes an open desktop menu. Wait for that event before clicking.
    page.evaluate('new Promise(requestAnimationFrame)')
    shots = []
    for x in [8, width // 4, width - 8]:
        page.mouse.click(x, 8, button='right')
        anchor = box(page, '#deskMenu')
        assert anchor[0] <= x <= anchor[2], (x, anchor)
        page.click('#deskModes')
        main = box(page, '#deskMenu')
        modes = box(page, '#modeMenu')
        assert main == anchor
        for rect in (main, modes):
            assert 8 <= rect[0] < rect[2] <= width - 8, rect
            assert 8 <= rect[1] < rect[3] <= height - 8, rect
        assert (main[2] < modes[0] or modes[2] < main[0] or
                main[3] < modes[1] or modes[3] < main[1]), (main, modes)
        assert page.locator('#deskMenu,#modeMenu').evaluate_all(
            'els=>els.every(e=>e.scrollWidth<=e.clientWidth+1)')
        shots.append((main, modes))
        page.keyboard.press('Escape')
        expect(page.locator('#deskModes')).to_be_focused()
        page.keyboard.press('Escape')
    return shots


def check_dialog(page):
    page.set_viewport_size(dict(width=320, height=240))
    # Folder names in confirmation headings and bookmark titles in the
    # preview can be a single token. Keep their full text accessible.
    page.evaluate("""()=>pop('移除「'+'m'.repeat(55)+'」？',
        '<p>https://example.test/'+'k'.repeat(120)+'</p><button class="btn warn">移除</button>')""")
    dialog = box(page, 'dialog[open]')
    close = box(page, '#close')
    assert dialog[0] <= close[0] < close[2] <= dialog[2], (dialog, close)
    assert page.locator('dialog[open],#modal,h2,#modal p').evaluate_all(
        'els=>els.every(e=>e.scrollWidth<=e.clientWidth+1)')
    page.keyboard.press('Tab')
    expect(page.locator('#modal button')).to_be_focused()
    expect(page.locator('#modal button')).to_be_in_viewport()
    page.keyboard.press('Escape')
    page.evaluate('Engines.quick()')
    manager = box(page, '#quickEngines .engineManager')
    assert page.locator('dialog[open],#modal').evaluate_all(
        'els=>els.every(e=>e.scrollHeight<=e.clientHeight+1)'), 'Only the engine list should scroll'
    assert page.locator('#quickEngines .engineManager').evaluate(
        'e=>e.scrollHeight>e.clientHeight && e.clientHeight>=e.firstElementChild.offsetHeight')
    page.keyboard.press('Escape')
    return dialog, close, manager


def check_fallback(page, full):
    page.set_viewport_size(dict(width=320, height=480))
    if page.context.browser and page.context.browser.browser_type.name == 'chromium':
        session = page.context.new_cdp_session(page)
        session.send('Emulation.setEmulatedMedia', {'features': [
            {'name': 'prefers-reduced-motion', 'value': 'reduce'},
            {'name': 'prefers-reduced-transparency', 'value': 'reduce'}]})
        if page.evaluate("matchMedia('(prefers-reduced-transparency:reduce)').matches"):
            page.mouse.click(8, 8, button='right')
            assert css(page, '#deskMenu', 'backdrop-filter') == 'none'
            assert css(page, '#deskMenu', 'background-color') == 'rgb(255, 255, 255)'
            page.keyboard.press('Escape')
            page.evaluate("settings('home')")
            assert css(page, '#studio', 'backdrop-filter') == 'none'
            page.keyboard.press('Escape')
        session.detach()
    page.emulate_media(forced_colors='active', reduced_motion='reduce')
    page.evaluate("settings('home')")
    for selector in ('#studio', '#studioNav [aria-current=page]'):
        assert css(page, selector, 'outline-style') == 'solid', selector
    page.keyboard.press('Escape')
    page.evaluate('Engines.quick()')
    assert css(page, 'dialog[open]', 'outline-style') == 'solid'
    page.keyboard.press('Escape')
    if full:
        page.mouse.click(8, 8, button='right')
        page.click('#deskModes')
        assert css(page, '#modeMenu', 'outline-style') == 'solid'
        page.keyboard.press('ArrowRight')
        focus = '#modeMenu button:focus-visible'
        expect(page.locator(focus)).to_have_count(1)
        assert css(page, focus, 'outline-color') != 'rgba(0, 0, 0, 0)'


def check(ctx, url, full):
    page, errors = open_page(ctx, url)
    if full:
        page.evaluate('()=>{state.menuItems=Object.keys(Core.menuItems);draw()}')
    shots = []
    for name in ['modern', 'windows']:
        choose_material(page, name)
        dialogs = check_dialog(page)
        modes = [check_modes(page, w, 240) for w in (320, 390)] if full else []
        shots.append((dialogs, modes))
    assert shots[0] == shots[1], shots
    check_fallback(page, full)
    assert not errors, errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    parser.add_argument('targets', nargs='*', default=['edge', 'lite-edge', 'via'])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            root = args.dist / 'lite' if target.startswith('lite-') else args.dist
            with isolated(pw, target.removeprefix('lite-'), root.resolve()) as (ctx, url):
                check(ctx, url, not target.startswith('lite-'))
                print(target, 'small windows OK')
