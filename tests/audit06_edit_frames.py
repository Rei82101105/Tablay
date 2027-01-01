"""Offline keyboard edits on a scrolled free desktop with local artwork."""
import sys

from desktop_icon_continuity import finish_frames, prepare, site_link
from directory import ROOT, command, expect, isolated, open_page, sync_playwright


def check(page, target):
    page.set_viewport_size(dict(width=1280, height=720))
    prepare(page, 'free')  # Five local icons, a folder preview and two search widgets.
    step, top = page.evaluate("""()=>{
      const desk=current(),m=pages.children[sheetIndex].firstElementChild.metrics
      desk.items.push({uid:'tail',name:'End',url:'https://tail.example/',slot:6})
      pinFreePositions(desk,m,new Map(desk.items.map((item,i)=>[item,{
        x:(i+1)*m.stepX,y:m.top+(i===6?32:i===0?11:10)*m.pitch
      }])))
      state.pages.push({uid:'next',items:[{uid:'other',name:'Next',url:'https://next.example/',slot:0}]})
      if(!draw())throw Error('Could not save fixture')
      pages.scrollTop=8*m.pitch
      return [m.stepX,pages.scrollTop]
    }""")
    assert top > 0
    link = site_link(page, 'free', 0)
    page.evaluate('()=>artProbe.ready([0,1,2,3,4,5])')

    def position():
        return link.evaluate("""el=>{
          const tile=el.closest('.app')
          return [tile.offsetLeft,tile.offsetTop,tile.item.desktopCell]
        }""")

    def measure(action, commit):
        # Only the five stationary images on this desktop count. The subject
        # may be intentionally hidden/deleted and the other sheet is offscreen.
        page.evaluate("""async ()=>{
          await artProbe.start({ids:[1,2,3,4,5],restore:null})
          const left=pages.scrollLeft,top=pages.scrollTop
          function track(){
            if(sheetIndex!==0||state.page!==0||pages.scrollLeft!==left||pages.scrollTop!==top)
              artProbe.report.drift??=[artProbe.report.frames,sheetIndex,pages.scrollLeft,pages.scrollTop]
            artProbe.scrollFrame=requestAnimationFrame(track)
          }
          track()
        }""")
        commit()
        expect(page.locator('#modal')).to_be_hidden()
        report = finish_frames(page)
        focus, offset = page.evaluate("""()=>{
          cancelAnimationFrame(artProbe.scrollFrame)
          const a=document.activeElement
          return [a.getAttribute('aria-label')||a.id||a.tagName,pages.scrollTop]
        }""")
        print(target, action, 'focus', focus, 'scroll', offset, 'target',
              position() if link.count() else None, report, flush=True)
        assert not report['bad'] and 'drift' not in report and offset == top, report

    before = position()
    link.focus()
    page.keyboard.press('F2')
    page.locator('.desktopRename').fill('First')
    measure('rename', lambda: page.keyboard.press('Enter'))
    expect(link).to_be_focused()
    expect(link).to_have_attribute('aria-label', 'First')
    assert position() == before

    page.keyboard.press('Control+Space')
    measure('move', lambda: page.keyboard.press('ArrowRight'))
    moved = position()
    assert moved == [before[0] + step, before[1], [2, 11]], moved
    expect(link).to_have_attribute('aria-current', 'true')
    focused = link.evaluate('el=>el===document.activeElement')
    page.keyboard.press('Control+Space')
    cleared = page.evaluate('!DeskBatch.active()&&!pages.querySelector(".batchSelected")')
    if not cleared:
        page.keyboard.press('Escape')  # Collect the independent edit results before failing.

    command(page, '编辑网址', link)
    measure('cancel', lambda: page.click('#close'))
    expect(link).to_be_focused()
    command(page, '编辑网址', link)
    page.fill('#title', 'Second')
    measure('save', lambda: page.click('#ok'))
    expect(link).to_have_attribute('aria-label', 'Second')
    assert position() == moved
    measure('hide', lambda: command(page, '在此布局隐藏', link))
    expect(link).to_have_count(0)
    assert page.evaluate("current().items.find(i=>i.name==='Second')?.hidden==='tablet'")
    measure('undo hide', lambda: page.keyboard.press('Control+z'))
    assert position() == moved
    measure('remove', lambda: command(page, '移除', link))
    expect(link).to_have_count(0)
    assert page.evaluate("!current().items.some(i=>i.name==='Second')")
    assert focused and cleared, dict(focused=focused, cleared=cleared)


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge']:
            with isolated(pw, target, ROOT / 'dist') as (context, url):
                page, errors = open_page(context, url)
                check(page, target)
                assert not errors, errors
