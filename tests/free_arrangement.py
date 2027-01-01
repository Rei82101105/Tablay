"""Preview and commit an area of a 50-icon free desktop. All browser state is disposable."""
import os
from pathlib import Path
import sys
from directory import ROOT, expect, isolated, open_page, sync_playwright


def geometry(p):
    return p.evaluate("""()=>{
        const el=pages.children[sheetIndex].firstElementChild,m=el.metrics
        return [...el.querySelectorAll('.app')].map(t=>{
            const r=t.getBoundingClientRect()
            return [Math.round(r.x), Math.round(r.y), t.item.uid, r.width, r.height]
        })
    }""")


def seed(p):
    p.set_viewport_size(dict(width=2200,height=1300))
    p.evaluate("""async()=>{
        await view(true,'tablet')
        const entries=Object.values(builtin).filter(i=>i.icon&&Core.web(i.url))
        const items=Array.from({length:50},(_,i)=>{
            const x=entries[i%entries.length]
            return {uid:'item'+i,slot:i,name:x?.name||'站点'+i,id:x?.id,
                    url:x?.url||'https://example.test/'+i}
        })
        state.pages=[{uid:'desk1',items},{uid:'desk2',items:[]}]
        delete state.home
        Object.assign(state,{snapGrid:false,limitWidth:false,page:0,motion:false,
            onlineIcons:false,horizontal:true,placements:[
            {uid:'clock1',type:'clock',part:0,page:'desk1',x:50,y:10},
            {uid:'search1',type:'search',part:0,page:'desk1',x:50,y:21,searchHeight:44}]})
        draw()
        const m=pages.children[sheetIndex].firstElementChild.metrics
        items.forEach((item,i)=>{
            const x=(5+i%10*2)*m.stepX+(i*7%19)-9
            const y=m.top+(4+Math.floor(i/10)*2)*m.pitch+(i*13%21)-10
            // Keep the intentionally wavy last column inside the valid
            // backup interval even when it sits on the final cell.
            item.pos=[Math.min(1,x/(m.width-m.w)),y/(m.height-m.h)]
        })
        draw()
    }""")
    expect(p.locator('#pages .app')).to_have_count(50)


def check(ctx,url,target):
    p, errors = open_page(ctx,url)
    p.set_default_timeout(5500)
    seed(p)
    def shot(name):
        if not os.environ.get('TABLAY_SHOTS'):return
        dest = Path(os.environ['TABLAY_SHOTS'])
        dest.mkdir(exist_ok=True,parents=True)
        p.screenshot(path=str(dest/(target+'-'+name+'.png')))
    before=geometry(p)
    dx,dy=p.evaluate("()=>{const m=pages.children[0].firstElementChild.metrics;return [m.stepX,m.pitch]}")
    original=p.evaluate('state.pages')
    saved=p.evaluate('saved')
    def select(capture=False):
        a,b=before[0],before[24]
        p.keyboard.down('Shift')
        p.mouse.move(a[0]-15,a[1]-15)
        p.mouse.down()
        p.mouse.move(b[0]+b[3]+13,b[1]+b[4]+5,steps=10)
        if capture:shot('select')
        p.mouse.up()
        p.keyboard.up('Shift')
        expect(p.locator('.batchSelected')).to_have_count(15)
    select(True)
    shot('selected')
    other=[b for i,b in enumerate(before) if i%10>=5 or i>=30]
    panel=p.locator('#freeArrange')
    def show(index=14):
        expect(p.locator('#deskBatch')).to_be_hidden()
        expect(panel).to_be_hidden()
        rect=p.locator('#pages .app').nth(index).locator('.glyph').bounding_box()
        p.mouse.click(rect['x']+rect['width']/2,rect['y']+rect['height']/2,button='right')
        expect(panel).to_be_visible()
        assert panel.evaluate("el=>el.scrollWidth<=el.clientWidth&&el.scrollHeight<=el.clientHeight")
        for item in panel.locator('[role=menuitem]:visible').all():
            expect(item).to_be_in_viewport(ratio=1)
        bounds=panel.bounding_box()
        assert 0<=bounds['x'] and bounds['x']+bounds['width']<=p.viewport_size['width']
        assert 0<=bounds['y'] and bounds['y']+bounds['height']<=p.viewport_size['height']
    mode=lambda name:panel.locator('[data-arrange='+name+']')
    apply=panel.locator('[data-apply]')
    show()
    assert geometry(p)==before
    assert panel.bounding_box()['x']>=before[14][0]+before[14][3]
    shot('menu')
    mode('near').hover()
    p.wait_for_timeout(200)
    shot('near')
    assert geometry(p)!=before
    aligned=geometry(p)
    for i in [10*r+c for r in range(3) for c in range(5)]:
        assert aligned[i][0]==aligned[i%10][0] and aligned[i][1]==aligned[i//10*10][1]
        assert abs(aligned[i][0]-before[i][0])<=2*dx and abs(aligned[i][1]-before[i][1])<=dy
    assert p.evaluate('saved')==saved
    p.keyboard.press('Escape')
    expect(panel).to_be_hidden()
    expect(p.locator('.batchSelected')).to_have_count(15)
    assert geometry(p)==before
    assert p.evaluate('state.pages')==original
    show()
    columns=panel.get_by_role('spinbutton',name='每行图标')
    gap=panel.get_by_role('spinbutton',name='图标间距')
    expect(columns).to_have_attribute('aria-valuenow','5')
    panel.get_by_role('button',name='增加图标间距').click()
    expect(gap).to_have_attribute('aria-valuenow','1')
    expect(gap).to_have_text('1 格')
    gap.press('ArrowLeft')
    expect(gap).to_have_text('0 格')
    expect(apply).to_be_enabled()
    preview=geometry(p)
    shot('preview')
    assert len(set(x[0] for x in preview[:5]))==5
    assert len(set(x[1] for x in preview[:5]))==1
    assert preview[1][0]-preview[0][0]==dx
    assert preview[10][1]-preview[0][1]==dy
    assert all(item in preview for item in other)
    assert p.evaluate('state.pages')==original
    for mode_name,axis in [('row',1),('column',0)]:
        mode(mode_name).hover()
        p.wait_for_timeout(200)
        expect(panel.get_by_role('status')).to_contain_text('已选 15 项')
        wrapped=geometry(p)
        assert all(item in wrapped for item in other)
        assert len({wrapped[i][axis] for i in range(25) if i%10<5})>=(1 if axis==1 else 2)
        assert p.evaluate('state.pages')==original
    mode('grid').hover()
    p.wait_for_timeout(200)
    expect(apply).to_be_enabled()
    assert geometry(p)==preview
    apply.click()
    expect(panel).to_be_hidden()
    expect(p.locator('.batchSelected')).to_have_count(15)
    assert geometry(p)==preview
    updated=p.evaluate('state.pages')
    assert [x['uid'] for x in updated[0]['items']]==[x['uid'] for x in original[0]['items']]
    for i in range(50):
        if i%10>=5 or i>=30:
            assert updated[0]['items'][i]==original[0]['items'][i]
    p.keyboard.press('Control+z')
    assert p.evaluate('state.pages')==original
    p.keyboard.press('Control+y')
    assert p.evaluate('state.pages')==updated
    assert geometry(p)==preview
    p.reload()
    p.wait_for_function('ready')
    assert geometry(p)==preview
    shot('after')
    # Nudge and move a group without changing its internal spacing.
    before=geometry(p)
    select()
    p.keyboard.press('ArrowLeft')
    p.keyboard.press('Shift+ArrowLeft')
    adjusted=geometry(p)
    assert all(adjusted[i][0]==before[i][0]-4*dx for i in [0,1,4,10,21])
    grip=p.locator('#pages .batchSelected .glyph').first.bounding_box()
    x,y=grip['x']+10,grip['y']+10
    p.mouse.move(x,y)
    p.mouse.down()
    p.mouse.move(x+dx-13,y+dy-16,steps=6)
    expect(p.locator('.batchFootprint .gridPreview')).to_have_count(15)
    p.mouse.up()
    moved=geometry(p)
    assert all(moved[i][0]==adjusted[i][0]+dx and moved[i][1]==adjusted[i][1]+dy for i in [0,4,10,24])
    assert all(item in moved for item in other)
    p.keyboard.press('Control+z')
    assert geometry(p)==adjusted
    p.keyboard.press('Control+a')
    expect(p.locator('.batchSelected')).to_have_count(50)
    show(49)
    columns.press('Home')
    for _ in range(9):columns.press('ArrowRight')
    expect(columns).to_have_attribute('aria-valuenow','10')
    mode('grid').hover()
    p.wait_for_timeout(200)
    packed=geometry(p)
    ordered=sorted(adjusted,key=lambda t:(t[1],t[0]))
    assert [t[2] for t in sorted(packed,key=lambda t:(t[1],t[0]))]==[t[2] for t in ordered]
    assert len({t[0] for t in packed})==10 and len({t[1] for t in packed})==5
    mode('grid').click()
    expect(panel).to_be_hidden()
    assert geometry(p)==packed
    p.keyboard.press('Escape')
    shot('fifty')
    p.reload()
    p.wait_for_function('ready')
    assert geometry(p)==packed
    # A sparse grid imported into free mode may have an unused slot below
    # the fold and an automatic icon displaced by a manual one elsewhere.
    p.evaluate("""()=>{
        const items=current().items
        state.placements=[]
        items.length=9
        for(const item of items)clearFreePoint(item)
        items[7].slot=349
        items[8].pos=[.8,.64]
        draw()
        const m=pages.children[0].firstElementChild.metrics
        items[0].pos=[m.spots[1].x/(m.width-m.w),m.spots[1].y/(m.height-m.h)]
        draw()
    }""")
    before=geometry(p)
    original=p.evaluate('current().items')
    assert before[7][1]>p.viewport_size['height']
    for i in [2,7]:
        p.locator('#pages .app .glyph').nth(i).click(modifiers=['Shift'])
        expect(p.locator('.batchSelected')).to_have_count(1)
        p.keyboard.press('ArrowRight')
        p.keyboard.press('Escape')
    # Playwright scrolled the canvas to click the last icon.
    p.evaluate('pages.scrollTop=0')
    after=geometry(p)
    for i,item in enumerate(p.evaluate('current().items')):
        if i not in [2,7]:
            assert item==original[i] and after[i]==before[i],(i,item,original[i],after[i],before[i])
        else:
            assert after[i][0]==before[i][0]+dx and after[i][1]==before[i][1]
    p.reload()
    p.wait_for_function('ready')
    assert geometry(p)==after,(geometry(p),after)
    assert not errors, errors


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','extension','via']:
            with isolated(pw,target,ROOT/'dist') as (ctx,url):
                check(ctx,url,target)
                print(target,'free arrangement OK')
