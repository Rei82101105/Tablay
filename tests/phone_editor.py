"""Mobile editing must use original layout coordinates even when zoomed out."""
import sys
from directory import ROOT, open_page, sync_playwright, expect


def check(pw, target):
    browser = pw.chromium.launch(channel='msedge' if target == 'edge' else target)
    ctx = browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,
                              reduced_motion='reduce',offline=True)
    p, errors = open_page(ctx,(ROOT/'dist'/target/'index.html').as_uri())
    p.set_default_timeout(4500)
    p.evaluate("""async()=>{
        await view(true,'tablet')
        state.snapGrid=true
        state.pages=[{uid:'a',items:slots([site('A','https://a.test'),site('B','https://b.test')])},
                     {uid:'b',items:[]}]
        state.page=0
        state.placements=[{uid:'timer',type:'clock',page:'a',part:0,x:50,y:14},
                          {uid:'bar',type:'search',page:'a',part:0,x:50,y:24}]
        state.horizontal=true
        draw()
        organize(true)
    }""")
    cdp = ctx.new_cdp_session(p)
    def drag(selector,dx,dy,hold=False):
        r=p.locator(selector).first.bounding_box()
        x,y=r['x']+r['width']/2,r['y']+r['height']/2
        if hold:x,y=142,536
        for i in range(8):
            if i==1 and hold:p.wait_for_timeout(540)
            cdp.send('Input.dispatchTouchEvent',dict(
                type='touchStart' if not i else 'touchEnd' if i==7 else 'touchMove',
                touchPoints=[] if i==7 else [dict(x=x+i*dx/6,y=y+i*dy/6,id=0)]))
        p.wait_for_timeout(80)

    expect(p.locator('#phoneTools')).to_be_visible()
    expect(p.locator('#pageGrip')).to_have_count(0)
    card=p.locator('.editingCurrent').bounding_box()
    badge=p.locator('#phoneHome svg').bounding_box()
    assert card['y']+5<badge['y']<p.locator('#clock').bounding_box()['y']-badge['height']
    drag('.editingCurrent',108,0,True)
    assert p.evaluate('[state.page,current().uid,homeIndex()]')==[1,'a',1]
    p.touchscreen.tap(14,425)
    p.wait_for_timeout(100)
    p.locator('#phoneHome').tap()
    assert p.evaluate('state.home.uid')=='b'
    assert p.evaluate("state.placements.every(row=>row.page==='a')&&$('#clock').inert&&q.form.inert")
    p.locator('#layoutUndo').tap()
    assert p.evaluate('state.home.uid')=='a'
    p.keyboard.press('Control+z')
    assert p.evaluate('state.pages[0].uid')=='a'
    p.keyboard.press('Control+Shift+z')
    assert p.evaluate('state.pages[1].uid')=='a'
    p.locator('#layoutRedo').tap()
    assert p.evaluate('state.home.uid')=='b'
    p.locator('#layoutUndo').tap()
    p.locator('#layoutUndo').tap()
    p.wait_for_timeout(100)
    # The visible pointer and the final coordinates must match, without a stray selection.
    tile='#pages .app a:has-text("A")'
    before=p.locator(tile).first.bounding_box()
    p.evaluate("window.originalTile=pages.querySelector('.app')")
    drag(tile,0,110)
    after=p.locator(tile).first.bounding_box()
    assert abs(after['x']-before['x'])<2 and abs(after['y']-before['y']-110)<50,(before,after)
    assert p.evaluate('!DeskBatch.active() && current().items.find(x=>x.name==="A").slot>1')
    assert p.evaluate('originalTile.isConnected')
    assert p.locator('#layoutRedo').is_disabled()
    drag('#clock',0,100)
    moved=p.evaluate("state.placements.find(row=>row.uid==='timer')")
    assert moved['y']>20
    p.locator('#clock').tap()
    p.locator('#layoutActions').get_by_role('button',name='复制',exact=True).tap()
    p.locator('#phonePaste').tap()
    assert p.evaluate("state.placements.length===3 && state.placements.at(-1).type==='clock' && state.placements.at(-1).uid!=='timer'")
    p.locator('#layoutUndo').tap()
    assert p.evaluate('state.placements.length===2&&state.placements[0]')==moved
    p.locator('#layoutUndo').tap()
    assert p.evaluate('state.placements[0].y')==14
    p.locator('#doneEditing').tap()
    expect(p.locator('#phoneTools')).to_be_hidden()
    slot=p.evaluate('current().items.find(x=>x.name==="A").slot')
    p.set_viewport_size(dict(width=844,height=390))
    p.wait_for_timeout(230)
    p.set_viewport_size(dict(width=390,height=844))
    p.wait_for_timeout(230)
    assert slot==p.evaluate('current().items.find(x=>x.name==="A").slot')
    assert p.evaluate("""()=>{
      const rects=[...document.querySelectorAll('#pages .app,#clock,main form')].map(el=>el.getBoundingClientRect())
      return rects.every((a,i)=>rects.slice(i+1).every(b=>a.bottom<=b.top||a.top>=b.bottom||a.right<=b.left||a.left>=b.right))
    }""")
    p.reload()
    p.wait_for_function('ready')
    assert slot==p.evaluate('current().items.find(x=>x.name==="A").slot')
    assert not errors,errors
    browser.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome']:
            check(pw,target)
            print(target,'phone editor geometry, history and touch OK')
