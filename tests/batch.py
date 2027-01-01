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
    # Ctrl-drag from empty space adds icons and never turns the page.
    p.wait_for_timeout(250)
    a,b=[p.locator('.editingCurrent .glyph').nth(i).bounding_box() for i in (0,1)]
    for cancel in (True,False):
        p.keyboard.down('Control')
        p.mouse.move(a['x']+2,a['y']+a['height']+70)
        p.mouse.down()
        if not cancel:
            p.evaluate("renderDesk()")
        p.mouse.move(b['x']+b['width']/2,a['y']+5,steps=4)
        expect(p.locator('.inMarquee')).to_have_count(2)
        if cancel:
            p.keyboard.press('Escape')
        p.mouse.up()
        p.keyboard.up('Control')
        expect(p.locator('#deskMarquee')).to_have_count(0)
        expect(p.locator('.batchSelected')).to_have_count(0 if cancel else 2)
        assert p.evaluate('organizing&&state.page===0&&!pageSwipe.active()')
    bar.locator('button').first.click()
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
    p.locator('.editingCurrent .folderSelect').first.click()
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
    # An older "remove" could leave an entire page hidden. The editor
    # should still offer deletion, but must explain and confirm the loss.
    trash = p.locator('#phoneDelete')
    expect(trash).to_be_visible()
    expect(trash).to_have_accessible_name('删除桌面（含隐藏项）')
    trash.click()
    expect(p.locator('#pageSummary')).to_contain_text('隐藏')
    p.click('#cancelPage')
    assert p.evaluate('current().items.length===2&&state.pages.length===3')
    trash.click()
    p.click('#confirmPage')
    assert p.evaluate('organizing&&state.pages.length===2')
    p.locator('#msg button').click()
    assert p.evaluate('organizing&&current().items.every(x=>Core.tileHidden(x,"tablet"))')
    p.keyboard.press('Control+z')
    assert p.evaluate('JSON.stringify(state.pages)') == before

    # Directional hide and real removal are separate even for a selection
    # across pages containing a folder and two identical URLs.
    screen(1)
    pick('C')
    screen(0)
    pick('A')
    pick('B')
    p.locator('.editingCurrent .folderSelect').first.click()
    remove = bar.get_by_role('button', name='移除', exact=True)
    remove.click()
    expect(p.locator('#modal')).to_contain_text('文件夹')
    p.click('#cancelBatchRemove')
    assert p.evaluate('JSON.stringify(state.pages)') == before
    expect(bar.locator('button').first).to_have_text('4')
    remove.click()
    p.click('#confirmBatchRemove')
    assert p.evaluate("""()=>{
        const [first,second,third]=JSON.parse(readDesktop()).pages
        return !first.items.length&&!third.items.length&&second.items.length===1&&
            second.items[0].name==='A'&&second.items[0].hidden==='tablet'
    }""")
    expect(p.locator('#msg')).to_contain_text('已移除 4 项')
    expect(trash).to_have_accessible_name('删除空白桌面')
    trash.click()
    expect(p.locator('#modal')).to_be_hidden()
    assert p.evaluate('organizing&&state.pages.length===2')
    p.keyboard.press('Control+z')
    assert p.evaluate('state.pages.length===3&&!current().items.length')
    p.keyboard.press('Control+z')
    assert p.evaluate('JSON.stringify(state.pages)') == before

    screen(0)
    pick('B')
    remove.click()
    expect(p.locator('#modal')).to_be_hidden()
    assert p.evaluate('current().items.map(x=>x.name)') == ['A','folder']
    undo()

    screen(0)
    pick('A')
    p.locator('.editingCurrent .folderSelect').first.click()
    bar.get_by_role('button',name='移动').click()
    p.locator('[data-sheet="-1"]').click()
    assert p.evaluate("state.page===3&&current().items.length===2&&current().items[1].items[0].name==='child'")
    undo()
    screen(0)
    pick('B')
    p.keyboard.press('Escape')
    expect(bar).to_be_hidden()
    assert p.evaluate('JSON.stringify(state.pages)') == before

    def center(name):
        r = p.locator('#pages .plane .app').filter(has=p.get_by_text(name, exact=True)).locator('.glyph').bounding_box()
        return r['x']+r['width']/2, r['y']+r['height']/2

    def lift(name):
        x, y = center(name)
        p.mouse.move(x, y)
        p.mouse.down()
        p.mouse.move(x+14, y)
        expect(p.locator('#dragItem .launch')).to_have_attribute('data-count', '2')
        expect(p.locator('#dragItem .batchLayer')).to_have_count(1)

    # A cancelled drag keeps the selection. The second attempt must still
    # reject a hidden duplicate, even after panning to another page.
    pick('A')
    pick('B')
    lift('A')
    p.keyboard.press('Escape')
    p.mouse.up()
    expect(p.locator('.batchSelected')).to_have_count(2)
    lift('B')
    p.mouse.move(355, 370)
    expect(p.locator('.editingCurrent')).to_have_js_property('page', 1)
    p.mouse.move(170, 370)
    p.mouse.up()
    assert p.evaluate('state.page===0 && JSON.stringify(state.pages)') == before
    expect(p.locator('.batchSelected')).to_have_count(2)
    lift('B')
    p.mouse.move(*center('folder'))
    p.mouse.up()
    assert p.evaluate("current().items[0].items.map(x=>x.name)") == ['child','A','B']
    undo()

    # Use a real touch pointer to move the group across two screens.
    if ctx.browser is None or ctx.browser.browser_type.name == 'chromium':
        cdp = ctx.new_cdp_session(p)
        cdp.send('Emulation.setTouchEmulationEnabled', {'enabled':True})
        def touch(kind, *xy):
            points = [dict(x=xy[0],y=xy[1],id=1)] if xy else []
            cdp.send('Input.dispatchTouchEvent', dict(type='touch'+kind,touchPoints=points))
        pick('A')
        pick('B')
        touch('Start', *center('B'))
        touch('Move', 180, 370)
        touch('Cancel')
        expect(p.locator('#dragItem')).to_have_count(0)
        expect(p.locator('.batchSelected')).to_have_count(2)
        touch('Start', *center('B'))
        touch('Move', 355, 370)
        expect(p.locator('.editingCurrent')).to_have_js_property('page', 1)
        touch('Move', 175, 370)
        expect(p.locator('.editingCurrent .gridPreview')).to_have_count(1)
        touch('Move', 355, 370)
        expect(p.locator('.editingCurrent')).to_have_js_property('page', 2)
        touch('Move', 220, 370)
        touch('End')
        assert p.evaluate("current().items.map(x=>x.name)") == ['B','A']
        assert p.evaluate('new Set(current().items.map(x=>x.slot)).size===2')
        undo()
        assert p.evaluate('state.page===0')
        cdp.send('Emulation.setTouchEmulationEnabled', {'enabled':False})
        cdp.detach()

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
    expect(bar).to_be_hidden()
    p.mouse.click(*center('C'),button='right')
    p.locator('#freeArrange').get_by_role('menuitem',name='移动到').click()
    expect(p.locator('[data-sheet="1"]')).to_be_disabled()  # hidden A
    p.locator('#close').click()
    screen(0)
    pick('A')
    expect(bar).to_be_hidden()
    p.mouse.click(*center('B'),button='right')
    p.locator('#freeArrange').get_by_role('menuitem',name='移动到').click()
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
    expect(bar).to_be_hidden()
    p.mouse.click(*center('A'),button='right')
    p.locator('#freeArrange').get_by_role('menuitem',name='移除',exact=True).click()
    p.click('#confirmBatchRemove')
    assert p.evaluate('current().items.map(x=>x.name)') == ['folder']
    undo()
    pick('A')
    pick('B')
    p.mouse.click(*center('A'),button='right')
    p.locator('#freeArrange').get_by_role('menuitem',name='移动到').click()
    p.locator('[data-sheet="2"]').click()
    assert p.evaluate("current().items.map(x=>x.pos)") == [[.8, .7], [.2, .2]]
    undo()
    pick('A')
    pick('B')
    # On the same free canvas the selected pair moves as a rigid unit.
    # B is left of A, so moving A to 130 must stop when B hits the edge.
    ax, ay = center('A')
    bx, by = center('B')
    lift('A')
    p.mouse.move(130, 375)
    p.mouse.up()
    x, y = center('A')
    left, top = center('B')
    assert abs(x-left-(ax-bx))<2 and abs(y-top-(ay-by))<2, (x,y,left,top)
    assert x>130 and abs(y-375)<=p.evaluate('pages.children[sheetIndex].firstElementChild.metrics.pitch/2')
    assert p.evaluate('current().items[1].pos[0]') < .001
    assert p.evaluate('''()=>{
        const m=pages.children[sheetIndex].firstElementChild.metrics
        const points=current().items.map(x=>point(x,m))
        return points.every((a,i)=>points.slice(i+1).every(b=>!intersects(a,b,m)))
    }''')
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
    screen(0)
    pick('T0')
    pick('T1')
    lift('T1')
    p.mouse.move(355, 370)
    expect(p.locator('.editingCurrent')).to_have_js_property('screenPart', 1)
    p.mouse.move(210, 370)
    p.mouse.up()
    assert p.evaluate('''()=>{
        const m=pages.children[sheetIndex].firstElementChild.metrics
        return m.part===1 && m.items.length===3 && m.items.some(x=>x.name==='T0') &&
            m.items.some(x=>x.name==='T1') && new Set(m.cells.values()).size===13
    }''')
    undo()
    assert p.evaluate('currentPart()===0')
    pick('T0')
    pick('T1')
    lift('T0')
    p.mouse.move(355, 370)
    expect(p.locator('.editingCurrent')).to_have_js_property('screenPart', 1)
    p.mouse.move(220, 370)
    p.mouse.move(355, 370)
    expect(p.locator('#pager .draft.current')).to_have_count(1)
    p.mouse.move(200, 360)
    p.mouse.up()
    assert p.evaluate('state.pages.length===2 && current().items.length===2')
    undo()
    # Select every visible site without entering edit mode. Delete the
    # resulting empty page and reopen the app: no hidden remnants or returns.
    p.evaluate("""()=>{
        organize(false)
        const page=names=>({uid:Core.uid(),items:slots(names.map(n=>site(n,'https://example.org/'+n)))})
        delete state.home
        delete state.otherDesktop
        Object.assign(state,{page:0,pages:[page(['one','two']),page(['keep'])],snapGrid:false,placements:[]})
        draw()
        document.activeElement.blur()
    }""")
    p.keyboard.press('Control+a')
    expect(p.locator('.batchSelected')).to_have_count(2)
    p.locator('.batchSelected .glyph').first.click(button='right')
    p.locator('#freeArrange').get_by_role('menuitem',name='移除',exact=True).click()
    p.click('#confirmBatchRemove')
    assert p.evaluate('!organizing&&!current().items.length&&!Widgets.hasMissingIcons()')
    p.locator('#pager .current').click(button='right')
    p.locator('#dirMenu').get_by_text('删除页面',exact=True).click()
    p.reload()
    expect(p.locator('body.painted')).to_be_attached()
    assert p.evaluate("""()=>{
        const saved=Core.validate(JSON.parse(readDesktop()),TARGET_INDEX)
        if(saved.pages.length!==1||Widgets.hasMissingIcons())return false
        for(const layout of ['tablet','directory','tiles','tablet']){
            Core.switchLayout(saved,layout)
            const sites=saved.pages.flatMap(page=>page.items)
            if(sites.length!==1||sites[0].name!=='keep')return false
        }
        return saved.pages.length===1
    }""")
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge', 'extension']:
            with isolated(pw, target, ROOT/'dist') as (ctx, url):
                check(ctx, url)
            print(target, 'desktop batch editing OK')
