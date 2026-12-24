"""Resize widgets on the live new tab, including a reversed directory layout."""
import sys
from directory import ROOT, isolated, open_page, sync_playwright, expect
from grid import check_obstacles, geometry


def point(p, part, edge):
    handle = p.locator(f'{part} > .sizeEdge.{edge}')
    handle.hover()
    rect = handle.bounding_box()
    return rect['x'] + rect['width']/2, rect['y'] + rect['height']/2


def resize(p, part, edge, dx, dy, cancel=False):
    x, y = point(p, part, edge)
    before = p.evaluate("localStorage.getItem(storeKey)")
    p.mouse.down()
    p.mouse.move(x + dx, y + dy, steps=6)
    assert p.evaluate("localStorage.getItem(storeKey)") == before
    assert p.locator(part).evaluate("el=>getComputedStyle(el,'::after').opacity") == '1'
    if cancel:
        p.keyboard.press('Escape')
    p.mouse.up()
    expect(p.locator('.sizing')).to_have_count(0)
    if cancel:
        assert p.evaluate("localStorage.getItem(storeKey)") == before
    return p.evaluate('state.minimal')


def check(ctx, url):
    p, errors = open_page(ctx, url)
    p.set_viewport_size(dict(width=1440, height=900))
    p.evaluate("state.motion=false")
    initial = p.evaluate('state.minimal')
    p.fill('#q', 'c语言')
    expect(p.locator('#suggest')).to_be_visible()
    new = resize(p, 'form', 'w', -90, 0)
    assert new['searchWidth'] == 780 and new['searchHeight'] == 46, new
    expect(p.locator('#q')).to_have_value('c语言')
    new = resize(p, 'form', 'se', -40, 11)
    assert new['searchWidth'] == 700 and new['searchHeight'] == 68, new
    assert resize(p, 'form', 'n', 0, -10, True) == new
    assert p.locator('form').bounding_box()['height'] == 68
    new = resize(p, '#clock', 'e', 75, 0)
    assert new['timeSize'] > 110 and new['dateSize'] > 20, new
    assert not p.evaluate('state.full')
    p.reload()
    p.wait_for_function('ready')
    assert p.evaluate('state.minimal') == new
    p.mouse.dblclick(*point(p, '#clock', 's'))
    assert not p.evaluate('state.full')
    p.mouse.dblclick(*point(p, 'form', 'e'))
    assert p.evaluate('state.minimal') == initial
    p.evaluate("""async()=>{
        Object.assign(state.desktopPosition,{clockY:19,searchY:8})
        await view(true,'directory')
    }""")
    expect(p.locator('#directory')).to_be_visible()
    assert resize(p, 'form', 's', 0, 65)['searchHeight'] == 100
    assert resize(p, '#clock', 'w', -300, 0)['timeSize'] == 240
    bar, clock, directory = [p.locator(s).bounding_box() for s in ('form','#clock','#directory')]
    assert bar['y']+bar['height'] <= clock['y']
    assert clock['y']+clock['height'] <= directory['y']
    assert resize(p, '#clock', 'e', -310, 0)['timeSize'] == 32
    assert resize(p, 'form', 'e', -300, 0)['searchWidth'] == 280
    p.set_viewport_size(dict(width=360, height=560))
    resize(p, 'form', 'w', -32, 0)
    bar = p.locator('form').bounding_box()
    assert bar['x'] > 0 and bar['x']+bar['width'] < 360 and bar['width'] == 334, bar
    # Simulate a release outside the window. The next move is already unpressed.
    x, y = point(p, 'form', 'e')
    p.evaluate("window.addEventListener('pointerdown',e=>window.testId=e.pointerId,{once:true,capture:true})")
    p.mouse.down()
    p.mouse.move(x-15, y)
    p.evaluate("""() => {
        const edge=document.querySelector('form .sizeEdge.e')
        edge.dispatchEvent(new PointerEvent('pointermove',{pointerId:window.testId,buttons:0,bubbles:true}))
    }""")
    expect(p.locator('.sizing')).to_have_count(0)
    p.mouse.up()
    assert p.evaluate("state.minimal.searchWidth") == 304
    p.click('#engine')
    expect(p.locator('#engineRow')).to_be_visible()
    p.keyboard.press('Escape')
    p.click('#clock')
    p.wait_for_function('!state.full')
    p.set_viewport_size(dict(width=1920, height=1080))
    p.evaluate("()=>view(true,'tablet')")
    expect(p.locator('#pages .plane').first).to_be_visible()
    resize(p, 'form', 'e', 530, 0)
    resize(p, '#clock', 'e', 160, 0)
    check_obstacles(geometry(p))
    assert p.evaluate("layoutKey===gridKey(desktopGrid())")
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome','firefox','extension']:
            with isolated(pw, target, ROOT/'dist') as (ctx, url):
                check(ctx, url)
                print(target, 'widget resizing OK')
