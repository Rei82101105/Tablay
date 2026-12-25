"""Edit-mode selection on narrow screens. Runs against disposable profiles."""
import sys
from directory import ROOT, isolated, open_page, sync_playwright, expect


def check(ctx, url):
    p, errors = open_page(ctx, url)
    p.bring_to_front()
    p.set_viewport_size(dict(width=360, height=740))
    p.evaluate("()=>view(true,'tablet')")
    p.evaluate("""()=>{
        const page=items=>({uid:Core.uid(),items:slots(items)})
        const link=name=>site(name,'https://'+name+'.example.org/')
        const folder={...page([link('child')]),name:'folder'}
        state.pages=[page([link('A'),link('B'),folder]),
            page([link('C'),{...link('A'),hidden:'tablet'}]),page([])]
        state.page=0
        state.horizontal=true
        state.snapGrid=true
        state.motion=false
        state.allowRepeats=false
        state.hiddenWidgets=['tablet.clock','tablet.search','tablet.brand']
        draw()
        organize(true)
    }""")
    bar = p.locator('#deskBatch')

    def pick(name):
        p.locator('#pages').get_by_text(name, exact=True).first.click()

    def screen(n):
        p.evaluate('n=>goPage([...pages.children].findIndex(s=>s.page===n),false)', n)

    def undo():
        p.locator('#msg button').click()
        assert p.evaluate('JSON.stringify(state.pages)') == before

    before = p.evaluate('JSON.stringify(state.pages)')
    pick('A')
    expect(bar).to_be_visible()
    assert p.evaluate("document.querySelector('#deskBatch').scrollWidth<=document.querySelector('#deskBatch').clientWidth")
    pick('A')
    expect(bar).to_be_hidden()
    pick('A')
    pick('B')
    p.evaluate('renderDesk()')
    expect(p.locator('.batchSelected')).to_have_count(2)
    bar.get_by_role('button',name='移动').click()
    expect(p.locator('[data-sheet="0"]')).to_be_disabled()
    expect(p.locator('[data-sheet="1"]')).to_be_disabled()
    p.locator('[data-sheet="2"]').click()
    assert p.evaluate('current().items.map(x=>x.name)') == ['A', 'B']
    expect(bar).to_be_hidden()
    undo()

    screen(0)
    pick('folder')
    screen(1)
    pick('C')
    expect(bar.locator('button').first).to_have_text('2')
    bar.get_by_role('button',name='建文件夹').click()
    assert p.evaluate("""()=>{
        const group=current().items.find(x=>x.name==='新文件夹')
        return group.items[0].items[0].name==='child'&&group.items[1].name==='C'&&
            !group.items.some(x=>x.anchor)&&!!Core.validate(JSON.parse(JSON.stringify(state)),TARGET_INDEX)
    }""")
    undo()

    screen(0)
    pick('B')
    screen(1)
    pick('C')
    bar.get_by_role('button',name='隐藏').click()
    assert p.evaluate("""()=>{
        const items=state.pages.flatMap(x=>x.items)
        return items.length===5&&items.filter(x=>Core.tileHidden(x,'tablet')).length===3&&
            !items.some(x=>Core.tileHidden(x,'directory'))
    }""")
    undo()

    screen(0)
    pick('A')
    pick('folder')
    bar.get_by_role('button',name='移动').click()
    p.locator('[data-sheet="-1"]').click()
    assert p.evaluate("state.page===3&&current().items.length===2&&current().items[1].items[0].name==='child'")
    undo()
    screen(0)
    pick('B')
    p.keyboard.press('Escape')
    expect(bar).to_be_hidden()
    assert p.evaluate('JSON.stringify(state.pages)') == before
    # Free mode retains the coordinate of A but resolves the collision
    # between B and an existing manually positioned destination item.
    p.evaluate("""()=>{
        state.snapGrid=false
        const [a,b]=state.pages[0].items
        const c=state.pages[1].items[0]
        a.pos=[.8,.7]
        b.pos=c.pos=[.2,.2]
        for(const item of [a,b,c])delete item.slot
        draw()
    }""")
    before = p.evaluate('JSON.stringify(state.pages)')
    pick('A')
    pick('B')
    screen(1)
    pick('C')
    bar.get_by_role('button',name='移动').click()
    expect(p.locator('[data-sheet="1"]')).to_be_disabled()  # hidden A
    p.locator('#close').click()
    screen(0)
    pick('A')
    bar.get_by_role('button',name='移动').click()
    p.locator('[data-sheet="1"]').click()
    assert p.evaluate("""()=>{
        const [c,hidden,b]=current().items
        const m=pages.children[sheetIndex].firstElementChild.metrics
        return c.name==='C'&&hidden.hidden==='tablet'&&b.name==='B'&&
            !intersects(point(c,m),point(b,m),m)&&!b.pos&&c.pos[0]===.2
    }""")
    undo()
    screen(0)
    pick('A')
    pick('B')
    bar.get_by_role('button',name='移动').click()
    p.locator('[data-sheet="2"]').click()
    assert p.evaluate("current().items.map(x=>x.pos)") == [[.8, .7], [.2, .2]]
    undo()
    # Overflow sheets are projections of one page. A same-page move must
    # keep the selected item exactly once and still land on its new screen.
    p.evaluate("""()=>{
        state.snapGrid=true
        state.gridColumns=4
        state.gridRows=3
        state.pages=[{uid:Core.uid(),items:slots(Array.from({length:13},
            (_,i)=>site('T'+i,'https://t'+i+'.example.org/')))}]
        state.page=0
        draw()
    }""")
    before = p.evaluate('JSON.stringify(state.pages)')
    pick('T0')
    bar.get_by_role('button',name='移动').click()
    p.locator('[data-sheet="1"]').click()
    assert p.evaluate("""()=>{
        const m=pages.children[sheetIndex].firstElementChild.metrics
        return state.pages.length===1&&current().items.length===13&&m.part===1&&
            m.items.some(x=>x.name==='T0')&&new Set(m.cells.values()).size===13
    }""")
    undo()
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge', 'extension']:
            with isolated(pw, target, ROOT/'dist') as (ctx, url):
                check(ctx, url)
            print(target, 'desktop batch editing OK')
