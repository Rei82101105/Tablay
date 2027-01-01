"""Free placement and Windows-like mouse gestures in a fresh profile."""
import os
import re
import sys
from pathlib import Path
from directory import ROOT, expect, isolated, open_page, sync_playwright

ICON='#pages .sheet:first-child .app'
CLOCK='[data-placement="wc"]'
SEARCH='[data-placement="ws"]'
DATA='[state.pages,state.placements]'


def seed(p):
    p.set_viewport_size(dict(width=1440,height=920))
    p.evaluate("""async()=>{
        await view(true,'tablet')
        delete state.home
        const site=i=>({uid:'site'+i,name:'S'+i,slot:i,url:'https://example.test/'+i})
        Object.assign(state,{page:0,snapGrid:false,motion:false,horizontal:true,onlineIcons:false,
          pages:[{uid:'first',items:Array.from({length:10},(_,i)=>site(i))},{uid:'next',items:[site(21)]}],
          placements:[
           {uid:'wc',page:'first',part:0,type:'clock',x:24,y:22},
           {uid:'ws',page:'first',part:0,type:'search',x:67,y:22,searchHeight:44,searchWidth:450},
           {uid:'other',page:'next',part:0,type:'clock',x:24,y:22}
          ]})
        draw()
        const m=pages.children[0].firstElementChild.metrics
        current().items.forEach((item,i)=>{
          item.pos=[(90+(i%5)*220)/(m.width-m.w),(370+Math.floor(i/5)*204)/(m.height-m.h)]
        })
        draw()
    }""")
    expect(p.locator(ICON)).to_have_count(10)
    expect(p.locator(CLOCK)).to_be_visible()


def center(el):
    r=el.bounding_box()
    return r['x']+r['width']/2,r['y']+r['height']/2


def move(p,x,y,dx,dy,finish=True):
    p.mouse.move(x,y)
    p.mouse.down()
    p.mouse.move(x+dx,y+dy,steps=9)
    if finish:p.mouse.up()


def shot(p,target,tag):
    if os.environ.get('TABLAY_SHOTS'):
        out=Path(os.environ['TABLAY_SHOTS'])
        out.mkdir(exist_ok=True,parents=True)
        p.screenshot(path=str(out/(target+'-'+tag+'.png')))


def check(p,target):
    p.set_default_timeout(4000)
    seed(p)
    initial=p.evaluate(DATA)
    clock=p.locator(CLOCK)
    search=p.locator(SEARCH)
    icons=p.locator(ICON)
    # A regular selection in the search box must still work.
    p.locator('#q').fill('测试')
    expect(p.locator('#q')).to_have_value('测试')
    p.keyboard.press('Escape')
    p.locator('#q').fill('')
    p.mouse.click(30,28)
    move(p,34,38,525,412,False)
    expect(p.locator('#deskMarquee')).to_be_visible()
    expect(p.locator('.inMarquee[data-placement]')).to_have_count(1)
    shot(p,target,'marquee')
    p.mouse.up()
    expect(p.locator('.batchSelected[data-placement]')).to_have_count(1)
    expect(p.locator('#pages .batchSelected')).to_have_count(2)
    assert p.evaluate(DATA)==initial
    p.keyboard.down('Control')
    p.mouse.click(*center(search))
    expect(p.locator('.batchSelected[data-placement]')).to_have_count(2)
    p.mouse.click(*center(search))
    p.keyboard.up('Control')
    expect(p.locator('.batchSelected[data-placement]')).to_have_count(1)
    selected=[clock,icons.nth(0),icons.nth(1)]
    original=[center(el) for el in selected]
    move(p,*original[0],22,28,False)
    expect(p.locator('body')).to_have_class(re.compile('.*freeMoving.*'))
    p.keyboard.press('Escape')
    p.mouse.up()
    assert p.evaluate(DATA)==initial
    assert original==[center(el) for el in selected]
    dx,dy=p.evaluate("()=>{const m=pages.children[0].firstElementChild.metrics;return [m.stepX,m.pitch]}")
    for index in [0,1]:
        move(p,*original[index],dx-9,dy-7)
        for el,(x,y) in zip(selected,original):
            a,b=center(el)
            assert abs(a-x-dx)<1.1 and abs(b-y-dy)<1.1,(x,y,a,b)
        latest=p.evaluate(DATA)
        assert latest[1][1:]==initial[1][1:] and latest[0][0]['items'][2:]==initial[0][0]['items'][2:]
        p.keyboard.press('Control+z')
        assert p.evaluate(DATA)==initial
        move(p,34,38,525,412)
    p.mouse.click(*center(clock),button='right')
    expect(p.locator('#freeArrange')).to_be_visible()
    expect(p.locator('#freeArrange [data-arrange]')).to_have_count(4)
    expect(p.locator('#freeArrange')).not_to_contain_text('合并为文件夹')
    p.locator('#freeArrange [data-arrange=row]').hover()
    shot(p,target,'mixed-order')
    p.locator('#freeArrange [data-arrange=row]').click()
    expect(p.locator('#freeArrange')).to_be_hidden()
    assert p.evaluate(DATA)!=initial
    p.keyboard.press('Control+z')
    assert p.evaluate(DATA)==initial
    p.keyboard.press('Escape')
    p.mouse.click(1270,650,button='right')
    p.locator('#deskMenu').get_by_role('button',name='排序方式',exact=True).click()
    auto=p.locator('#autoFree')
    expect(auto).to_be_visible()
    expect(auto).to_have_attribute('aria-pressed','false')
    expect(p.locator('#tidyFree')).to_be_visible()
    shot(p,target,'arrange-menu')
    auto.click()
    assert p.evaluate('!!current().autoArrange')
    assert p.evaluate('current().items')==initial[0][0]['items']
    def positions():
        return [center(el) for el in icons.all()]
    order=positions()
    cols=p.evaluate('pages.firstChild.firstChild.metrics.cols')
    assert abs(2*order[0][0]+(cols-1)*dx-p.viewport_size['width'])<=1,order
    assert order[0][1]<100 and order[0][0]==order[1][0]
    assert order[-1][0]>order[0][0] or order[-1][1]==order[0][1]+9*dy
    for width,height in [(715,520),(420,695),(1920,1080),(1440,920)]:
        p.set_viewport_size(dict(width=width,height=height))
        p.wait_for_timeout(240)
        assert p.evaluate("""()=>{
            const m=pages.children[0].firstElementChild.metrics
            return [...m.placed.values()].every(p=>p.x>=0&&p.x+(p.w||m.w)<=m.width+.01&&
             p.y>=0&&p.y+(p.h||m.h)<=m.height+.01&&!m.blocked(p))
        }""")
    assert positions()==order
    # Deliberately dropping a single icon takes over the visible arrangement
    # without restoring the old coordinates of its neighbours.
    move(p,*center(icons.first.locator('.glyph')),370,438)
    assert not p.evaluate('!!current().autoArrange')
    placed=p.evaluate("""()=>[...pages.children[0].firstElementChild.querySelectorAll('.app')].map(t=>{
        const r=t.getBoundingClientRect();return [t.item.uid,r.x+r.width/2,r.y+r.height/2]
    })""")
    by_id={uid:(x,y) for uid,x,y in placed}
    assert by_id['site0']==(order[0][0]+round(370/dx)*dx,order[0][1]+round(438/dy)*dy)
    assert all(by_id['site'+str(i)]==order[i] for i in range(1,10))
    p.keyboard.press('Control+z')
    assert p.evaluate('!!current().autoArrange')
    assert positions()==order
    p.keyboard.press('PageDown')
    p.wait_for_function('state.page===1')
    assert not p.evaluate('!!current().autoArrange')
    p.keyboard.press('PageUp')
    p.wait_for_function('state.page===0')
    p.reload()
    p.wait_for_function('ready')
    assert p.evaluate('!!current().autoArrange')
    p.evaluate("settings('full')")
    expect(p.locator('[name=limitWidth]')).to_have_count(0)
    setting=p.locator('[data-page-setting=autoArrange]')
    expect(setting).to_be_checked()
    shot(p,target,'free-settings')
    setting.uncheck()
    p.keyboard.press('Escape')
    assert p.evaluate(DATA)==initial
    assert original==[center(el) for el in selected]
    p.mouse.click(1266,658,button='right')
    p.locator('#deskMenu').get_by_role('button',name='排序方式',exact=True).click()
    p.locator('#tidyFree').click()
    assert not p.evaluate('!!current().autoArrange')
    assert positions()==order
    p.keyboard.press('Control+z')
    assert p.evaluate(DATA)==initial
    p.set_viewport_size(dict(width=640,height=540))
    p.wait_for_timeout(280)
    p.set_viewport_size(dict(width=1440,height=920))
    p.wait_for_timeout(280)
    assert original==[center(el) for el in selected]
    assert p.evaluate(DATA)==initial


def overflow(p):
    # Expanded phone folders are ordinary folders on Windows. Enough of them
    # must still overflow, and a move below the fold must persist on reload.
    p.set_viewport_size(dict(width=745,height=520))
    p.wait_for_timeout(280)
    p.evaluate("""() => {
        const items=Array.from({length:42},(_,i)=>({
          uid:'big'+i,name:'folder'+i,slot:i,largeFolder:true,
          items:[{uid:'child'+i,name:'child',slot:0,url:'https://example.org/'+i}]}))
        items.push({uid:'end',slot:42,name:'end',url:'https://example.org/end'})
        Object.assign(state,{placements:[],page:0,pages:[{uid:'long',items}]})
        draw()
    }""")
    inspect="""() => {
        const m=pages.firstElementChild.firstElementChild.metrics
        const pos=Object.fromEntries([...m.placed].map(([item,p])=>[item.uid,[Math.round(p.x),Math.round(p.y)]]))
        return [pos,m.height,m.viewport,FreeArrange.bounds(m,m.placed).bottom]
    }"""
    before,height,base,bottom=p.evaluate(inspect)
    assert bottom>base and bottom<=height+.1,(base,bottom,height)
    item=max(before,key=lambda key:before[key][1])
    label='end' if item=='end' else 'folder'+item[3:]
    p.locator('#pages .launch[aria-label="'+label+'"]').first.click(modifiers=['Control'])
    expect(p.locator('#pages .batchSelected')).to_have_count(1)
    dx=p.evaluate('pages.children[0].firstElementChild.metrics.stepX')
    p.keyboard.press('ArrowRight')
    after=p.evaluate(inspect)[0]
    assert after=={**before,item:[before[item][0]+dx,before[item][1]]},(before,after)
    p.reload()
    p.wait_for_function('ready')
    assert p.evaluate(inspect)[0]==after


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome','via']:
            with isolated(pw,target,ROOT/'dist') as (ctx,url):
                p,errors=open_page(ctx,url)
                try:
                    check(p,target)
                    overflow(p)
                    assert not errors,errors
                    print(target,'free desktop OK',flush=True)
                except Exception:
                    print(errors,flush=True)
                    shot(p,target,'free-error')
                    raise
