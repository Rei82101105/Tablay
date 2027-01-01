"""Phone widget drops, sizing and page menus, offline with disposable browser profiles."""
import sys
from directory import ROOT, expect, isolated, open_page, sync_playwright


def seed(p, rows, grid=True, horizontal=True):
    p.evaluate("""async ([rows,grid,horizontal])=>{
        await view(true,'tablet')
        delete state.home
        delete state.sharedClockStyle
        state.motion=false
        state.snapGrid=grid
        state.horizontal=horizontal
        state.pages=[{uid:'a',items:[]},{uid:'b',items:[]}]
        state.page=0
        state.placements=rows.map(([type,page,y],i)=>({
            uid:type+i,type,page,part:0,x:50,y,
            ...(type==='calendar'?{mode:'month'}:type==='search'?{searchHeight:40}:{})
        }))
        draw()
        organize(true)
    }""", [rows,grid,horizontal])


def hold(p,selector,dx,dy):
    r=p.locator(selector).bounding_box()
    x,y=r['x']+r['width']/2,r['y']+r['height']/2
    p.mouse.move(x,y)
    p.mouse.down()
    p.mouse.move(x+dx,y+dy,steps=7)
    expect(p.locator('.movingWidget,.sizing')).to_have_count(1)


def reload(p):
    data='[state.pages,state.placements,state.sharedClockStyle]'
    before=p.evaluate(data)
    p.reload()
    p.wait_for_function('ready')
    assert p.evaluate(data)==before


def next_page(p):
    # Poll the actual editor page without evaluating strings in an extension.
    expect(p.locator('.editingCurrent')).to_have_js_property('page',1)
    assert p.evaluate("current().uid==='b'")


def wheel(p,horizontal=True):
    seed(p,[('clock','a',22)],True,horizontal)
    before=p.evaluate('state.placements')
    for cancel in [True,False]:
        hold(p,'#clock',10,120)
        p.mouse.wheel(0,120)
        next_page(p)
        assert p.evaluate('state.placements')==before
        if cancel:p.keyboard.press('Escape')
        p.mouse.up()
        if cancel:
            assert p.evaluate("organizing && current().uid==='a'")
            assert p.evaluate('state.placements')==before
    moved=p.evaluate('state.placements')
    assert moved[0]['page']=='b' and moved[0]['y']>30
    expect(p.locator('#clock')).to_be_visible()
    p.keyboard.press('Control+z')
    assert p.evaluate("current().uid==='a'") and p.evaluate('state.placements')==before
    p.keyboard.press('Control+Shift+z')
    assert p.evaluate("current().uid==='b'") and p.evaluate('state.placements')==moved
    reload(p)


def resize(p):
    seed(p,[('search','a',35)])
    hold(p,'form .sizeEdge.s',0,16)
    p.mouse.wheel(0,120)
    p.wait_for_timeout(120)
    p.mouse.up()
    assert p.evaluate("current().uid==='a' && state.placements[0].searchHeight>40")
    reload(p)


def crowded(p,resize=False,across=False):
    p.set_viewport_size(dict(width=375,height=500 if resize else 667))
    rows=[('search','a',50),('calendar','a',75)] if resize else [
        ('calendar','a',31),('calendar','b' if across else 'a',50 if across else 75)]
    seed(p,rows)
    def check():
        assert p.evaluate("""count=>{
            const boxes=[...document.querySelectorAll('main [data-placement]:not([inert])')]
                .map(el=>el.getBoundingClientRect())
            const [a,b]=boxes
            return boxes.length===count&&(!b||a.bottom<=b.top||a.top>=b.bottom||a.left>=b.right||a.right<=b.left)
        }""",1 if across else 2),p.evaluate('state.placements')
    check()
    before=p.evaluate('state.placements')
    if resize:hold(p,'form .sizeEdge.s',0,42)
    else:
        hold(p,'[data-placement=calendar0]',172 if across else 0,92)
        if across:next_page(p)
    p.mouse.up()
    check()
    assert p.evaluate("current().uid==='a'") and p.evaluate('state.placements')==before
    expect(p.locator('#msg')).to_be_visible()
    reload(p)
    check()


def shared_clock(p):
    # Resizing this otherwise empty screen must not bury a calendar on another page.
    p.set_viewport_size(dict(width=375,height=560))
    seed(p,[('clock','a',50),('clock','b',50),('calendar','b',75)])
    p.evaluate("""()=>{
        state.sharedClockStyle={...Core.clockStyleOf(state.desktopStyle),timeSize:32,dateSize:10}
        draw()
    }""")
    hold(p,'#clock .sizeEdge.s',0,125)
    p.mouse.up()
    p.locator('#pager button[aria-label="第 2 屏"]').click()
    clock=p.locator('[data-placement=clock1]').bounding_box()
    calendar=p.locator('[data-placement=calendar2]').bounding_box()
    assert clock['y']+clock['height']<=calendar['y'] or calendar['y']+calendar['height']<=clock['y']
    reload(p)


def menu(p):
    seed(p,[])
    p.evaluate("""()=>{
        organize(false)
        current().items=[site('Sample','https://example.test/')]
        draw()
    }""")
    for grid in [True,False]:
        p.evaluate('grid=>{state.snapGrid=grid;draw()}',grid)
        p.locator('#pager .current').click(button='right')
        expect(p.locator('#dirMenu')).to_be_visible()
        assert p.locator('#dirMenu').get_by_text('自动整理',exact=True).is_visible()==grid
        p.keyboard.press('Escape')


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome','via']:
            with isolated(pw,target,ROOT/'dist') as (ctx,url):
                for case in (wheel,resize,crowded,shared_clock,menu):
                    p,errors=open_page(ctx,url)
                    case(p)
                    if case==wheel:wheel(p,False)
                    if case==crowded:
                        crowded(p,resize=True)
                        crowded(p,across=True)
                    assert not errors,errors
                    p.close()
                    print(target,case.__name__,'OK')

