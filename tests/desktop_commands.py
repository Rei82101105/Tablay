"""Exercise Windows desktop commands after pointer, keyboard and page changes."""
import argparse
from pathlib import Path

from directory import ROOT, expect, isolated, open_page, sync_playwright
from windows_desktop import seed


def reset(p):
    seed(p)
    p.evaluate("state.motion=false;state.desktopIconSize='medium';draw()")


def launch(p, name):
    return p.locator(f'#pages .launch[aria-label="{name}"]')


def select(p, name):
    launch(p, name).click(modifiers=['Control'])


def centre(node):
    rect=node.bounding_box()
    return rect['x']+rect['width']/2,rect['y']+rect['height']/2


def stale_selection(p):
    for action in ['escape','toggle','blank','cut-cancel','other-page','mixed','rename-blank']:
        reset(p)
        select(p,'S1')
        before=p.evaluate('state.pages')
        if action=='escape':p.keyboard.press('Escape')
        if action=='toggle':select(p,'S1')
        if action=='blank':p.mouse.click(770,355)
        if action=='cut-cancel':
            p.keyboard.press('Control+x')
            p.keyboard.press('Escape')
        if action=='other-page':p.keyboard.press('PageDown')
        if action=='mixed':
            select(p,'S2')
            select(p,'S2')
            p.keyboard.press('Escape')
        if action=='rename-blank':
            p.keyboard.press('F2')
            p.keyboard.press('Enter')
            p.mouse.click(770,355)
        assert p.locator('#pages .batchSelected').count()==0
        p.keyboard.press('Delete')
        assert p.evaluate('state.pages')==before,action
    # A keyboard user who explicitly focuses a shortcut can still act on it.
    reset(p)
    launch(p,'S0').focus()
    p.keyboard.press('Tab')
    expect(launch(p,'S1')).to_be_focused()
    p.keyboard.press('Delete')
    expect(launch(p,'S1')).to_have_count(0)
    p.keyboard.press('Control+z')
    expect(launch(p,'S1')).to_be_visible()


def finish_name(p):
    reset(p)
    select(p,'S1')
    p.keyboard.press('F2')
    field=p.locator('.desktopRename')
    field.fill('资料')
    p.mouse.click(770,355)
    assert field.count()==0 and launch(p,'资料').count()==1
    expect(launch(p,'资料').locator('.siteLetter,.pendingIcon')).to_have_text('资')
    p.keyboard.press('Control+z')
    expect(launch(p,'S1')).to_be_visible()
    select(p,'S1')
    p.keyboard.press('F2')
    field.fill('新名称')
    launch(p,'Folder').click()
    expect(launch(p,'新名称')).to_have_count(1)
    expect(p.locator('#inside .launch[aria-label="S10"]')).to_be_visible()
    p.keyboard.press('Escape')


def cut_in_place(p):
    reset(p)
    before=p.evaluate('state.pages')
    selected=[launch(p,n) for n in ('S1','S2')]
    start=[centre(node) for node in selected]
    for n in ('S1','S2'):select(p,n)
    p.keyboard.press('Control+x')
    expect(p.locator('#pages .desktopCut')).to_have_count(2)
    p.mouse.click(684,368,button='right')
    p.locator('#layoutActions').get_by_role('button',name='粘贴',exact=True).click()
    end=[centre(node) for node in selected]
    assert abs(end[0][0]-684)<50 and abs(end[0][1]-368)<55,(start,end)
    assert end[1][0]==end[0][0] and end[1][1]-end[0][1]==start[1][1]-start[0][1]
    assert p.evaluate('current().items.map(item=>item.uid).sort()')==sorted(t['uid'] for t in before[0]['items'])
    expect(p.locator('#pages .desktopCut')).to_have_count(0)
    p.keyboard.press('Control+z')
    assert p.evaluate('state.pages')==before
    p.keyboard.press('Control+y')
    assert [centre(node) for node in selected]==end
    select(p,'S0')
    p.keyboard.press('Control+x')
    p.keyboard.press('Escape')
    assert not p.locator('#msg').is_visible() or '已剪切' not in p.locator('#msg').inner_text()


def shortcut_hints(p):
    reset(p)
    menu=p.locator('#dirMenu')
    launch(p,'S1').click(button='right')
    expect(menu).to_be_visible()
    assert menu.locator('.menuBreak').evaluate_all("list=>list.map(b=>b.getAttribute('aria-label'))")==['剪切','在此布局隐藏']
    assert menu.locator('kbd[aria-hidden=true]').all_inner_texts()==['Ctrl + X','Ctrl + C','F2','Delete']
    expect(menu.get_by_role('menuitem',name='复制',exact=True)).to_be_visible()
    p.keyboard.press('F2')
    expect(menu).to_be_hidden()
    expect(p.locator('.desktopRename')).to_have_value('S1')
    p.keyboard.press('Escape')
    launch(p,'S1').click(button='right')
    p.keyboard.press('Control+x')
    expect(menu).to_be_hidden()
    expect(p.locator('#pages .desktopCut')).to_have_count(1)
    p.keyboard.press('Escape')
    p.keyboard.press('Delete')
    assert launch(p,'S1').count()==1,'Delete acted on an abandoned cut'
    launch(p,'Folder').click()
    p.locator('#inside .launch[aria-label="S10"]').click(button='right')
    expect(menu).to_be_visible()
    assert menu.locator('kbd').count()==0
    p.keyboard.press('Escape')
    p.keyboard.press('Escape')
    p.evaluate("state.snapGrid=true;draw()")
    launch(p,'S1').click(button='right')
    expect(menu).to_be_visible()
    assert menu.locator('kbd').count()==0
    p.keyboard.press('Escape')


def keyboard_focus(p):
    reset(p)
    p.set_viewport_size(dict(width=842,height=562))
    p.wait_for_timeout(220)
    before=p.evaluate('state.pages')
    launch(p,'S1').focus()
    for arrow,target in [('Down','S2'),('Right','S7'),('Down','Folder'),('Left','S3')]:
        p.keyboard.press('Arrow'+arrow)
        assert launch(p,target).evaluate('el=>el===document.activeElement'),arrow
    assert p.evaluate('state.pages')==before
    p.keyboard.press('Control+Space')
    assert p.evaluate("DeskBatch.selection().map(x=>x.name)")==['S3']
    p.keyboard.press('Escape')
    p.keyboard.press('Delete')
    assert p.evaluate('state.pages')==before
    long_desktop(p)
    launch(p,'Long name 0').focus()
    for i in range(12):p.keyboard.press('ArrowDown')
    expect(launch(p,'Long name 84')).to_be_focused()
    expect(launch(p,'Long name 84')).to_be_in_viewport(ratio=1)
    p.keyboard.press('ArrowRight')
    expect(launch(p,'Long name 90')).to_be_focused()
    assert p.evaluate("document.activeElement.getBoundingClientRect().bottom<$('#pager').getBoundingClientRect().top")


def fallback_sizes(p):
    reset(p)
    for size in ['small','medium','large']:
        p.evaluate("value=>{state.desktopIconSize=value;draw()}",size)
        ratio=launch(p,'S0').locator('.siteLetter,.pendingIcon').evaluate("""el=>
            parseFloat(getComputedStyle(el).fontSize)/el.closest('.glyph').offsetHeight""")
        assert .37<=ratio<=.5,(size,ratio)
        assert launch(p,'S0').evaluate("""link=>{
            const box=link.parentElement.getBoundingClientRect()
            const icon=link.querySelector('.glyph').getBoundingClientRect()
            const text=link.querySelector('.caption').getBoundingClientRect()
            return icon.top-box.top===4 && text.top-icon.bottom===4 && text.bottom<=box.bottom
        }"""),size
    p.evaluate('state.snapGrid=true;draw()')
    assert not p.evaluate("document.body.classList.contains('windowsDesktop')")
    expect(launch(p,'S0').locator('.siteLetter,.pendingIcon')).to_have_css('font-size','25px')


def pager_drop(p):
    reset(p)
    def drag_to(name,point):
        p.mouse.move(*centre(launch(p,name)))
        p.mouse.down()
        p.mouse.move(*point,steps=5)
        p.mouse.up()
    drag_to('S3',(710,412))
    snapshot=p.evaluate('state.pages')
    dot=p.locator('#pager button')
    drag_to('S3',centre(dot.first))
    assert p.evaluate('state.pages')==snapshot,'dropping on current desktop reset a manual position'
    drag_to('S3',centre(dot.nth(1)))
    assert p.evaluate("state.page===1 && current().items.some(x=>x.name==='S3')")
    p.keyboard.press('Control+z')
    assert p.evaluate('state.pages')==snapshot


def page_focus(p):
    reset(p)
    launch(p,'Folder').focus()
    p.keyboard.press('Tab')
    p.wait_for_timeout(100)
    assert p.evaluate("state.page===0 && !pages.scrollLeft"),'Tab exposed a different workspace'
    p.keyboard.press('PageDown')
    expect(launch(p,'S20')).to_be_in_viewport()
    launch(p,'S20').focus()
    p.keyboard.press('Delete')
    expect(launch(p,'S20')).to_have_count(0)


def long_desktop(p):
    reset(p)
    p.set_viewport_size(dict(width=730,height=570))
    p.evaluate("""()=>{
      current().items=Array.from({length:126},(_,i)=>({name:'Long name '+i,uid:'s'+i,slot:i,url:'https://example.test/'+i}))
      state.pages.push(...Array.from({length:16},(_,i)=>({uid:'d'+i,name:'空间 '+i,items:[]})))
      draw()
    }""")
    expect(launch(p,'Long name 0')).to_be_in_viewport()


def pager_overflow(p):
    long_desktop(p)
    pager=p.locator('#pager')
    p.mouse.move(*centre(pager))
    p.mouse.wheel(0,400)
    p.wait_for_timeout(160)
    assert pager.evaluate('el=>el.scrollLeft')>0,'the switcher did not scroll'
    assert p.evaluate('state.page===0 && pages.scrollTop===0')
    buttons=pager.locator('button')
    buttons.first.focus()
    for i in range(12):p.keyboard.press('ArrowRight')
    assert buttons.nth(12).evaluate("el=>el===document.activeElement"),'arrows did not reach the named desktops'
    assert p.evaluate('state.page===0 && pages.scrollTop===0')
    p.keyboard.press('ArrowLeft')
    p.keyboard.press('Enter')
    assert p.evaluate('state.page===11'),'only Enter should switch the workspace'


def clear_last_row(p):
    long_desktop(p)
    p.mouse.move(310,112)
    p.mouse.wheel(0,6000)
    expect(launch(p,'Long name 125')).to_be_in_viewport()
    assert p.evaluate("""()=>{
      const rect=$('#pager').getBoundingClientRect()
      return [...pages.firstElementChild.querySelectorAll('.launch')].every(el=>{
        const b=el.getBoundingClientRect()
        return b.bottom<=rect.top || b.left>=rect.right || b.right<=rect.left
      })
    }"""),'last row hidden by the pager'


def scroll_selection(p):
    long_desktop(p)
    # Start between columns three and four, even when the outer gutters
    # change with browser zoom. The first and last items still span strips.
    gutter=p.evaluate("""()=>{
      const el=pages.firstChild.firstChild,m=el.metrics
      return el.getBoundingClientRect().left+2*m.stepX+(m.stepX+m.w)/2
    }""")
    assert p.evaluate("x=>document.elementFromPoint(x,200).matches('.plane,.sheet')",gutter)
    p.mouse.move(gutter,200)
    p.mouse.down()
    try:
        p.mouse.move(9,367,steps=6)
        expect(p.locator('#deskMarquee')).to_be_visible()
        p.mouse.wheel(0,370)
        p.wait_for_timeout(220)
        assert p.evaluate("pages.scrollTop>300 && !!$('#deskMarquee')"),'wheel interrupted marquee'
        assert launch(p,'Long name 0').evaluate("el=>!el.closest('.app').classList.contains('inMarquee')")
        assert launch(p,'Long name 3').evaluate("el=>el.closest('.app').classList.contains('inMarquee')")
        assert launch(p,'Long name 43').evaluate("el=>el.closest('.app').classList.contains('inMarquee')")
    finally:
        p.mouse.up()
    assert p.evaluate("DeskBatch.selection().some(it=>it.uid==='s43')")
    p.keyboard.press('Escape')
    p.keyboard.press('Home')
    p.mouse.move(gutter,150)
    p.mouse.down()
    try:
        p.mouse.move(680,564,steps=5)
        p.wait_for_timeout(440)
        assert p.evaluate("pages.scrollTop>35"),'edge selection did not follow pointer'
        p.keyboard.press('Escape')
        assert p.evaluate("pages.scrollTop===0 && !DeskBatch.active()")
    finally:
        p.mouse.up()


def scroll_drag(p):
    long_desktop(p)
    before=p.evaluate('state.pages')
    p.mouse.move(*centre(launch(p,'Long name 0')))
    p.mouse.down()
    try:
        p.mouse.move(684,565,steps=7)
        p.wait_for_timeout(440)
        assert p.evaluate("pages.scrollTop>35 && state.page===0"),'edge drag did not follow pointer'
        p.keyboard.press('Escape')
    finally:
        p.mouse.up()
    assert p.evaluate('state.pages')==before and p.evaluate('pages.scrollTop')==0
    p.mouse.move(*centre(launch(p,'Long name 0')))
    p.mouse.down()
    p.mouse.move(684,565,steps=7)
    p.wait_for_timeout(350)
    p.mouse.move(456,306,steps=5)
    cue=centre(p.locator('#pages .gridPreview'))
    p.mouse.up()
    actual=centre(launch(p,'Long name 0').locator('..'))
    assert abs(cue[0]-actual[0])<1 and abs(cue[1]-actual[1])<1,(cue,actual)
    p.keyboard.press('Control+z')
    assert p.evaluate('state.pages')==before


def reuse_boundaries(p):
    # Keep shortcuts for reordering only. Changing content, layout or the
    # bookmark library must point all labels and events at the new model.
    reset(p)
    other=p.evaluate('state.pages[1]')
    p.evaluate("""()=>{
      window.previousLinks=[...pages.querySelectorAll('.launch')]
      tidyFreeOnce((a,b)=>b.name.localeCompare(a.name))
      setFreeAuto(true)
      setFreeAuto(false)
    }""")
    assert p.evaluate('previousLinks.every(b=>b.isConnected && b.member===b.closest(".app").item)')
    assert p.evaluate('state.pages[1]')==other
    launch(p,'S1').click(button='right')
    p.locator('#dirMenu').get_by_role('menuitem',name='编辑网址',exact=True).click()
    p.fill('#title','Edited')
    p.fill('#url','https://github.com/')
    p.click('#ok')
    edited=launch(p,'Edited')
    expect(edited).to_have_count(1)
    assert edited.evaluate("b=>b.member.url==='https://github.com/'&&b.title==='Edited'&&b.member===b.closest('.app').item")
    expect(edited.locator('img')).to_have_count(1)
    expect(launch(p,'S1')).to_have_count(0)
    p.keyboard.press('Control+z')
    expect(launch(p,'S1')).to_have_count(1)
    assert launch(p,'S1').evaluate("b=>b.member.url==='https://example.test/1'")
    p.keyboard.press('Control+y')
    expect(edited).to_have_count(1)
    p.evaluate('goPage(1,false)')
    assert p.evaluate("state.page===1&&pages.children[0].inert&&!pages.children[1].inert")
    launch(p,'S20').focus()
    p.keyboard.press('F2')
    p.fill('.desktopRename','Second')
    p.keyboard.press('Enter')
    p.evaluate("tidyFreeOnce();goPage(0,false)")
    assert p.evaluate("state.pages[1].items[0].name==='Second'&&current().items.some(x=>x.name==='Edited')")
    select(p,'Edited')
    p.keyboard.press('Control+x')
    assert p.evaluate('DeskClipboard.has()')
    p.evaluate("state.snapGrid=true;draw()")
    assert p.evaluate("""()=>!DeskClipboard.has()&&!DeskBatch.active()&&
       !pages.querySelector('.desktopCut,.desktopRename,.longDesktop,.sheet[inert]')&&
       !previousLinks.some(b=>b.isConnected)""")
    p.evaluate("state.snapGrid=false;draw();setFreeAuto(true)")
    select(p,'Edited')
    p.keyboard.press('Control+x')
    assert p.evaluate('DeskClipboard.has()')
    p.evaluate("""()=>{
      const incoming={id:'0',children:[{id:'1',title:'bar',children:[
        {id:'11',title:'Synced',url:'https://example.test/from-browser'}]}]}
      state=Core.syncToolbar(state,incoming,TARGET_INDEX,'desktop-copy','manual',['tablet']).state
      draw()
    }""")
    expect(launch(p,'Synced')).to_have_count(1)
    assert p.evaluate("!DeskClipboard.has()&&!DeskBatch.active()&&!pages.querySelector('.desktopCut')")
    p.keyboard.press('Control+z')
    p.keyboard.press('Delete')
    expect(launch(p,'Synced')).to_have_count(1)
    expect(edited).to_have_count(0)
    p.evaluate("""()=>{
      const next=structuredClone(state)
      Core.setSiteSource(next,'tablet','local')
      state=next
      draw()
    }""")
    expect(edited).to_have_count(1)
    expect(launch(p,'Synced')).to_have_count(0)
    assert p.evaluate("state.pages[1].items[0].name==='Second'&&current().autoArrange")
    p.evaluate("delete window.previousLinks")


cases=(stale_selection,finish_name,cut_in_place,shortcut_hints,keyboard_focus,fallback_sizes,pager_drop,page_focus,pager_overflow,clear_last_row,
       scroll_selection,scroll_drag,reuse_boundaries)


def check(ctx,url):
    p,errors=open_page(ctx,url)
    failures=[]
    for case in cases:
        try:
            case(p)
        except AssertionError as e:
            failures.append(case.__name__)
            print(case.__name__,'FAIL',str(e)[:270],flush=True)
            p.reload()
            expect(p.locator('body.painted')).to_be_attached()
        else:
            print(case.__name__,'PASS',flush=True)
    assert not errors,errors
    assert not failures,failures


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    parser.add_argument('targets',nargs='*',default=['edge','extension'])
    args=parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            with isolated(pw,target,args.dist.resolve()) as (ctx,url):
                check(ctx,url)
