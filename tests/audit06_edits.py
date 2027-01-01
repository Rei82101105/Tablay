"""Offline Full desktop: follow two painted icons and keyboard focus across edits."""
import argparse
from pathlib import Path

from desktop_icon_continuity import finish_frames, prepare, site_link
from directory import ROOT, command, expect, isolated, open_page, sync_playwright


def check(page, windows):
    page.set_viewport_size(dict(width=960, height=660))
    prepare(page, 'free')
    page.emulate_media(reduced_motion='reduce' if windows else 'no-preference')
    # Put the artwork on the second strip of a non-home, scrollable workspace.
    page.evaluate("""windows=>{
      const here=current(),m=pages.children[sheetIndex].firstElementChild.metrics
      const rowHeight=m.visibleRows*m.pitch
      const count=m.spots.filter(p=>p.y<m.top+rowHeight).length
      const fill=(length,offset=0)=>Array.from({length},(_,i)=>({
        name:'Fill '+(offset+i),uid:'extra'+(offset+i),url:'https://example.test/'+(offset+i)}))
      here.items=slots([...fill(count),...here.items,...fill(180,count)])
      state.windowsSettings=windows
      state.pages=[{uid:'home',items:[]},here,{uid:'next',items:[]}]
      state.page=1
      delete state.home
      if(!draw())throw Error('Failed to seed desktop')
      pages.scrollTop=rowHeight
    }""", windows)
    def site(i):
        return site_link(page, 'free', i)

    page.evaluate('()=>artProbe.ready([0,1,2,3,4])')
    top = page.evaluate('pages.scrollTop')
    assert top > 0 and page.evaluate('state.page===1')
    assert page.evaluate('document.documentElement.dataset.ui') == ('windows' if windows else 'modern')

    def xy(link):
        return link.evaluate("""b=>{
          const r=b.closest('.app').getBoundingClientRect()
          return [r.x,r.y]
        }""")

    folder = page.locator('#pages .launch[aria-label="Folder"]')
    def positions():
        return [xy(link) for link in [site(3), site(4), folder]]

    anchors = positions()
    failures = []
    for action, i in [('rename', 0), ('move', 1), ('delete', 2), ('hide', 0)]:
        link = site(i)
        uid = link.evaluate('el=>el.member.uid')
        original = xy(link)
        link.focus()
        command(page, '编辑网址', link)
        if action == 'rename':
            page.fill('#title', 'Renamed')
        if action == 'move':
            page.select_option('#dest', index=page.locator('#dest option').evaluate_all(
                "opts=>opts.findIndex(o=>o.textContent.includes('Folder'))"))
        if action == 'delete':
            page.click('#delete')
        page.evaluate("()=>artProbe.start({ids:[3,4],restore:null})")
        page.click({'hide': '#hide', 'delete': '#delete + .localAction'}.get(action, '#ok'))
        expect(page.locator('#modal')).to_be_hidden()
        report = finish_frames(page)
        focus = page.evaluate("document.activeElement.member?.name||document.activeElement.tagName")
        print('windows' if windows else 'modern', action, 'from', original, 'anchors', positions(),
              'scroll', page.evaluate('pages.scrollTop'), 'focus', focus, report, flush=True)
        assert not report['bad'] and report['frames'] >= 10
        assert positions() == anchors and page.evaluate('[state.page,pages.scrollTop]') == [1, top]
        if action == 'rename':
            expect(link).to_have_attribute('aria-label', 'Renamed')
            assert xy(link) == original
            if not link.evaluate('el=>el===document.activeElement'):
                failures.append((action, focus))
        else:
            expect(link).to_have_count(0)
            assert page.evaluate("!document.activeElement.closest('#pages .launch')")
            if action == 'move':
                assert folder.evaluate('(el,id)=>el.member.items.some(x=>x.uid===id)', uid)
            elif action == 'delete':
                assert page.evaluate('id=>!folders().some(p=>p.items.some(x=>x.uid===id))', uid)
            else:
                assert page.evaluate("id=>current().items.some(x=>x.uid===id&&Core.tileHidden(x,'tablet'))", uid)

    # An explicit focus change after save wins over delayed dialog cleanup.
    command(page, '编辑网址', site(3))
    page.fill('#title', 'Another')
    page.evaluate("""()=>new Promise((resolve,reject)=>{
      dlg.addEventListener('close',()=>requestAnimationFrame(()=>resolve()),{once:true})
      $('#ok').click()
      if(dlg.open)return reject(Error('Could not save the second rename'))
      pages.querySelector('.launch[href="https://s4.steady.example/"]').focus({preventScroll:true})
    })""")
    expect(site(4)).to_be_focused()
    assert positions() == anchors and page.evaluate('pages.scrollTop') == top

    # Free sheets stay mounted. In grid mode a distant unvisited sheet may
    # intentionally have no DOM. Check it only once it becomes the active one.
    counts = page.evaluate("""()=>{
      if([...pages.children].some(s=>s.pending))throw Error('Deferred free desktop')
      state.motion=false
      state.snapGrid=true
      state.page=1
      draw()
      const far=[...pages.children].findLast(s=>s.pending&&s.firstChild.metrics.items.length)
      if(!far)throw Error('No deferred grid in fixture')
      const size=far.firstChild.metrics.items.length,before=far.firstChild.childElementCount
      goPage([...pages.children].indexOf(far),false)
      return [before,far.firstChild.childElementCount,size]
    }""")
    print('grid before visit / visited / expected', counts, flush=True)
    assert counts[0] == 0 and counts[1] == counts[2] > 0
    return failures


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    parser.add_argument('targets', nargs='*', default=['edge'])
    args = parser.parse_args()
    failed = []
    with sync_playwright() as pw:
        for target in args.targets:
            for windows in (False, True):
                with isolated(pw, target, args.dist.resolve()) as (ctx, url):
                    p, errors = open_page(ctx, url)
                    failed.extend(check(p, windows))
                    assert not errors, errors
    assert not failed, failed
