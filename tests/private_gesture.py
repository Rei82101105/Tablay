"""Two-finger launch/edit recognizers share the launcher with normal paging."""
import sys
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

root=Path(__file__).resolve().parents[1]
html=Path(sys.argv[1]) if len(sys.argv)>1 else root/'dist/via/Tablay.html'

def check(p,cdp):
    def event(action,*points):
        cdp.send('Input.dispatchTouchEvent',dict(type='touch'+action,
            touchPoints=[dict(id=i,x=x,y=y) for i,(x,y) in enumerate(points)]))
    def pinch(start,end,finish='End'):
        event('Start',*start)
        for step in range(1,7):
            event('Move',*[tuple(x+(y-x)*step/6 for x,y in zip(a,b)) for a,b in zip(start,end)])
        event(finish)

    prompt=p.locator('#privatePrompt[open]')
    tools=p.locator('#phoneTools')
    done=p.locator('#doneEditing')
    idle='!organizing && !drag && !pageSwipe.active()'
    p.wait_for_function('ready && currentStyleId()==="tablet"')
    grid=p.evaluate('state.snapGrid')
    y=633
    near=((150,y),(240,y))
    far=((45,y),(345,y))
    pinch(near,((70,y),(160,y)))
    pinch(near,far,'Cancel')
    pinch(near,((150,y),(335,y)))
    expect(prompt).to_have_count(0)
    assert p.evaluate(idle)
    pinch(far,near)
    expect(done).to_be_visible()
    expect(tools).to_be_visible(visible=grid)
    assert p.evaluate('organizing')
    pinch(near,far)
    expect(prompt).to_have_count(0)
    done.tap()
    expect(done).to_be_hidden()
    expect(tools).to_be_hidden()
    pinch(near,far)
    expect(prompt).to_have_count(1)
    assert p.evaluate(idle)

if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='msedge',headless=True)
        for grid in (False,True):
            ctx=browser.new_context(offline=True,has_touch=True,is_mobile=True,
                viewport=dict(width=390,height=844),reduced_motion='reduce')
            p=ctx.new_page()
            p.set_default_timeout(4000)
            errors=[]
            p.on('pageerror',lambda e:errors.append(str(e)))
            p.goto(html.resolve().as_uri())
            expect(p.locator('body.painted')).to_be_attached()
            # Free space is essential on the Windows desktop. An icon
            # under a finger correctly claims a drag ahead of the gesture.
            assert p.evaluate("""grid=>{
                state.snapGrid=grid
                if(!grid)current().items=current().items.slice(0,4)
                return draw()&&state.snapGrid===grid
            }""",grid)
            check(p,ctx.new_cdp_session(p))
            assert not errors,errors
            ctx.close()
        browser.close()
    print('Two-finger spread, pinch, edit protection and cancellation OK')
