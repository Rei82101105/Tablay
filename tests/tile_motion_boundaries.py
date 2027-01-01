"""Real pointer checks at the edges of a folder, group and column.

Run with python -X utf8 tests/tile_motion_boundaries.py [edge firefox extension].
"""
import sys

from playwright.sync_api import expect, sync_playwright

from directory import open_page
from integration import ROOT, isolated


def seed(p, case):
    p.emulate_media(reduced_motion='no-preference')
    p.evaluate("""async scenario=>{
      await view(true,'tablet')
      Core.setEnabled(state,'tiles',true)
      state.tileDesktopPinned=true
      state.motion=true
      const site=name=>({uid:Core.uid(),name,url:'https://example.org/'+name})
      const folder={uid:Core.uid(),name:'Folder',items:Array.from({length:11},(_,i)=>site('Nested'+i))}
      let items=[site('A'),folder,site('C'),site('D'),site('E'),site('F')]
      let groups
      if(scenario==='single_tile_header'||scenario==='short_lane'){
        const long=scenario==='short_lane'
        const right=Array.from({length:long?48:4},(_,i)=>site('Right'+i))
        items=[items[0],...right]
        const pin=item=>({uid:item.uid,size:'m'})
        groups=[{name:'First',pins:[pin(items[0])],lane:0},
                {name:'Second',pins:right.map(pin),lane:long?1:0}]
      }
      state.pages=[{uid:Core.uid(),name:'Sites',items}]
      state.page=0
      state.desktopData={tiles:JSON.stringify({
        // Boundary cases below need 100px square tiles on a 104px pitch.
        sitePreset:'m',
        timeCard:'off',searchCard:'off',auto:false,size:100,columns:4,groups,
        lanes:scenario==='single_tile_header'?1:0
      })}
      await view(true,'tiles')
    }""", case.__name__)
    expect(p.locator('.t-board .t-column')).to_have_count(2 if case is short_lane else 1)
    settle(p)
    return p.evaluate('state.pages')


def settle(p):
    p.wait_for_function("""()=>!document.querySelector('.t-board').getAnimations({subtree:true})
        .some(a=>a.playState==='running')""")


def tile(p, name):
    return p.locator(f'.t-board .t-pin[aria-label="{name}"]')


def drag(p, name, x, y):
    tile(p, name).hover()
    p.mouse.down()
    p.mouse.move(x, y, steps=8)
    expect(p.locator('.t-ghost')).to_be_visible()


def expanded_folder(p):
    tile(p, 'Folder').click()
    contents = p.locator('.t-board .t-content .t-pin')
    expect(contents).to_have_count(11)
    settle(p)
    before = tile(p, 'E').bounding_box()
    saved = p.evaluate('readDesktop()')
    # The 12px movement starts dragging, but does not cross a half-cell.
    for cancel in [False, True]:
        drag(p, 'E', before['x'] + 62, before['y'] + 50)
        if cancel:
            p.keyboard.press('Escape')
        p.mouse.up()
        settle(p)
        expect(p.locator('.t-section')).to_have_count(1)
        expect(contents).to_have_count(11)
        expect(tile(p, 'Folder')).to_have_attribute('aria-expanded', 'true')
        assert tile(p, 'E').bounding_box() == before
        assert p.evaluate('readDesktop()') == saved


def new_group(p):
    column = p.locator('.t-board .t-column').first
    lane = column.bounding_box()
    # Drag well past the last row. The new group starts in the third medium slot.
    left = lane['x'] + 2 * 104
    drag(p, 'E', left + 50, lane['y'] + lane['height'] + 250)
    expect(p.locator('.t-drop-bar')).to_be_visible()
    start = p.locator('.t-ghost').bounding_box()['y']
    p.evaluate("""()=>document.addEventListener('pointerup',()=>{
      window.dropFrames=[]
      function sample(){
        const tile=document.querySelector('.t-board .t-pin[aria-label=E]')
        window.dropFrames.push(tile.getBoundingClientRect().y)
        if(tile.getAnimations().some(a=>a.playState==='running'))requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
    },{once:true})""")
    p.mouse.up()
    expect(column.locator('.t-section')).to_have_count(2)
    p.wait_for_function('()=>window.dropFrames?.length')
    settle(p)
    final = tile(p, 'E').bounding_box()
    frames = p.evaluate('window.dropFrames')
    assert abs(final['x'] - left) <= 1, (left, final)
    assert start - final['y'] > 100, (start, final)
    assert any(final['y'] + 1 < y < start - 1 for y in frames), (start, frames, final)
    expect(column.locator('.t-section').last.locator('.t-pin')).to_have_attribute('aria-label', 'E')


def new_column(p):
    columns = p.locator('.t-board .t-column')
    origin = tile(p, 'A').bounding_box()
    drag(p, 'E', 1300, origin['y'] + 50)
    p.mouse.up()
    settle(p)
    expect(columns).to_have_count(2)
    expect(columns.last.locator('.t-pin')).to_have_attribute('aria-label', 'E')
    # Edit the folded first column, save and reload before returning to the wide view.
    p.set_viewport_size(dict(width=580, height=900))
    expect(columns).to_have_count(1)
    expect(columns.first.locator('.t-section')).to_have_count(2)
    grid = columns.first.locator('.t-section > .t-grid').first.bounding_box()
    drag(p, 'A', grid['x'] + 2 * 104 + 50, grid['y'] + 104 + 50)
    p.mouse.up()
    settle(p)
    p.reload()
    p.wait_for_function('ready')
    expect(columns).to_have_count(1)
    p.set_viewport_size(dict(width=1440, height=900))
    expect(columns).to_have_count(2)
    settle(p)
    expect(columns.last.locator('.t-pin')).to_have_attribute('aria-label', 'E')
    grid = columns.first.locator('.t-section > .t-grid').first.bounding_box()
    pin = tile(p, 'A').bounding_box()
    assert abs(pin['x'] - grid['x'] - 208) <= 1 and abs(pin['y'] - grid['y'] - 104) <= 1, (pin, grid)


def single_tile_header(p):
    sections = p.locator('.t-board .t-section')
    head = sections.first.locator('.t-head').bounding_box()
    before = p.evaluate('readDesktop()')
    drag(p, 'A', head['x'] + 50, head['y'] + 22)
    p.mouse.up()
    settle(p)
    expect(sections.locator('.t-header')).to_have_text(['First', 'Second'])
    expect(sections.first.locator('.t-pin')).to_have_attribute('aria-label', 'A')
    assert p.evaluate('readDesktop()') == before


def short_lane(p):
    columns = p.locator('.t-board .t-column')
    expect(columns).to_have_count(2)
    scroll = p.locator('.t-scroll')
    scroll.evaluate('el=>el.scrollTop=500')
    left = columns.first.bounding_box()
    assert left['y'] + left['height'] < 0, left
    drag(p, 'Right29', left['x'] + 50, 450)
    p.mouse.up()
    settle(p)
    expect(columns.first.locator('.t-section')).to_have_count(2)
    expect(columns.first.locator('.t-section').last.locator('.t-pin')).to_have_attribute('aria-label', 'Right29')
    pin, bounds = tile(p, 'Right29').bounding_box(), scroll.bounding_box()
    assert bounds['y'] <= pin['y'] and pin['y'] + pin['height'] <= bounds['y'] + bounds['height'], (pin, bounds)


def check(ctx, url):
    p, errors = open_page(ctx, url)
    for case in [expanded_folder, new_group, new_column, single_tile_header, short_lane]:
        original = seed(p, case)
        case(p)
        expect(p.locator('.t-ghost,.t-drop-bar,.t-spacer,.t-moving')).to_have_count(0)
        assert p.evaluate('state.pages') == original
        assert not errors, errors
    p.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge', 'firefox', 'extension']:
            with isolated(pw, target, ROOT / 'dist') as (ctx, url):
                check(ctx, url)
            print(target, 'tile motion boundaries OK')
