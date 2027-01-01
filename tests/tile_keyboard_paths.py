"""Exercise the real tile board, including focus through transient views."""
import sys

from playwright.sync_api import expect, sync_playwright

from directory import open_page
from integration import ROOT, isolated
from tile_drag_workflow import pin, seed, settle
from tile_folder_paths import seed as folders


def catalog(p):
    p.set_viewport_size(dict(width=500,height=337))
    seed(p)
    owner=pin(p,'U')
    owner.focus()
    scroll=p.locator('.t-scroll')
    top=scroll.evaluate('el=>el.scrollTop')
    assert top>0
    for _ in range(2):
        p.keyboard.press('/')
        expect(p.locator('.t-catalog input')).to_be_focused()
        p.keyboard.press('Escape')
        expect(p.locator('.t-board')).to_be_visible()
        expect(owner).to_be_focused()
        expect(owner).to_be_in_viewport()
        assert abs(scroll.evaluate('el=>el.scrollTop')-top)<2


def rail(p):
    seed(p)
    p.locator('.t-rail [aria-label=全部网站]').click()
    search=p.locator('.t-catalog input')
    search.fill('github')
    toggle=p.locator('.t-rail [aria-label=菜单]')
    toggle.click()
    expect(toggle).to_have_attribute('aria-expanded','true')
    p.keyboard.press('Escape')
    expect(toggle).to_have_attribute('aria-expanded','false')
    expect(toggle).to_be_focused()
    expect(search).to_be_visible()
    expect(search).to_have_value('github')
    p.keyboard.press('Escape')
    expect(p.locator('.t-board')).to_be_visible()


def nested(p):
    folders(p)
    child=pin(p,'子目录')
    for key in ['Escape','Enter']:
        child.press('Enter')
        expect(p.locator('.t-content > .t-header')).to_be_focused()
        p.keyboard.press(key)
        expect(child).to_be_focused()
        expect(child).to_be_in_viewport()
    p.keyboard.press('Escape')
    expect(pin(p,'组合')).to_be_focused()


def popup(p):
    p.set_viewport_size(dict(width=320,height=225))
    seed(p)
    owner=pin(p,'U')
    owner.press('Shift+F10')
    menu=p.locator('.t-menu:not(.t-flyout)')
    expect(menu).to_be_visible()
    p.keyboard.press('ArrowDown')
    trigger=menu.locator('[aria-label=调整大小]')
    expect(trigger).to_be_focused()
    p.keyboard.press('ArrowRight')
    sub=p.locator('.t-flyout')
    expect(sub).to_be_visible()
    expect(sub.locator('[aria-checked=true]')).to_be_focused()
    expect(sub).to_be_in_viewport(ratio=0.999)
    p.keyboard.press('Escape')
    expect(sub).to_have_count(0)
    expect(trigger).to_be_focused()
    p.keyboard.press('Escape')
    expect(owner).to_be_focused()
    p.keyboard.press('Shift+F10')
    expect(menu).to_be_visible()
    p.set_viewport_size(dict(width=360,height=320))
    settle(p)
    expect(menu).to_be_hidden()
    expect(owner).to_be_focused()
    owner.press('Shift+F10')
    expect(menu).to_be_visible()
    p.locator('.t-scroll').evaluate('el=>el.scrollTop-=16')
    expect(menu).to_be_hidden()
    expect(owner).to_be_focused()


def run(pw,target):
    with isolated(pw,target,ROOT/'dist') as (ctx,url):
        for fn in (catalog,rail,nested,popup):
            p,errors=open_page(ctx,url)
            fn(p)
            assert not errors,errors
            p.close()
            print(target,fn.__name__,'OK',flush=True)


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','extension','via']:
            run(pw,target)
