"""Interrupt the mounted tile desktop with a real media query change, offline."""
import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from directory import open_page
from integration import ROOT, isolated
from tile_drag_workflow import center, clean, pin, seed


def reduce(page):
    # Sample in the page, before Playwright can accidentally wait out a short exit.
    page.evaluate("""()=>{
      const preference=matchMedia('(prefers-reduced-motion: reduce)')
      if(preference.matches)throw Error('expected normal motion')
      window.frameTwo=null
      preference.addEventListener('change',()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
        const root=document.querySelector('.tileHome')
        const effects=root?.getAnimations({subtree:true}).filter(a=>a.constructor===Animation)||[]
        window.frameTwo={layout:currentStyleId(),inert:!!root?.inert,
          remaining:effects.map(a=>[a.effect.target.ariaLabel,a.playState])}
      })),{once:true})
    }""")
    page.emulate_media(reduced_motion='reduce')
    return page.wait_for_function('window.frameTwo').json_value()


def board(page):
    return page.evaluate("""()=>[...document.querySelectorAll('.t-board .t-pin')].map(el=>{
      const {x,y,width,height}=el.getBoundingClientRect()
      const {opacity,transform}=getComputedStyle(el)
      if(opacity!=='1'||transform!=='none'||!el.contains(document.elementFromPoint(x+width/2,y+height/2)))
        throw Error('unsettled or obscured tile '+el.ariaLabel)
      return [x,y,width,height]
    })""")


def check(ctx, url, material):
    page, errors = open_page(ctx, url)
    page.set_viewport_size(dict(width=1280, height=800))
    seed(page, True)
    page.emulate_media(reduced_motion='reduce')
    page.evaluate("""async material=>{
      await view(false)
      state.windowsSettings=material==='windows'
      syncMaterial()
      await view(true,'tiles')
    }""", material)
    expect(page.locator('html')).to_have_attribute('data-ui', material)
    reference = board(page)
    assert len(reference) == 21
    assert not page.evaluate("document.querySelector('.t-board').getAnimations({subtree:true}).length")
    page.evaluate('()=>view(false)')

    settled = dict(layout='tiles', inert=False, remaining=[])
    for reverse in (False, True):
        page.emulate_media(reduced_motion='no-preference')
        count = page.evaluate("""async reverse=>{
          await view(true,'tiles')
          const root=document.querySelector('.tileHome'), scroll=root.querySelector('.t-scroll')
          const entries=scroll.getAnimations({subtree:true}).filter(a=>a.constructor===Animation)
          for(const a of entries)a.currentTime=80
          if(reverse){
            view(false)
            for(const a of [...root.getAnimations(),...scroll.getAnimations()])a.currentTime=70
            await view(true,'tiles')
            if(root.getAnimations()[0]?.playbackRate!==-1)throw Error('exit did not reverse')
          }
          // Keep even the brief reverse in flight until the browser delivers change.
          for(const a of root.getAnimations({subtree:true}))if(a.constructor===Animation)a.playbackRate*=.1
          return entries.length
        }""", reverse)
        assert count > 0
        result = reduce(page)
        print(material, 'reopen' if reverse else 'open', count, '->', len(result['remaining']))
        assert result == settled, result
        assert board(page) == reference
        if not reverse:
            page.evaluate('()=>view(false)')

    toggle = page.locator('.t-group-toggle').first
    for expanded in ('false', 'true'):
        page.emulate_media(reduced_motion='no-preference')
        assert toggle.evaluate("""el=>{
          el.focus()
          el.click()
          const effects=el.closest('.t-board').getAnimations({subtree:true}).filter(a=>a.id==='tile-disclosure')
          for(const a of effects)a.playbackRate=.1
          return effects.length
        }""")
        assert reduce(page) == settled
        expect(toggle).to_be_focused()
        expect(toggle).to_have_attribute('aria-expanded', expanded)

    page.emulate_media(reduced_motion='no-preference')
    assert page.evaluate("""()=>{
      document.querySelector('.t-rail [aria-label=全部网站]').click()
      const effects=document.querySelector('.t-catalog').getAnimations({subtree:true})
      for(const a of effects)a.playbackRate=.1
      return effects.length
    }""")
    assert reduce(page) == settled
    search = page.locator('.t-catalog input')
    expect(search).to_be_focused()

    # Reversing an exit must keep the very same list and its reading position.
    page.emulate_media(reduced_motion='no-preference')
    scroll = page.locator('.t-scroll').element_handle()
    top = scroll.evaluate("""async s=>{
      s.scrollTop=172
      const top=s.scrollTop
      view(false)
      const exit=[...s.closest('.tileHome').getAnimations(),...s.getAnimations()]
      for(const a of exit)a.currentTime=70
      await view(true,'tiles')
      if(!exit.length||exit.some(a=>a.playbackRate!==-1))throw Error('list did not reverse')
      for(const a of exit)a.playbackRate*=.1
      return top
    }""")
    assert top > 0
    assert reduce(page) == settled
    assert scroll.evaluate('s=>s.isConnected && s.scrollTop') == top
    expect(search).to_be_focused()

    # A press transfers a single entrance to drag, even before crossing its threshold.
    page.evaluate('()=>view(false)')
    page.emulate_media(reduced_motion='no-preference')
    page.evaluate("""async()=>{
      await view(true,'tiles')
      for(const a of document.querySelector('.t-board').getAnimations({subtree:true})){
        a.pause()
        a.currentTime=20
      }
    }""")
    source = pin(page, 'A')
    x, y = center(source)
    page.mouse.move(x, y)
    page.mouse.down()
    result = reduce(page)
    assert result['remaining'] == [['A', 'paused']], result
    assert center(source) == (x, y)
    page.mouse.move(x+30, y+10)
    gx, gy = center(page.locator('.t-ghost'))
    assert abs(gx-x-30) < 1.5 and abs(gy-y-10) < 1.5
    page.keyboard.press('Escape')
    page.mouse.up()
    clean(page)

    page.emulate_media(reduced_motion='no-preference')
    page.evaluate("""()=>{
      const session=desktopSession, cleanup=session.cleanup
      window.cleanups=0
      session.cleanup=()=>{cleanups++;cleanup()}
      view(false)
      if(!session.root.inert)throw Error('expected an animated exit')
      for(const a of session.root.getAnimations({subtree:true}))a.playbackRate=.1
    }""")
    assert reduce(page) == dict(layout='minimal', inert=False, remaining=[])
    page.evaluate("()=>view(true,'tiles')")
    assert page.evaluate('cleanups') == 1
    assert board(page) == reference
    assert not errors, errors
    page.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('target', nargs='?', default='edge')
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    args = parser.parse_args()
    with sync_playwright() as pw, isolated(pw, args.target, args.dist.resolve()) as (context, url):
        for style in ('modern', 'windows'):
            check(context, url, style)
        print(args.target, 'tile motion preference changes OK')
