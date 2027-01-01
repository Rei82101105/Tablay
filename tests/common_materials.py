"""Shared menus, popovers and notifications in isolated offline Full, Lite and Via pages."""
import argparse
from pathlib import Path

from directory import ROOT, expect, isolated, open_page, sync_playwright
from theme import css
from theme_surfaces import themed


def snapshot(page, selector, pseudo=None):
    node = page.locator(selector).first
    expect(node).to_be_visible()
    return node.evaluate("""(el,pseudo)=>{
      const s=getComputedStyle(el,pseudo),r=el.getBoundingClientRect()
      return {
        geometry:[r.x,r.y,r.width,r.height,s.borderRadius,s.fontSize,s.padding],
        fill:s.backgroundColor,blur:s.backdropFilter||'none',shadow:s.boxShadow,
        motion:[s.transitionDuration,s.animationName],outline:[s.outlineStyle,s.outlineWidth]
      }
    }""", pseudo)


def tab_to(page, target):
    # A programmatic focus after a mouse click doesn't select keyboard
    # focus rings in Firefox. Exercise the actual tab order in both builds.
    target.focus()
    page.keyboard.press('Shift+Tab')
    page.keyboard.press('Tab')
    expect(target).to_be_focused()
    assert target.evaluate("el=>el.matches(':focus-visible')")


def capture(page, material, full):
    page.evaluate("settings('home')")
    page.select_option('select[name=windowsSettings]', '1' if material == 'windows' else '0')
    page.select_option('#accentMode', 'custom')
    page.click('[data-swatch="#7653b7"]')
    expect(page.locator('html')).to_have_attribute('data-ui', material)
    shots = {}
    if full:
        page.evaluate("settings('wallpaper')")
        if page.locator('#wallTerm').count():
            shots['wallpaper field'] = snapshot(page, '#wallTerm')
            themed(page, '#wallCategories [aria-pressed=true]', 'color', '--active-ink')
    page.click('#studioClose')
    page.mouse.move(1, 1)
    if page.locator('#cornerSettings').count():
        page.locator('#cornerSettings').hover()
        shots['corner'] = snapshot(page, '#cornerSettings', '::before')
    page.mouse.click(8, 80, button='right')
    shots['menu'] = snapshot(page, '#deskMenu')
    page.keyboard.press('End')
    focus = '#deskMenu button:focus-visible'
    expect(page.locator(focus)).to_have_count(1)
    themed(page, focus, 'color', '--active-ink')
    themed(page, focus, 'background-color', '--select-bg')
    shots['keyboard'] = snapshot(page, focus)
    page.locator('#editMode').hover()
    page.mouse.down()
    themed(page, '#editMode:active', 'background-color', '--theme-hover')
    shots['pressed'] = snapshot(page, '#editMode')
    page.mouse.up()
    shots['edit'] = snapshot(page, '#editWidgets')
    themed(page, '#doneEditing', 'background-color', '--primary-fill')
    page.click('#doneEditing')

    page.click('#engine', button='right')
    expect(page.locator('#quickEngines')).to_be_visible()
    shots['dialog'] = snapshot(page, 'dialog:has(#modal)')
    assert css(page, 'dialog:has(#modal)', 'backdrop-filter', '::backdrop') == 'none'
    remove = page.locator('#quickEngines [aria-label^=移除]').first
    tab_to(page, remove)
    page.keyboard.press('Enter')
    popover = page.locator('.localAction:popover-open')
    expect(popover).to_be_focused()
    expect(popover).to_be_in_viewport(ratio=.99)
    shots['popover'] = snapshot(page, '.localAction:popover-open')
    page.keyboard.press('Escape')
    expect(remove).to_be_focused()
    page.locator('#quickEngines').get_by_role('button', name='添加引擎').click()
    shots['engine field'] = snapshot(page, '#quickEngines .engineEditor input')
    page.keyboard.press('Escape')
    expect(page.locator('dialog:has(#modal)')).to_be_hidden()
    page.evaluate("msg('已保存',()=>{})")
    shots['notice'] = snapshot(page, '#msg')
    tab_to(page, page.locator('#msg button'))
    themed(page, '#msg button', 'color', '--active-ink')
    shots['undo'] = snapshot(page, '#msg button')
    page.evaluate("document.getElementById('msg').hidden=true")
    return shots


def gallery_motion(page):
    # The real gallery is remote. Exercise its thumbnail styles on one
    # local fixture without running a search or asking for network access.
    page.evaluate("settings('wallpaper')")
    if not page.locator('#wallTerm').count():
        page.click('#studioClose')
        return
    page.evaluate("""()=>{
      const grid=document.createElement('div'),button=document.createElement('button')
      grid.className='wallGallery'
      const img=new Image()
      img.src=document.createElement('canvas').toDataURL()
      button.append(img);grid.append(button)
      document.querySelector('#wallResults').append(grid)
    }""")
    selector = '#wallResults .wallGallery img'
    page.locator(selector).hover()
    assert css(page, selector, 'transform') == 'none'
    assert css(page, selector, 'transition-duration') == '0s'
    page.emulate_media(reduced_motion='no-preference')
    page.locator(selector).hover()
    page.locator(selector).evaluate('el=>Promise.all(el.getAnimations().map(a=>a.finished))')
    assert css(page, selector, 'transform') != 'none'
    page.click('#studioClose')


def motion_and_contrast(page):
    page.emulate_media(reduced_motion='no-preference')
    page.evaluate("()=>{state.motion=true;draw()}")
    page.mouse.click(8, 80, button='right')
    if page.evaluate("CSS.supports('transition-behavior:allow-discrete')"):
        assert css(page, '#deskMenu', 'animation-name') == 'none'
        assert 'scale' in css(page, '#deskMenu', 'transition-property')
        assert css(page, '#deskMenu', 'transition-duration') != '0s'
    else:
        assert css(page, '#deskMenu', 'animation-name') == 'unfoldMenu'
    assert css(page, '#editMode', 'transition-duration') != '0s'
    page.keyboard.press('Escape')
    page.emulate_media(reduced_motion='reduce', forced_colors='active')
    page.mouse.click(8, 80, button='right')
    page.keyboard.press('End')
    assert css(page, '#deskMenu', 'animation-name') == 'none'
    assert css(page, '#deskMenu', 'backdrop-filter') == 'none'
    focused = snapshot(page, '#deskMenu button:focus-visible')
    assert focused['shadow'] == 'none' and focused['outline'] == ['solid', '2px']
    assert css(page, '#deskMenu button:focus-visible', 'outline-color') != 'rgba(0, 0, 0, 0)'
    page.keyboard.press('Escape')
    page.emulate_media(reduced_motion='no-preference', forced_colors='none')
    page.evaluate("()=>{state.motion=false;draw()}")
    page.mouse.click(8, 80, button='right')
    assert css(page, '#deskMenu', 'animation-name') == 'none'
    assert css(page, '#editMode', 'transition-duration') == '0s'
    page.keyboard.press('Escape')


def check(ctx, url, full):
    page, errors = open_page(ctx, url)
    blur = page.evaluate("""CSS.supports('backdrop-filter:blur(1px)')&&
      !matchMedia('(prefers-reduced-transparency:reduce),(forced-colors:active)').matches""")
    for width, height in [(1440, 900), (360, 720)]:
        page.set_viewport_size(dict(width=width, height=height))
        modern, windows = (capture(page, material, full) for material in ('modern', 'windows'))
        assert modern.keys() == windows.keys()
        for name, a in modern.items():
            b = windows[name]
            assert a['geometry'] == b['geometry'], (width, name, a, b)
            assert a['motion'] == b['motion'] == ['0s', 'none'], (name, a, b)
            assert a['blur'] == 'none'
        for name in {'menu', 'edit', 'corner', 'dialog', 'popover', 'notice'} & windows.keys():
            assert ('blur(' in windows[name]['blur']) == blur, (name, windows[name])
        if blur:
            for name in {'engine field', 'wallpaper field', 'menu', 'popover', 'edit'} & windows.keys():
                assert modern[name]['fill'] != windows[name]['fill'], (name, windows[name])
        for shots in (modern, windows):
            assert shots['pressed']['fill'] != 'rgba(0, 0, 0, 0)'
            assert shots['keyboard']['outline'] == ['solid', '2px']
            assert shots['popover']['outline'][0] == shots['undo']['outline'][0] == 'solid'
    if full:
        gallery_motion(page)
    motion_and_contrast(page)
    assert not errors, errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    parser.add_argument('targets', nargs='*')
    args = parser.parse_args()
    with sync_playwright() as pw:
        for name in args.targets or ['edge', 'lite-edge', 'via', 'via-core']:
            root = args.dist.resolve()
            target = 'via' if name == 'via-core' else name.removeprefix('lite-')
            with isolated(pw, target, root/'lite' if name.startswith('lite-') else root) as (ctx, url):
                if name == 'via-core':
                    url = (root/'via-core'/'Tablay.html').as_uri()
                check(ctx, url, not name.startswith('lite-') and name != 'via-core')
                print(name, 'shared materials OK', flush=True)
