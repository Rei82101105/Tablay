"""Widget placements belong to their desktop, never to the Home flag."""
import sys
from directory import ROOT, isolated, open_page, sync_playwright, expect
from integration import leave_studio


def check(ctx,url):
    p,errors=open_page(ctx,url)
    p.bring_to_front()
    p.evaluate("()=>view(true,'tablet')")
    clock=p.locator('#clock')
    search=p.locator('#q')
    dots=p.locator('#pager button')

    def visible(a,b):
        for widget,shown in [(clock,a),(search,b)]:
            if shown:
                expect(widget).to_be_visible()
            else:
                expect(widget).to_be_hidden()

    placements=p.evaluate('state.placements')
    assert {w['type'] for w in placements}=={'clock','search'}
    assert {w['page'] for w in placements}=={p.evaluate('current().uid')}
    p.click('#cornerSettings')
    if not p.locator('#pluginNav').is_visible():
        p.click('#studioNav [data-section=plugins]')
    p.click('#pluginNav [data-section=full]')
    expect(p.locator('#studioContent input[name$=Everywhere]')).to_have_count(0)
    leave_studio(p)

    visible(True,True)
    p.fill('#q','保留输入')
    p.keyboard.press('Escape')
    dots.last.click()
    visible(False,False)
    assert p.evaluate('pages.lastElementChild.firstElementChild.metrics.widgets.size===0')
    p.keyboard.press('/')
    expect(search).to_be_focused()
    expect(search).to_have_value('保留输入')
    p.keyboard.press('Escape')
    visible(True,True)
    dots.last.click()
    dots.last.click(button='right')
    p.locator('#dirMenu').get_by_text('设为主屏').click()
    visible(False,False)
    assert p.evaluate('state.placements')==placements
    p.reload()
    expect(dots.last).to_have_attribute('aria-current','true')
    visible(False,False)
    assert p.evaluate("state.placements")==placements
    dots.first.click()
    visible(True,True)
    p.keyboard.press('Home')
    visible(False,False)
    p.evaluate('()=>view(false)')
    visible(True,True)
    p.evaluate("()=>view(true,'directory')")
    visible(True,True)
    p.evaluate("()=>view(true,'tablet')")
    visible(False,False)
    p.keyboard.press('/')
    expect(search).to_be_focused()
    visible(True,True)
    p.keyboard.press('Escape')
    p.evaluate('q.blur()')
    # Check both axes mid-drag. Measure the real nodes relative to the
    # sheet, not just the pagination dots or their final visibility.
    for horizontal in [False,True]:
        p.evaluate('h=>{state.snapGrid=true;state.horizontal=h;draw()}',horizontal)
        axis='x' if horizontal else 'y'
        before=[el.bounding_box()[axis] for el in [clock,search]]
        p.mouse.move(120,510)
        p.mouse.down()
        p.mouse.move(120-100*horizontal,510-100*(not horizontal))
        for el,pos in zip([clock,search],before):
            assert abs(el.bounding_box()[axis]-pos+100)<2
        p.mouse.up()
        # Reset the active sheet independently of the velocity threshold.
        p.evaluate('goPage(0,false)')
        visible(True,True)
    # One desktop can span multiple screens. The home mark may be on
    # a continuation, with distinct available slots before and after it.
    p.evaluate("""()=>{
        state.page=0
        delete state.home
        state.pages=[current()]
        current().items=Array.from({length:180},(_,i)=>({
            name:'Item '+i,url:'https://example.org/'+i,uid:'site'+i,slot:i
        }))
        draw()
    }""")
    visible(True,True)
    dots.nth(1).click()
    visible(False,False)
    p.evaluate('()=>setCurrentHome()')
    visible(False,False)
    p.reload()
    expect(dots.nth(1)).to_have_attribute('aria-current','true')
    assert p.evaluate("""()=>{
        const sheets=[...pages.children].map(s=>s.firstElementChild.metrics)
        return sheets.every((m,i)=>(m.blocked.size>0)===(i===0))&&
            sheets.flatMap(m=>m.items).length===180
    }""")
    dots.first.click()
    visible(True,True)
    # Free-position widgets scroll with their page on tall desktops.
    for horizontal in [False,True]:
        p.evaluate("""h=>{
            state.horizontal=h
            state.snapGrid=false
            delete state.home
            draw()
        }""",horizontal)
        visible(True,True)
        top=search.bounding_box()['y']
        p.evaluate("pages.scrollTop=400")
        expect(p.locator('form:has(#q)')).not_to_be_in_viewport()
        assert p.evaluate("q.form.getBoundingClientRect().bottom<0")
        p.keyboard.press('/')
        expect(search).to_be_focused()
        assert abs(search.bounding_box()['y']-top)<1
        p.keyboard.press('Escape')
        p.evaluate('q.blur()')
    # One desktop may have different widgets on distinct continuations.
    p.evaluate("""()=>{
        state.horizontal=state.snapGrid=true
        state.placements.find(w=>w.type==='search').part=1
        draw()
        goPage(0,false)
    }""")
    visible(True,False)
    dots.nth(1).click()
    visible(False,True)
    assert p.evaluate("""()=>[...pages.children].every((s,i)=>(s.firstElementChild.metrics.blocked.size>0)===(i<2))""")
    p.evaluate("""()=>{
        state.snapGrid=false
        state.pages.push({uid:'spare',items:[]})
        Object.assign(state.placements.find(w=>w.type==='search'),{page:'spare',part:0})
        draw()
        goPage(1,false)
    }""")
    visible(False,True)
    p.evaluate("goPage(0,false)")
    visible(True,False)
    p.reload()
    p.wait_for_function('ready')
    visible(True,False)
    p.keyboard.press('/')
    expect(search).to_be_focused()
    assert p.evaluate('current().uid')=='spare'
    visible(False,True)
    assert not errors,errors


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome','firefox','extension']:
            with isolated(pw,target,ROOT/'dist') as (ctx,url):
                check(ctx,url)
            print(target,'widget scope OK')
