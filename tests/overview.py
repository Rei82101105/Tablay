"""Exercise the desktop overview on a disposable narrow viewport."""
import sys
from directory import ROOT, isolated, open_page, sync_playwright, expect


def check(ctx, url):
    p, errors = open_page(ctx, url)
    p.set_viewport_size(dict(width=360, height=800))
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
      organize(true)
    }''')
    p.locator('#deskOverview').tap()
    cdp = ctx.new_cdp_session(p)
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
