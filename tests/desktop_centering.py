"""Windows desktop centring, including real mouse drops and resize-only projections."""
import argparse
from pathlib import Path
from time import monotonic

from directory import ROOT, expect, isolated, open_page, sync_playwright


def resize(p, width, height=900):
    p.set_viewport_size(dict(width=width, height=height))
    # The extension page forbids wait_for_function's injected eval.
    deadline=monotonic()+4
    while not p.evaluate('planeWidth===innerWidth && planeHeight===innerHeight'):
        assert monotonic()<deadline,('desktop resize timed out',width,height)
        p.wait_for_timeout(16)


def seed(p, width, count, widgets=False):
    p.set_viewport_size(dict(width=width, height=900))
    p.evaluate("""async ([count,widgets])=>{
      await view(true,'tablet')
      const items=Array.from({length:count},(_,i)=>({
        slot:i,uid:'s'+i,name:'S'+i,url:'https://example.test/'+i
      }))
      delete state.home
      Object.assign(state,{page:0,snapGrid:false,motion:false,onlineIcons:false,desktopIconsVisible:true,
        desktopIconSize:'medium',iconSpacing:'balanced',pages:[{uid:'work',items}],placements:widgets?[
          {uid:'clock1',page:'work',part:0,type:'clock',x:50,y:12,timeSize:72,dateSize:14},
          {uid:'bar1',page:'work',part:0,type:'search',x:50,y:50,searchHeight:46,searchWidth:520}
        ]:[]})
      draw()
    }""",[count, widgets])
    expect(p.locator('#pages .app')).to_have_count(count)


def geometry(p):
    # Measure the rendered cells in viewport coordinates. A bug in the
    # origin calculation must not also define the expected positions.
    info=p.evaluate("""()=>{
      const plane=pages.children[0].firstElementChild,m=plane.metrics
      // A drag may change insertion order. Match each painted shortcut
      // to its original fixture identity, independently of its new slot.
      const points=[]
      for(const item of current().items){
        const tile=m.tileOf.get(item),b=tile.getBoundingClientRect(),pos=m.placed.get(item)
        if(!tile.isConnected||m.atCell.get(m.key(pos))!==item||b.left<-.5||b.right>innerWidth+.5||
          pos.y<0||pos.y+m.h>m.height+.5||m.blocked(pos))throw Error('invalid cell '+item.name)
        points[Number(item.uid.slice(1))]=[b.x+b.width/2,b.y+b.height/2]
      }
      return {cols:m.cols,rows:m.visibleRows,step:m.stepX,pitch:m.pitch,points,
        widgets:m.widgets.size}
    }""")
    assert len(set(map(tuple, info['points'])))==len(info['points'])
    return info


def remember(p):
    p.evaluate("""()=>{
      window.beforeResize={nodes:[...pages.querySelectorAll('.app')],saved,pages:JSON.stringify(state.pages)}
    }""")


def unchanged(p):
    assert p.evaluate("""()=>saved===beforeResize.saved && readDesktop()===saved &&
      JSON.stringify(state.pages)===beforeResize.pages && beforeResize.nodes.every(el=>el.isConnected)"""),p.viewport_size


def check_grid(p):
    seed(p, 1440, 224)
    p.evaluate('setFreeAuto(true)')
    remember(p)
    for width in [1440, 1280, 1141, 1750, 1920, 740, 391, 1440]:
        resize(p, width)
        g=geometry(p)
        unchanged(p)
        # Down the first column, then the next. Use the full first screen
        # so the width of the lattice is independent of a partial final row.
        first=g['points'][:g['cols']*g['rows']]
        x0,y0=first[0]
        for i,(x,y) in enumerate(first):
            col,row=divmod(i,g['rows'])
            assert abs(x-x0-col*g['step'])<1 and abs(y-y0-row*g['pitch'])<1,(width,i,x,y)
        assert abs(x0+first[-1][0]-width)<=1,(width,x0,width-first[-1][0])
    automatic=g['points']
    p.evaluate('setFreeAuto(false);tidyFreeOnce()')
    assert geometry(p)['points']==automatic


def drag(p, ids, x, y):
    def tile(i):
        return p.locator(f'#pages .app:has(.launch[aria-label="S{i}"])')
    if len(ids)>1:
        # Let the previous drop's synthetic click suppression finish before
        # clicking that same tile to add it to a new selection.
        p.evaluate('()=>new Promise(done=>setTimeout(done,Math.max(0,skipClick-performance.now()+1)))')
        for i in ids:
            tile(i).locator('.launch').click(modifiers=['Control'])
        expect(p.locator('#pages .batchSelected')).to_have_count(len(ids))
    source=tile(ids[0]).bounding_box()
    p.mouse.move(source['x']+source['width']/2, source['y']+source['height']/2)
    p.mouse.down()
    try:
        p.mouse.move(x,y,steps=6)
        hints=p.locator('#pages .gridPreview')
        expect(hints).to_have_count(len(ids))
        preview=hints.evaluate_all("""nodes=>nodes.map(el=>{
          const b=el.getBoundingClientRect()
          return [b.x+b.width/2,b.y+b.height/2]
        })""")
    finally:
        p.mouse.up()
    points=geometry(p)['points']
    actual=[points[i] for i in ids]
    assert actual==preview,(actual,preview)
    if len(ids)>1:
        p.keyboard.press('Escape')


def check_row(p, length, widgets=False):
    # First create a real, exactly centred row on a matching grid. The extra
    # lone icon is directly below its middle and must track the same column.
    width=1362 if length%2 else 1272
    count=length+int(length>1 and length%2==1)
    seed(p, width, count, widgets)
    g=geometry(p)
    y=g['points'][0][1]+(6 if widgets else 4)*g['pitch']
    x=width/2-(length-1)*g['step']/2
    for i in range(length):
        drag(p,[i],x+i*g['step'],y)
    if count>length:
        drag(p,[length],width/2,y+(1 if widgets else 2)*g['pitch'])
    if length>1 and not widgets:
        drag(p,list(range(length)),x,y-g['pitch'])
    start=geometry(p)['points']
    assert abs(start[0][0]+start[length-1][0]-width)<=1,start
    remember(p)
    for w,h in [(1920,900),(1280,840),(1141,900),(1750,1200),(740,900),(391,820),(width,900)]:
        resize(p,w,h)
        g=geometry(p)
        unchanged(p)
        pts=g['points']
        row=pts[:length]
        for i,(cx,cy) in enumerate(row):
            assert abs(cx-row[0][0]-i*g['step'])<=1 and cy==row[0][1],(w,row)
        # The saved centre survives changes of column parity when the row fits.
        assert abs((row[0][0]+row[-1][0])/2-w/2)<=1,(w,row)
        if count>length:
            assert abs(pts[-1][0]-row[length//2][0])<=1,(w,pts)
        if widgets:
            assert g['widgets']==2
            if h==1200:
                assert row[0][1]>y,('search field should push the row down',pts)
    assert pts==start,(start,pts)
    # Reload while the number of columns differs from the saved viewport.
    resize(p, 1280)
    projected=geometry(p)['points']
    unchanged(p)
    p.reload()
    expect(p.locator('#pages .app')).to_have_count(count)
    assert geometry(p)['points']==projected
    resize(p, width)
    assert geometry(p)['points']==start


def edit_after_resize(p):
    # Start with five centred shortcuts and an independently centred icon
    # below. A gap opened on the left must not pull that icon off centre.
    seed(p, 1362, 6)
    for i in range(5):
        drag(p, [i], 681 + (i-2)*90, 422)
    drag(p, [5], 681, 606)
    start=geometry(p)['points']
    remember(p)
    resize(p, 391)
    wrapped=geometry(p)['points'][:5]
    assert wrapped==sorted(wrapped, key=lambda point:(point[1],point[0]))
    assert wrapped[0][1]<wrapped[-1][1]
    unchanged(p)
    resize(p, 1362)
    assert geometry(p)['points']==start
    unchanged(p)
    resize(p, 1141)
    resize(p, 921)
    small=geometry(p)['points']
    drag(p, [0], *small[4])
    swapped=[small[4], *small[1:4], small[0], small[5]]
    assert geometry(p)['points']==swapped
    p.reload()
    expect(p.locator('#pages .app')).to_have_count(6)
    assert geometry(p)['points']==swapped
    drag(p, [1], 820.5, 514)
    moved=geometry(p)['points']
    assert moved[1]!=swapped[1] and moved[:1]+moved[2:]==swapped[:1]+swapped[2:]
    p.keyboard.press('Control+z')
    assert geometry(p)['points']==swapped
    p.keyboard.press('Control+y')
    assert geometry(p)['points']==moved
    p.reload()
    expect(p.locator('#pages .app')).to_have_count(6)
    assert geometry(p)['points']==moved
    remember(p)
    resize(p, 1362)
    restored=geometry(p)['points']
    unchanged(p)
    assert restored[2]==start[2] and restored[5]==start[5],(start,restored)
    assert restored[4][0]<restored[2][0]<restored[3][0]<restored[0][0]
    resize(p, 921)
    unchanged(p)
    assert geometry(p)['points']==moved


def check_automatic_neighbours(p):
    for action in ['move', 'paste']:
        seed(p,1362,5)
        drag(p,[4],681,422)
        resize(p,1141)
        automatic=p.evaluate("current().items.filter(item=>item.uid!=='s4')")
        assert all('pos' not in item for item in automatic)
        if action=='move':
            drag(p,[4],570.5,514)
        else:
            p.locator('#pages .launch[aria-label="S4"]').click(modifiers=['Control'])
            p.keyboard.press('Control+x')
            expect(p.locator('#pages .desktopCut')).to_have_count(1)
            p.mouse.click(570,514,button='right')
            p.locator('#layoutActions').get_by_role('button',name='粘贴',exact=True).click()
        assert geometry(p)['points'][4]==[570.5,514]
        assert p.evaluate("current().items.filter(item=>item.uid!=='s4')")==automatic,action
        resize(p,1362,255)
        g=geometry(p)
        assert g['rows']==2 and g['points'][2][0]==g['points'][0][0]+g['step'],g
        assert g['points'][2][1]==g['points'][0][1]


def check_leftmost_drop(p):
    # The leftmost cell has no horizontal ratio to reconstruct the saved
    # column count from. A parity change must not shift the drop by half a cell.
    seed(p,1362,1)
    drag(p,[0],681,422)
    resize(p,1141)
    drag(p,[0],24,422)
    placed=geometry(p)['points']
    assert placed==[[120.5,422]],placed
    p.reload()
    expect(p.locator('#pages .app')).to_have_count(1)
    assert geometry(p)['points']==placed
    remember(p)
    resize(p,1362)
    resize(p,1141)
    unchanged(p)
    assert geometry(p)['points']==placed


def wheel_size(p,delta,pixels):
    p.mouse.move(245,372)
    # Separate notches beyond the 95ms wheel coalescing window.
    p.wait_for_timeout(120)
    p.keyboard.down('Control')
    try:
        p.mouse.wheel(0,delta)
        expect(p.locator('#pages .app .glyph').first).to_have_css('width',f'{pixels}px')
    finally:
        p.keyboard.up('Control')


def check_icon_sizes(p):
    seed(p,1362,3)
    for i in range(3):
        drag(p,[i],591+i*90,422)
    start=geometry(p)['points']
    original=p.evaluate('state.pages')
    assert original==p.evaluate('configRepository.value(readDesktop()).pages')
    for size,delta,pixels,step in [('small',120,32,78),('medium',-120,48,90),
                                   ('large',-120,64,106),('medium',120,48,90)]:
        wheel_size(p,delta,pixels)
        assert p.evaluate('state.desktopIconSize')==size
        g=geometry(p)
        row=g['points']
        assert g['step']==step
        assert all(abs(x-681-(i-1)*step)<=1 and y==row[0][1] for i,(x,y) in enumerate(row)),(size,row)
        assert p.evaluate('state.pages')==p.evaluate('configRepository.value(readDesktop()).pages')==original
        if size=='medium':
            assert row==start


def check_narrow_pair(p,rows):
    # At 360px three large icons fit. A centred pair still needs a gap
    # at the midpoint, even if a second pair is on the row below.
    seed(p,1272,2*rows)
    for row in range(rows):
        drag(p,[2*row],591,422+row*92)
        drag(p,[2*row+1],681,422+row*92)
    wheel_size(p,-120,64)
    start=geometry(p)['points']
    remember(p)
    for width in [360,260,1272]:
        resize(p,width)
        g=geometry(p)
        points=g['points']
        for row in range(rows):
            (left,y),(right,y2)=points[2*row:2*row+2]
            assert y==y2==points[0][1]+row*g['pitch'],(width,points)
            assert abs(right-left-g['step'])<=1,(width,points)
            assert abs((left+right)/2-width/2)<=1,(width,points)
        unchanged(p)
    assert g['points']==start


def check_legacy(p):
    # A 1440px window originally kept 78 unused pixels at the right.
    # The middle cell in that backup had a ratio of 630/1338, not 0.5.
    seed(p, 1440, 3)
    p.evaluate("""()=>{
      current().items.forEach((item,i)=>{
        delete item.slot
        item.desktopCell=[6+i,4]
        item.pos=[(6+i)*90/1338,380/816]
      })
      draw()
    }""")
    p.reload()
    expect(p.locator('#pages .app')).to_have_count(3)
    remember(p)
    for width in [1440, 1141, 1920, 1440]:
        resize(p,width)
        points=geometry(p)['points']
        assert all(abs(x-width/2-(i-1)*90)<=1 and y==422 for i,(x,y) in enumerate(points)),(width,points)
        unchanged(p)


def check(ctx,url,target):
    p,errors=open_page(ctx,url)
    check_grid(p)
    check_row(p,1)
    check_row(p,3)
    check_row(p,2)
    check_row(p,3,widgets=True)
    edit_after_resize(p)
    check_automatic_neighbours(p)
    check_leftmost_drop(p)
    check_icon_sizes(p)
    check_narrow_pair(p,1)
    check_narrow_pair(p,2)
    check_legacy(p)
    assert not errors,errors
    print(target,'Windows desktop centred grid, drops, resize, icon sizes and widget avoidance OK')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--dist',type=Path,default=ROOT/'dist')
    parser.add_argument('targets',nargs='*',default=['edge','extension'])
    args=parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            with isolated(pw,target,args.dist.resolve()) as (ctx,url):
                check(ctx,url,target)
