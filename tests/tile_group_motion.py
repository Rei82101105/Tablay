"""Native group drag, live lane spacing and persisted order on an isolated build.

Run with python -X utf8 tests/tile_group_motion.py [edge firefox extension].
"""

import sys

from playwright.sync_api import expect, sync_playwright

from directory import open_page
from integration import ROOT, isolated


def check(ctx, url):
    p, errors = open_page(ctx, url)
    p.emulate_media(reduced_motion='no-preference')
    p.evaluate("""async()=>{
      await view(true,'tablet')
      Core.setEnabled(state,'tiles',true)
      state.tileDesktopPinned=true
      state.motion=true
      const page={uid:Core.uid(),name:'Sites',items:[]}
      const group=(lane,name,letters)=>({lane,name,pins:[...letters].map(name=>{
        const uid=Core.uid()
        page.items.push({uid,name,url:'https://example.org/'+name})
        return {uid,size:'m'}
      })})
      const groups=[group(0,'Top','ABCD'),group(0,'Tools','EFGHI'),group(0,'Bottom','JKL'),
                    group(1,'Media','MNO'),group(1,'Work','PQR')]
      state.pages=[page]
      state.page=0
      state.desktopData={tiles:JSON.stringify({
        timeCard:'off',searchCard:'off',auto:false,size:100,columns:4,lanes:2,groups
      })}
      await view(true,'tiles')
    }""")
    lanes = p.locator('.t-board .t-column')
    expect(lanes).to_have_count(2)
    p.locator('.tileHome').evaluate("el=>el.style.setProperty('--accent','#9148cb')")
    initial = p.evaluate('readDesktop()')
    pages = p.evaluate('state.pages')
    original = [['Top', 'Tools', 'Bottom'], ['Media', 'Work']]
    moved = [['Top', 'Bottom'], ['Media', 'Tools', 'Work']]

    def order():
        return lanes.evaluate_all("""lanes=>lanes.map(lane=>
          [...lane.querySelectorAll('.t-header')].map(el=>el.getAttribute('aria-label')))""")

    def header(name):
        return p.locator(f'.t-section > .t-head:has(.t-header[aria-label="{name}"])')

    def point(name):
        return header(name).bounding_box()

    def settled():
        p.wait_for_function("""()=>![...document.querySelectorAll('.t-section,.t-head,.t-group-ghost')].some(el=>
          el.getAnimations().some(a=>a.playState==='running'))""")

    assert order() == original
    settled()
    before = {name: point(name) for lane in original for name in lane}
    source, target = before['Tools'], before['Work']
    # The placeholder occupies one header and the responsive gap between groups.
    gap = lanes.first.evaluate("el=>parseFloat(getComputedStyle(el).rowGap)")
    shift = source['height'] + gap
    marker = p.locator('.t-drop-bar')
    ghost = p.locator('.t-group-ghost')

    # Sample the visible trajectory, including interruptions by further pointer moves.
    def preview(handle, animate):
        header('Tools').locator(handle).hover()
        grab = header('Tools').locator(handle).bounding_box()
        dx = grab['x'] + grab['width']/2 - source['x']
        dy = grab['y'] + grab['height']/2 - source['y']
        p.mouse.down()
        p.evaluate("""()=>{
          const el=document.querySelector('.t-header[aria-label=Bottom]').closest('.t-section')
          window.dragFrames=[]
          const sample=()=>{
            window.dragFrames.push(el.getBoundingClientRect().top)
            if(document.querySelector('.t-moving')&&window.dragFrames.length<150)
              requestAnimationFrame(sample)
          }
          document.addEventListener('pointermove',()=>requestAnimationFrame(sample),{once:true})
        }""")
        p.mouse.move(target['x'] + target['width'] / 2, target['y'] + 15, steps=7)
        expect(ghost).to_have_text('Tools')
        expect(ghost.locator('.t-pin,.t-grid,img')).to_have_count(0)
        expect(ghost.locator('.t-grip')).to_be_visible()
        expect(marker).to_be_visible()
        settled()
        assert abs(ghost.bounding_box()['height'] - source['height']) < 1
        assert abs(ghost.bounding_box()['width'] - source['width']) < 1
        bar = marker.bounding_box()
        assert abs(bar['width'] - target['width']) < 1 and abs(bar['x'] - target['x']) < 1, bar
        assert abs(bar['height'] - 32) <= 1, bar
        # Even when the two accent bars overlap, the original grab point stays put.
        for offset in [2, 18, 30, 7]:
            px, py = bar['x'] + 120 + offset, bar['y'] + offset
            p.mouse.move(px, py)
            box = ghost.bounding_box()
            assert abs(box['x'] + dx - px) < 1.5 and abs(box['y'] + dy - py) < 1.5, (box, dx, dy, px, py)

        # Compare rendered colors, even if the two browsers serialize color-mix differently.
        colors = p.evaluate("""()=>['.t-group-ghost','.t-drop-bar'].map(sel=>{
          const style=getComputedStyle(document.querySelector(sel))
          const ctx=document.createElement('canvas').getContext('2d')
          ctx.fillStyle=style.backgroundColor
          ctx.globalAlpha=Number(style.opacity)
          ctx.fillRect(0,0,1,1)
          return [...ctx.getImageData(0,0,1,1).data]
        })""")
        for r, g, b, _ in colors:
            assert max(abs(r - 145), abs(g - 72), abs(b - 203)) <= 2, colors
        assert 0 < colors[1][3] < colors[0][3] <= 255, colors

        # The source group vanishes. Only a header slot opens at the destination.
        bottom, work = point('Bottom'), point('Work')
        assert abs(bottom['y'] - source['y']) < 1, (source, bottom)
        assert abs(work['y'] - target['y'] - shift) <= 2, (target, work)
        assert target['y'] - 1 <= bar['y'] <= work['y'] - bar['height'] + 1, bar
        assert point('Top') == before['Top'] and point('Media') == before['Media']
        frames = p.evaluate('window.dragFrames')
        in_flight = [y for y in frames if source['y'] + shift + 2 < y < before['Bottom']['y'] - 1]
        assert bool(in_flight) == animate, (animate, frames)
        assert p.evaluate('readDesktop()') == initial

    def cleanup():
        expect(p.locator('.t-moving,.t-ghost,.t-drop-bar,.t-spacer,.dragging,.t-head input')).to_have_count(0)
        expect(p.locator('.t-section')).to_have_count(5)
        expect(p.locator('.t-pin')).to_have_count(18)
        settled()

    preview('.t-grip', True)
    # Moving the same group above, below and back through the list must use
    # the original slot boundaries, not drift by the previous spacer's height.
    x = target['x'] + target['width'] / 2
    p.mouse.move(x, target['y'] + 180, steps=5)
    settled()
    assert marker.bounding_box()['y'] > target['y'] + 140
    assert point('Work') == target
    p.mouse.move(x, before['Media']['y'] + 12, steps=5)
    settled()
    assert abs(point('Media')['y'] - before['Media']['y'] - shift) <= 2
    assert marker.bounding_box()['y'] < point('Media')['y']
    p.mouse.move(x, target['y'] + 15, steps=5)
    settled()
    assert point('Media') == before['Media']
    assert abs(point('Work')['y'] - target['y'] - shift) <= 2
    assert p.evaluate('readDesktop()') == initial
    p.keyboard.press('Escape')
    p.mouse.up()
    cleanup()
    assert order() == original and p.evaluate('readDesktop()') == initial
    assert all(point(name) == box for name, box in before.items())

    p.emulate_media(reduced_motion='reduce')
    preview('.t-header', False)
    p.mouse.up()
    cleanup()
    assert order() == moved, order()
    assert abs(point('Tools')['y'] - target['y']) < 1
    assert abs(point('Bottom')['y'] - source['y']) < 1
    assert abs(point('Work')['y'] - before['Bottom']['y']) < 1
    assert p.evaluate('state.pages') == pages

    p.reload()
    p.wait_for_function('ready')
    expect(lanes).to_have_count(2)
    cleanup()
    assert order() == moved
    expect(lanes.last.locator('.t-section').nth(1).locator('.t-pin')).to_have_count(5)
    assert not errors, errors
    p.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge', 'firefox', 'extension']:
            with isolated(pw, target, ROOT / 'dist') as (ctx, url):
                check(ctx, url)
            print(target, 'tile group motion OK')
