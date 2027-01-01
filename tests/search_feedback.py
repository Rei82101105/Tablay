"""Interrupted search feedback in disposable, offline browser contexts."""
import argparse
from pathlib import Path

from directory import ROOT, expect, isolated, open_page, sync_playwright


def engine(page):
    page.locator('#q').fill('preserve this')
    page.locator('#engine').press('ArrowDown')
    page.keyboard.press('ArrowRight')
    result = page.evaluate("""async()=>{
      const panel=engineRow.parentElement, arrow=engineButton.lastElementChild
      await still(panel); await still(engineButton)
      const option=document.activeElement
      if(!engineRow.contains(option)||option.matches('[aria-pressed=true]'))throw Error('wrong target')
      option.click()
      const choice=engineRow.querySelector('[aria-pressed=true]')
      return [choice===option, state.engine===option.dataset.engine, arrow===engineButton.lastElementChild,
        arrow.getAnimations().some(a=>a.transitionProperty==='transform'),panel.inert,document.activeElement===q]
    }""")
    assert all(result), ('stale selection or arrow when closing', result)
    expect(page.locator('#q')).to_have_value('preserve this')
    page.locator('#engine').press('ArrowDown')
    expect(page.locator('#engineRow [aria-pressed=true]')).to_be_focused()
    page.keyboard.press('Escape')
    expect(page.locator('#engine')).to_be_focused()


def typing(page):
    page.locator('#q').fill('abcd')
    page.evaluate("""async()=>{
      await still(sug)
      const next=sug.querySelector('.tab[aria-pressed=false]')
      next?.click()
      const head=sug.querySelector('.panelHead')
      const mark=head.querySelector('.selectionGlide')
      if(next&&!mark)throw Error('missing tab feedback')
      if(mark)seek(mark.getAnimations()[0],.2)
      const x=mark?.getBoundingClientRect().x
      for(const c of 'efg'){
        q.value+=c
        q.dispatchEvent(new InputEvent('input',{bubbles:true,data:c}))
      }
      if(sug.querySelector('.panelHead')!==head)throw Error('typing replaced the tab controls')
      if(mark&&(!mark.isConnected||Math.abs(mark.getBoundingClientRect().x-x)>1))
        throw Error('typing interrupted a moving tab')
      mark?.getAnimations()[0]?.play()
      await still(sug)
      if(sug.querySelector('.gliding,.selectionGlide'))throw Error('stale highlight')
      if(next&&next.dataset.tab!==head.querySelector('[aria-pressed=true]').dataset.tab)
        throw Error('reset selected tab')
      if(!next&&!sug.querySelector('.wordLine').textContent.includes(q.value))throw Error('stale result')
    }""")
    expect(page.locator('#q')).to_be_focused()
    page.keyboard.press('Escape')
    expect(page.locator('#q')).to_have_value('abcdefg')
    expect(page.locator('#q')).to_have_attribute('aria-expanded', 'false')


def quick(page):
    panel = page.locator('#tablay-omnisearch #quick')
    page.evaluate("""()=>{q.form.style.setProperty('top','70px','important');q.value='';engineButton.focus()}""")
    page.keyboard.press('Alt+1')
    expect(panel.locator('#queryBox input')).to_be_focused()
    panel.evaluate("""async el=>{
      await still(el)
      if(!(parseFloat(getComputedStyle(el).getPropertyValue('--ui-from-y'))<0))
        throw Error('quick search did not start at the trigger')
    }""")
    for key in ('ArrowDown', 'ArrowDown', 'ArrowUp'):
        page.keyboard.press(key)
    expect(panel.locator('.choice.selected')).to_have_count(1)
    expect(panel.locator('.choice.selected')).to_have_attribute('aria-current', 'true')
    expect(panel.locator('#queryBox input')).to_be_focused()
    reopened = panel.evaluate("""async el=>{
      el.querySelector('#quickHeader button').click()
      if(el.open||!el.hidden||document.activeElement!==engineButton)throw Error('lost trigger')
      if(!CSS.supports('overlay','auto')||!CSS.supports('transition-behavior','allow-discrete'))return false
      const exit=el.getAnimations().find(a=>a.transitionProperty==='opacity'&&!a.effect.pseudoElement)
      if(!exit||!el.inert||getComputedStyle(el).pointerEvents!=='none')throw Error('missing inert exit')
      seek(exit,.45)
      const opacity=Number(getComputedStyle(el).opacity)
      await TablayOmni.quick('reopen')
      if(!el.open||el.inert||Math.abs(Number(getComputedStyle(el).opacity)-opacity)>.06)
        throw Error('jump on reversing quick search')
      await still(el)
      return true
    }""")
    if reopened:
        expect(panel.locator('#queryBox input')).to_have_value('reopen')
    else:
        page.keyboard.press('Alt+1')
    page.keyboard.press('Escape')
    expect(page.locator('#engine')).to_be_focused()
    expect(panel).to_be_hidden()
    panel.evaluate("""async el=>{
      // A native focus pass can sample the previous origin at showModal().
      // Test the painted frame itself after moving the field below the dialog.
      q.form.style.setProperty('top','85dvh','important')
      await TablayOmni.quick('below')
      const entry=el.getAnimations().find(a=>a.transitionProperty==='translate'||a.animationName==='quickEntry')
      if(!entry)throw Error('no quick search entry')
      seek(entry,.1)
      const y=parseFloat(getComputedStyle(el).translate.split(' ')[1])
      if(!(y>0&&y<=22))throw Error('entry travelled from the previous trigger')
      entry.play()
      await still(el)
      el.querySelector('#quickHeader button').click()
      await still(el)
      q.form.style.removeProperty('top')
    }""")


def no_motion(page, omni):
    for pref, enabled in [('reduce', True), ('no-preference', False)]:
        page.emulate_media(reduced_motion=pref)
        page.evaluate("""on=>{
          state.motion=on;UIMotion.sync()
          picker()
          if(engineRow.parentElement.getAnimations({subtree:true}).length)throw Error('picker still animates')
          closeEngines()
          q.value='instant';suggest()
          sug.querySelector('.tab[aria-pressed=false]')?.click()
          if(sug.getAnimations({subtree:true}).length)throw Error('suggestions still animate')
          hidePanel()
        }""", enabled)
        if omni:
            page.evaluate("()=>TablayOmni.quick('instant')")
            assert page.locator('#quick').evaluate("""el=>{
              const entry=el.getAnimations({subtree:true})
              el.querySelector('#quickHeader button').click()
              return !entry.length&&!el.getAnimations().length&&getComputedStyle(el).display==='none'
            }""")


def check(ctx, url):
    page, errors = open_page(ctx, url)
    page.emulate_media(reduced_motion='no-preference')
    omni = page.evaluate("""async()=>{
      state.motion=true;state.suggestSource='local';UIMotion.sync()
      window.still=el=>Promise.allSettled(el.getAnimations({subtree:true}).map(a=>a.finished))
      window.seek=(a,fraction)=>{a.pause();a.currentTime=a.effect.getTiming().duration*fraction}
      if(!window.TablayOmni||!state.omni)return false
      await TablayOmni.get()
      return true
    }""")
    engine(page)
    typing(page)
    if omni:
        quick(page)
    no_motion(page, omni)
    assert not errors, errors
    return omni


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    parser.add_argument('targets', nargs='*')
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets or ['edge', 'extension', 'lite-edge', 'via']:
            root = args.dist.resolve()
            with isolated(pw, target.removeprefix('lite-'), root/'lite' if target.startswith('lite-') else root) as pair:
                omni = check(*pair)
                print(target, 'picker, suggestions, reduced motion' + (', quick search' if omni else ''), 'OK', flush=True)
