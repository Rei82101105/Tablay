"""Offline regression for the visible travel of the tile rail and group disclosure.

Run with python -B -X utf8 tests/p0_tile_motion.py [--build path/to/edge].
"""
import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from directory import open_page
from integration import ROOT
from tile_materials import prepare


# Sample after real click/keyboard events. A WAAPI effect on an icon, or a
# tiny bounce after jumping to the final layout, is not a disclosure transition.
PROBE = """([target, event, distance])=>{
  const rail=document.querySelector('.t-rail')
  const group=document.querySelector('.t-section')
  const next=group.nextElementSibling
  const button=target==='rail'?rail.querySelector('[aria-label=菜单]'):group.querySelector('.t-group-toggle')
  const read=()=>target==='rail'?rail.getBoundingClientRect().width:next.getBoundingClientRect().top
  const active=()=> (target==='rail'?rail:group.parentElement)
    .getAnimations({subtree:true}).filter(a=>
      (a.playState==='running'||a.pending) && (a.id==='tile-disclosure'||
      [rail,group,group.querySelector('.t-grid'),next].includes(a.effect.target)&&
      a.effect.getKeyframes().some(k=>['width','height','clipPath','transform','translate','gridTemplateRows'].some(p=>p in k))))
  const values=[read()]   // Escape can be handled by an earlier document listener.
  window.tileFrames=new Promise(resolve=>{
    const timeout=setTimeout(()=>resolve(null),3000)
    document.addEventListener(event,()=>{
      clearTimeout(timeout)
      const start=performance.now()
      let reversed=null, animated=false
      function frame(){
        const value=read()
        values.push(value)
        const progress=distance?Math.abs(value-values[0])/distance:0
        if(distance && !reversed && progress>.14 && progress<.9){
          // A second click in this exact frame cannot be delayed by a
          // driver's automatic wait for the button to stop moving.
          button.click()
          reversed=[value,read()]
        }
        const moving=active().length>0
        animated||=moving
        if(performance.now()-start<1200 && (moving||values.length<5||performance.now()-start<80))
          requestAnimationFrame(frame)
        else resolve({values,animated,reversed,moving})
      }
      requestAnimationFrame(frame)
    },{once:true,capture:true})
  })
}"""


def check(page):
    prepare(page)
    page.evaluate('document.fonts.ready')
    rail = page.locator('.t-rail')
    menu = rail.locator('[aria-label=菜单]')
    more = rail.locator('[aria-label=更多工具]')
    group = page.locator('.t-section').first
    toggle = group.locator('.t-group-toggle')
    grid = group.locator(':scope > .t-grid')
    errors = []
    initial = page.evaluate('state.pages')

    def watch(name, target, action, distance=0):
        page.evaluate(PROBE, [target, 'keydown' if name == 'esc' else 'click', distance])
        action()
        result = page.evaluate('window.tileFrames')
        assert result is not None, (mode, name, 'input event not received')
        frames = result['values']
        start, end = frames[0], frames[-1]
        travel = distance or abs(end - start)
        mids = [x for x in frames[1:-1] if .08 * travel < abs(x-start) < .92 * travel]
        trace = [round(x, 1) for x in frames[::max(1, len(frames)//6)]]
        if trace[-1] != round(end, 1):
            trace.append(round(end, 1))
        print(mode, name, trace, flush=True)
        if result['moving'] or travel < 80:
            errors.append((mode, name, 'unfinished or missing travel', trace))
        if distance:
            pair = result['reversed']
            if not pair or abs(pair[0]-pair[1]) > 3 or abs(end-start) > 1:
                errors.append((mode, name, 'interruption jumped or failed to restore', pair, trace))
        elif mode == 'normal':
            if not mids:
                errors.append((mode, name, 'no mid-travel frame', trace))
        elif result['animated'] or any(abs(x-end) > 1 for x in frames[1:]):
            errors.append((mode, name, 'motion was disabled', trace))
        return travel

    for mode in ('normal', 'reduced', 'off'):
        page.emulate_media(reduced_motion='reduce' if mode == 'reduced' else 'no-preference')
        page.evaluate('enabled=>{state.motion=enabled;UIMotion.sync()}', mode != 'off')
        watch('menu-open', 'rail', menu.click)
        expect(menu).to_have_attribute('aria-expanded', 'true')
        expect(more).to_be_hidden()
        width = watch('menu-close', 'rail', menu.click)
        expect(more).to_be_visible()
        watch('more', 'rail', more.click)
        expect(rail.locator('.t-secondary:not([hidden])').first).to_be_focused()
        watch('esc', 'rail', lambda: page.keyboard.press('Escape'))
        expect(menu).to_have_attribute('aria-expanded', 'false')
        expect(menu).to_be_focused()
        expect(more).to_be_visible()
        height = watch('collapse', 'group', toggle.click)
        expect(toggle).to_have_attribute('aria-expanded', 'false')
        expect(grid).to_be_hidden()
        watch('expand', 'group', toggle.click)
        expect(toggle).to_have_attribute('aria-expanded', 'true')
        expect(grid).to_be_visible()
        if mode == 'normal' and not errors:
            watch('menu-reverse', 'rail', menu.click, width)
            expect(menu).to_have_attribute('aria-expanded', 'false')
            expect(more).to_be_visible()
            watch('group-reverse', 'group', toggle.click, height)
            expect(toggle).to_have_attribute('aria-expanded', 'true')
            expect(grid).to_be_visible()
            assert page.evaluate("!JSON.parse(state.desktopData.tiles).groups[0].bookCollapsed")
        assert page.evaluate('state.pages') == initial
    assert not errors, errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--build', type=Path, default=ROOT / 'dist/edge')
    ext = str(parser.parse_args().build.resolve())
    with sync_playwright() as pw, pw.chromium.launch_persistent_context(
            '', channel='msedge', headless=True, offline=True, reduced_motion='reduce',
            viewport={'width': 1366, 'height': 768},
            args=['--disable-sync', '--disable-background-networking',
                  '--disable-extensions-except='+ext, '--load-extension='+ext]) as ctx:
        page, errors = open_page(ctx, 'edge://newtab/')
        check(page)
        assert not errors, errors
    print('PASS rail, more, Escape, group disclosure, reversals, reduced motion and motion off')
