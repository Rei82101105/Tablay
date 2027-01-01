"""Exercise real touch contacts in a disposable Chromium profile, including cancellation."""
from directory import ROOT, open_page, sync_playwright, expect
import sys


def check(pw, target):
    browser = pw.chromium.launch(channel='msedge' if target == 'edge' else target)
    ctx = browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,
                              reduced_motion='reduce', offline=True)
    p, errors = open_page(ctx,(ROOT/'dist'/target/'index.html').as_uri())
    cdp = ctx.new_cdp_session(p)
    def event(action,*contacts):
        cdp.send('Input.dispatchTouchEvent',dict(type='touch'+action,
            touchPoints=[dict(x=x,y=y,id=i) for i,(x,y) in enumerate(contacts)]))
    def swipe(a,b):
        event('Start',a)
        for i in range(1,7):
            event('Move',tuple(x+(y-x)*i/6 for x,y in zip(a,b)))
        event('End')
        p.wait_for_timeout(80)
    def center(locator):
        r=locator.bounding_box()
        return r['x']+r['width']/2,r['y']+r['height']/2
    p.evaluate("async()=>{await view(true,'tablet');state.snapGrid=true;draw()}")
    # A phone keyboard can shrink the viewport during inline renaming.
    p.locator('#pages .launch').filter(has_text='编程开发').first.tap()
    p.locator('#folderTitle').tap()
    editor=p.locator('#folderRename')
    editor.fill('编程工具')
    p.set_viewport_size(dict(width=390,height=510))
    p.wait_for_timeout(220)
    expect(editor).to_be_focused()
    expect(editor).to_have_value('编程工具')
    p.locator('#folderClose').tap()
    expect(p.locator('#folderLayer')).to_be_hidden()
    expect(p.locator('#pages .caption').filter(has_text='编程工具')).to_have_count(1)
    p.locator('#pages .launch').filter(has_text='编程工具').first.tap()
    tray=p.locator('#tray').bounding_box()
    # The upper-left corner belongs to the folder-size button. Hold the
    # blank padding below the icons to open the folder's own context menu.
    event('Start',(tray['x']+tray['width']/2,tray['y']+tray['height']-5))
    p.wait_for_timeout(600)
    event('End')
    expect(p.locator('#dirMenu')).to_be_visible()
    p.keyboard.press('Escape')
    expect(p.locator('#dirMenu')).to_be_hidden()
    p.locator('#folderClose').tap()
    # Verify the actual default layout before changing the paging preference.
    assert p.evaluate("state.horizontal && !state.gridColumns")
    for width in [320,360,390,430]:
        p.set_viewport_size(dict(width=width,height=844))
        p.evaluate("""()=>{
            current().items=slots(Array.from({length:10},(_,i)=>site(
                '很长的网站名称'+i,'https://site'+i+'.example.org/')))
            draw()
        }""")
        p.wait_for_timeout(120)
        boxes=p.locator('#pages .sheet:first-child .app').evaluate_all("""tiles=>tiles.map(t=>{
            const {x,y,right}=t.getBoundingClientRect()
            const icon=t.querySelector('.glyph').getBoundingClientRect()
            const label=t.querySelector('.caption').getBoundingClientRect()
            return {x,y,right,icon:icon.width,label:label.right}
        })""")
        assert len(boxes)==10
        row=sorted([b for b in boxes if abs(b['y']-boxes[0]['y'])<1],key=lambda b:b['x'])
        assert len(row)==4,(width,row)
        assert all(b['icon']==52 and b['label']<=b['right']+1 for b in row)
        assert all(a['right']<=b['x'] for a,b in zip(row,row[1:]))
        assert abs(row[0]['x']+row[-1]['right']-width)<=1
    p.set_viewport_size(dict(width=390,height=844))
    p.wait_for_timeout(200)  # Let resize and grid reflow finish before the swipe.
    for horizontal in [True,False]:
        p.evaluate("""horizontal=>{
            state.page=0
            delete state.home
            state.horizontal=horizontal
            state.hiddenWidgets=['tablet.clock','tablet.search']
            state.pages=[{uid:Core.uid(),items:slots(['A','B'].map(name=>site(name,'https://'+name+'.example.org/')))}]
            draw()
            organize(true)
        }""", horizontal)
        home=p.evaluate('current().uid')
        first=(60,225)
        last=(325,225) if horizontal else (60,600)
        # A preview is not a saved page. Leaving edit mode discards it.
        swipe(first,last)
        expect(p.locator('.addSheet').first).to_be_in_viewport(ratio=.98)
        assert p.evaluate('state.pages.length')==1
        p.locator('#doneEditing').tap()
        expect(p.locator('.addSheet')).to_have_count(0)
        assert p.evaluate('current().uid')==home
        p.evaluate('organize(true)')
        swipe(first,last)
        p.locator('.addSheet button').first.tap()
        assert p.evaluate('[state.page,state.pages.length,current().items.length,homeIndex()]')==[0,2,0,1]
        swipe(last,first)
        assert p.evaluate('current().uid')==home
        swipe(last,first)
        expect(p.locator('.addSheet').last).to_be_in_viewport(ratio=.98)
        p.locator('.addSheet button').last.tap()
        assert p.evaluate('[state.page,state.pages.length,current().items.length,homeIndex()]')==[2,3,0,1]
        # Remove just the stored empty page, stay in edit mode and allow undo.
        remove=p.locator('#phoneDelete')
        remove.tap()
        assert p.evaluate('organizing && state.pages.length===2 && current().uid')==home
        p.locator('#msg button').tap()
        assert p.evaluate('[organizing,state.page,state.pages.length,homeIndex()]')==[True,2,3,1]
        p.locator('#doneEditing').tap()
        p.reload()
        p.wait_for_function('ready')
        assert p.evaluate('current().uid')==home
        item=p.locator('.launch').first
        a=center(item)
        original=p.evaluate('state.pages')
        # A cross-axis stroke and a quick page swipe cannot move or open the app.
        swipe(a,(a[0],a[1]+130) if horizontal else (a[0]+120,a[1]))
        assert p.evaluate('!drag && state.page===1') and p.evaluate('state.pages')==original
        swipe(a,(a[0]+202,a[1]) if horizontal else (a[0],a[1]+242))
        assert p.evaluate('state.page')==0 and p.evaluate('state.pages')==original
        p.evaluate('goPage(homeSheet(),false)')
        # A second touch on the background cancels paging, even past halfway.
        swipe_from=(300,640)
        swipe_to=(80,640) if horizontal else (300,170)
        event('Start',swipe_from)
        event('Move',swipe_to)
        event('Start',swipe_to,(175,390))
        event('End')
        p.wait_for_function('!pageSwipe.active()')
        assert p.evaluate('state.page===1 && !drag && !organizing')
        # A mostly perpendicular diagonal must not be counted as a page turn.
        swipe(swipe_from,(180,280) if horizontal else (40,465))
        assert p.evaluate('state.page===1 && !drag')
        # A second finger arriving before lift cancels the hold.
        event('Start',a)
        event('Start',a,last)
        p.wait_for_timeout(420)
        event('End')
        assert p.evaluate('!drag && !organizing && state.page===1')
        # A single target stays highlighted throughout minor finger drift.
        event('Start',a)
        expect(p.locator('.app.lifted')).to_have_count(1)
        assert p.evaluate("new DOMMatrix(getComputedStyle(drag.tile.querySelector('.glyph')).transform).a>1")
        second=center(p.locator('.launch').nth(1))
        event('Move',second)
        expect(p.locator('.app.merge')).to_have_count(1)
        p.evaluate("""()=>{
          window.markChanges=0
          new MutationObserver(ms=>window.markChanges+=ms.length)
            .observe(drag.mark,{attributes:true,attributeFilter:['class']})
        }""")
        for step in range(1,4):
            event('Move',(second[0]+step*3,second[1]))
        event('Cancel')
        expect(p.locator('.app.merge,#dragItem')).to_have_count(0)
        assert p.evaluate('markChanges')==1
        assert p.evaluate('state.pages')==original
        # Hold the first app and turn to the empty last page using a second contact.
        event('Start',a)
        expect(p.locator('.app.lifted')).to_have_count(1)
        b=(155,320)
        event('Move',b)
        event('Start',b,last)
        event('Move',b,first)
        p.wait_for_function('state.page===2 && drag?.moved')
        cdp.send('Input.dispatchTouchEvent',dict(type='touchEnd',touchPoints=[dict(id=1,x=first[0],y=first[1])]))
        assert p.evaluate('drag.moved')
        event('End')
        assert p.evaluate("current().items.map(x=>x.name)")==['A']
        p.keyboard.press('Control+z')
        assert p.evaluate('state.pages')==original
        # Cancellation cannot commit the move or leave a stale preview.
        event('Start',a)
        expect(p.locator('.app.lifted')).to_have_count(1)
        event('Move',b)
        event('Cancel')
        assert p.evaluate('!drag') and p.evaluate('state.pages')==original
        assert not errors,errors
        assert len(ctx.pages)==1
        print(target, 'horizontal' if horizontal else 'vertical', 'touch OK')
    browser.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome']:
            check(pw,target)
