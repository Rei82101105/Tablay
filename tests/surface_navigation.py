"""Menu returns, edge placement and status updates on constrained screens."""
import sys
from directory import ROOT, expect, isolated, open_page, sync_playwright


def menus(ctx, url):
    p,errors=open_page(ctx,url)
    p.set_viewport_size(dict(width=960,height=580))
    p.evaluate("async()=>{await view(true,'tablet');state.snapGrid=false;state.motion=false;draw()}")
    # The pending viewport resize intentionally dismisses any open menu.
    p.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')
    menu=p.locator('#deskMenu')
    sort=menu.get_by_role('button',name='排序方式',exact=True)
    view=menu.get_by_role('button',name='查看',exact=True)
    flyout=p.locator('#actionFlyout')
    def beside(bounds):
        expect(flyout).to_be_visible(timeout=800)
        box=flyout.bounding_box()
        assert menu.bounding_box()==bounds, 'opening a submenu moved the main menu'
        assert box['x']>bounds['x']+bounds['width'] or box['x']+box['width']<bounds['x'], (box,bounds)
        assert 8<=box['y']<=p.viewport_size['height']-box['height']-8, box
        assert 8<=box['x']<=p.viewport_size['width']-box['width']-8, box
        assert flyout.evaluate('el=>el.clientWidth>=el.scrollWidth')

    p.mouse.click(8,72,button='right')
    left=menu.bounding_box()
    view.hover()
    beside(left)
    expect(flyout.get_by_text('中等图标',exact=True)).to_be_visible()
    sort.hover()
    expect(flyout.get_by_text('名称',exact=True)).to_be_visible(timeout=800)
    beside(left)
    p.hover('#deskModes')
    expect(p.locator('#modeMenu')).to_be_visible()
    expect(flyout).to_be_hidden()
    view.click()
    beside(left)
    expect(p.locator('#modeMenu')).to_be_hidden()
    p.keyboard.press('Escape')
    expect(view).to_be_focused()
    p.keyboard.press('Escape')
    for back in ['ArrowLeft','Escape']:
        p.mouse.click(940,565,button='right')
        expect(sort).to_be_visible()
        pos=menu.bounding_box()
        sort.focus()
        p.keyboard.press('ArrowRight')
        beside(pos)
        expect(menu.get_by_role('button',name='名称',exact=True)).to_be_focused(timeout=1500)
        nested=menu.bounding_box()
        assert abs(pos['x']-nested['x'])<2 and abs(pos['y']-nested['y'])<2,(pos,nested)
        p.keyboard.press(back)
        expect(sort).to_be_focused()
        p.keyboard.press('Escape')
        expect(menu).to_be_hidden()
    # Neither side has room for a second menu. Hover must never replace
    # the trigger, but deliberate activation opens a list with Back.
    p.set_viewport_size(dict(width=280,height=320))
    p.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')
    p.mouse.click(8,8,button='right')
    view.hover()
    p.wait_for_timeout(300)
    expect(view).to_be_visible()
    expect(flyout).to_be_hidden()
    view.click()
    expect(menu.locator('[data-back]')).to_be_visible()
    menu.locator('[data-back]').click()
    expect(view).to_be_focused()
    p.locator('#deskModes').press('ArrowRight')
    expect(menu.locator('[data-view-mode=tablet]')).to_be_focused()
    p.keyboard.press('ArrowLeft')
    expect(p.locator('#deskModes')).to_be_focused()
    p.keyboard.press('Escape')
    p.set_viewport_size(dict(width=320,height=200))
    p.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')
    p.mouse.click(8,8,button='right')
    view.click()
    beside(menu.bounding_box())
    assert menu.evaluate('el=>el.scrollWidth<=el.clientWidth'), 'parent clipped the trailing arrow'
    p.keyboard.press('ArrowRight')
    p.keyboard.press('End')
    expect(flyout.locator('button').last).to_be_in_viewport(ratio=.95)
    p.keyboard.press('Escape')
    expect(view).to_be_focused()
    p.keyboard.press('Escape')
    # Rapidly change the target while a closing animation is still pending.
    p.emulate_media(reduced_motion='no-preference')
    p.set_viewport_size(dict(width=960,height=580))
    p.evaluate("()=>{state.motion=true;draw()}")
    p.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')
    p.mouse.click(8,8,button='right')
    view.press('ArrowRight')
    p.keyboard.press('Escape')
    p.keyboard.press('ArrowDown')
    p.keyboard.press('ArrowRight')
    p.wait_for_timeout(300)
    expect(flyout.get_by_role('button',name='名称',exact=True)).to_be_focused()
    expect(flyout).to_be_visible()
    p.keyboard.press('ArrowLeft')
    expect(sort).to_be_focused()
    expect(flyout).to_be_hidden()
    p.keyboard.press('Escape')
    assert not errors,errors
    p.close()


def navigation(ctx,url,lite):
    p,errors=open_page(ctx,url)
    p.set_viewport_size(dict(width=780,height=368))
    p.evaluate("settings('home')")
    nav=p.locator('#studioNav')
    buttons=nav.get_by_role('button')
    for theme in ('Tablay','WinUI'):
        p.evaluate("settings('home')")
        p.locator('[name=windowsSettings]').select_option(label=theme)
        buttons.first.focus()
        p.keyboard.press('ArrowDown')
        expect(buttons.nth(1)).to_be_focused(timeout=1000)
        p.keyboard.press('End')
        expect(buttons.last).to_be_focused()
        expect(buttons.last).to_be_in_viewport(ratio=0.95)
        expect(buttons.first).to_have_attribute('aria-current','page')
        if not lite:
            assert nav.evaluate("n=>n.scrollTop>0")
        p.keyboard.press('Home')
        expect(buttons.first).to_be_focused()
        expect(buttons.first).to_be_in_viewport(ratio=0.95)
        p.keyboard.press('ArrowDown')
        p.keyboard.press('Enter')
        expect(nav.locator('[data-section=search]')).to_have_attribute('aria-current','page')
    if not lite:
        field=p.locator('#findSetting')
        field.fill('我的收藏')
        field.press('Enter')
        expect(p.locator('#studioTitle')).to_have_text('书签管理')
    assert not errors,errors
    p.close()


def status(ctx,url):
    p,errors=open_page(ctx,url)
    p.evaluate("settings('home')")
    label=p.locator('#savedLabel')
    for w,h in [(320,485),(740,385),(1060,560),(1280,680)]:
        p.set_viewport_size(dict(width=w,height=h))
        # Wait for the matchMedia handler that physically moves the field,
        # including while several other browser tests are running.
        expect(p.locator('.studioSide #findSetting')).to_have_count(int(w<=740))
        p.evaluate('document.fonts.ready.then(()=>new Promise(requestAnimationFrame))')
        def header():
            return p.evaluate("""()=>['studioTitle','studioClose','findSetting'].map(id=>{
                const el=document.getElementById(id)
                return [el.offsetWidth,el.offsetHeight,el.offsetLeft,el.offsetTop]
            })""")
        before=header()
        p.evaluate("statusText('无法保存，请检查磁盘空间。'+'verylong'.repeat(18),true)")
        expect(label).to_be_visible()
        assert header()==before,(w,before,header())
        assert label.evaluate("""el=>el.scrollWidth<=el.clientWidth+1&&
            el.getBoundingClientRect().top>=document.querySelector('.studioBar').getBoundingClientRect().bottom""")
        assert p.locator('#studioContent').evaluate("el=>el.clientHeight>=130")
        p.get_by_role('button',name='关闭提示',exact=True).click()
        expect(label).to_be_hidden()
        p.evaluate("statusText('已保存')")
        assert header()==before,(w,before,header())
        p.evaluate("statusText('未能连接到服务，请稍后重试',true); statusText('已保存')")
        expect(label).to_contain_text('未能连接')
        p.get_by_role('button',name='关闭提示',exact=True).click()
    assert not errors,errors
    p.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','lite-edge','extension']:
            lite=target.startswith('lite-')
            with isolated(pw,target.removeprefix('lite-'),ROOT/('dist/lite' if lite else 'dist')) as (ctx,url):
                if not lite:
                    menus(ctx,url)
                status(ctx,url)
                navigation(ctx,url,lite)
            print(target,'keyboard submenus, constrained status and dismissal OK')
