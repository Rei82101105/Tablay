"""Interrupt a live drag or folder animation without changing the grabbed item.

Run with python -B -X utf8 tests/tile_gesture_motion.py edge extension via.
"""
import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from directory import open_page
from integration import ROOT, isolated
from tile_drag_workflow import center, clean, pin, section, seed, settle
from tile_folder_drag import seed as seed_folder


def grab_during_switch(page):
    seed(page, True)
    page.evaluate("""()=>{
      document.querySelector('.t-rail [aria-label=全部网站]').click()
      document.querySelector('.t-rail [aria-label=已固定]').click()
      for(const a of document.querySelector('.t-board').getAnimations({subtree:true})){
        a.pause()
        a.currentTime=45
      }
    }""")
    source = pin(page, 'A')
    x, y = center(source)
    page.mouse.move(x, y)
    page.mouse.down()
    assert center(source) == (x, y)
    page.mouse.move(x+30, y+10)
    gx, gy = center(page.locator('.t-ghost'))
    assert abs(gx-x-30)<1.5 and abs(gy-y-10)<1.5
    page.keyboard.press('Escape')
    page.mouse.up()
    settle(page)
    clean(page)
    assert center(source)[1] < y-1


def returning(page, group):
    seed(page, True)
    original = page.evaluate('readDesktop()')
    handle = section(page, '来源').locator('.t-head') if group else pin(page, 'A')
    target = section(page, '工具').locator('.t-head') if group else pin(page, 'R')
    home = center(handle)
    page.mouse.move(*home)
    page.mouse.down()
    page.mouse.move(*center(target))
    page.keyboard.press('Escape')
    page.mouse.up()
    # Freeze the real return at a crossing with the second lane. The group
    # must stay in front of that lane, or the next grab opens the wrong site.
    point = handle.evaluate("""el=>{
      const item=el.closest('.t-pin,.t-section')
      item.slide.pause()
      item.slide.currentTime=30
      const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2
      const hit=document.elementFromPoint(x,y)
      if(!el.contains(hit))throw Error('lost returning item to '+hit.outerHTML.slice(0,100))
      return [x,y]
    }""")
    x, y = point
    page.mouse.move(x, y)
    page.mouse.down()
    # Advance the old slide while the pointer is held inside the drag threshold.
    handle.evaluate("el=>el.closest('.t-pin,.t-section').slide.currentTime=200")
    ghost = page.locator('.t-group-ghost' if group else '.t-ghost[aria-label=A]')
    for dx, dy in [(11, 2), (227, 175), (-165, -12), (143, 125), (-94, 64)]:
        page.mouse.move(x+dx, y+dy)
        gx, gy = center(ghost)
        assert abs(gx-x-dx) < 1.5 and abs(gy-y-dy) < 1.5, ((gx, gy), (x+dx, y+dy))
    page.locator('.tileHome').dispatch_event('pointercancel', {'pointerId': 97})
    expect(ghost).to_have_count(1)
    page.keyboard.press('Escape')
    page.mouse.up()
    settle(page)
    clean(page)
    assert center(handle) == home
    assert page.evaluate('readDesktop()') == original


def quick_release(page):
    seed(page, True)
    source, target = pin(page, 'I'), pin(page, 'R')
    x, y = center(target)
    page.mouse.move(*center(source))
    page.mouse.down()
    for name in 'RSTUTSR':
        page.mouse.move(*center(pin(page, name)))
        expect(page.locator('.t-join')).to_have_attribute('aria-label', name)
    # Leave the last merge zone and release immediately on an occupied edge.
    # Even if the preview was still pending, start at the pointer position.
    page.mouse.move(x+42, y)
    page.mouse.up()
    frames = source.evaluate("""el=>{
      const a=el.slide
      a.pause()
      const sample=t=>{
        a.currentTime=t
        const r=el.getBoundingClientRect()
        return [r.x+r.width/2,r.y+r.height/2]
      }
      const frames=[sample(0),sample(80),sample(320)]
      a.play()
      return frames
    }""")
    assert abs(frames[0][0]-x-42)<1 and all(abs(top-y)<1 for _, top in frames), frames
    assert frames[0][0] < frames[1][0] < frames[2][0], frames
    settle(page)
    clean(page)
    assert abs(center(source)[0]-x-52)<1 and abs(center(target)[1]-y-104)<1
    expect(page.locator('.t-content')).to_have_count(0)


def reverse_folder(page):
    seed_folder(page, nested=True, motion=True)
    page.evaluate("""()=>{
      const board=document.querySelector('.t-board')
      const trigger=board.querySelector('.t-grid>.t-pin[aria-expanded]')
      trigger.click()
      const panel=board.querySelector('.t-content')
      const tile=panel.querySelector('.t-pin')
      const parts=[trigger.querySelector('.is-folder'),trigger.querySelector('.t-fold'),tile,panel]
      function sample(){
        return parts.map(el=>{
          const rect=el.getBoundingClientRect()
          return [rect.top,rect.height,Number(getComputedStyle(el).opacity)]
        })
      }
      function turn(t){
        for(const a of board.getAnimations({subtree:true})){
          a.pause()
          a.currentTime=t
        }
        const before=sample()
        trigger.click()
        if(!tile.isConnected)throw Error('reopening discarded the same folder')
        const after=sample()
        for(const [i,row] of before.entries())for(const [j,value] of row.entries()){
          // A fully invisible preview may already be below the tile's clipped
          // edge as it starts the reverse trajectory. Always compare opacity.
          if(j!==2&&row[2]===0&&after[i][2]===0)continue
          if(Math.abs(value-after[i][j])>(j===2 ? .01 : 1))
            throw Error('jump at '+t+'ms on '+parts[i].className+': '+row+' -> '+after[i])
        }
      }
      turn(95)
      turn(45)
      turn(255)
      turn(70)
    }""")
    settle(page)
    expect(page.locator('.t-content')).to_have_count(1)
    page.keyboard.press('Escape')
    expect(page.locator('.t-content')).to_have_count(0)
    settle(page)
    assert not page.evaluate("document.querySelector('.t-board').getAnimations({subtree:true}).length")


def immediate(page):
    seed_folder(page, nested=True, motion=False)
    trigger = page.locator('.t-board .t-pin[aria-expanded]')
    trigger.click()
    page.keyboard.press('Escape')
    expect(page.locator('.t-content')).to_have_count(0)
    source = pin(page, 'E')
    home = center(source)
    page.mouse.move(*home)
    page.mouse.down()
    page.mouse.move(*center(pin(page, 'F')))
    expect(page.locator('.t-join[aria-label=F]')).to_have_count(1)
    page.mouse.move(*center(pin(page, 'G')))
    expect(page.locator('.t-join[aria-label=G]')).to_have_count(1)
    page.keyboard.press('Escape')
    page.mouse.up()
    clean(page)
    assert center(source) == home
    assert not page.evaluate("document.querySelector('.t-board').getAnimations({subtree:true}).length")


def check(ctx, url):
    page, errors = open_page(ctx, url)
    page.set_viewport_size(dict(width=1500, height=890))
    grab_during_switch(page)
    returning(page, False)
    returning(page, True)
    quick_release(page)
    reverse_folder(page)
    immediate(page)
    assert not errors, errors
    page.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('targets', nargs='*')
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets or ['edge']:
            with isolated(pw, target, args.dist.resolve()) as (ctx, url):
                check(ctx, url)
            print(target, 'interrupted tile gestures OK')
