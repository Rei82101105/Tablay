"""Context actions target one existing widget, including on touch screens."""
import sys
from directory import ROOT, expect, open_page, sync_playwright
from integration import isolated


def check(ctx, url):
    p, errors = open_page(ctx, url)
    menu = p.locator('#deskMenu')
    actions = p.locator('#layoutActions')
    editor = p.locator('#widgetEditor')

    def context(selector, kind):
        p.locator(selector).click(button='right')
        expect(menu).to_have_attribute('data-widget-kind', kind)
        expect(menu.locator('#settings,#deskModes,#deskTools')).to_have_count(3)
        expect(menu.locator('#settings')).to_be_hidden()
        expect(menu.locator('#deskModes')).to_be_hidden()
        expect(actions.locator('[data-remove]')).to_have_attribute('data-remove', kind)

    def choose(label):
        actions.get_by_text(label, exact=True).click()

    def settings(selector, kind, label):
        context(selector, kind)
        choose(label)
        expect(editor).to_be_visible()
        expect(editor.locator('.widgetPreview')).to_have_attribute('data-preview', kind)

    def row(kind):
        return p.evaluate('kind=>state.placements.find(w=>w.type===kind)', kind)

    p.evaluate("""async()=>{
        await view(false)
        Core.setEnabled(state,'tiles',true)
        Widgets.change('brand',true,'google')
    }""")
    # A keyboard user can return from the choice list without changing the binding.
    p.locator('#brand').press('Shift+F10')
    expect(menu).to_have_attribute('data-widget-kind', 'brand')
    for _ in range(2):
        p.keyboard.press('ArrowDown')
    expect(actions.locator('button').filter(has_text='点击切换到')).to_be_focused()
    p.keyboard.press('ArrowRight')
    expect(actions.locator('[data-back]')).to_be_focused()
    p.keyboard.press('ArrowLeft')
    expect(actions.get_by_role('button', name='标志设置', exact=True)).to_be_focused()
    p.keyboard.press('Escape')
    expect(p.locator('#brand')).to_be_focused()
    settings('#brand', 'brand', '标志设置')
    editor.locator('[name=size]').fill('90')
    editor.locator('[name=widgetTarget]').select_option('directory')
    p.click('#widgetCancel')
    assert p.evaluate("state.brand.size===72&&!state.widgetTargets")
    settings('#clock', 'clock', '时钟设置')
    editor.locator('[name=timeSize]').fill('68')
    editor.locator('[name=widgetTarget]').select_option('tablet')
    p.click('#widgetApply')
    assert p.evaluate("state.minimal.timeSize===68&&state.widgetTargets['minimal.clock']==='tablet'")
    p.locator('#q').click(button='right')
    expect(menu).to_be_hidden()
    p.locator('#engine').click(button='right')
    expect(p.locator('#quickEngines')).to_be_visible()
    p.click('#close')
    context('#go', 'search')
    choose('选择搜索引擎')
    expect(p.locator('#engineRow')).to_be_visible()
    p.keyboard.press('Escape')
    settings('#go', 'search', '搜索框设置')
    editor.locator('[name=searchHeight]').fill('54')
    p.click('#widgetApply')
    assert p.evaluate('state.minimal.searchHeight===54&&state.desktopStyle.searchHeight!==54')
    p.mouse.click(12, 75, button='right')
    expect(menu.locator('#settings')).to_be_visible()
    expect(actions).to_be_hidden()
    menu.locator('#settings').click()
    expect(p.locator('#widgetSource,#widgetTarget')).to_have_count(0)
    p.click('#studioClose')

    p.evaluate("""async()=>{
        await view(true,'tablet')
        Core.setEnabled(state,'music',true)
        draw()
        organize(true)
        for(const [type,mode] of [['calendar','week'],['brand','google'],['music']]){
            if(!state.placements.some(w=>w.type===type))Widgets.change(type,true,mode)
        }
        organize(false)
    }""")
    expect(p.locator('main .miniPlayer .bgm-pill')).to_be_visible()
    clock = row('clock')
    context('main .miniClock', 'clock')
    choose('显示秒数')
    assert row('clock')['seconds'] and not p.evaluate('state.seconds')
    context('main .miniClock', 'clock')
    choose('显示内容')
    choose('仅日期')
    expect(p.locator('main .miniClock time')).to_be_hidden()
    settings('main .miniClock', 'clock', '时钟设置')
    expect(editor.locator('[name=timeSize]')).to_be_hidden()
    editor.locator('[name=clockDisplay]').select_option('both')
    expect(editor.locator('[name=timeSize]')).to_be_visible()
    p.click('#widgetApply')
    expect(p.locator('main .miniClock time')).to_be_visible()
    assert row('clock')['uid'] == clock['uid']
    context('main .miniCalendar', 'calendar')
    choose('每周首日')
    choose('星期日')
    assert row('calendar')['sundayStart']
    context('main .miniCalendar', 'calendar')
    choose('切换为月历')
    assert row('calendar')['mode'] == 'month'
    settings('main .miniCalendar', 'calendar', '日历设置')
    expect(editor.locator('[name=mode]')).to_have_value('month')
    expect(editor.locator('[name=widgetTarget]')).to_have_count(0)
    p.click('#widgetCancel')
    context('main .miniPlayer', 'music')
    choose('紧凑显示')
    assert isinstance(row('music')['compact'], bool)
    settings('main .miniPlayer', 'music', '播放器设置')
    editor.locator('[name=compact]').select_option('1')
    p.click('#widgetApply')
    expect(p.locator('main .miniPlayer.bgm-compact')).to_be_visible()
    context('main .miniBrand', 'brand')
    choose('更换标志')
    actions.locator('[data-mark=baidu]').click()
    assert row('brand')['mode'] == 'baidu'
    context('main .miniBrand', 'brand')
    choose('点击切换到')
    choose('网页导航')
    assert row('brand')['widgetTargets'] == {'baidu': 'directory'}
    assert p.evaluate("state.widgetTargets") == {'minimal.clock': 'tablet'}
    settings('main .miniSearch #go', 'search', '搜索框设置')
    editor.locator('[name=searchHeight]').fill('48')
    p.click('#widgetApply')
    assert row('search')['searchHeight'] == 48
    context('main .miniCalendar', 'calendar')
    choose('从桌面移除')
    expect(p.locator('main .miniCalendar')).to_have_count(0)
    p.click('#msg button')
    assert row('calendar')['mode'] == 'month'
    p.evaluate('organize(true)')
    p.click('#phoneWidgets')
    p.locator('#widgetPicker [data-widget=search]').click(button='right')
    expect(editor.locator('[name=searchWidth]')).to_be_visible()
    p.keyboard.press('Escape')
    expect(p.locator('#widgetBrowse')).to_be_visible()
    p.click('#close')
    context('main .miniSearch', 'search')
    expect(actions.get_by_text('复制', exact=True)).to_be_visible()
    expect(actions.get_by_text('管理小组件', exact=True)).to_be_visible()
    expect(actions.get_by_text('选择搜索引擎', exact=True)).to_have_count(0)
    p.keyboard.press('Escape')
    p.click('#doneEditing')
    assert not errors, errors


def touch(browser, url):
    ctx = browser.new_context(offline=True, has_touch=True, is_mobile=True, reduced_motion='reduce',
                              viewport={'width': 390, 'height': 844})
    p, errors = open_page(ctx, url)
    p.evaluate("async()=>{await view(false);Widgets.change('brand',true,'baidu')}")
    rect = p.locator('#brand').bounding_box()
    cdp = ctx.new_cdp_session(p)
    cdp.send('Input.dispatchTouchEvent', dict(type='touchStart', touchPoints=[
        dict(x=rect['x']+rect['width']/2, y=rect['y']+rect['height']/2)]))
    p.wait_for_timeout(620)
    cdp.send('Input.dispatchTouchEvent', dict(type='touchEnd', touchPoints=[]))
    menu = p.locator('#deskMenu')
    expect(menu).to_have_attribute('data-widget-kind', 'brand')
    expect(menu).to_be_visible()
    assert p.evaluate("currentStyleId()==='minimal'")
    menu.get_by_text('标志设置', exact=True).tap()
    expect(p.locator('#widgetEditor [name=mode]')).to_have_value('baidu')
    p.locator('#widgetCancel').tap()
    # The two player instances must retain opposite styles on a narrow screen.
    p.evaluate("""async()=>{
        await view(true,'tablet')
        Core.setEnabled(state,'music',true)
        draw()
        organize(true)
        if(!state.placements.some(r=>r.type==='music'))DesktopWidgets.add({type:'music'})
        DesktopWidgets.add({type:'music',compact:true})
        organize(false)
    }""")
    players = p.locator('main .miniPlayer')
    expect(players).to_have_count(2)
    expect(players.first.locator('.bgm-pill')).to_be_visible()
    players.first.click(button='right')
    menu.get_by_text('播放器设置', exact=True).tap()
    p.locator('#widgetEditor [name=compact]').select_option('0')
    p.locator('#widgetApply').tap()
    expect(players.first.locator('.bgm-add')).to_be_visible()
    expect(players.last.locator('.bgm-add')).to_be_hidden()
    assert players.first.bounding_box()['width'] > players.last.bounding_box()['width']
    assert not errors, errors
    ctx.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge', 'chrome']:
            name, _, mode = target.partition(':')
            with isolated(pw, name, ROOT / 'dist') as (ctx, url):
                if mode != 'touch':
                    check(ctx, url)
                if mode != 'desktop' and name in ('edge', 'chrome'):
                    touch(ctx.browser, url)
            print(target, 'widget menus OK')
