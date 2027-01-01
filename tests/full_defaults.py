"""Full starts minimal with both Start inputs, stable wide columns and explicit opt-outs."""
import sys
from playwright.sync_api import sync_playwright, expect
from integration import ROOT, isolated


def check(ctx, url):
    p = ctx.new_page()
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.set_default_timeout(5000)
    p.set_viewport_size(dict(width=2002, height=1107))
    p.goto(url)
    p.wait_for_function('ready')
    flags = p.evaluate('Object.fromEntries(Core.plugins.map(m=>[m.id,enabled(m.id)]))')
    assert len(flags) == 8 and 'music' not in flags and all(flags.values()), flags
    assert p.evaluate("state.onlineIcons && !state.linkedBar && currentStyleId()==='minimal'")
    expect(p.locator('#tileStart')).to_be_visible()
    p.locator('#tileStart').click()
    board = p.locator('.t-board')
    expect(board).to_be_visible()
    assert p.locator('.t-column:has(.t-section)').count() == 4
    initial = p.evaluate('state.desktopData.tiles')
    p.keyboard.down('Control')
    p.keyboard.press('Meta')
    expect(board).to_have_count(0)
    assert p.evaluate("currentStyleId()==='minimal'")
    p.keyboard.press('Meta')
    p.keyboard.up('Control')
    expect(board).to_be_visible()
    for width, height, count in [(1700,740,4),(1700,1080,4),(2002,1107,4),(2048,1097,4),(390,780,1),(2002,1107,4)]:
        p.set_viewport_size(dict(width=width, height=height))
        p.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
        expect(p.locator('.t-column:has(.t-section)')).to_have_count(count)
        assert p.evaluate('state.desktopData.tiles') == initial
    p.locator('#tileStart').click()
    expect(board).to_have_count(0)
    p.evaluate("()=>view(true,'tablet')")
    assert p.evaluate("""() => !state.snapGrid && !current().autoArrange &&
        Core.desktopFor('tablet').name==='桌面'""")
    # Fit every whole column, sharing the remainder between both margins.
    # A full-width plane with a partial column on the right is not centred.
    grid=p.evaluate("""() => {
        const plane=pages.firstElementChild.firstElementChild
        const r=plane.getBoundingClientRect(),m=plane.metrics
        return [m.cols, r.left, innerWidth-r.right, r.width, m.stepX, m.w, innerWidth]
    }""")
    cols,left,right,width,pitch,icon,viewport=grid
    assert cols==22 and abs(left-right)<.5 and left>=10,grid
    assert width==(cols-1)*pitch+icon and width<=viewport-20<width+pitch,grid
    p.locator('#tileStart').click()
    expect(board).to_be_visible()
    assert p.evaluate("JSON.parse(readDesktop()).layout==='tablet'")
    p.keyboard.press('Escape')
    expect(board).to_have_count(0)
    assert p.evaluate("currentStyleId()==='tablet'")
    p.locator('#tileStart').click()
    expect(board).to_be_visible()
    # Click empty padding and the space below the groups. Neither dismisses Start.
    for x,y in [(82,24), (1000,1050), (82,24)]:
        assert p.evaluate("([x,y])=>document.elementFromPoint(x,y).matches('.t-scroll,.t-board,.t-column,.t-grid,.t-section')", [x,y])
        p.mouse.click(x,y)
        assert p.evaluate("requestedStyleId()==='tiles'")
        expect(board).to_be_visible()
    p.locator('#tileStart').click()
    expect(board).to_have_count(0)
    assert p.evaluate("currentStyleId()==='tablet'")
    p.evaluate("()=>settings('home')")
    expect(p.locator('#layoutStyles [data-style=tiles]')).to_have_attribute('aria-pressed','false')
    assert p.evaluate('tileMenuOnly()')
    p.click('#studioClose')
    p.evaluate("()=>settings('tiles')")
    mode=p.locator('input[aria-label=仅作为开始菜单]')
    expect(mode).to_be_checked()
    mode.uncheck()
    p.locator('.t-activate').click()
    expect(board).to_be_visible()
    p.reload()
    expect(board).to_be_visible()
    p.click('.t-rail [aria-label=设置]')
    expect(mode).not_to_be_checked()
    mode.check()
    p.click('#studioClose')
    p.reload()
    expect(p.locator('body.painted')).to_be_attached()
    assert p.evaluate("currentStyleId()==='tablet'")
    p.evaluate("()=>view(false)")
    p.evaluate("()=>{state.onlineIcons=false; for (const id of ['tiles','omni','bookmarks']) Core.setEnabled(state,id,false); draw()}")
    p.reload()
    p.wait_for_function('ready')
    assert p.evaluate("!state.onlineIcons && !state.bookmarks && !state.omni && !enabled('tiles')")
    expect(p.locator('#tileStart')).to_have_count(0)
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge']:
            with isolated(pw, target, ROOT / 'dist') as args:
                check(*args)
                print(target, 'Full defaults, shortcuts, wide layout and saved overrides OK')
