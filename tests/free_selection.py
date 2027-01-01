"""Real mouse selection on the free phone layout. Use --dist to check a staged build."""
import argparse
from pathlib import Path
from directory import ROOT, expect, isolated, open_page, sync_playwright


def seed(p, horizontal=True):
    p.evaluate("""async horizontal=>{
        await view(true,'tablet')
        const page=(uid,count)=>{
            const items=Array.from({length:count+1},(_,slot)=>{
                const name=uid+String(slot).padStart(2,'0')
                return {uid:name,name,slot,url:'https://example.test/'+name,
                        ...(slot===count?{hidden:'tablet'}:{})}
            })
            return {uid,items}
        }
        delete state.home
        Object.assign(state,{motion:false,horizontal,snapGrid:false,limitWidth:false,
            placements:[],page:0,pages:[page('A',50),page('B',6)]})
        draw()
    }""",horizontal)
    expect(p.locator('#pages .app')).to_have_count(56)
    expect(p.locator('#doneEditing')).to_be_hidden()


def glyph(p,name):
    return p.locator(f'#pages .launch[aria-label="{name}"] .glyph')


def center(p,name):
    r=glyph(p,name).bounding_box()
    return r['x']+r['width']/2,r['y']+r['height']/2


def names(p,mark='batchSelected'):
    return set(p.locator(f'#pages .{mark} .launch').evaluate_all(
        "links=>links.map(link=>link.getAttribute('aria-label'))"))


def selected(p,want):
    actual=names(p)
    assert actual==want,(actual,want)
    expect(p.locator('#deskMarquee,.inMarquee')).to_have_count(0)
    expect(p.locator('#deskBatch')).to_be_hidden()
    expect(p.locator('#freeArrange')).to_be_hidden()
    if not want:return
    # No command UI until a selection is explicitly right-clicked.
    on_page=[name for name in want if (r:=glyph(p,name).bounding_box()) and
             0<=r['x']<p.viewport_size['width'] and 0<=r['y']<p.viewport_size['height']]
    p.mouse.click(*center(p,sorted(on_page)[0]),button='right')
    menu=p.locator('#freeArrange')
    expect(menu).to_be_visible()
    expect(menu.get_by_role('status')).to_have_text(f'已选 {len(want)} 项')
    assert menu.locator('[data-arrange=grid]').is_visible()==(len(want)>1 and len({name[0] for name in want})==1)
    p.keyboard.press('Escape')
    expect(menu).to_be_hidden()
    assert names(p)==want


def frame(p,first,last,key=None,cancel=False):
    # Start in the gap between rows. Release on the last link, not on empty space.
    start=p.locator('#pages .app').filter(has=p.locator(f'[aria-label="{first}"]')).bounding_box()
    x=start['x']+start['width']/2
    y=start['y']-7 if first<=last else start['y']+start['height']+7
    end=center(p,last)
    assert p.evaluate("([x,y])=>document.elementFromPoint(x,y).matches('.plane,.sheet')",[x,y]),(x,y)
    if key:p.keyboard.down(key)
    try:
        p.mouse.move(x,y)
        p.mouse.down()
        p.mouse.move(*end,steps=8)
        assert p.locator('#deskMarquee').is_visible(),'drag did not start a marquee'
        lo,hi=sorted((int(first[1:]),int(last[1:])))
        wanted={f'{first[0]}{i:02}' for i in range(lo,hi+1)}
        assert names(p,'inMarquee')==wanted,(names(p,'inMarquee'),wanted)
        if cancel:p.keyboard.press('Escape')
    finally:
        p.mouse.up()
        if key:p.keyboard.up(key)
    expect(p.locator('#deskMarquee,.inMarquee')).to_have_count(0)


def swipe(p,vertical=False,back=False):
    a,b=((8,730),(8,175)) if vertical else ((1160,24),(280,24))
    if back:a,b=b,a
    p.mouse.move(*a)
    p.mouse.down()
    p.mouse.move(*b,steps=10)
    expect(p.locator('#deskMarquee')).to_be_visible()
    p.mouse.up()
    expect(glyph(p,'B00' if back else 'A00')).to_be_in_viewport()
    p.keyboard.press('Escape')
    p.keyboard.press('PageUp' if back else 'PageDown')
    expect(glyph(p,'A00' if back else 'B00')).to_be_in_viewport()
    selected(p,set())


def edit(p):
    width=glyph(p,'A01').bounding_box()['width']
    assert p.evaluate("document.elementFromPoint(8,80).matches('.plane,.sheet')")
    p.mouse.click(8,80,button='right')
    p.locator('#editMode').click()
    expect(p.locator('#doneEditing')).to_be_visible()
    assert glyph(p,'A01').bounding_box()['width']==width
    assert not p.evaluate("document.body.classList.contains('phoneEditing')")


def paging(p,vertical):
    swipe(p,vertical)
    swipe(p,vertical,True)


def ctrl_drag(p):
    # Existing editor shortcut remains additive, even on a right-to-left drag.
    edit(p)
    frame(p,'A02','A03','Control')
    frame(p,'A05','A04','Control')
    assert names(p)=={'A02','A03','A04','A05'}
    p.keyboard.press('Escape')
    selected(p,set())
    expect(p.locator('#doneEditing')).to_be_visible()


def normal(p):
    original=glyph(p,'A01').bounding_box()
    frame(p,'A01','A02','Shift',cancel=True)
    selected(p,set())
    frame(p,'A01','A02')
    selected(p,{'A01','A02'})
    expect(p.locator('#doneEditing')).to_be_hidden()
    assert glyph(p,'A01').bounding_box()==original
    p.keyboard.down('Control')
    p.mouse.click(*center(p,'A02'))
    selected(p,{'A01'})
    p.mouse.click(*center(p,'A02'))
    p.keyboard.up('Control')
    selected(p,{'A01','A02'})
    frame(p,'A05','A04','Control',cancel=True)
    selected(p,{'A01','A02'})
    frame(p,'A05','A04','Control')
    selected(p,{'A01','A02','A04','A05'})
    # An active selection owns clicks. They must never launch a URL.
    p.keyboard.down('Control')
    p.mouse.click(*center(p,'A04'))
    selected(p,{'A01','A02','A05'})
    p.mouse.click(*center(p,'A03'))
    p.keyboard.up('Control')
    selected(p,{'A01','A02','A03','A05'})
    p.mouse.click(*center(p,'A05'))
    selected(p,{'A05'})
    frame(p,'A07','A08','Shift')
    selected(p,{'A07','A08'})
    x,y=center(p,'A07')
    p.mouse.move(x,y)
    p.mouse.down()
    p.mouse.move(x-15,y+40,steps=5)
    expect(p.locator('#dragItem')).to_be_visible()
    p.keyboard.press('Escape')
    p.mouse.up()
    expect(p.locator('#dragItem')).to_have_count(0)
    selected(p,{'A07','A08'})
    p.keyboard.press('Escape')
    selected(p,set())
    assert glyph(p,'A01').bounding_box()==original
    swipe(p)


def editing(p):
    edit(p)
    frame(p,'A02','A03',cancel=True)
    selected(p,set())
    frame(p,'A02','A03')
    selected(p,{'A02','A03'})
    frame(p,'A05','A04','Control')
    selected(p,{'A02','A03','A04','A05'})
    p.keyboard.press('Control+a')
    selected(p,{f'A{i:02}' for i in range(50)})
    p.keyboard.press('Escape')
    selected(p,set())
    expect(p.locator('#doneEditing')).to_be_visible()
    # Cross-page editing still supports selecting multiple sites, but not aligning them.
    p.mouse.click(*center(p,'A01'))
    p.locator('#pager button[aria-label="桌面 2"]').click()
    p.mouse.click(*center(p,'B01'))
    selected(p,{'A01','B01'})
    p.keyboard.press('Escape')
    selected(p,set())
    p.locator('#doneEditing').click()
    swipe(p,back=True)


def current_screen(p):
    for page,count in [('A',50),('B',6)]:
        if page=='B':swipe(p)
        frame(p,page+'01',page+'02','Shift')
        p.keyboard.press('Control+a')
        selected(p,{f'{page}{i:02}' for i in range(count)})
        expect(p.locator('#doneEditing')).to_be_hidden()
        p.keyboard.press('Escape')
        selected(p,set())


def right_click(p):
    frame(p,'A01','A04','Shift')
    menu=p.locator('#freeArrange')
    def check():
        expect(menu).to_be_visible()
        expect(p.locator('#deskBatch')).to_be_hidden()
        assert p.evaluate("!document.querySelector('#dirMenu:not([hidden]),#deskMenu:not([hidden])')")
        assert menu.evaluate("""m=>{
            const r=m.getBoundingClientRect()
            return r.left>=0&&r.top>=0&&r.bottom<=innerHeight&&r.right<=innerWidth&&m.scrollWidth===m.clientWidth
        }""")
        assert names(p)=={'A01','A02','A03','A04'}
    p.keyboard.press('Shift+F10')
    check()
    for _ in range(4):p.keyboard.press('ArrowDown')
    col=menu.get_by_role('spinbutton',name='每行图标')
    expect(col).to_be_focused()
    p.keyboard.press('Home')
    expect(col).to_have_attribute('aria-valuenow','1')
    p.keyboard.press('ArrowRight')
    expect(col).to_have_attribute('aria-valuenow','2')
    p.keyboard.press('Escape')
    expect(menu).to_be_hidden()
    # Right-click the empty edge just beyond the rectangle.
    p.mouse.click(12,22,button='right')
    check()
    menu.get_by_role('menuitem',name='取消选择').click()
    selected(p,set())
    frame(p,'A01','A04','Shift')
    p.mouse.click(*center(p,'A08'),button='right')
    expect(p.locator('#dirMenu')).to_be_visible()
    expect(menu).to_be_hidden()
    assert not names(p)
    p.keyboard.press('Escape')
    frame(p,'A01','A04','Shift')
    p.mouse.click(*center(p,'A01'),button='right')
    check()
    menu.locator('[data-arrange=grid]').hover()
    p.wait_for_timeout(200)
    p.mouse.click(12,22)
    selected(p,set())
    # Overflow must stay scrollable inside the menu on a short screen.
    p.set_viewport_size(dict(width=560,height=328))
    p.wait_for_timeout(300)
    p.keyboard.press('Control+a')
    expect(p.locator('.batchSelected')).to_have_count(50)
    p.mouse.click(547,312,button='right')
    expect(menu).to_be_visible()
    r=menu.bounding_box()
    assert r['x']>=0 and r['y']>=0 and r['x']+r['width']<=560 and r['y']+r['height']<=328,r
    menu.get_by_role('status').hover()
    p.mouse.wheel(0,310)
    p.wait_for_function("document.querySelector('#freeArrange').scrollTop>0",timeout=2500)
    assert p.evaluate('state.page===0')
    p.keyboard.press('Escape')
    p.keyboard.press('Escape')
    selected(p,set())


def touch_actions(p):
    edit(p)
    for name in ('A02','A03'):p.mouse.click(*center(p,name))
    ctx=p.context
    cdp=ctx.new_cdp_session(p)
    cdp.send('Emulation.setTouchEmulationEnabled', {'enabled':True})
    try:
        x,y=center(p,'A02')
        cdp.send('Input.dispatchTouchEvent',dict(type='touchStart',touchPoints=[dict(x=x,y=y,id=1)]))
        menu=p.locator('#freeArrange')
        p.wait_for_timeout(600)
        expect(p.locator('#phoneTools')).to_be_hidden()
        expect(p.locator('body.phoneEditing,.app.lifted')).to_have_count(0)
        cdp.send('Input.dispatchTouchEvent',dict(type='touchEnd',touchPoints=[]))
        if not menu.is_visible():
            p.keyboard.press('Escape')
            if names(p)!={'A02','A03'}:
                frame(p,'A02','A03')
            p.mouse.click(x,y,button='right')
        expect(menu).to_be_visible()
        assert names(p)=={'A02','A03'}
        expect(menu.get_by_role('menuitem',name='合并为文件夹')).to_be_visible()
        expect(menu.get_by_role('menuitem',name='复制')).to_be_visible()
        p.keyboard.press('Escape')
    finally:
        cdp.send('Emulation.setTouchEmulationEnabled', {'enabled':False})
        cdp.detach()


def run(pw,target,dist):
    failures=[]
    with isolated(pw,target,dist) as (ctx,url):
        cases=[(paging,(False,)),(paging,(True,)),(ctrl_drag,()),(normal,()),(editing,()),(current_screen,()),(right_click,())]
        if target!='firefox':cases.append((touch_actions,()))
        for case,args in cases:
            label=f'{target} {case.__name__}{args}'
            p,errors=open_page(ctx,url)
            # The browser redirects chrome://newtab/ to the installed extension.
            start_url=p.url
            launches=[]
            p.on('popup',lambda popup:launches.append(popup.url))
            p.on('request',lambda r:launches.append(r.url) if r.is_navigation_request() else None)
            try:
                seed(p,not args or not args[0])
                saved=p.evaluate("localStorage.getItem('tablay.config.v1')")
                case(p,*args)
                assert p.url==start_url and len(ctx.pages)==1 and not launches,(p.url,start_url,len(ctx.pages),launches)
                assert p.evaluate("localStorage.getItem('tablay.config.v1')")==saved,'selection changed stored layout'
                assert not errors,errors
                print(label,'OK',flush=True)
            except Exception as exc:
                failures.append(label)
                print(label,'FAILED',repr(exc),errors,launches,flush=True)
            finally:
                for page in ctx.pages:page.close()
    return failures


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    parser.add_argument('targets',nargs='*',default=['edge','chrome','via'])
    args=parser.parse_args()
    with sync_playwright() as pw:
        failures=[case for target in args.targets for case in run(pw,target,args.dist.resolve())]
    assert not failures,failures

