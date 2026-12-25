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
    expect(sheet.locator('[data-widget=clock]')).to_have_attribute('aria-pressed','true')
    sheet.locator('[data-widget=clock]').tap()
    expect(sheet).to_be_hidden()
    assert p.evaluate("organizing && !Widgets.visible('clock') && !state.hiddenWidgets.includes('minimal.clock')")
    show()
    expect(sheet.locator('[data-widget=clock]')).to_have_attribute('aria-pressed','false')
    sheet.locator('[data-widget=clock]').tap()
    assert p.evaluate("Widgets.visible('clock')")
    show()
    engine = p.evaluate('state.engine')
    marks = sheet.locator('[data-mark]')
    assert marks.count() == p.evaluate("Object.keys(Brand.choices).length-1")
    sheet.locator('[data-mark=google]').tap()
    assert p.evaluate("Brand.visible() && state.tabletBrand.mode==='google'")
    assert p.evaluate('state.engine') == engine
    show()
    expect(sheet.locator('[data-mark=google]')).to_have_attribute('aria-pressed','true')
    sheet.locator('[data-mark=bing]').tap()
    assert p.evaluate("Brand.visible() && state.tabletBrand.mode==='bing'")
    show()
    sheet.locator('[data-mark=bing]').tap()
    assert p.evaluate('!Brand.visible()')
    p.locator('#layoutUndo').tap()
    assert p.evaluate("Brand.visible() && state.tabletBrand.mode==='bing'")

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
    marks.last.tap()
    assert p.evaluate("Brand.visible() && state.tabletBrand.mode===Object.keys(Brand.choices).at(-1)")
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
