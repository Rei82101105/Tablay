"""Tile menu anchors, interrupted exits and hover intent on an offline build."""
import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from directory import open_page
from integration import ROOT, isolated
from tile_drag_workflow import pin, seed


def clipped(page):
    page.set_viewport_size(dict(width=320, height=320))
    seed(page, True)
    # Neither side can hold the flyout. The menu must open around the
    # pointing location inside its clamped bounds, even on a quick reversal.
    result = pin(page, 'A').evaluate("""trigger=>{
      const menu=document.querySelector('.t-menu')
      const open=(x,y)=>trigger.dispatchEvent(new MouseEvent('contextmenu',
        {bubbles:true,cancelable:true,clientX:x,clientY:y,button:2}))
      const esc=()=>menu.dispatchEvent(new KeyboardEvent('keydown',
        {bubbles:true,cancelable:true,key:'Escape'}))
      function anchor(){
        const [x,y]=getComputedStyle(menu).transformOrigin.split(' ').map(parseFloat)
        return [menu.offsetLeft+x,menu.offsetTop+y]
      }
      open(155,158)
      const count=menu.children.length
      for(const a of menu.getAnimations())a.finish()
      const start=anchor()
      esc()
      const closing=menu.hidden&&menu.inert&&!menu.contains(document.elementFromPoint(155,158))
      const reversible=CSS.supports('transition-behavior:allow-discrete')
      // Chromium can transition display. Firefox retains the painted surface
      // until opacity finishes. Both must actually shrink and fade out.
      const last=name=>menu.getAnimations().find(a=>a.transitionProperty===name)
        ?.effect.getKeyframes().at(-1)[name]
      const shrinking=getComputedStyle(menu).display!=='none'&&Number(last('opacity'))===0&&
        parseFloat(last('scale'))<1
      const end=shrinking?anchor():null
      open(175,200)
      return {start,end,closing,reversible,shrinking,reopened:anchor(),
        intact:menu.children.length===count&&!menu.inert&&!menu.hidden}
    }""")
    assert result['start'] == [155, 158] and result['reopened'] == [175, 200], result
    assert result['closing'] and result['intact'], result
    if result['reversible']:
        assert result['shrinking'] and result['end'] == result['start'], result
    page.keyboard.press('Escape')
    expect(page.locator('.t-menu')).to_be_hidden()


def hover(page):
    page.set_viewport_size(dict(width=1500, height=890))
    seed(page, True)
    for name, side in [('A', 'right'), ('U', 'left')]:
        owner = pin(page, name)
        owner.click(button='right')
        trigger = page.locator('.t-branch[aria-label=调整大小]')
        menu = page.locator('.t-flyout')
        trigger.hover()
        expect(menu).to_be_visible()
        x, y, width = menu.evaluate("""m=>[...getComputedStyle(m).transformOrigin
          .split(' ').map(parseFloat),m.offsetWidth]""")
        assert abs(x-(0 if side == 'right' else width)) < 1 and y>0, (x, y, width)
        menu.locator('button').first.hover()
        page.mouse.move(1490, 875)
        expect(menu).to_have_count(0, timeout=1000)
        expect(trigger).to_have_attribute('aria-expanded', 'false')
        trigger.press('ArrowRight')
        checked = menu.locator('[aria-checked=true]')
        expect(checked).to_be_focused()
        checked.hover()
        page.mouse.move(1490, 875)
        # A deliberate keyboard opening outlives the mouse-exit grace period.
        page.wait_for_timeout(300)
        expect(checked).to_be_focused()
        page.keyboard.press('Escape')
        expect(trigger).to_be_focused()
        page.keyboard.press('Escape')
        expect(owner).to_be_focused()


def check(ctx, url):
    page, errors = open_page(ctx, url)
    clipped(page)
    hover(page)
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
            print(target, 'tile menu motion OK')
