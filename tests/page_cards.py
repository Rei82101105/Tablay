"""Verify card and widget motion together while a pointer is still down."""
import sys
from directory import ROOT, open_page, sync_playwright, expect


def check(pw,target):
    browser=pw.chromium.launch(channel='msedge' if target=='edge' else target)
    ctx=browser.new_context(viewport=dict(width=1440,height=900),offline=True)
    p,errors=open_page(ctx,(ROOT/'dist'/target/'index.html').as_uri())
    p.evaluate("""async()=>{
        await view(true,'tablet')
        state.motion=true
        state.pages=['a','b','c'].map(uid=>({uid,items:slots([site(uid,'https://'+uid+'.test')])}))
        delete state.home
        state.placements=state.placements.map(row=>({...row,page:'a',part:0}))
        state.page=0
        organize(true)
        draw()
    }""")
    expect(p.locator('#phoneTools')).to_be_visible()
    switch=p.locator('#phoneIconStyle')
    switch.click()
    expect(p.locator('body')).to_have_attribute('data-icon-style','soft')
    p.click('[data-icon-choice=glass]')
    expect(p.locator('body')).to_have_attribute('data-icon-style','glass')
    p.keyboard.press('Control+z')
    expect(p.locator('body')).to_have_attribute('data-icon-style','soft')
    placed=p.evaluate("state.placements")
    assert {row['type'] for row in placed}=={'clock','search'}
    expect(p.locator('#pageGrip,.phonePeek')).to_have_count(0)
    for horizontal in (True,False):
        for snap in (True,False):
            p.evaluate("""([horizontal,snap])=>{
                state.horizontal=horizontal
                state.snapGrid=snap
                state.page=0
                draw()
            }""",[horizontal,snap])
            p.wait_for_timeout(250)
            axis='x' if horizontal else 'y'
            def coords():
                return p.evaluate("""axis=>{
                    const s=pages.children[1]
                    return [s,s.querySelector('.app'),s.querySelector('.pageTools'),s.nextElementSibling,
                            $('#clock'),q.form].map(el=>el.getBoundingClientRect()[axis])
                }""",axis)
            def point(d):
                p.mouse.move(690+d*horizontal,570+d*(not horizontal),steps=5)
            start=coords()
            p.evaluate("""()=>{
                const card=pages.children[1],next=card.nextElementSibling
                window.beforeSort={card,next,icon:card.querySelector('.app'),dot:$('#pager').children[1]}
            }""")
            assert p.evaluate("""()=>[...document.querySelectorAll('#pages .pageTools:not([hidden])')].every(bar=>{
                const card=bar.closest('.sheet').getBoundingClientRect()
                const badge=bar.querySelector('svg').getBoundingClientRect()
                return badge.top>card.top+5 && Math.abs((badge.left+badge.right-card.left-card.right)/2)<1
            })""")
            point(0)
            p.mouse.down()
            point(-226)
            mid=coords()
            assert all(abs(b-a+226)<2 for a,b in zip(start,mid)),(axis,snap,start,mid)
            point(-19)
            p.wait_for_timeout(115)
            p.mouse.up()
            p.wait_for_function('!pageSwipe.active()')
            assert p.evaluate('state.page===0')
            assert all(abs(a-b)<2 for a,b in zip(start,coords()))
            # A held card follows the pointer. Escape restores it without closing edit mode.
            point(0)
            p.mouse.down()
            p.wait_for_function('PhoneEdit.sorting()',timeout=1500)
            point(285)
            held=coords()
            assert p.evaluate("""()=>['#clock','form'].every(key=>{
                const el=$(key),r=el.getBoundingClientRect()
                return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
            })""")
            assert all(abs(held[j]-start[j]-285)<2 for j in (0,1,4,5)),(start,held)
            p.keyboard.press('Escape')
            p.mouse.up()
            p.wait_for_timeout(260)
            assert p.evaluate("organizing&&!PhoneEdit.sorting()&&state.pages[0].uid==='a'")
            assert all(abs(a-b)<2 for a,b in zip(start,coords())),(start,coords())
            point(0)
            p.mouse.down()
            p.wait_for_function('PhoneEdit.sorting()',timeout=1500)
            point(285)
            p.mouse.up()
            p.wait_for_timeout(260)
            assert p.evaluate("[state.page,current().uid,homeIndex()]")==[1,'a',1]
            assert p.evaluate("state.placements")==placed
            assert p.evaluate("""()=>{
                const {card,next,icon,dot}=beforeSort
                return pages.children[2]===card&&pages.children[1]===next&&icon===card.querySelector('.app')&&
                       dot===$('#pager').children[2]&&dot.matches('.current')&&dot.getAttribute('aria-label')==='第 2 屏，主屏'
            }"""), 'Reordering recreated desktop elements or lost the main screen'
            landed=p.evaluate("""axis=>[$('#clock'),q.form].map(el=>el.getBoundingClientRect()[axis])""",axis)
            assert all(abs(a-b)<2 for a,b in zip(start[-2:],landed)),(axis,snap,start,landed)
            p.locator('#layoutUndo').click()
            assert p.evaluate("current().uid==='a'&&state.page===0")
        # Stay near the edge to move several desktops without lifting.
        p.mouse.move(1030,530)
        p.mouse.down()
        p.wait_for_function("PhoneEdit.sorting()")
        p.mouse.move(*((1435,530) if horizontal else (1030,895)),steps=6)
        p.wait_for_function("$('#pager').children[3].matches('.current')",timeout=1800)
        p.mouse.move(1030,530,steps=6)
        p.mouse.up()
        p.wait_for_timeout(260)
        assert p.evaluate("state.pages.map(p=>p.uid).join('')==='abc'&&state.page===0")
        # The wrong pair of edges must not page while placing an icon.
        tile=p.locator('.sheet.editingCurrent .glyph').first
        tile.hover()
        p.mouse.down()
        p.mouse.move(*((720,895) if horizontal else (1435,450)),steps=5)
        p.wait_for_timeout(500)
        assert p.evaluate("drag?.moved&&state.page===0")
        p.mouse.move(*((1435,450) if horizontal else (720,895)),steps=5)
        p.evaluate("""axis=>{
            const source=pages.children[0],target=pages.children[1]
            const pos=el=>el.getBoundingClientRect()[axis]
            const a=pos(source),b=pos(target),c=pos($('#clock')),ghost=pos(drag.ghost)
            window.framesSeen=[]
            function sample(){
                if(!drag||state.page===1)return
                if(drag.turn&&!$('#clock').inert&&pos(source)<a-1&&pos(target)>a+1){
                    framesSeen.push([pos(source)-a,pos(target)-b,pos($('#clock'))-c,pos(drag.ghost)-ghost])
                }
                requestAnimationFrame(sample)
            }
            sample()
        }""",axis)
        p.wait_for_function("state.page===1",timeout=2000)
        frames=p.evaluate('framesSeen')
        assert len(frames)>=2 and all(abs(a-b)<2 and abs(a-c)<2 and abs(g)<1 for a,b,c,g in frames),frames
        p.keyboard.press('Escape')
        p.mouse.up()
        assert p.evaluate("!drag&&organizing&&state.page===0")
        # Releasing while the track is moving only affects the incoming desktop.
        tile.hover()
        p.mouse.down()
        p.mouse.move(720,545,steps=4)
        p.mouse.wheel(0,120)
        p.wait_for_function("!!drag?.turn")
        p.mouse.up()
        p.wait_for_function("!drag")
        assert p.evaluate("state.page===1&&current().items.length===2&&!state.pages[0].items.length")
        p.locator('#layoutUndo').click()
        assert p.evaluate("state.page===0&&current().items.length===1")
        # A direct drop on a pager dot also travels through the live track.
        tile.hover()
        p.mouse.down()
        p.mouse.move(720,545,steps=4)
        dot=p.locator('#pager button').nth(1).bounding_box()
        p.mouse.move(dot['x']+dot['width']/2,dot['y']+dot['height']/2)
        p.mouse.up()
        assert p.evaluate("drag?.released&&drag.turn?.next===1")
        p.wait_for_function("!drag")
        assert p.evaluate("state.page===1&&current().items.length===2&&!state.pages[0].items.length")
        p.locator('#layoutUndo').click()
        # An interrupted turn must not complete behind a cancelled drag.
        tile.hover()
        p.mouse.down()
        p.mouse.move(720,545,steps=4)
        p.keyboard.press('PageDown')
        p.wait_for_function("!!drag?.turn")
        p.keyboard.press('Escape')
        p.mouse.up()
        p.wait_for_timeout(320)
        assert p.evaluate("!drag&&state.page===0&&organizing&&!pages.matches('.panning')")
    # A first move from an untouched grid must leave the slot available
    # for the return trip, even after a complete render.
    p.evaluate("""()=>{
        state.horizontal=true
        state.snapGrid=true
        state.page=0
        current().items=slots(['one','two','three'].map(n=>site(n,'https://'+n+'.test')))
        draw()
        const m=pages.children[sheetIndex].firstElementChild.metrics
        window.cellsBefore=current().items.map(x=>m.cells.get(x))
    }""")
    tile=p.locator('.editingCurrent .app').nth(1).locator('.glyph')
    tile.hover()
    p.mouse.down()
    p.mouse.move(760,540,steps=4)
    p.keyboard.press('PageDown')
    p.mouse.up()
    p.wait_for_function("!drag")
    assert p.evaluate("""()=>{
        goPage(1,false)
        const m=pages.children[sheetIndex].firstElementChild.metrics
        return current().items.length===2&&!m.tiles.has(cellsBefore[1])&&m.tiles.get(cellsBefore[2])?.item.name==='three'
    }""")
    assert not errors,errors
    browser.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome']:
            check(pw,target)
            print(target,'wide screen, both axes, both layouts, direct manipulation OK')
