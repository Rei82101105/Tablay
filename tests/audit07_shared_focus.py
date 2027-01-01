"""Shared folder edits in an offline, disposable browser. Reuse the 07 reading fixture."""
import sys

from audit07_directory import SETUP, frames
from directory import ROOT, expect, isolated, open_page, sync_playwright


LINK = '#inside .launch[href="https://example.invalid/333"]'


def settled(p):
    p.evaluate('Promise.allSettled(dlg.getAnimations().map(a=>a.finished))')
    frames(p)


def edit(ctx, url, keys=False, long=False, motion=False, tablet=False):
    p, errors = open_page(ctx, url)
    p.set_viewport_size(dict(width=1100, height=670))
    if motion:
        p.emulate_media(reduced_motion='no-preference')
    p.evaluate(SETUP, keys)
    p.evaluate("""async ([long,motion,tablet])=>{
      if(tablet){
        const root=structuredClone(current().items.find(x=>x.uid==='f1'))
        await view(true,'tablet')
        current().items=slots([root])
      }
      if(long){
        const folder=folders().find(x=>x.uid==='f3')
        const siblings=Array.from({length:60},(_,i)=>({
          name:'Renamed',uid:'other'+i,url:'https://example.invalid/other'+i}))
        siblings.splice(42,0,folder.items[0])
        folder.items=slots(siblings)
      }
      if(motion)state.motion=true
      if(!draw())throw Error('Cannot save shared folder')
    }""", [long, motion, tablet])
    frames(p)
    heading = p.locator('#pages .launch[aria-label="Level 1"]' if tablet else '.dirHeading').first
    heading.evaluate("b=>b.scrollIntoView({block:'center'})")
    for entry in [heading, *(p.locator(f'#inside .launch[aria-label="Level {i}"]') for i in (2, 3))]:
        if keys:
            entry.press('Enter')
        else:
            entry.click()
    link = p.locator(LINK)
    link.evaluate("b=>b.scrollIntoView({block:'center'})")
    frames(p)
    if keys:
        link.press('Shift+F10')
        p.keyboard.press('End')
        p.keyboard.press('ArrowUp')
        p.keyboard.press('ArrowUp')
        expect(p.locator('#dirMenu :focus')).to_have_text('编辑网址')
        p.keyboard.press('Enter')
    else:
        link.click(button='right')
        p.locator('#dirMenu').get_by_text('编辑网址', exact=True).click()
    p.locator('#title').fill('Renamed')
    settled(p)
    return p, errors


def position(p, tablet):
    return p.evaluate("""tablet=>{
      const {first,dy,item,top,root}=tablet?{}:readPoint('f1')
      return {first,dy,item,top,root,tray:inside.parentElement.scrollTop,folder:opened?.uid}
    }""", tablet)


def success(ctx, url, keys=False, long=False, motion=False, tablet=False):
    p, errors = edit(ctx, url, keys, long, motion, tablet)
    before = position(p, tablet)
    assert before['folder'] == 'f3' and (not long or before['tray'] > 0), before
    if keys:
        p.keyboard.press('Enter')
    else:
        p.click('#ok')
    settled(p)
    after = position(p, tablet)
    assert after == before, (before, after)
    assert p.evaluate("document.activeElement.member?.uid") == 's333', p.evaluate("document.activeElement.tagName")
    expect(p.locator(LINK)).to_be_focused()
    expect(p.locator(LINK)).to_have_attribute('aria-label', 'Renamed')
    for uid in ('f3', 'f2', 'f1'):
        if keys:
            p.keyboard.press('Escape')
        else:
            p.click('#folderClose' if uid == 'f1' else '#folderBack')
        frames(p)
        assert p.evaluate("document.activeElement.member?.uid") == uid, uid
    assert not p.evaluate('!!opened')
    if not tablet:
        assert p.evaluate("readPoint('f1').top") == before['top']
    assert not errors, errors
    print('tablet' if tablet else 'directory', 'keys' if keys else 'mouse', after, flush=True)
    p.close()


def interrupted(ctx, url, case):
    p, errors = edit(ctx, url, motion=True, long=case in ('sibling', 'hide'))
    if case == 'failure':
        p.evaluate("""()=>{
          const put=Storage.prototype.setItem
          Storage.prototype.setItem=function(k,v){
            if(k===storeKey)throw new DOMException('full','QuotaExceededError')
            return put.call(this,k,v)
          }
          try{$('#ok').click()}finally{Storage.prototype.setItem=put}
        }""")
        expect(p.locator('#error')).to_contain_text('失败')
        expect(p.locator('#title')).to_have_value('Renamed')
        assert p.evaluate("dlg.open&&dlg.contains(document.activeElement)&&!opened")
        assert p.evaluate("folders().find(x=>x.uid==='f3').items[0].name") == 'Site 333'
    elif case in ('delete', 'sibling', 'hide', 'empty'):
        if case in ('hide', 'empty'):
            p.click('#hide')
        else:
            p.click('#delete')
            p.locator('#delete + .localAction').click()
        settled(p)
        if case == 'delete':
            assert p.evaluate("!dlg.open&&!opened&&!folders().some(f=>f.items.some(x=>x.uid==='s333'))")
            assert p.evaluate("readPoint('s199').focus==='s199'&&readPoint('s199').visible")
        elif case == 'empty':
            assert p.evaluate("opened.uid==='f3'&&!inside.querySelector('.launch')")
            expect(p.locator('#folderBack')).to_be_focused()
        else:
            assert p.evaluate("opened.uid==='f3'&&document.activeElement.member?.uid==='other42'")
            expect(p.locator(LINK)).to_have_count(0)
    elif case == 'move':
        p.select_option('#dest', index=0)
        p.click('#ok')
        settled(p)
        assert p.evaluate("!dlg.open&&!opened&&current().items.some(x=>x.uid==='s333')")
        assert p.evaluate("readPoint('f1').focus==='f1'")
        expect(p.locator('.dirList .siteLink[href="https://example.invalid/333"]')).to_be_in_viewport()
    else:
        p.evaluate("""name=>{
          $('#ok').click()
          if(dlg.open)throw Error('Save did not close the editor')
          if(name==='page')goPage(1,false)
          if(name==='source'){
            state.siteLibraries??={}
            state.siteLibraries.manual={layout:'directory',pages:structuredClone(state.pages),page:state.page}
            Core.setSiteSource(state,'directory','manual')
            closeFolder()
            paint()
            openFolder(folders().find(x=>x.uid==='f3'))
          }
          if(name==='back')folderBack()
          if(name==='reopen'){
            const folder=opened
            closeFolder()
            openFolder(folder)
          }
          if(name==='replace')editItem(opened,opened.items[0])
          if(name==='transfer')$('#folderClose').focus()
        }""", case)
        settled(p)
        if case == 'page':
            assert p.evaluate('state.page===1&&!opened')
        if case == 'source':
            assert p.evaluate("Core.siteSource(state)==='manual'&&opened.uid==='f3'")
        if case in ('source', 'reopen'):
            expect(p.locator('#folderBack')).to_be_focused()
        if case == 'back':
            assert p.evaluate("opened.uid==='f2'&&document.activeElement.member?.uid==='f3'")
        if case == 'replace':
            expect(p.locator('#title')).to_be_focused()
            expect(p.locator('#title')).to_have_value('Renamed')
        if case == 'transfer':
            expect(p.locator('#folderClose')).to_be_focused()
    assert not p.evaluate("inside.contains(document.activeElement)&&document.activeElement.member?.uid==='s333'")
    assert not errors, errors
    print(case, 'OK', flush=True)
    p.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge']:
            with isolated(pw, target, ROOT/'dist') as pair:
                success(*pair)
                success(*pair, keys=True, long=True, motion=True)
                success(*pair, long=True, tablet=True)
                for case in ('page', 'source', 'delete', 'sibling', 'hide', 'empty', 'move',
                             'failure', 'back', 'reopen', 'replace', 'transfer'):
                    interrupted(*pair, case)
