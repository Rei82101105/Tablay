"""Start icon preferences stay local to the selected desktop."""
import sys
from playwright.sync_api import expect, sync_playwright
from directory import open_page
from integration import ROOT, isolated


def check(ctx, url, touch=False):
    p, errors = open_page(ctx, url)
    layout = p.locator('#tileStartLayout')
    start = p.locator('#tileStart')
    hint = p.locator('#tileStartHint')
    toggle = p.locator('#showTileStart')

    mode = p.locator('[name=tileStartMode]')

    def preferences():
        p.evaluate("settings('home')")

    def close():
        p.click('#studioClose')
        expect(p.locator('#studio')).to_be_hidden()

    p.evaluate("async()=>{await view(false);Core.setEnabled(state,'tiles',false);draw()}")
    preferences()
    expect(layout).to_have_count(0)
    close()
    p.evaluate("()=>{Core.setEnabled(state,'tiles',true);draw()}")
    preferences()
    expect(layout).to_have_value('minimal')
    if not touch:
        search = p.locator('#findSetting')
        search.fill('开始图标')
        search.press('Enter')
        expect(toggle).to_be_focused()
        search.fill('')
    layouts = layout.locator('option').evaluate_all('opts=>opts.map(o=>o.value)')
    assert {'tiles', 'minimal', 'tablet', 'directory'} <= set(layouts), layouts
    expect(mode).to_have_value('show')
    expect(start).to_have_attribute('data-mode', 'show')
    before = start.element_handle()
    mode.select_option('edge')
    expect(start).to_have_attribute('data-mode', 'edge')
    for key in ['tablet', 'directory']:
        layout.select_option(key)
        expect(mode).to_have_value('hide')
        expect(hint).to_contain_text('再点' if touch else 'Tab')
        if key == 'tablet':
            mode.select_option('fade')
        expect(start).to_have_attribute('data-mode', 'edge')
    layout.select_option('minimal')
    expect(mode).to_have_value('edge')
    assert before.evaluate('el=>el.isConnected')
    assert p.evaluate('state.tileStartModes') == dict(minimal='edge', tablet='fade')
    assert p.evaluate("!Object.hasOwn(state,'tileStartMode')")
    close()
    p.reload()
    p.wait_for_function('ready')
    expect(start).to_have_attribute('data-mode', 'edge')
    for name, expected in [('tablet', 'fade'), ('directory', 'hide'), ('tiles', 'show')]:
        p.evaluate('name=>view(true,name)', name)
        expect(start).to_have_attribute('data-mode', expected)
        preferences()
        expect(layout).to_have_value(name)
        if name == 'tiles':
            # Updating another desktop must not rebuild the tile grid.
            board = p.locator('.t-board').element_handle()
            mode.select_option('off')
            expect(start).to_have_count(0)
            p.mouse.move(1, p.viewport_size['height']//2)
            expect(start).to_have_count(0)
            layout.select_option('minimal')
            mode.select_option('hide')
            layout.select_option('tiles')
            expect(mode).to_have_value('off')
            mode.select_option('show')
            assert board.evaluate('el=>el.isConnected')
            expect(start).to_have_attribute('data-mode', 'show')
            p.set_viewport_size(dict(width=320, height=650))
            assert p.locator('#studioContent').evaluate('el=>el.scrollWidth<=el.clientWidth+1')
            assert p.locator('#tileStartOptions select').evaluate_all(
                'items=>items.length===2 && items.every(el=>el.offsetWidth>=60&&el.offsetHeight>=40)')
        close()
    p.evaluate('view(false)')
    expect(start).to_have_attribute('data-mode', 'hide')
    p.evaluate("()=>{Core.setEnabled(state,'tiles',false);draw()}")
    preferences()
    expect(layout).to_have_count(0)
    close()
    p.evaluate("()=>{Core.setEnabled(state,'tiles',true);draw()}")
    expect(start).to_have_attribute('data-mode', 'hide')
    preferences()
    toggle.uncheck()
    expect(start).to_have_count(0)
    expect(layout).to_be_hidden()
    close()
    p.reload()
    p.wait_for_function('ready')
    expect(start).to_have_count(0)
    p.evaluate("()=>view(true,'directory')")
    if not touch:
        p.keyboard.down('Control')
        p.keyboard.press('Meta')
        p.wait_for_function("currentStyleId()==='tiles'")
        expect(start).to_have_count(0)
        p.keyboard.press('Meta')
        p.keyboard.up('Control')
        p.wait_for_function("currentStyleId()==='directory'")
    expect(start).to_have_count(0)
    preferences()
    toggle.check()
    expect(start).to_have_attribute('data-mode','hide')
    layout.select_option('tablet')
    expect(mode).to_have_value('fade')
    close()
    assert not errors, errors
    p.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge', 'firefox', 'extension', 'via']:
            with isolated(pw, 'edge' if target == 'via' else target, ROOT / 'dist') as (ctx, url):
                if target == 'via':
                    phone = ctx.browser.new_context(viewport=dict(width=390, height=844), has_touch=True,
                                                    offline=True, reduced_motion='reduce')
                    check(phone, (ROOT / 'dist/via/Tablay.html').as_uri(), True)
                    phone.close()
                else:
                    check(ctx, url)
            print(target, 'Start visibility settings OK')
