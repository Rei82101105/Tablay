"""Offline drag, selection and motion interruptions on the two desktop layouts."""
import argparse
from pathlib import Path
from directory import ROOT, expect, isolated, open_page, sync_playwright


def prepare(p, grid=True, horizontal=True):
    p.emulate_media(reduced_motion='no-preference')
    p.evaluate("""async ([grid,horizontal])=>{
      state.motion=false
      await view(true,'tablet')
      delete state.home
      const link=i=>({uid:'s'+i,name:'S'+i,url:'https://example.invalid/'+i,slot:i})
      const sub={uid:'sub',name:'Sub',slot:1,items:[link(7)]}
      const folder={uid:'folder',name:'Folder',slot:2,items:[link(6),sub]}
      Object.assign(state,{page:0,snapGrid:grid,horizontal,motion:true,onlineIcons:false,placements:[],
        pages:[{uid:'first',items:[link(0),link(1),folder]},
          {uid:'second',items:[link(3)]},{uid:'third',items:[link(4)]}]})
      draw()
      document.activeElement?.blur()
    }""", [grid, horizontal])


def idle(p, index):
    expect(p.locator('#pages.panning')).to_have_count(0)
    expect(p.locator('#pager button').nth(index)).to_have_attribute('aria-current', 'true')
    expect(p.locator('#pages .sheet').nth(index)).to_be_in_viewport(ratio=.99)
    assert p.evaluate('[sheetIndex,state.page]') == [index, index]


def paging(p, grid, horizontal):
    prepare(p, grid, horizontal)
    p.keyboard.press('PageDown')
    p.evaluate("()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))")
    p.keyboard.press('PageDown')
    idle(p, 2)
    # Do not visibly snap to an endpoint before reversing the animation.
    jump = p.evaluate("""async ()=>{
      const axis=horizontalSheets()?'scrollLeft':'scrollTop'
      goPage(1)
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
      const at=pages[axis]
      goPage(2)
      return Math.abs(pages[axis]-at)
    }""")
    assert jump <= 1, (grid, horizontal, jump)
    idle(p, 2)
    p.keyboard.press('Home')
    p.emulate_media(reduced_motion='reduce')
    p.evaluate("()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))")
    assert not p.evaluate('pageSwipe.active()')
    idle(p, 0)
    p.keyboard.press('PageDown')
    assert not p.evaluate('pageSwipe.active()')
    idle(p, 1)
    p.emulate_media(reduced_motion='no-preference')
    assert p.evaluate("""async ()=>{
      goPage(0)
      state.motion=false
      UIMotion.sync()
      await new Promise(requestAnimationFrame)
      return !pageSwipe.active()
    }""")
    idle(p, 0)
    if not grid:
        return
    # A trackpad or stylus can reverse a fast stroke in a series of steps
    # each below the jitter threshold. Use device times, not test runner speed.
    p.evaluate("""()=>{
      state.motion=true
      UIMotion.sync()
      const event=(pos,t)=>({pointerId:88,pointerType:'mouse',isPrimary:true,target:pages,
        clientX:horizontalSheets()?pos:400,clientY:horizontalSheets()?400:pos,timeStamp:t})
      if(!pageSwipe.start(event(420,0)))throw Error('swipe did not start')
      pageSwipe.move(event(180,28))
      for(let x=184;x<=220;x+=4)pageSwipe.move(event(x,28+(x-180)/2))
      const up=new PointerEvent('pointerup',event(220,50))
      document.dispatchEvent(Object.defineProperty(up,'timeStamp',{value:50}))
    }""")
    idle(p, 0)
    # Intercept the release animation at a known offset. A stationary
    # second touch must not count the previous stroke as new travel.
    p.evaluate("""()=>{
      const h=horizontalSheets(),length=h?innerWidth:phoneHeight()
      const event=(pos,t)=>({pointerId:89,pointerType:'mouse',isPrimary:true,target:pages,
        clientX:h?pos:400,clientY:h?400:pos,timeStamp:t})
      const release=(x,t)=>document.dispatchEvent(
        Object.defineProperty(new PointerEvent('pointerup',event(x,t)),'timeStamp',{value:t}))
      if(!pageSwipe.start(event(length*.8,0)))throw Error('swipe did not start')
      pageSwipe.move(event(length*.2,60))
      release(length*.2,61)
      if(!pageSwipe.start(event(400,70)))throw Error('could not catch glide')
      release(400,85)
    }""")
    idle(p, 1)


def folder(p, grid):
    prepare(p, grid)
    if grid:
        p.evaluate('organize(true)')
    origin = p.locator('#pages [aria-label=Folder]')
    origin.press('Enter')
    expect(p.locator('#folderClose')).to_be_focused()
    p.locator('#inside [aria-label=Sub]').press('Enter')
    expect(p.locator('#folderBack')).to_be_focused()
    p.keyboard.press('Escape')
    expect(p.locator('#inside [aria-label=Sub]')).to_be_focused()
    # Interrupt the nested navigation. The close must return to the outer
    # folder in screen coordinates, including the editor's scaled canvas.
    assert p.evaluate("""()=>{
      const box=el=>el.getBoundingClientRect()
      const near=(a,b)=>['x','y','width','height'].every(k=>Math.abs(a[k]-b[k])<1)
      if(!state.snapGrid){
        // An icon refresh can replace the button while the tray is open.
        const plane=pages.children[sheetIndex].firstElementChild
        layout(plane,current(),plane.metrics)
      }
      const source=$('#pages [aria-label=Folder] .glyph')
      const before=box(tray)
      $('#folderClose').click()
      if(!near(before,box(tray)))throw Error('jump on reverse')
      trayMotion.pause()
      trayMotion.currentTime=trayMotion.effect.getTiming().duration-.001
      const target=near(box(source),box(tray))
      state.motion=false
      UIMotion.sync()
      return target
    }""")
    expect(p.locator('#folderLayer')).to_be_hidden()
    expect(origin).to_be_focused()
    origin.press('Enter')
    assert not p.evaluate('!!trayMotion')
    p.keyboard.press('Escape')
    expect(origin).to_be_focused()
    if grid:
        p.evaluate('organize(false)')


def center(el):
    rect = el.bounding_box()
    return rect['x'] + rect['width']/2, rect['y'] + rect['height']/2


def pointer(p):
    prepare(p, False)
    tile = p.locator('#pages .app:has([aria-label=S1])')
    glyph = tile.locator('.glyph')
    x, y = center(glyph)
    p.mouse.move(x, y)
    box = tile.bounding_box()
    shadow = "el=>getComputedStyle(el,'::before').boxShadow"
    hover = tile.evaluate(shadow)
    p.mouse.down()
    p.mouse.move(x + 50, y + 30, steps=3)
    expect(p.locator('#dragItem')).to_have_count(1)
    before = p.evaluate('JSON.stringify(state.pages)')
    # Freeze the return flight at its start, where it no longer intersects
    # the intended marquee. Hit testing belongs to the saved location.
    glyph.evaluate("""el=>{
      document.body.addEventListener('lostpointercapture',()=>{
        const flight=el.getAnimations().find(a=>a.effect.getKeyframes().some(f=>f.translate))
        if(flight){flight.pause();flight.currentTime=0;window.returnFlight=flight}
      },{once:true})
      document.body.releasePointerCapture(drag.id)
    }""")
    p.mouse.move(x + 60, y + 37)
    expect(p.locator('#dragItem,.app.source')).to_have_count(0)
    p.mouse.up()
    assert p.evaluate('JSON.stringify(state.pages)') == before
    assert p.evaluate("window.returnFlight?.playState==='paused'")
    for cancel in (True, False):
        p.mouse.move(x, box['y'] - 6)
        p.mouse.down()
        p.mouse.move(x + 10, y, steps=4)
        expect(p.locator('#deskMarquee')).to_be_visible()
        picked = p.locator('.inMarquee [aria-label=S1]')
        expect(picked).to_have_count(1)
        if cancel:
            p.evaluate("returnFlight.finish()")
            p.evaluate("renderDesk()")
        else:
            p.evaluate("""()=>{
              const plane=pages.children[sheetIndex].firstElementChild
              layout(plane,current(),plane.metrics)
            }""")
        # No further motion after the redraw. A stationary pointer must
        # still show the highlight and release onto the replacement node.
        expect(picked).to_have_count(1)
        if cancel:
            p.keyboard.press('Escape')
        p.mouse.up()
        expect(p.locator('#deskMarquee,.inMarquee')).to_have_count(0)
        expect(p.locator('#pages .batchSelected')).to_have_count(0 if cancel else 1)
    assert tile.evaluate(shadow) != hover
    assert glyph.evaluate("el=>getComputedStyle(el).transform") == 'none'
    p.keyboard.press('Escape')
    expect(p.locator('#pages .batchSelected')).to_have_count(0)


def touch(p):
    prepare(p)
    p.evaluate("organize(true)")
    session = p.context.new_cdp_session(p)
    def dispatch(phase, x=0, y=0):
        points = [] if phase == 'Cancel' else [dict(x=x, y=y, id=1)]
        session.send('Input.dispatchTouchEvent', dict(type='touch'+phase, touchPoints=points))

    p.evaluate("""()=>{
      // Read during dispatch, before deferred hit testing or a paint.
      window.addEventListener('pointermove',e=>{
        if(!drag?.ghost||window.firstDrag)return
        const r=drag.ghost.getBoundingClientRect()
        window.firstDrag=[r.left+drag.dx-e.clientX,r.top+drag.dy-e.clientY]
      })
    }""")
    x, y = center(p.locator('#pages [aria-label=S1] .glyph'))
    dispatch('Start', x, y)
    dispatch('Move', x+30, y+20)
    expect(p.locator('#dragItem')).to_be_visible()
    drift = p.evaluate("window.firstDrag")
    assert drift and max(map(abs, drift)) < 1, drift
    dispatch('Move', x+14, y+10)
    assert p.evaluate("""async()=>{
      await new Promise(requestAnimationFrame)
      const {x,y}=drag.ghost.getBoundingClientRect()
      return Math.abs(x+drag.dx-drag.pointer.x)<1&&Math.abs(y+drag.dy-drag.pointer.y)<1
    }""")
    dispatch('Cancel')
    expect(p.locator('#dragItem,.app.source')).to_have_count(0)


def run(pw, target, dist):
    with isolated(pw, target, dist) as (ctx, url):
        p, errors = open_page(ctx, url)
        for grid, horizontal in ((True, True), (True, False), (False, True)):
            paging(p, grid, horizontal)
        for grid in (True, False):
            folder(p, grid)
        pointer(p)
        assert not errors, errors
    if target in ('chrome', 'edge'):
        browser = pw.chromium.launch(channel='msedge' if target == 'edge' else target)
        with browser.new_context(viewport=dict(width=390, height=844), has_touch=True,
                                 device_scale_factor=2, is_mobile=True, offline=True) as ctx:
            p, errors = open_page(ctx, url)
            touch(p)
            assert not errors, errors
        browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    parser.add_argument('targets', nargs='*', default=['edge', 'extension'])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            run(pw, target, args.dist.resolve())
            print(target, 'desktop motion, gestures, selection and cancellation OK', flush=True)
