"""Exercise half-cell placement with real mouse events in an isolated Tablay build.

Run with python -X utf8 tests/tile_free_move.py [edge firefox extension].
"""

import sys

from playwright.sync_api import expect, sync_playwright

from integration import ROOT, isolated


# Four 100px tiles with 4px gaps give eight half-cells at a pitch of 52px.
PITCH = 52


def check(ctx, url):
    p = ctx.pages[0] if ctx.pages else ctx.new_page()
    p.set_default_timeout(4500)
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.goto(url)
    p.wait_for_function('ready')
    p.evaluate("""async()=>{
      await view(true,'tablet')
      Core.setEnabled(state,'tiles',true)
      state.tileDesktopPinned=true
      state.motion=false
      const group=(name,names)=>({uid:Core.uid(),name,items:[...names].map(name=>
        ({uid:Core.uid(),name,url:'https://example.org/'+name}))})
      state.pages=[group('Left','ABCDEF'),group('Right','GHIJKL')]
      state.page=0
      state.desktopData={tiles:JSON.stringify({
        timeCard:'off',searchCard:'off',auto:false,size:100,columns:4,sitePreset:'m'
      })}
      await view(true,'tiles')
    }""")
    original = p.evaluate('state.pages')
    columns = p.locator('.t-board .t-column')
    expect(columns).to_have_count(2)

    def tile(name):
        return p.locator(f'.t-board .t-pin[aria-label="{name}"]')

    def grid(lane):
        return columns.nth(lane).locator('.t-section > .t-grid').first

    def drag(name, lane, x, y):
        tile(name).hover()
        pin = tile(name).bounding_box()
        box = grid(lane).bounding_box()
        p.mouse.down()
        p.mouse.move(box['x'] + x * PITCH + pin['width'] / 2,
                     box['y'] + y * PITCH + pin['height'] / 2, steps=6)

    def layout():
        # Read actual positions, including any holes, without inspecting saved coordinates.
        return columns.evaluate_all("""lanes=>Object.fromEntries(lanes.flatMap((lane,i)=>{
          const grid=lane.querySelector('.t-section > .t-grid')
          const origin=grid.getBoundingClientRect()
          return [...grid.querySelectorAll(':scope > .t-pin')].map(pin=>{
            const box=pin.getBoundingClientRect()
            return [pin.getAttribute('aria-label'),[i,Math.round(box.x-origin.x),Math.round(box.y-origin.y)]]
          })
        }))""")

    def place(name, lane, x, y):
        before = layout()
        drag(name, lane, x, y)
        p.mouse.up()
        expected = {**before, name: [lane, PITCH * x, PITCH * y]}
        actual = layout()
        assert actual == expected, {key: (expected.get(key), actual.get(key))
                                    for key in expected.keys() | actual.keys()
                                    if expected.get(key) != actual.get(key)}

    tile('L').click(button='right')
    p.click('.t-branch[aria-label=调整大小]')
    p.click('.t-sizes [data-size=s]')
    assert tile('L').bounding_box()['width'] == 48
    assert tile('A').bounding_box()['width'] == 100
    assert layout()['A'] == [0, 0, 0]
    place('A', 0, 4, 2)  # Don't compact the row we left.
    place('A', 1, 6, 2)  # Keep a hole between the old last tile and A.
    place('L', 0, 5, 3)  # Small tiles snap to odd half-cells too.

    saved = p.evaluate('readDesktop()')
    sparse = layout()

    # Hover over an occupied cell, move away and back, then cancel mid-preview.
    neighbor = tile('B').bounding_box()

    def displaced(moved):
        p.wait_for_function("""([x,y,moved])=>{
          const b=document.querySelector('.t-board .t-pin[aria-label=B]').getBoundingClientRect()
          const delta=Math.hypot(b.x+b.width/2-x,b.y+b.height/2-y)
          return moved ? delta>40 : delta<1
        }""", arg=[neighbor['x'] + 50, neighbor['y'] + 50, moved])

    drag('C', 0, 1, 0)
    displaced(True)
    p.mouse.move(neighbor['x'] + 50 - 2 * PITCH, neighbor['y'] + 50)
    displaced(False)
    p.mouse.move(neighbor['x'] + 50 - PITCH, neighbor['y'] + 50)
    displaced(True)
    assert p.evaluate('readDesktop()') == saved
    p.keyboard.press('Escape')
    p.mouse.up()
    expect(p.locator('.t-moving,.t-ghost,.t-drop-bar')).to_have_count(0)
    assert layout() == sparse
    assert p.evaluate('readDesktop()') == saved
    p.reload()
    p.wait_for_function('ready')
    expect(tile('A')).to_be_visible()
    assert layout() == sparse

    # The area below the lane creates a new group directly, without a footer button.
    lane = columns.first.bounding_box()
    tile('B').hover()
    p.mouse.down()
    p.mouse.move(lane['x'] + 50, lane['y'] + lane['height'] + 150, steps=8)
    expect(p.locator('.t-drop-bar')).to_be_visible()
    expect(p.locator('.t-scroll .t-new')).to_have_count(0)
    p.mouse.up()
    groups = columns.first.locator('.t-section')
    expect(groups).to_have_count(2)
    expect(groups.last.locator('.t-pin')).to_have_attribute('aria-label', 'B')
    expect(p.locator('.t-board .t-pin')).to_have_count(12)
    assert p.evaluate('state.pages') == original
    assert not errors, errors
    p.close()


def check_motion(ctx, url):
    """A crowded row opens as one unit, returns, then settles at a half step."""
    p = ctx.new_page()
    p.set_default_timeout(6000)
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.emulate_media(reduced_motion='no-preference')
    p.goto(url)
    p.wait_for_function('ready')
    p.evaluate("""async()=>{
      await view(true,'tablet')
      Core.setEnabled(state,'tiles',true)
      state.tileDesktopPinned=true
      state.motion=true
      const items=[...'ABCDEFGHIJKL'].map(name=>({uid:Core.uid(),name,url:'https://test.example/'+name}))
      state.pages=[{uid:Core.uid(),items}]
      state.page=0
      state.desktopData={tiles:JSON.stringify({timeCard:'off',searchCard:'off',auto:false,size:100,
        groups:[{name:'Demo',pins:items.map(it=>({uid:it.uid,size:'m'}))}]})}
      await view(true,'tiles')
    }""")
    board = p.locator('.t-board')
    def tile(name):
        return board.locator(f'.t-pin[aria-label="{name}"]')

    def center(name):
        r = tile(name).bounding_box()
        return r['x'] + r['width'] / 2, r['y'] + r['height'] / 2

    def settled():
        p.wait_for_function("""() => !document.querySelector('.t-board')
          .getAnimations({subtree:true}).some(a=>a.playState==='running')""")

    def row_positions():
        return board.evaluate("""b=>Object.fromEntries([...b.querySelectorAll('.t-pin')].map(el=>{
            const r=el.getBoundingClientRect()
            return [el.getAttribute('aria-label'),[r.left+r.width/2,r.top+r.height/2]]
        }))""")

    settled()
    saved=p.evaluate('readDesktop()')
    before=row_positions()
    x,y=before['E']
    tile('L').hover()
    p.mouse.down()
    p.evaluate("""()=>document.addEventListener('pointermove',()=>{
      const b=document.querySelector('.t-board .t-pin[aria-label=E]')
      const coords=()=>{const r=b.getBoundingClientRect();return r.top+r.height/2}
      window.framesY=[]
      function sample(){
        framesY.push(coords())
        if(framesY.length<80&&(Math.abs(framesY.at(-1)-framesY[0])<1||b.getAnimations().some(a=>a.playState==='running')))requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
    },{once:true})""")
    p.mouse.move(x + PITCH, y)
    p.wait_for_function('()=>window.framesY?.some(y=>y>framesY[0]+2)')
    settled()
    frames = p.evaluate('window.framesY')
    assert any(y+2<value<y+102 for value in frames), frames
    after=row_positions()
    for name in 'EFGHIJK':
        dx,dy=[after[name][i]-before[name][i] for i in range(2)]
        assert abs(dx)<1 and abs(dy-104)<1, (name,dx,dy)
    expect(p.locator('.t-drop-bar')).to_be_hidden()
    assert p.evaluate('readDesktop()') == saved
    # Cross the row boundary repeatedly before any preceding slide completes.
    for _ in range(3):
        p.mouse.move(*before['L'])
        p.mouse.move(x + PITCH, y)
    p.mouse.move(*before['L'])
    settled()
    for name,point in row_positions().items():
        assert max(abs(a-b) for a,b in zip(point,before[name]))<1, (name,point,before[name])
    # Interrupt an occupied preview, release between grid lines and check the saved location.
    p.mouse.move(x + PITCH, y)
    p.mouse.move(x + PITCH + 16, y)
    p.mouse.up()
    settled()
    u,v=center('L')
    assert abs(u-x-PITCH)<1 and abs(v-y)<1, (x,y,u,v)
    expect(p.locator('.t-moving,.t-ghost,.t-drop-bar,.t-spacer')).to_have_count(0)
    final=row_positions()
    p.reload()
    p.wait_for_function('ready')
    expect(tile('L')).to_be_visible()
    settled()
    assert row_positions()==final
    assert not errors, errors
    p.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge', 'firefox', 'extension']:
            with isolated(pw, target, ROOT / 'dist') as (ctx, url):
                check(ctx, url)
                check_motion(ctx, url)
            print(target, 'free tile movement OK')
