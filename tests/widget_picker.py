"""Mobile editor's widget sheet on isolated, offline touch profiles."""
import sys
from directory import ROOT, expect, open_page, sync_playwright


def check(pw, target):
    browser = pw.chromium.launch(channel='msedge' if target == 'edge' else target)
    ctx = browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,
                              reduced_motion='reduce',offline=True)
    p, errors = open_page(ctx,(ROOT/'dist'/target/'index.html').as_uri())
    trigger = p.locator('#phoneWidgets')
    sheet = p.locator('#widgetPicker')
    dialog = p.locator('dialog:has(#widgetPicker)')
    p.evaluate("()=>view(true,'tablet')")
    expect(trigger).to_be_hidden()
    p.evaluate("()=>organize(true)")

    def show():
        trigger.tap()
        expect(sheet).to_be_visible()
        bounds = dialog.bounding_box()
        assert abs(bounds['y']+bounds['height']-p.viewport_size['height']) <= 1, bounds
        assert p.eval_on_selector('#modal','e=>e.scrollWidth<=e.clientWidth')
        assert sheet.locator('button').evaluate_all("rows=>rows.every(r=>r.offsetHeight>=44)")

    show()
    expect(sheet.locator('[data-widget=music]')).to_have_count(0)
    # Picking the same widget creates another placement on this screen.
    expect(sheet.locator('[aria-pressed]')).to_have_count(0)
    original = p.evaluate("state.placements.find(w=>w.type==='clock')")
    sheet.locator('[data-widget=clock]').tap()
    expect(sheet).to_be_hidden()
    clocks = p.locator('[data-type=clock][data-placement]')
    expect(clocks).to_have_count(2)
    assert p.evaluate("organizing && Widgets.visible('clock') && !state.hiddenWidgets.includes('minimal.clock')")
    assert p.evaluate("state.placements.filter(w=>w.type==='clock'&&w.page===current().uid).length===2")
    assert p.evaluate("state.placements.find(w=>w.type==='clock')")==original
    assert clocks.evaluate_all("els=>new Set(els.map(e=>e.dataset.placement)).size===2")
    assert clocks.first.bounding_box()!=clocks.last.bounding_box()
    # Removing a copy leaves the first clock alone, and restores only this
    # copy when undoing. Tapping is the touch equivalent of right-click.
    clocks.last.tap()
    p.locator('#layoutActions [data-remove=clock]').tap()
    expect(clocks).to_have_count(1)
    assert p.evaluate("state.placements.find(w=>w.type==='clock')")==original
    p.locator('#layoutUndo').tap()
    expect(clocks).to_have_count(2)
    p.locator('#layoutUndo').tap()
    expect(clocks).to_have_count(1)
    show()
    engine = p.evaluate('state.engine')
    marks = sheet.locator('[data-mark]')
    assert marks.count() == p.evaluate("Object.keys(Brand.choices).length-1")
    for i,mark in enumerate(('google','bing','bing')):
        if i:
            show()
        sheet.locator('[data-mark='+mark+']').tap()
    modes = "state.placements.filter(w=>w.type==='brand').map(w=>w.mode)"
    assert p.evaluate(modes)==['google','bing','bing']
    assert p.evaluate('state.engine')==engine
    p.locator('#layoutUndo').tap()
    assert p.evaluate(modes)==['google','bing']

    p.locator('#deskOverview').tap()
    for name in ('google','bing'):
        expect(p.locator('.overviewWidgets .preview-brand img[src="wordmark-'+name+'.svg"]')).to_have_count(1)
    expect(p.locator('.overviewWidgets .preview-clock')).to_be_visible()
    p.keyboard.press('Escape')
    # A new search field belongs to its own desktop. Restore the session
    # after reordering pages, then undo that restore and verify persistence.
    p.evaluate("""()=>{
        organize(false)
        organize(true)
        goPage([...pages.children].findIndex(s=>s.page===1),false)
    }""")
    owner=p.evaluate("current().uid")
    show()
    sheet.locator('[data-widget=search]').tap()
    inputs=p.locator('[data-type=search][data-placement]')
    expect(inputs).to_have_count(2)
    expect(p.locator('[data-type=search][data-placement]:visible')).to_have_count(1)
    assert p.evaluate("state.placements.filter(w=>w.type==='search'&&w.page===current().uid).length===1")
    p.evaluate("reorderDesktop(1,0)")
    assert p.evaluate("state.page===0&&homeIndex()===1")
    p.mouse.click(200,600,button='right')
    expect(p.locator('#layoutActions button').filter(has_text='恢复编辑前的布局')).to_be_visible()
    p.keyboard.press('Escape')
    undo = p.locator('#layoutUndo').bounding_box()
    touch = ctx.new_cdp_session(p)
    touch.send('Input.dispatchTouchEvent',dict(type='touchStart',touchPoints=[
        dict(x=undo['x']+undo['width']/2,y=undo['y']+undo['height']/2)]))
    p.wait_for_timeout(600)
    touch.send('Input.dispatchTouchEvent',dict(type='touchEnd',touchPoints=[]))
    p.locator('#layoutActions button').filter(has_text='恢复编辑前的布局').tap()
    assert p.evaluate("homeIndex()===0&&!q.form.inert&&!$('#clock').inert")
    expect(inputs).to_have_count(1)
    p.locator('#layoutUndo').tap()
    assert p.evaluate("state.page===0&&homeIndex()===1&&state.placements.some(w=>w.type==='search'&&w.page===current().uid)")
    expect(inputs).to_have_count(2)
    p.locator('#doneEditing').tap()
    p.reload()
    p.wait_for_function('ready')
    expect(inputs).to_have_count(2)
    assert p.evaluate(modes)==['google','bing']
    assert p.evaluate("current().uid")!=owner
    p.keyboard.press('/')
    expect(p.locator('#q')).to_be_focused()
    assert p.evaluate("current().uid")!=owner
    search=p.locator('#q')
    search.fill('主页草稿')
    p.keyboard.press('Escape')
    p.evaluate("()=>{q.blur();goPage(0,false)}")
    p.keyboard.press('/')
    expect(p.locator('#q')).to_be_focused()
    assert p.evaluate("current().uid")==owner
    expect(search).to_have_value('')
    search.fill('第二份草稿')
    p.keyboard.press('Escape')
    p.evaluate("()=>{q.blur();goPage(homeSheet(),false)}")
    p.locator('[data-type=search]:visible input').tap()
    expect(search).to_be_focused()
    expect(search).to_have_value('主页草稿')
    p.keyboard.press('Escape')
    p.evaluate("()=>{q.blur();goPage(0,false)}")
    p.keyboard.press('/')
    expect(search).to_have_value('第二份草稿')
    p.keyboard.press('Escape')
    p.evaluate("()=>{q.blur();organize(true)}")
    # Registered widgets are discovered on demand without a second hard-coded list.
    p.evaluate("""()=>{
        Widgets.register({id:'sample-item',symbol:'grid',name:'示例组件',selector:'#sampleItem'})
        state.music=true;state.clock=state.date=false;draw()
    }""")
    p.set_viewport_size(dict(width=320,height=500))
    show()
    expect(sheet.locator('[data-widget=music]')).to_have_count(1)
    expect(sheet.locator('[data-widget=clock]')).to_have_count(0)
    expect(sheet.locator('[data-widget=sample-item]')).to_have_count(1)
    assert p.eval_on_selector('#modal','e=>e.scrollHeight>e.clientHeight')
    for count in (1,2):
        sheet.locator('[data-widget=music]').tap()
        expect(p.locator('[data-type=music][data-placement]')).to_have_count(count)
        show()
    marks.last.tap()
    assert p.evaluate("state.placements.some(w=>w.type==='brand'&&w.page===current().uid&&w.mode===Object.keys(Brand.choices).at(-1))")
    show()
    p.touchscreen.tap(10,8)
    expect(sheet).to_be_hidden()
    assert p.evaluate('organizing')
    show()
    p.keyboard.press('Escape')
    expect(sheet).to_have_count(0)
    p.evaluate("()=>pop('普通对话框','<p>内容</p>')")
    normal = p.locator('dialog[open]').bounding_box()
    assert normal['y'] + normal['height'] < p.viewport_size['height'] - 10
    p.locator('#close').tap()
    p.evaluate("()=>organize(false)")
    expect(trigger).to_be_hidden()
    assert not errors,errors
    browser.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome']:
            check(pw,target)
            print(target,'widget picker OK')
