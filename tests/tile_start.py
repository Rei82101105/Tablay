"""Verify the stationary Start button using real clicks and touch in a disposable profile."""
import sys
from playwright.sync_api import expect, sync_playwright
from directory import open_page
from integration import ROOT, isolated


def check(ctx, url, touch=False):
    page, errors = open_page(ctx, url)
    start = page.locator('#tileStart')
    rail = page.locator('.t-rail')
    page.emulate_media(reduced_motion='no-preference')
    page.evaluate("""async()=>{
        state.motion=true
        await view(false)
        Core.setEnabled(state,'tiles',false)
        draw()
    }""")
    expect(start).to_be_hidden()
    page.evaluate("()=>{Core.setEnabled(state,'tiles',true);draw()}")
    press = page.touchscreen.tap if touch else page.mouse.click

    def on(target):
        page.wait_for_function("name=>currentStyleId()===name", arg=target)
        expect(start).to_have_count(1)
        expect(start).to_have_attribute('aria-pressed', str(target == 'tiles').lower())
        expect(start.locator('svg')).to_be_visible()
        assert start.evaluate("""s=>{
            const b=s.getBoundingClientRect()
            return Math.abs(b.left)<1 && Math.abs(b.bottom-innerHeight)<1 &&
                s.contains(document.elementFromPoint(b.left+6,b.top+b.height/2))
        }"""), (target, start.bounding_box(), page.viewport_size)
        if target == 'tiles':
            expect(rail).to_be_visible()
            # All visible actions, including those at the bottom of a short
            # landscape viewport, must still have their own hit targets.
            assert rail.evaluate("""nav=>{
                const start=document.querySelector('#tileStart').getBoundingClientRect()
                const settings=nav.querySelector('[aria-label=设置]').getBoundingClientRect()
                const expanded=nav.querySelector('[aria-label=菜单]').getAttribute('aria-expanded')==='true'
                return Math.abs(settings.bottom-start.top)<1&&[...nav.querySelectorAll('button:not([hidden])')].every(button=>{
                    if(button.matches(expanded?'.t-more':'.t-secondary'))return !button.getClientRects().length
                    const b=button.getBoundingClientRect()
                    return (b.bottom<=start.top+1||b.top>=start.bottom-1) &&
                        button.contains(document.elementFromPoint(start.width/2,b.top+b.height/2))
                })
            }"""), page.viewport_size
        else:
            expect(rail).to_have_count(0)

    def round_trip():
        on('minimal')
        box = start.bounding_box()
        x, y = box['x'] + box['width']/2, box['y'] + box['height']/2
        for target in ['tiles', 'minimal', 'tiles']:
            # Do not look up and click a moved button between view changes.
            press(x, y)
            on(target)
            assert start.bounding_box() == box
        all_sites = rail.locator('[aria-label=全部网站]')
        all_sites.tap() if touch else all_sites.click()
        expect(page.locator('.t-catalog')).to_be_visible()
        on('tiles')
        menu = rail.locator('[aria-label=菜单]')
        menu.tap() if touch else menu.click()
        expect(menu).to_have_attribute('aria-expanded', 'true')
        on('tiles')
        press(x, y)
        on('minimal')
        if not touch:
            page.mouse.dblclick(x, y, delay=15)
            on('minimal')

    round_trip()
    for width, height in [(320, 680), (584, 288)]:
        page.set_viewport_size(dict(width=width, height=height))
        round_trip()
    page.set_viewport_size(dict(width=390, height=844) if touch else dict(width=1280, height=800))
    y = page.viewport_size['height']-start.bounding_box()['height']/2

    def rest(mode):
        # The full mouse target stays stationary. Only the icon is half-clipped.
        expect(start).to_have_attribute('data-mode', mode)
        page.wait_for_function("""mode=>{
            const button=document.querySelector('#tileStart'),r=button.getBoundingClientRect()
            const icon=button.querySelector('svg').getBoundingClientRect()
            const alpha=Number(getComputedStyle(button).opacity)
            if(button.getAnimations({subtree:true}).some(a=>a.playState==='running'))return false
            const center=icon.x+icon.width/2
            if(mode==='edge')return Math.abs(center)<1 && alpha===1
            if(Math.abs(center-r.width/2)>1)return false
            if(mode==='fade')return alpha>.1 && alpha<.9
            return alpha===(mode==='hide'?0:1)
        }""", arg=mode)

    def exposed():
        expect(start).to_have_css('opacity', '1')
        page.wait_for_function("""()=>{
            const button=document.querySelector('#tileStart'),r=button.getBoundingClientRect()
            const icon=button.querySelector('svg').getBoundingClientRect()
            return Math.abs(icon.x+icon.width/2-r.width/2)<1
        }""")

    def visit(layout):
        page.evaluate("layout=>view(layout!=='minimal',layout)", layout)
        on(layout)

    # Outside minimal, the default is a hidden hot area, not a removed button.
    if not touch:
        page.mouse.move(160, y)
    for layout in ['tablet', 'directory']:
        visit(layout)
        rest('hide')
    visit('minimal')
    rest('show')
    page.evaluate("""()=>{state.tileStartModes={minimal:'edge',tablet:'hide',directory:'fade'};draw()}""")

    for source, mode in [('minimal', 'edge'), ('directory', 'fade'), ('tablet', 'hide')]:
        visit(source)
        rest(mode)
        if touch and mode == 'hide':
            # A swipe from the hidden edge must not reveal or launch the desktop.
            session = ctx.new_cdp_session(page)
            for i in range(7):
                session.send('Input.dispatchTouchEvent', dict(type='touchMove' if i else 'touchStart',
                            touchPoints=[dict(x=6+18*i, y=y)]))
            session.send('Input.dispatchTouchEvent', dict(type='touchEnd', touchPoints=[]))
            session.detach()
            on(source)
            rest('hide')
            assert start.get_attribute('data-exposed') is None
            # A deliberate first tap reveals, the next tap activates.
            press(6, y)
            on(source)
            exposed()
        elif not touch:
            if mode == 'hide':
                # The hot area extends horizontally only, clear of Settings.
                page.mouse.move(57, y)
                exposed()
                page.mouse.move(65, y)
                rest(mode)
            # Check both the outer edge and the inner edge of the full hot area.
            page.mouse.move(start.bounding_box()['width']-3, y)
            exposed()
            page.mouse.move(180, y)
            rest(mode)
            # Firefox distinguishes native Tab focus from programmatic focus.
            start.focus()
            page.keyboard.press('Shift+Tab')
            page.keyboard.press('Tab')
            assert start.evaluate("s=>s.matches(':focus-visible')")
            exposed()
            page.keyboard.press('Enter')
            on('tiles')
            rest('show')
            start.focus()
            page.keyboard.press('Enter')
            on(source)
            start.blur()
            rest(mode)
            page.mouse.move(6, y)
            exposed()
        press(6, y)
        on('tiles')
        rest('show')
        press(6, y)
        on(source)
        if not touch:
            page.mouse.move(180, y)
        # On touch, returning must restore the idle state without an extra tap.
        rest(mode)

    page.evaluate("()=>view(true,'tiles')")
    on('tiles')
    page.evaluate("()=>{Core.setEnabled(state,'tiles',false);draw()}")
    expect(start).to_be_hidden()
    expect(rail).to_have_count(0)
    assert not errors, errors
    page.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge', 'firefox', 'extension', 'via']:
            with isolated(pw, 'edge' if target == 'via' else target, ROOT / 'dist') as (ctx, url):
                if target == 'via':
                    phone = ctx.browser.new_context(viewport=dict(width=390, height=844), offline=True, has_touch=True)
                    check(phone, (ROOT / 'dist/via/Tablay.html').as_uri(), True)
                    phone.close()
                else:
                    check(ctx, url)
            print(target, 'Start button OK')
