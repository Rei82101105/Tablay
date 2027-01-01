"""Folder arrangement and extraction with real pointer events in isolated browsers.

Run after building Full with python -B -X utf8 tests/tile_folder_drag.py [edge firefox extension].
"""
import sys

from playwright.sync_api import expect, sync_playwright

from directory import open_page
from integration import ROOT, isolated
from tile_drag_workflow import center, pin, settle, start


def seed(p, nested=False, motion=False):
    p.emulate_media(reduced_motion='no-preference' if motion else 'reduce')
    p.evaluate("""async ([nested,motion])=>{
        await view(true,'tablet')
        Core.setEnabled(state,'tiles',true)
        state.tileDesktopPinned=true
        state.motion=motion
        const site=name=>({name,id:'github',uid:Core.uid(),url:'https://github.com/example/'+name})
        const folder=(name,...items)=>({name,uid:Core.uid(),items})
        const [a,b,c,d,e,f,g,h]=[...'ABCDEFGH'].map(site)
        const first=nested?[folder('原目录',a,b,folder('子目录',c,d))]:[a,b,c,d]
        const second=[e,f,g,h]
        const group=(name,items)=>({name,pins:items.map(({uid})=>({uid,size:'m'}))})
        state.pages=[folder('网页',...first,...second)]
        state.page=0
        state.desktopData={tiles:JSON.stringify({
          auto:false,size:100,columns:4,searchCard:'off',timeCard:'off',
          groups:[group('左',first),group('右',second)]
        })}
        await view(true,'tiles')
    }""", [nested, motion])
    expect(p.locator('.t-column')).to_have_count(2)
    settle(p)
    return p.evaluate('state.pages')


def generated(p, motion):
    original = seed(p, motion=motion)
    start(p, 'B', center(pin(p, 'A')))
    expect(p.locator('.t-join[aria-label="A"]')).to_have_count(1)
    p.mouse.up()
    folder = p.locator('.t-section > .t-grid > .t-pin[aria-expanded]')
    nested = p.locator('.t-content > .t-grid')
    expect(folder).to_have_attribute('aria-expanded', 'true')
    expect(nested.locator('.t-pin')).to_have_count(2)
    settle(p)
    a = center(pin(p, 'A'))
    b = center(pin(p, 'B'))
    assert abs(a[0]+104-b[0]) < 1 and abs(a[1]-b[1]) < 1
    saved = p.evaluate('readDesktop()')
    board_target = p.locator('.t-column').first.locator('.t-section > .t-grid > .t-target')
    for cancel in (True, False):
        start(p, 'B', (a[0], a[1]+104))
        expect(nested.locator('.t-target')).to_be_visible()
        expect(p.locator('.t-drop-bar')).to_be_hidden()
        assert p.evaluate('readDesktop()') == saved
        if cancel:
            # With the last row shared by two items, the first downward
            # step reserves a folder row. Another step must reach the board
            # before the new-group zone, even at the bottom of the column.
            p.mouse.move(a[0], a[1]+208, steps=5)
            expect(board_target).to_be_visible()
            expect(p.locator('.t-drop-bar')).to_be_hidden()
            p.mouse.move(a[0], a[1]+270)
            expect(p.locator('.t-drop-bar')).to_be_visible()
            p.mouse.move(a[0], a[1]+208)
            expect(board_target).to_be_visible()
            p.keyboard.press('Escape')
        p.mouse.up()
        settle(p)
        expect(folder).to_have_attribute('aria-expanded', 'true')
        if cancel:
            assert p.evaluate('readDesktop()') == saved
            assert center(pin(p, 'B')) == b
    assert center(pin(p, 'B')) == (a[0], a[1]+104)
    p.reload()
    expect(folder).to_be_visible()
    settle(p)
    folder.click()
    expect(nested.locator('.t-pin')).to_have_count(2)
    settle(p)
    assert center(pin(p, 'B')) == (a[0], a[1]+104)
    # Drag the lower site out to the first row below the open folder. Keep
    # both the hidden folder and the pointer's actual decoded image intact.
    saved = p.evaluate('readDesktop()')
    pin(p, 'B').evaluate("b=>window.draggedIcon=b.querySelector('img')")
    for cancel in (True, False):
        dest = (a[0]+208, a[1]+208)
        start(p, 'B', dest)
        expect(board_target).to_be_visible()
        assert p.evaluate('readDesktop()') == saved
        if cancel:
            p.keyboard.press('Escape')
        p.mouse.up()
        settle(p)
        if cancel:
            expect(folder).to_have_attribute('aria-expanded', 'true')
            assert p.evaluate('readDesktop()') == saved
            assert center(pin(p, 'B')) == (a[0], a[1]+104)
    expect(nested).to_have_count(0)
    expect(folder).to_have_attribute('aria-expanded', 'false')
    expect(folder.locator('.is-folder i')).to_have_count(1)
    expect(pin(p, 'B')).to_be_visible()
    assert pin(p, 'B').evaluate("b=>b.querySelector('img')===draggedIcon")
    assert abs(center(pin(p,'B'))[0]-center(pin(p,'C'))[0])<1
    assert abs(center(pin(p,'B'))[1]-center(pin(p,'C'))[1]-104)<1
    p.reload()
    expect(folder).to_be_visible()
    settle(p)
    folder.click()
    expect(nested.locator('.t-pin')).to_have_count(1)
    settle(p)
    # Releasing on the source folder cancels. A second drag to the right
    # column removes the now-empty local folder and leaves the other pins.
    saved = p.evaluate('readDesktop()')
    start(p, 'A', center(folder))
    p.mouse.up()
    settle(p)
    assert p.evaluate('readDesktop()') == saved
    expect(nested.locator('.t-pin')).to_have_count(1)
    x,y = center(pin(p, 'G'))
    start(p, 'A', (x, y+62))
    expect(p.locator('.t-column').last.locator('.t-target')).to_be_visible()
    p.mouse.up()
    settle(p)
    expect(folder).to_have_count(0)
    expect(nested).to_have_count(0)
    expect(p.locator('.t-column').last.locator('[aria-label=A]')).to_be_visible()
    expect(p.locator('.t-board .t-pin')).to_have_count(8)
    assert p.evaluate('JSON.parse(state.desktopData.tiles).folders.length') == 0
    p.reload()
    expect(p.locator('.t-board .t-pin')).to_have_count(8)
    assert p.evaluate('state.pages') == original


def direct_transfer(p):
    original = seed(p, motion=True)
    # Move a child directly on top of a site in the next column. No need to
    # park it in an empty board cell first, even with an expanded source.
    start(p, 'B', center(pin(p, 'A')), 1)
    p.mouse.up()
    settle(p)
    labels = p.locator('.t-content .t-label')
    expect(labels).to_have_text(['A','B'])
    saved = p.evaluate('readDesktop()')
    start(p, 'B', center(pin(p,'E')), 1)
    expect(p.locator('.t-join')).to_have_attribute('aria-label','E')
    p.keyboard.press('Escape')
    p.mouse.up()
    settle(p)
    assert p.evaluate('readDesktop()') == saved
    start(p, 'B', center(pin(p,'E')), 1)
    expect(p.locator('.t-join')).to_have_attribute('aria-label','E')
    p.mouse.up()
    settle(p)
    expect(labels).to_have_text(['E','B'])
    folders = p.locator('.t-board .t-pin[aria-expanded]')
    expect(folders).to_have_count(2)
    folders.first.click()
    settle(p)
    start(p, 'A', center(folders.last), 1)
    p.mouse.up()
    settle(p)
    expect(folders).to_have_count(1)
    expect(labels).to_have_text(['E','B','A'])
    p.reload()
    folders.first.click()
    expect(labels).to_have_text(['E','B','A'])
    assert p.evaluate('state.pages') == original


def imported(p):
    original = seed(p, nested=True)
    for phase in (0, 1):
        pin(p, '原目录').click()
        pin(p, '子目录').click()
        labels = p.locator('.t-content .t-pin .t-label')
        if phase:
            expect(labels).to_have_text(['D'])
            break
        expect(labels).to_have_text(['C', 'D'])
        x, y = center(pin(p, 'H'))
        start(p, 'C', (x, y+62))
        expect(p.locator('.t-column').last.locator('.t-target')).to_be_visible()
        p.mouse.up()
        expect(p.locator('.t-content')).to_have_count(0)
        p.reload()
        expect(p.locator('.t-column').last.locator('[aria-label=C]')).to_be_visible()
    assert p.evaluate('state.pages') == original


def check(ctx, url):
    p, errors = open_page(ctx, url)
    for motion in (False, True):
        generated(p, motion)
    direct_transfer(p)
    imported(p)
    expect(p.locator('.t-moving,.t-ghost,.t-drop-bar,.t-spacer,.t-target,.t-join-preview')).to_have_count(0)
    assert not errors, errors
    p.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge', 'firefox', 'extension']:
            with isolated(pw, target, ROOT / 'dist') as (ctx, url):
                check(ctx, url)
            print(target, 'folder placement and extraction OK')
