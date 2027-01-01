"""Settings search must reach actual controls and never activate the page behind it."""
import sys
from directory import ROOT, expect, isolated, open_page, sync_playwright


def check_sidebar(p):
    # Navigation stays in its grid column, including on hover and keyboard
    # focus. Only a compact search with results opens a separate drawer.
    theme = p.locator('select[name=windowsSettings]')
    side = p.locator('#studio .studioSide')
    search = side.locator('[data-section=search]')
    field = p.locator('#findSetting')
    p.mouse.move(0, 0)
    theme.select_option('1')
    for width in (2002, 1080, 741, 740, 390):
        p.set_viewport_size(dict(width=width, height=1000))
        p.mouse.move(0, 0)
        rect = side.bounding_box()
        assert abs(rect['x'] + rect['width'] - p.locator('.studioBody').bounding_box()['x']) < 1

        def fixed():
            style = side.evaluate("""el=>{
                const s=getComputedStyle(el)
                return [s.backgroundColor,s.borderRadius,s.boxShadow,el.getBoundingClientRect().width]
            }""")
            assert style[:3] == ['rgba(0, 0, 0, 0)', '0px', 'none'], (width, style)
            assert abs(style[3]-rect['width']) < .01, (width, style, rect)

        fixed()
        expect(search.locator('span')).to_be_visible()
        expect(search.locator('span')).to_have_css('opacity','1')
        side.hover(position=dict(x=24, y=rect['height']-32))
        assert side.evaluate("el=>el.matches(':hover') && !el.querySelector('button:hover')")
        fixed()
        search.hover()
        fixed()
        expect(search.locator('span')).to_have_css('opacity','1')
        expect(search).not_to_have_css('background-color','rgba(0, 0, 0, 0)')
        expect(side.locator('[data-section=home]')).to_have_attribute('aria-current','page')
        p.mouse.move(0, 0)
        side.locator('[data-section=home]').press('Tab')
        expect(search).to_be_focused()
        assert search.evaluate("b=>b.matches(':focus-visible') && getComputedStyle(b).outlineStyle!=='none'")
        fixed()
        field.fill('引擎')
        p.get_by_role('listbox',name='匹配的设置').get_by_role('option').first.hover()
        if width > 740:
            fixed()
        else:
            # The narrow search drawer needs an opaque surface over the page.
            expect(p.locator('.dismissFinder')).to_be_visible()
            expect(side).not_to_have_css('background-color','rgba(0, 0, 0, 0)')
        field.fill('')
        fixed()
    p.mouse.move(0, 0)
    p.set_viewport_size(dict(width=1440, height=900))
    width = side.bounding_box()['width']
    theme.select_option('0')
    assert side.bounding_box()['width'] == width
    expect(search.locator('span')).to_have_css('opacity','1')
    search.hover(position=dict(x=16, y=18))
    assert side.bounding_box()['width'] == width
    p.mouse.move(0, 0)
    assert side.bounding_box()['width'] == width


def check(ctx, url, lite):
    p, errors = open_page(ctx, url)
    p.evaluate("settings('home')")
    check_sidebar(p)
    field = p.locator('#findSetting')
    results = p.locator('#settingResults.results')
    panel = p.locator('#studioContent')
    switch = panel.locator('[data-toggle=basicSuggestions]')

    def go(query, selector):
        field.fill(query)
        expect(field).to_have_attribute('aria-expanded', 'true')
        field.press('Enter')
        expect(results).to_have_count(0)
        expect(field).to_have_attribute('aria-expanded', 'false')
        control = panel.locator(selector)
        expect(control).to_be_focused()
        expect(control).to_be_in_viewport()

    go('搜索联想', '[data-toggle=basicSuggestions]')
    go('搜索框', '#editSearch')
    go('默认搜索引擎', '#engineSettings .engineList [aria-pressed=true]')
    if not lite:
        go('桌面模式', '#layoutStyles [aria-pressed=true]')
        if p.evaluate("enabled('full')"):
            go('桌面风格', '[name=snapGrid]')
        if not p.evaluate("enabled('tiles')"):
            # Via starts with this desktop disabled. Let the user enable it first.
            go('仅作为开始菜单', '[data-module=tiles] input')
            panel.locator('[data-module=tiles] input').click()
        go('仅作为开始菜单', '[aria-label="仅作为开始菜单"]')

    # Virtual focus with arrows and physical focus with Tab must agree.
    for key in ('ArrowDown', 'Tab'):
        field.fill('引擎')
        options = results.get_by_role('option')
        expect(options.nth(1)).to_be_visible()
        field.press(key)
        p.keyboard.press(key)
        expect(options.nth(1)).to_have_attribute('aria-selected', 'true')
        assert field.get_attribute('aria-activedescendant') == options.nth(1).get_attribute('id')
        assert '管理备选引擎' in options.nth(1).inner_text()
        p.keyboard.press('Enter')
        expect(panel.locator('#engineSettings [aria-label^="管理备选引擎"]')).to_be_focused()
    field.fill('不存在这条设置')
    expect(p.locator('#noSetting')).to_be_visible()
    field.press('Escape')
    expect(field).to_have_value('')
    expect(p.locator('#studio')).to_be_visible()

    for width in (683, 390):
        p.set_viewport_size({'width': width, 'height': 844})
        p.evaluate("settings('search')")
        switch.scroll_into_view_if_needed()
        checked = switch.is_checked()
        # The compact results cover the content. Tab in either direction
        # must stay in the finder, even if there is nothing to select.
        field.fill('不存在这条设置')
        for key in ('Tab', 'Shift+Tab'):
            field.press(key)
            expect(field).to_be_focused()
        field.fill('搜索联想')
        option = results.get_by_role('option')
        expect(option).to_have_count(1)
        for key in ('Tab', 'Shift+Tab'):
            field.press(key)
            expect(option).to_be_focused()
            p.keyboard.press(key)
            expect(field).to_be_focused()
        switch.evaluate('el=>el.focus()')
        expect(field).to_be_focused()
        field.press('Escape')
        switch.focus()
        expect(switch).to_be_focused()
        field.fill('备份')
        expect(results).to_be_visible()
        expect(p.locator('.dismissFinder')).to_be_visible()
        box = switch.bounding_box()
        x = box['x'] + box['width']/2
        y = box['y'] + box['height']/2
        assert p.evaluate('([x,y])=>document.elementFromPoint(x,y).matches(".dismissFinder")', [x,y])
        p.mouse.click(x, y)
        expect(results).to_have_count(0)
        assert switch.is_checked() == checked
        switch.click()
        assert switch.is_checked() != checked
        switch.click()
        field.fill('')
        field.press('Enter')
        expect(p.locator('#studioTitle')).to_have_text('基础搜索')
        go('搜索联想', '[data-toggle=basicSuggestions]')
    # The field changes parents at this breakpoint. Focus protection must
    # track the actual overlay, including when a query survives resizing.
    field.fill('备份')
    p.set_viewport_size({'width': 1000, 'height': 750})
    expect(p.locator('.dismissFinder')).to_be_hidden()
    switch.focus()
    expect(switch).to_be_focused()
    # Moving focus outside must not leave a floating panel over the switch.
    expect(results).to_have_count(0)
    expect(field).to_have_value('备份')
    field.focus()
    expect(results.first).to_be_visible()
    p.set_viewport_size({'width': 390, 'height': 844})
    expect(p.locator('.dismissFinder')).to_be_visible()
    expect(field).to_be_focused()
    field.press('Escape')
    expect(results).to_have_count(0)
    # Holding Enter to locate an action must not activate the button that
    # receives focus. A fresh Enter should still perform that action.
    field.fill('搜索框')
    p.keyboard.down('Enter')
    try:
        expect(panel.locator('#editSearch')).to_be_focused()
        p.keyboard.down('Enter')
    finally:
        p.keyboard.up('Enter')
    expect(p.locator('#studio')).to_be_visible()
    expect(panel.locator('#editSearch')).to_be_focused()
    p.keyboard.press('Enter')
    expect(p.locator('#studio')).to_be_hidden()
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','lite-edge','via']:
            lite = target.startswith('lite-')
            root = ROOT / 'dist'
            with isolated(pw,target.removeprefix('lite-'),root/'lite' if lite else root) as (ctx,url):
                check(ctx,url,lite)
                print(target,'settings finder OK')
