"""Compare Start feedback and hit targets in isolated offline builds with Tiles enabled."""
import argparse
from pathlib import Path

from common_materials import snapshot
from directory import ROOT, expect, isolated, open_page, sync_playwright
from theme import css
from theme_surfaces import themed


def keyboard_focus(page, selector):
    page.locator(selector).focus()
    page.keyboard.press('Shift+Tab')
    page.keyboard.press('Tab')
    expect(page.locator(selector + ':focus-visible')).to_have_count(1)


def start_surface(page):
    # The keyboard ring and hit area stay on the button. Its small inset
    # surface alone may tint or blur the wallpaper.
    target = snapshot(page, '#tileStart')
    face = snapshot(page, '#tileStart', '::after')
    # Forced colors may use transparent white instead of transparent black.
    assert target['fill'].startswith('rgba(') and target['fill'].endswith(', 0)'), target
    assert target['blur'] == 'none', target
    assert page.locator('#tileStart').evaluate("""el=>{
      const s=getComputedStyle(el,'::after'), b=el.getBoundingClientRect()
      const w=parseFloat(s.width), h=parseFloat(s.height)
      return w>0 && h>0 && w<=40 && h<=40 && w<b.width && h<b.height
    }""")
    return {**target, 'fill': face['fill'], 'blur': face['blur']}


def capture(page, material):
    page.evaluate("settings('home')")
    page.select_option('select[name=windowsSettings]', '1' if material == 'windows' else '0')
    page.select_option('#accentMode', 'custom')
    page.click('[data-swatch="#7653b7"]')
    expect(page.locator('html')).to_have_attribute('data-ui', material)
    shots = {'preferences': snapshot(page, '#tileStartOptions')}
    page.evaluate("settings('plugins')")
    if page.locator('.installation').count():
        shots['installation'] = snapshot(page, '.installation')
        themed(page, '.installation', 'background-color', '--ui-surface')
        themed(page, '.installation>svg', 'color', '--active-ink')
    page.evaluate("settings('tiles')")
    shots['reset'] = snapshot(page, '.rangeReset:disabled')
    themed(page, '.rangeReset:disabled', 'color', '--muted')
    page.locator('.t-activate').scroll_into_view_if_needed()
    page.mouse.move(1, 1)
    shots['command'] = snapshot(page, '.t-activate')
    themed(page, '.t-activate', 'color', '--active-ink')
    keyboard_focus(page, '.t-activate')
    page.keyboard.down('Space')
    shots['command pressed'] = snapshot(page, '.t-activate')
    page.keyboard.up('Space')
    start = page.locator('#tileStart')
    expect(start).to_have_attribute('aria-pressed', 'true')
    page.keyboard.press('Escape')
    expect(start).to_have_attribute('aria-pressed', 'false')

    start.blur()
    shots['idle'] = start_surface(page)
    assert shots['idle']['fill'] == 'rgba(0, 0, 0, 0)'
    themed(page, '#startSE stop:first-child', 'stop-color', '--theme-fill')
    icon = start.locator('svg')
    box = icon.bounding_box()
    start.hover()
    shots['hover'] = start_surface(page)
    page.mouse.down()
    shots['down'] = start_surface(page)
    assert icon.bounding_box() == box, 'reduced motion moved the icon'
    page.mouse.up()
    expect(start).to_have_attribute('aria-pressed', 'true')
    page.mouse.move(1, 1)
    shots['open'] = start_surface(page)
    keyboard_focus(page, '#tileStart')
    shots['focus'] = start_surface(page)
    themed(page, '#tileStart', 'outline-color', '--active-ink')
    page.keyboard.press('Enter')
    expect(start).to_have_attribute('aria-pressed', 'false')
    return shots


def motion(page):
    start = page.locator('#tileStart')
    page.emulate_media(reduced_motion='no-preference')
    for enabled in (True, False):
        page.evaluate('enabled=>{state.motion=enabled;draw()}', enabled)
        start.hover()
        box = start.bounding_box()
        icon = start.locator('svg')
        before = icon.bounding_box()
        page.mouse.down()
        # Resolve real transitions without a delay tied to the refresh rate.
        start.evaluate('el=>Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished))')
        assert start.bounding_box() == box
        after = icon.bounding_box()
        assert (after['width'] < before['width']) == enabled
        for pos, size in [('x', 'width'), ('y', 'height')]:
            assert abs(before[pos] + before[size]/2 - after[pos] - after[size]/2) < .1
        assert (css(page, '#tileStart', 'transition-duration') != '0s') == enabled
        page.mouse.up()
        expect(start).to_have_attribute('aria-pressed', str(enabled).lower())
    page.emulate_media(reduced_motion='reduce', forced_colors='active')
    keyboard_focus(page, '#tileStart')
    focus = start_surface(page)
    assert focus['blur'] == 'none' and focus['outline'][0] == 'solid'
    assert css(page, '#tileStart path', 'fill') == css(page, '#tileStart', 'color')


def check(ctx, url):
    page, errors = open_page(ctx, url)
    page.evaluate("async()=>{await view(false);Core.setEnabled(state,'tiles',true);draw()}")
    blur = page.evaluate("""CSS.supports('backdrop-filter:blur(1px)')&&
      !matchMedia('(prefers-reduced-transparency:reduce),(forced-colors:active)').matches""")
    for width, height in [(1440, 900), (360, 720)]:
        page.set_viewport_size(dict(width=width, height=height))
        modern, windows = (capture(page, material) for material in ('modern', 'windows'))
        for name, shot in modern.items():
            other = windows[name]
            assert shot['geometry'] == other['geometry'], (width, name, shot, other)
            assert shot['motion'] == other['motion'] == ['0s', 'none'], (name, shot, other)
            assert shot['blur'] == 'none'
        for name in ['hover', 'down', 'focus']:
            assert ('blur(' in windows[name]['blur']) == blur, (name, windows[name])
        if blur:
            for name in ['hover', 'down', 'focus', 'command', 'reset']:
                assert modern[name]['fill'] != windows[name]['fill'], (name, windows[name])
        for shots in (modern, windows):
            assert shots['idle']['blur'] == shots['open']['blur'] == 'none'
            for key in ['hover', 'down', 'open', 'focus']:
                assert shots[key]['geometry'] == shots['idle']['geometry'], (key, shots[key])
            assert len({shots[key]['fill'] for key in ['idle', 'hover', 'down']}) == 3
            assert shots['open']['shadow'] != shots['idle']['shadow']
            assert shots['focus']['outline'][0] == 'solid'
            assert shots['command']['shadow'] != shots['command pressed']['shadow']
    motion(page)
    assert not errors, errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    parser.add_argument('targets', nargs='*')
    args = parser.parse_args()
    with sync_playwright() as pw:
        for name in args.targets or ['edge', 'via']:
            with isolated(pw, name, args.dist.resolve()) as (ctx, url):
                check(ctx, url)
                print(name, 'Start materials OK', flush=True)
