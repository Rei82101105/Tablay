"""Exercise the desktop overview on a disposable narrow viewport."""
import sys
from directory import ROOT, isolated, open_page, sync_playwright, expect


def check(ctx, url):
    # Set the viewport before navigation so a pending resize cannot
    # replace the nodes while testing identity across an overview reorder.
    page = ctx.pages[0] if ctx.pages else ctx.new_page()
    page.set_viewport_size(dict(width=360, height=800))
    p, errors = open_page(ctx, url)
    p.evaluate("""async()=>{
      await view(true,'tablet')
      const tile=i=>({...site('Site '+i,'https://github.com/'+i),slot:i})
      state.pages=[
        {uid:'alpha',items:Array.from({length:80},(_,i)=>tile(i))},
        {uid:'empty',items:[]},
        {uid:'hidden',items:[{...tile(80),hidden:'tablet'}]}
      ]
      state.page=0
      delete state.home
      draw()
      organize(true)
    }""")
    opener = p.locator('#deskOverview')
    opener.click()
    cards = p.locator('.overviewCard')
    expect(cards).to_have_count(3)
    expect(cards.first.locator('.overviewCount')).to_be_visible()
    expect(p.locator('.overviewDelete')).to_have_count(1)
    assert p.evaluate("box.scrollWidth===box.clientWidth")
    handles = p.locator('.overviewOrder')
    p.evaluate("""()=>{
      goPage(2,false)
      window.originalParts=[...pages.children].filter(s=>s.page===0)
    }""")
    handles.first.press('ArrowRight')
    assert p.evaluate("current().uid==='alpha'&&state.page===1&&homeIndex()===1")
    assert p.evaluate("current().items.length===80")
    assert p.evaluate("""()=>originalParts.length>1&&pages.children[sheetIndex]===originalParts[1]&&
      originalParts.every((s,i)=>s===pages.children[i+2]&&s.page===1&&s.screenPart===i)""")
    handles.nth(1).drag_to(cards.first.locator('.overviewJump'))
    assert p.evaluate("current().uid==='alpha'&&state.page===0&&homeIndex()===0")
    cards.last.locator('.overviewHome').click()
    p.locator('.overviewDelete').click()
    expect(cards).to_have_count(2)
    assert p.evaluate("state.pages[homeIndex()].uid==='hidden'&&current().uid==='alpha'")
    expect(cards.first.locator('.overviewJump')).to_have_attribute('aria-current','true')
    expect(cards.last.locator('.overviewHome')).to_have_attribute('aria-pressed','true')
    cards.last.locator('.overviewJump').click()
    expect(p.locator('#overviewGrid')).to_have_count(0)
    assert p.evaluate("current().uid==='hidden'")
    opener.click()
    p.locator('#overviewAdd').click()
    assert p.evaluate("state.pages.length===3&&current().items.length===0")
    p.reload()
    p.wait_for_function('ready')
    assert p.evaluate("state.pages[0].items.length===80&&current().uid==='hidden'")
    # A concurrent tab can save while this modal defers incoming updates.
    p.evaluate('organize(true)')
    opener.click()
    previous = p.evaluate("saved")
    p.evaluate("()=>localStorage.setItem(storeKey,JSON.stringify({...state,motion:!state.motion}))")
    p.locator('.overviewDelete').click()
    expect(p.locator('#modal [role=alert]')).to_be_visible()
    assert p.evaluate("state.pages.length===3&&saved!==localStorage.getItem(storeKey)")
    p.evaluate("value=>localStorage.setItem(storeKey,value)", previous)
    p.keyboard.press('Escape')
    # Free placement can move a colliding icon away from its saved position.
    p.evaluate("""()=>{
      state.snapGrid=false
      state.hiddenWidgets=['tablet.clock','tablet.search']
      current().items=[[.9,.8],[.1,.2],[.1,.2]].map((pos,i)=>({
        ...site('ABC'[i],'https://example.org/'+i),pos
      }))
      draw()
    }""")
    opener.click()
    assert p.evaluate("""()=>{
      const thumb=document.querySelector('.overviewJump[aria-current=true] .overviewIcons')
      const r=thumb.getBoundingClientRect()
      const plane=pages.children[sheetIndex].firstElementChild,m=plane.metrics
      const tiles=[...plane.children]
      return tiles.length===3&&thumb.children.length===3&&tiles.every((tile,i)=>{
        const dot=thumb.children[i].getBoundingClientRect()
        return dot.width>0&&Math.abs((dot.x-r.x+dot.width/2)/r.width-.5-
          (tile.offsetLeft+(m.w-m.width)/2)/innerWidth)<.01&&
          Math.abs((dot.y-r.y+dot.height/2)/r.height-(tile.offsetTop+m.h/2)/m.height)<.01
      })
    }""")
    assert not errors, errors


def touch(pw):
    browser = pw.chromium.launch(channel='msedge')
    ctx = browser.new_context(is_mobile=True, has_touch=True, viewport=dict(width=320,height=640),
                              reduced_motion='reduce', offline=True)
    p, errors = open_page(ctx,(ROOT/'dist'/'edge'/'index.html').as_uri())
    p.evaluate('''async()=>{
      await view(true,'tablet')
      state.pages=[{uid:'left',items:[]},{uid:'right',items:[]}]
      state.page=0
      delete state.home
      draw()
    }''')
    cdp = ctx.new_cdp_session(p)
    def gesture(start,end,finish='End'):
        def dispatch(action, xs=()):
            cdp.send('Input.dispatchTouchEvent',dict(type='touch'+action,
                touchPoints=[dict(id=i,x=x,y=380) for i,x in enumerate(xs)]))
        dispatch('Start',start)
        dispatch('Move',end)
        dispatch(finish)
    overview = p.locator('#overviewGrid')
    gesture([80,240],[135,185])
    expect(overview).to_have_count(0)
    for horizontal in [False,True]:
        p.evaluate('horizontal=>{state.horizontal=horizontal;draw();organize(true)}', horizontal)
        gesture([80,240],[85,235],'Cancel')
        gesture([80,190],[130,240])
        gesture([130,190],[80,240])
        expect(overview).to_have_count(0)
        gesture([80,240],[135,185])
        expect(overview).to_be_visible()
        assert p.evaluate("current().uid==='left'&&!drag&&organizing")
        p.keyboard.press('Escape')
        expect(overview).to_have_count(0)
    p.locator('#deskOverview').tap()
    def contact(action, locator=None):
        points = []
        if locator:
            rect = locator.bounding_box()
            points.append(dict(id=1,x=rect['x']+rect['width']/2,y=rect['y']+rect['height']/2))
        cdp.send('Input.dispatchTouchEvent',dict(type='touch'+action,touchPoints=points))
    for action, first in [('Cancel','left'),('End','right')]:
        contact('Start',p.locator('.overviewOrder').first)
        contact('Move',p.locator('.overviewJump').last)
        contact(action)
        p.wait_for_function("uid=>state.pages[0].uid===uid",arg=first,timeout=3000)
        assert p.evaluate("current().uid==='left' && state.pages[homeIndex()].uid==='left'")
    assert not errors, errors
    browser.close()



if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','extension']:
            with isolated(pw,target,ROOT/'dist') as (ctx,url):
                check(ctx,url)
            if target == 'edge':
                touch(pw)
            print(target,'overview OK')
