"""Per-logo, per-placement desktop destinations on disposable, offline new tabs."""
import sys
from directory import ROOT, expect, open_page, sync_playwright
from integration import isolated


def check(ctx, url):
    p, errors = open_page(ctx, url)
    target = p.locator('#widgetEditor [name=widgetTarget]')
    logo = p.locator('#brand')
    menu = p.locator('#layoutActions')

    def on(layout):
        p.wait_for_function('id=>currentStyleId()===id', arg=layout)

    def settings():
        logo.click(button='right')
        menu.get_by_text('标志设置', exact=True).click()
        expect(target).to_be_visible()

    def save():
        p.click('#widgetApply')
        expect(p.locator('#widgetEditor')).to_be_hidden()

    def mark(name):
        p.evaluate("name=>Widgets.change('brand',true,name)", name)
        expect(logo).to_have_attribute('data-mark', name)

    def bind(widget, layout):
        p.locator('#widgetEditor [name=mode]').select_option(widget)
        target.select_option(layout)
        expect(target).to_have_value(layout)

    def reload():
        p.reload()
        expect(p.locator('body.painted')).to_be_attached()
        assert p.evaluate('ready')

    def edit(widget, label):
        widget.click(button='right')
        menu.get_by_text('点击切换到', exact=True).click()
        menu.get_by_text(label, exact=True).click()

    p.evaluate("""async()=>{
        await view(false)
        Core.setEnabled(state,'tiles',true)
        state.engine='bing'
        draw()
    }""")
    mark('google')
    settings()
    expect(p.locator('#widgetEditor [name=mode]')).to_have_value('google')
    expect(target).to_have_value('')
    expect(target.locator('[value="minimal"]')).to_have_count(0)
    bind('google', 'directory')
    bind('baidu', 'tablet')
    p.locator('#widgetEditor [name=mode]').select_option('google')
    expect(target).to_have_value('directory')
    save()
    edit(p.locator('#clock'), p.evaluate("Core.desktopFor('tiles').name"))
    # Start and desktop shortcuts remain independent of the logo.
    p.click('#tileStart')
    on('tiles')
    p.click('#tileStart')
    on('minimal')
    reload()
    expect(logo).to_have_attribute('title', '切换到网页导航')
    logo.click()
    on('directory')
    mark('google')
    logo.press('Space')
    on('minimal')
    mark('baidu')
    logo.press('Enter')
    on('tablet')
    p.click('#clock')
    on('minimal')
    p.click('#clock')
    on('tiles')
    p.click('#tileStart')
    on('minimal')
    assert p.evaluate('state.engine') == 'bing'
    # A disabled or uninstalled destination is never silently substituted.
    for change, label in [('setEnabled', '未启用'), ('setInstalled', '已移除')]:
        p.evaluate("op=>{Core[op](state,'full',false);draw()}", change)
        if change == 'setInstalled':
            expect(p.locator('body.painted:not(:has(#pages))')).to_be_attached()
            assert p.evaluate("ready && !feature('full')")
        else:
            reload()
        settings()
        expect(p.locator('#widgetEditor [name=mode]')).to_have_value('baidu')
        expect(target).to_have_value('tablet')
        assert target.locator('option:checked').evaluate('option=>option.disabled')
        expect(target.locator('option:checked')).to_contain_text(label)
        p.locator('#widgetEditor [name=mode]').select_option('google')
        expect(target.locator('[value="tablet"]')).to_have_count(0)
        p.click('#widgetCancel')
        logo.click()
        expect(p.locator('#msg')).to_contain_text(label)
        assert p.evaluate("currentStyleId()==='minimal'&&!enabled('full')")
    p.evaluate("()=>{Core.setInstalled(state,'full',true);Core.setEnabled(state,'full',true);draw()}")
    expect(p.locator('body.painted #pages')).to_be_attached()
    assert p.evaluate("ready && feature('full')")
    logo.click()
    on('tablet')
    # A second Google placement inherits its settings, then changes independently.
    p.evaluate("""()=>{
        organize(true)
        Widgets.change('brand',true,'google')
    }""")
    edit(logo, '网页导航')
    p.evaluate("DesktopWidgets.add(state.placements.find(r=>r.type==='brand'))")
    logos = p.locator('main .miniBrand[data-placement]')
    expect(logos).to_have_count(2)
    assert p.evaluate("state.placements.at(-1).widgetTargets.google") == 'directory'
    edit(logos.last, p.evaluate("Core.desktopFor('tiles').name"))
    p.click('#layoutUndo')
    assert p.evaluate("state.placements.at(-1).widgetTargets.google") == 'directory'
    p.click('#layoutRedo')
    assert p.evaluate("state.placements.at(-1).widgetTargets.google") == 'tiles'
    p.click('#doneEditing')
    reload()
    logos.last.press('Space')
    on('tiles')
    p.click('#tileStart')
    on('tablet')
    logos.first.click()
    on('directory')
    # Web navigation has its own slot. It must not edit either phone copy.
    edit(logo, '手机桌面')
    logo.click()
    on('tablet')
    logos.last.click(button='right')
    menu.get_by_text('标志设置', exact=True).click()
    expect(target).to_have_value('tiles')
    expect(target.locator('[value="tablet"]')).to_have_count(0)
    target.select_option('minimal')
    save()
    logos.last.click()
    on('minimal')
    mark('google')
    settings()
    expect(target).to_have_value('directory')
    bind('google', '-')
    save()
    reload()
    expect(logo).not_to_have_attribute('role', 'button')
    logo.evaluate('el=>el.click()')
    assert p.evaluate("currentStyleId()==='minimal'")
    edit(logo, '上次桌面')
    logo.click()
    on('tablet')
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        for name in sys.argv[1:] or ['edge', 'extension']:
            with isolated(pw, 'edge' if name == 'via' else name, ROOT / 'dist') as (ctx, url):
                check(ctx, (ROOT / 'dist/via/Tablay.html').as_uri() if name == 'via' else url)
            print(name, 'widget desktop targets OK')
