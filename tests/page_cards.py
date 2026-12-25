"""Verify card and widget motion together while a pointer is still down."""
import sys
from directory import ROOT, open_page, sync_playwright, expect


def check(pw,target):
    browser=pw.chromium.launch(channel='msedge' if target=='edge' else target)
    ctx=browser.new_context(viewport=dict(width=1440,height=900),offline=True)
    p,errors=open_page(ctx,(ROOT/'dist'/target/'index.html').as_uri())
    p.evaluate("""async()=>{
        await view(true,'tablet')
        state.motion=true
        state.pages=['a','b','c'].map(uid=>({uid,items:slots([site(uid,'https://'+uid+'.test')])}))
        delete state.home
        state.page=0
        organize(true)
        draw()
    }""")
    expect(p.locator('#phoneTools')).to_be_visible()
    expect(p.locator('#pageGrip,.phonePeek')).to_have_count(0)
    for horizontal in (True,False):
        for snap in (True,False):
            p.evaluate("""([horizontal,snap])=>{
                state.horizontal=horizontal
                state.snapGrid=snap
                state.page=0
                draw()
            }""",[horizontal,snap])
            p.wait_for_timeout(250)
            axis='x' if horizontal else 'y'
            def coords():
                return p.evaluate("""axis=>{
                    const s=pages.children[1]
                    return [s,s.querySelector('.app'),s.querySelector('.pageTools'),s.nextElementSibling,
                            $('#clock'),q.form].map(el=>el.getBoundingClientRect()[axis])
                }""",axis)
            def point(d):
                p.mouse.move(690+d*horizontal,570+d*(not horizontal),steps=5)
            start=coords()
            assert p.evaluate("""()=>[...document.querySelectorAll('#pages .pageTools:not([hidden])')].every(bar=>{
                const card=bar.closest('.sheet').getBoundingClientRect()
                const badge=bar.querySelector('svg').getBoundingClientRect()
                return badge.top>card.top+5 && Math.abs((badge.left+badge.right-card.left-card.right)/2)<1
            })""")
            point(0)
            p.mouse.down()
            point(-226)
            mid=coords()
            assert all(abs(b-a+226)<2 for a,b in zip(start,mid)),(axis,snap,start,mid)
            point(-19)
            p.wait_for_timeout(115)
            p.mouse.up()
            p.wait_for_function('!pageSwipe.active()')
            assert p.evaluate('state.page===0')
            assert all(abs(a-b)<2 for a,b in zip(start,coords()))
            # A held card follows the pointer. Escape restores it without closing edit mode.
            point(0)
            p.mouse.down()
            p.wait_for_function('PhoneEdit.sorting()',timeout=1500)
            point(285)
            held=coords()
            assert p.evaluate("""()=>['#clock','form'].every(key=>{
                const el=$(key),r=el.getBoundingClientRect()
                return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
            })""")
            assert all(abs(held[j]-start[j]-285)<2 for j in (0,1,4,5)),(start,held)
            p.keyboard.press('Escape')
            p.mouse.up()
            p.wait_for_timeout(260)
            assert p.evaluate("organizing&&!PhoneEdit.sorting()&&state.pages[0].uid==='a'")
            assert all(abs(a-b)<2 for a,b in zip(start,coords())),(start,coords())
            point(0)
            p.mouse.down()
            p.wait_for_function('PhoneEdit.sorting()',timeout=1500)
            point(285)
            p.mouse.up()
            p.wait_for_timeout(260)
            assert p.evaluate("[state.page,current().uid,homeIndex()]")==[1,'a',1]
            landed=p.evaluate("""axis=>[$('#clock'),q.form].map(el=>el.getBoundingClientRect()[axis])""",axis)
            assert all(abs(a-b)<2 for a,b in zip(start[-2:],landed)),(axis,snap,start,landed)
            p.locator('#layoutUndo').click()
            assert p.evaluate("current().uid==='a'&&state.page===0")
    assert not errors,errors
    browser.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome']:
            check(pw,target)
            print(target,'wide screen, both axes, both layouts, direct manipulation OK')
