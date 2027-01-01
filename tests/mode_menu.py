"""Desktop mode flyout. Run after building, with disposable browser profiles."""
import sys
from playwright.sync_api import expect, sync_playwright
from integration import ROOT, isolated, desktop_menu
from directory import open_page


def check(ctx, url):
    p, errors = open_page(ctx, url)
    menu = p.locator('#deskMenu')
    trigger = p.locator('#deskModes')
    modes = p.locator('#modeMenu')
    checked = modes.locator('[aria-checked=true]')
    tablet = modes.locator('[data-view-mode=tablet]')
    directory = modes.locator('[data-view-mode=directory]')
    minimal = modes.locator('[data-view-mode=minimal]')

    desktop_menu(p)
    trigger.click()
    expect(checked).to_have_text('极简模式')
    assert modes.bounding_box()['x'] > menu.bounding_box()['x'] + menu.bounding_box()['width']
    directory.hover()
    expect(checked).to_have_text('极简模式')
    directory.click()
    expect(menu).to_be_hidden()
    expect(modes).to_be_hidden()
    expect(p.locator('#directory')).to_be_visible()
    snapshot = p.evaluate('[state.pages,state.omni,state.engine,state.desktopPosition]')
    p.reload()
    p.wait_for_function('ready')
    expect(p.locator('#directory')).to_be_visible()

    p.mouse.click(1438, 898, button='right')
    trigger.hover()
    expect(checked).to_be_visible()
    expect(checked).to_have_text('网页导航')
    box = modes.bounding_box()
    assert box['x'] + box['width'] < menu.bounding_box()['x']
    p.keyboard.press('Escape')
    expect(trigger).to_be_focused()
    expect(modes).to_be_hidden()
    p.keyboard.press('ArrowRight')
    expect(directory).to_be_focused()
    p.keyboard.press('ArrowLeft')
    expect(trigger).to_be_focused()
    p.keyboard.press('Enter')
    p.keyboard.press('ArrowUp')
    expect(tablet).to_be_focused()
    p.keyboard.press('Enter')
    expect(p.locator('#pages')).to_be_visible()
    desktop_menu(p)
    trigger.click()
    expect(checked).to_have_text('桌面')
    minimal.click()
    p.wait_for_function('!state.full')
    p.keyboard.press('Alt+m')
    expect(p.locator('#pages')).to_be_visible()
    assert p.evaluate('[state.pages,state.omni,state.engine,state.desktopPosition]') == snapshot

    p.set_viewport_size(dict(width=340, height=320))
    desktop_menu(p)
    trigger.click()
    box = modes.bounding_box()
    assert 0 <= box['x'] <= 340-box['width'] and 0 <= box['y'] <= 320-box['height'], box
    assert box['x'] >= menu.bounding_box()['x'] + menu.bounding_box()['width']
    p.mouse.click(330, 14)
    expect(modes).to_be_hidden()
    expect(menu).to_be_hidden()
    desktop_menu(p)
    trigger.hover()
    expect(modes).to_be_visible()
    p.hover('#editMode')
    expect(modes).to_be_hidden()
    p.keyboard.press('Escape')
    p.evaluate("()=>{Core.setInstalled(state,'full',false);draw()}")
    p.wait_for_function("typeof ready!=='undefined' && ready && !feature('full')")
    desktop_menu(p)
    trigger.click()
    expect(tablet).to_have_count(0)
    expect(minimal).to_have_attribute('aria-checked', 'true')
    directory.click()
    expect(p.locator('#directory')).to_be_visible()
    p.evaluate("()=>{Core.setEnabled(state,'directory',false);draw()}")
    desktop_menu(p)
    expect(trigger).to_be_hidden()
    expect(modes).to_be_hidden()
    expect(p.locator('#switchMode')).to_be_hidden()
    p.keyboard.press('Escape')
    p.keyboard.press('Alt+m')
    assert not p.evaluate('state.full')
    p.evaluate("settings('home')")
    # A transient Start menu can still be made the permanent home here.
    choices = p.locator('#layoutStyles button')
    expect(choices).to_have_count(2)
    expect(choices.first).to_have_attribute('data-style', 'minimal')
    expect(choices.first).to_have_attribute('aria-pressed', 'true')
    expect(choices.last).to_have_attribute('data-style', 'tiles')
    expect(p.locator('#desktopShortcut')).to_be_visible()
    expect(p.locator('#showTileStart')).to_be_visible()
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge', 'chrome', 'firefox', 'extension']:
            with isolated(pw, target, ROOT / 'dist') as (ctx, url):
                check(ctx, url)
            print(target, 'desktop modes OK')
