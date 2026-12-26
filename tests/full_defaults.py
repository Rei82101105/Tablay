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
    assert len(flags) == 9 and all(on == (key != 'music') for key, on in flags.items()), flags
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
