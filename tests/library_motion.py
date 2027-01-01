"""Keyboard and motion when navigating a directory, a live toolbar, and two kinds of book library."""
import argparse
from pathlib import Path

from bookmarks import seed, test_extension, tree
from directory import ROOT, expect, isolated, open_page, sync_playwright


def directory(page):
    page.evaluate("""async()=>{
      await view(true,'directory')
      await still($('#directory'))
      const body=$('.dirList'), toggle=$('.dirFoldAll'), field=$('.dirControls input')
      const links=body.querySelector('.siteLink')
      const check=()=>{
        const effects=body.getAnimations({subtree:true}).filter(a=>
          ['height','transform'].includes(a.transitionProperty))
        if(effects.length)throw Error('animated '+effects.length+' rows during a bulk update')
        if(!links.isConnected)throw Error('rebuilt links')
      }
      toggle.focus();toggle.click();check()
      field.focus()
      for(const value of ['github','']){
        field.value=value;field.dispatchEvent(new Event('input'));check()
      }
      toggle.focus();toggle.click();check()
      const target=body.querySelector('.dirFold:enabled')
      target.focus()
      const arrow=target.querySelector('svg')
      getComputedStyle(arrow).transform
      target.click()
      if(!arrow.getAnimations().some(a=>a.transitionProperty==='transform'))throw Error('missing single fold')
      target.click()
      await still(body)
    }""")
    tab = page.locator('.dirBar nav button').nth(1)
    tab.press('Enter')
    expect(tab).to_be_focused()
    expect(tab).to_have_attribute('aria-current', 'page')
    assert tab.evaluate("""async tab=>{
      await still($('#directory'))
      const list=$('.dirList')
      tab.click()
      return list.isConnected&&!list.getAnimations().length
    }"""), 'reselecting a page rebuilt the directory'


def original(page):
    page.evaluate("()=>LiveBar.enter()")
    expect(page.locator('#dirLive.active')).to_be_visible()
    trigger = page.locator('.dirHeading').filter(has_text='测试资料')
    trigger.press('Enter')
    back = page.locator('.dirPath button')
    expect(back).to_be_focused()
    page.keyboard.press('Escape')
    expect(back).to_have_count(0)
    expect(trigger).to_be_focused()
    page.evaluate("()=>settings('bookmarks')")
    panel = page.locator('#bookmarkPanel')
    folder = panel.locator('button.name').filter(has_text='测试资料')
    folder.press('Enter')
    expect(panel.locator('#back')).to_be_focused()
    page.keyboard.press('Enter')
    expect(folder).to_be_focused()
    page.evaluate("()=>closeStudio()")
    expect(page.locator('#studio')).to_be_hidden()


def files(page):
    page.evaluate("""async()=>{
      const items=Array.from({length:125},(_,i)=>({title:'Reference '+i,
        children:[{title:'Guide',url:'https://example.invalid/'+i}]}))
      const {id}=await BookStore.ingest(new File([JSON.stringify(items)],'generated.json'))
      BookmarkFiles.show(null,{id})
    }""")
    panel = page.locator('#modal .bookScreen')
    panel.locator('#lookup').fill('Reference')
    panel.locator('.more').press('Enter')
    shelf = panel.locator('.shelf')
    expect(shelf.locator('.bookmark')).to_have_count(120)
    expect(shelf.locator('.bookmark .name').nth(60)).to_be_focused()
    assert not shelf.evaluate('s=>s.getAnimations().length'), 'animation on filtering or pagination'
    page.mouse.move(0, 0)
    assert panel.locator('#bookSelect').evaluate("""el=>{
      const s=$('#modal .shelf'), row=s.firstElementChild
      el.focus();el.click()
      const moving=s.getAnimations({subtree:true}).filter(a=>a.transitionProperty==='background-color')
      return row.isConnected&&moving.length<=1
    }"""), 'bulk selection animated each bookmark'
    row = shelf.locator('.bookmark').nth(99)
    folder = row.locator('.name')
    folder.scroll_into_view_if_needed()
    previous = shelf.evaluate('el=>el.scrollTop')
    assert previous > 0
    for pref, enabled in [('no-preference', True), ('reduce', True), ('no-preference', False)]:
        page.emulate_media(reduced_motion=pref)
        page.evaluate('on=>{state.motion=on;UIMotion.sync()}', enabled)
        moving = enabled and pref == 'no-preference'
        for element, direction in ((folder, 1), (panel.locator('#back'), -1)):
            actual = element.evaluate("""async button=>{
              button.focus({preventScroll:true})
              button.click()
              const s=$('#modal .shelf')
              const fx=s.getAnimations().find(a=>a.effect.getKeyframes()[0].translate)
              const x=fx&&parseFloat(fx.effect.getKeyframes()[0].translate)
              await still(s)
              return Math.sign(x||0)
            }""")
            assert actual == (direction if moving else 0), (pref, enabled, direction, actual)
            expect(panel.locator('#back') if direction == 1 else folder).to_be_focused()
        expect(row.locator('input')).to_be_checked()
        expect(folder).to_be_in_viewport()
        assert abs(shelf.evaluate('el=>el.scrollTop')-previous) <= 1
    for trigger, cancel in (('#bookSend', '#bookCancel'), ('#bookManage', '#bookBack'), ('#bookMount', '#bookBack')):
        panel.locator(trigger).press('Enter')
        expect(panel.locator('#bookBack')).to_be_focused()
        panel.locator(cancel).press('Enter')
        expect(panel.locator(trigger)).to_be_focused()
    page.keyboard.press('Escape')


def check(ctx, url, live):
    page, errors = open_page(ctx, url)
    if live:
        seed(page)
        before = tree(page)
    page.emulate_media(reduced_motion='no-preference')
    page.evaluate("""()=>{
      state.motion=true;state.onlineIcons=false;UIMotion.sync()
      window.still=el=>Promise.allSettled(el.getAnimations({subtree:true}).map(a=>a.finished))
    }""")
    directory(page)
    if live:
        original(page)
    files(page)
    if live:
        assert tree(page) == before
    assert not errors, errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    parser.add_argument('targets', nargs='*')
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets or ['edge', 'extension', 'via']:
            root = args.dist.resolve()
            if target == 'extension':
                with test_extension(pw, root/'chrome') as ctx:
                    check(ctx, 'chrome://newtab/', True)
            else:
                with isolated(pw, target, root) as pair:
                    check(*pair, False)
            print(target, 'library navigation, focus, selection and reduced motion OK', flush=True)
