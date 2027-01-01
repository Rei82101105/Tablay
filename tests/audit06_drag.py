"""Interrupt free desktop gestures in a disposable offline browser."""
import sys

from directory import ROOT, expect, isolated, open_page, sync_playwright
from free_desktop import CLOCK, DATA, center, move, seed
from free_selection import glyph, names


def frames(page, count=3):
    page.evaluate("async n=>{while(n--)await new Promise(requestAnimationFrame)}", count)


def prepare(page, windows):
    seed(page)
    page.evaluate("""windows=>{
      state.windowsSettings=windows
      current().items.push({uid:'tail',name:'End',url:'https://example.invalid/end',
        pos:[.99,1],posHeight:2400})
      if(!draw())throw Error('Could not save fixture')
      window.opens=[]
      document.addEventListener('click',e=>{
        const a=e.target.closest('#pages a.launch')
        if(a&&!e.defaultPrevented){e.preventDefault();opens.push(a.member.name)}
      })
    }""", windows)
    frames(page)
    expect(page.locator('html')).to_have_attribute('data-ui', 'windows' if windows else 'modern')
    assert page.evaluate('pages.scrollHeight>2*pages.clientHeight')


def marquee(page):
    mouse = page.mouse
    before = page.evaluate(DATA)
    # Capture the pointer from empty space, then scroll far past the first row.
    move(page, 34, 338, 480, 575, False)
    page.wait_for_function("pages.scrollTop>pages.clientHeight")
    assert {'S0', 'S1'} <= names(page, 'inMarquee')
    mouse.down(button='right')
    mouse.up(button='right')
    expect(page.locator('#deskMenu')).to_be_visible()
    top = page.evaluate('pages.scrollTop')
    # A new mousemove would deliver lostpointercapture and mask the leak.
    frames(page)
    leftover = page.locator('#deskMarquee,.inMarquee').count()
    after = page.evaluate('pages.scrollTop')
    mouse.up()
    assert not leftover and after == top and not names(page), (leftover, top, after)
    page.keyboard.press('Escape')
    page.keyboard.press('Home')
    page.wait_for_function('pages.scrollTop===0')
    for event in ('blur', 'pointercancel', 'resize'):
        move(page, 34, 338, 480, 112, False)
        expect(page.locator('#deskMarquee')).to_be_visible()
        if event == 'resize':
            page.set_viewport_size(dict(width=720, height=540))
        elif event == 'blur':
            page.evaluate("window.dispatchEvent(new Event('blur'))")
        else:
            page.evaluate("""pages.dispatchEvent(new PointerEvent('pointercancel',
              {pointerId:1,bubbles:true}))""")
        frames(page)
        mouse.move(390, 420)
        expect(page.locator('#deskMarquee,.inMarquee')).to_have_count(0)
        mouse.up()
        assert not names(page) and page.evaluate(DATA) == before
    assert page.evaluate('opens.length===0&&state.page===0')


def mixed(page):
    before = page.evaluate(DATA)
    clock, link = page.locator(CLOCK), glyph(page, 'S0')
    move(page, 34, 38, 525, 412)
    expect(page.locator('.batchSelected[data-placement]')).to_have_count(1)
    assert names(page) == {'S0', 'S1'}
    page.evaluate('pages.scrollTop=100')
    frames(page)

    def positions():
        return [center(clock), center(link)]

    initial = positions()
    move(page, *center(link), page.evaluate('pages.firstChild.firstChild.metrics.stepX'), 0, False)
    frames(page)
    assert page.evaluate("document.body.classList.contains('freeMoving')")
    # Measure the widget preview separately from the final placement.
    print('mixed preview', initial, positions(), flush=True)
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    page.mouse.move(500, 310)
    page.mouse.up()
    frames(page)
    assert positions() == initial and page.evaluate(DATA) == before
    assert page.evaluate("!document.body.classList.contains('freeMoving')&&pages.scrollTop===100")


def across(page):
    before = page.evaluate(DATA)
    page.evaluate('pages.scrollTop=100')
    frames(page)
    move(page, 45, 240, 514, 110)
    assert names(page) == {'S0', 'S1'}
    link = glyph(page, 'S0')
    original = center(link)
    # Resize while the lifted pair is more than one viewport from its origin.
    move(page, *original, 60, 25, False)
    page.mouse.move(330, 909)
    page.wait_for_function('pages.scrollTop>innerHeight+100')
    for width, height in [(720, 540), (1440, 920)]:
        page.set_viewport_size(dict(width=width, height=height))
        page.wait_for_function('planeWidth===innerWidth&&planeHeight===innerHeight')
        if width == 720:
            expect(page.locator('#dragItem,.app.source')).to_have_count(0)
            page.mouse.up()
        print('resize', width, height, 'S0', center(link), 'scroll', page.evaluate('pages.scrollTop'), flush=True)
        assert names(page) == {'S0', 'S1'} and page.evaluate(DATA) == before
        assert page.evaluate('pages.scrollTop===100&&state.page===0')
    assert center(link) == original

    for action in ('blur', 'pointercancel', 'Escape', 'drop'):
        move(page, *center(link), 42, 26, False)
        expect(page.locator('#dragItem .launch')).to_have_attribute('data-count', '2')
        page.keyboard.press('PageDown')
        page.wait_for_function('sheetIndex===1&&state.page===1&&!drag.turn')
        page.mouse.move(550, 350)
        if action == 'blur':
            page.evaluate("window.dispatchEvent(new Event('blur'))")
        elif action == 'pointercancel':
            page.evaluate("""document.body.dispatchEvent(new PointerEvent('pointercancel',
              {pointerId:drag.id,bubbles:true}))""")
        elif action == 'Escape':
            page.keyboard.press(action)
        if action != 'drop':
            page.mouse.move(580, 380)
            expect(page.locator('#dragItem,.app.source')).to_have_count(0)
        page.mouse.up()
        frames(page)
        if action != 'drop':
            assert page.evaluate('state.page===0&&sheetIndex===0&&pages.scrollTop===100')
            assert names(page) == {'S0', 'S1'} and page.evaluate(DATA) == before, (action, names(page))
        else:
            assert page.evaluate('state.page===1&&sheetIndex===1&&pages.scrollTop===0')
            assert page.evaluate('current().items.map(t=>t.name).sort()') == ['S0', 'S1', 'S21']
            assert not names(page)
    page.keyboard.press('Control+z')
    assert page.evaluate(DATA) == before and page.evaluate('state.page===0&&sheetIndex===0')
    link.click(modifiers=['Control'])
    assert names(page) == {'S0'}
    page.keyboard.press('PageDown')
    assert not names(page) and page.evaluate('state.page===1&&opens.length===0')
    glyph(page, 'S21').click()
    assert page.evaluate('opens') == ['S21']


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge']:
            with isolated(pw, target, ROOT / 'dist') as (ctx, url):
                for check in (marquee, mixed, across):
                    page, errors = open_page(ctx, url)
                    prepare(page, check is not marquee)
                    check(page)
                    assert not errors, errors
                    page.close()
                    print(target, check.__name__, 'OK', flush=True)
