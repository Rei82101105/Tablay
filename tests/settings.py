"""Offline checks for settings navigation, local actions and sparse grid recovery."""
import sys
import re
from playwright.sync_api import expect, sync_playwright
from integration import ROOT, isolated


def check(p, url, target):
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.set_default_timeout(5000)
    p.set_viewport_size(dict(width=1366, height=570))
    p.goto(url)
    p.wait_for_function('ready')
    p.click('#cornerSettings')
    # A roomy window fits the default engines on a single line. On a narrow
    # phone they wrap, still with large touch targets and no sideways scroll.
    p.click('#studioNav [data-section=search]')
    for width,height in [(1366,768),(320,568)]:
        p.set_viewport_size(dict(width=width,height=height))
        choices=p.locator('#engineSettings .engineList button')
        positions=choices.evaluate_all("items=>items.map(b=>[b.offsetTop,b.offsetWidth,b.offsetHeight])")
        assert len(positions)==6
        assert p.eval_on_selector('#studioContent','el=>el.scrollWidth<=el.clientWidth')
        rows=len({item[0] for item in positions})
        if width>1000:
            assert rows==1 and all(w<190 for y,w,h in positions)
            assert p.eval_on_selector('#studioContent','el=>el.scrollHeight<=el.clientHeight')
        else:
            assert rows>1 and all(h>=40 for y,w,h in positions)
    p.set_viewport_size(dict(width=1366,height=570))
    p.click('#studioNav [data-section=home]')
    find = p.locator('#findSetting')
    content = p.locator('#studioContent')
    expect(content.locator('#gridControls')).to_have_count(0)
    expect(content.locator('#style,#gridLink')).to_have_count(0)
    expect(content.locator('#layoutStyles [data-style]')).to_have_text(['极简模式', '桌面', '网页导航', '磁贴桌面'])
    expect(p.locator('#studioNav [data-section=full],#studioNav [data-section=directory]')).to_have_count(2)
    expect(p.locator('#pluginNav')).to_be_visible()
    find.fill('12小时制')
    find.press('Enter')
    period = p.get_by_role('combobox', name='时间制式')
    expect(period).to_be_focused()
    expect(period.locator('option:checked')).to_have_text('24 小时制')
    for key, mode, count in [('ArrowUp', '12 小时制', 1),('ArrowDown', '24 小时制', 0)]:
        p.keyboard.press(key)
        # Customizable selects open the picker first. Native Firefox commits immediately.
        if period.evaluate("s=>CSS.supports('appearance','base-select') && s.matches(':open')"):
            p.keyboard.press(key)
            p.keyboard.press('Enter')
        expect(period.locator('option:checked')).to_have_text(mode)
        expect(p.locator('time sup')).to_have_count(count)
        expect(period).to_be_focused()
    find.fill('')
    p.click('#studioNav [data-section=plugins]')
    expect(p.locator('#pluginNav [data-section=full]')).to_have_text('桌面')
    p.click('#pluginNav [data-section=directory]')
    expect(content.locator('#navWidth')).to_be_visible()
    expect(content.locator('#gridControls,[data-style]')).to_have_count(0)
    p.click('#pluginNav [data-section=full]')
    expect(content.locator('#navWidth,[data-style]')).to_have_count(0)
    choice=content.locator('select[name=snapGrid]')
    expect(choice.locator('option:checked')).to_have_text('Windows 桌面')
    hint=content.locator('.prefRow:has(select[name=snapGrid]) p')
    expect(hint).to_contain_text(re.compile('Windows 桌面.*交换位置.*手机桌面.*合并为文件夹'))
    choice.select_option(label='手机桌面')
    expect(hint).to_contain_text(re.compile('Windows 桌面.*交换位置.*手机桌面.*合并为文件夹'))
    expect(content.locator('#iconSpacing')).to_be_hidden()
    expect(content.locator('#iconSpacing')).to_have_value('balanced')
    expect(content.locator('#gridSummary')).to_have_text(re.compile(r'^\d+ × \d+$'))
    assert content.locator('#gridSummary').get_attribute('title') is None
    p.click('#studioNav [data-section=plugins]')
    expect(content.locator('.pluginGrid :is([data-plugin],.missingPlugin) small:not(.dependency),.pluginNote')).to_have_count(0)
    content.locator('[data-toggle=full]').uncheck()
    p.click('#studioNav [data-section=home]')
    find.fill('间距')
    expect(p.get_by_role('option').filter(visible=True).first).to_contain_text('插件管理')
    find.press('Enter')
    expect(content.locator('[data-toggle=full]')).to_be_focused()
    expect(p.locator('#pluginNav [data-section=full]')).to_have_count(0)
    content.locator('[data-toggle=full]').check()
    find.fill('')
    expect(p.locator('#pluginNav [data-section=full]')).to_be_visible()
    p.click('#studioNav [data-section=home]')
    p.click('[data-style=tablet]')
    expect(p.locator('#pages .launch').first).to_be_visible()
    p.click('#studioNav [data-section=home]')
    y = content.evaluate('el=>{el.scrollTop=100;return el.scrollTop}')
    assert y > 0
    find.fill('间距')
    expect(p.get_by_role('option').filter(visible=True).first).to_contain_text('桌面')
    find.press('Enter')
    expect(p.locator('#iconSpacing')).to_be_focused()
    p.select_option('#iconSpacing', 'wide')
    find.fill('')
    assert p.evaluate("state.iconSpacing==='wide'")
    assert abs(content.evaluate('el=>el.scrollTop') - y) <= 1

    p.set_viewport_size(dict(width=385, height=640))
    # The label and icon stay put on hover, selection and keyboard focus.
    nav_search = p.locator('#studioNav [data-section=search]')
    expect(nav_search).to_have_attribute('aria-label', '基础搜索')
    p.set_viewport_size(dict(width=1440,height=700))
    rail=p.locator('.studioSide')
    p.mouse.move(0,0)
    width=rail.bounding_box()['width']
    assert width >= 184
    expect(nav_search.locator('span')).to_have_css('opacity','1')
    body=p.locator('.studioBody').bounding_box()
    icon_x=nav_search.locator('svg').bounding_box()['x']
    nav_search.hover(position=dict(x=20,y=20))
    assert rail.bounding_box()['width']==width
    expect(nav_search.locator('span')).to_have_css('opacity','1')
    nav_search.click()
    assert rail.bounding_box()['width']==width
    p.click('#pluginNav [data-section=full]')
    assert rail.bounding_box()['width']==width
    assert p.locator('.studioBody').bounding_box()==body
    assert nav_search.locator('svg').bounding_box()['x']==icon_x
    p.mouse.move(0,0)
    assert rail.bounding_box()['width']==width
    p.set_viewport_size(dict(width=385,height=640))
    expect(nav_search.locator('span')).to_be_visible()
    assert nav_search.locator('span').evaluate("el=>parseFloat(getComputedStyle(el).fontSize)>=11")
    assert nav_search.evaluate("b=>b.offsetHeight>=44&&getComputedStyle(b,'::after').content==='none'")
    find.focus()
    nav_search.click()
    expect(content).to_have_class('view-search')
    switch = content.locator('[data-toggle=basicSuggestions]')
    before = switch.is_checked()
    original = switch.element_handle()
    content.locator('label.prefRow b').filter(has_text='搜索联想').click()
    assert switch.is_checked() != before and original.evaluate('el => el.isConnected')
    switch.click()
    find.focus()
    find.fill('间距')
    assert content.bounding_box()['width'] > 250
    p.locator('#settingResults.results button').first.click()
    expect(p.locator('#iconSpacing')).to_be_focused()
    # Picking a result folds the compact list. Refocus resumes the search
    # at the same setting, while an explicit dismissal clears the query.
    expect(find).to_have_value('间距')
    expect(p.locator('#settingResults')).to_be_hidden()
    find.focus()
    expect(p.locator('#settingResults [aria-selected=true]')).to_contain_text('图标间距')
    find.press('Escape')
    expect(find).to_have_value('')
    p.click('#studioNav [data-section=plugins]')
    # CSS viewport equivalents of browser zoom. Exercise short scrollable containers.
    for width in [385, 1366, 2560]:
        for scale in [1, 1.25, 1.5]:
            w, h = round(width/scale), round(600/scale)
            p.set_viewport_size(dict(width=w, height=h))
            assert content.evaluate('el=>el.scrollWidth<=el.clientWidth'), (w,h)
            for key in ('omni', 'clock'):
                trigger = p.locator(f'[data-uninstall={key}]')
                trigger.scroll_into_view_if_needed()
                card = content.locator(f'[data-module={key}]')
                before = card.bounding_box()
                trigger.click()
                action = card.locator('.localAction')
                expect(action).to_be_visible()
                expect(action).to_be_focused()
                expect(action).to_be_in_viewport(ratio=.99)
                expect(action.locator('small')).to_be_visible()
                assert card.bounding_box()['height'] == before['height']
                p.keyboard.press('Escape')
                expect(action).to_be_hidden()
                expect(trigger).to_be_focused()
                trigger.click()
                expect(action).to_be_visible()
                p.click('#studioTitle')
                expect(action).to_be_hidden()

    p.set_viewport_size(dict(width=1366, height=900))
    p.click('#studioClose')
    # Occupy the original cell of a hidden tile, and leave a deliberate gap elsewhere.
    p.evaluate("""() => {
        const m=desktopGrid(), ns=m.available
        const item=(name,n,hidden=false)=>{
          const x=site(name,'https://example.org/'+name)
          pinToCell(x,m,ns[n])
          if(hidden)x.hidden='tablet'
          return x
        }
        const folder={name:'测试文件夹',uid:Core.uid(),items:[{...site('nested','https://example.org'),slot:0,hidden:'tablet'}]}
        pinToCell(folder,m,ns[7])
        current().items=[item('first',0,true),item('second',2,true),item('occupant',2),item('other',5),folder]
        draw()
    }""")
    p.click('#cornerSettings')
    if not p.locator('#pluginNav').is_visible():
        p.click('#studioNav [data-section=plugins]')
    p.click('#pluginNav [data-section=full]')
    expect(p.locator('#unhide')).to_contain_text('3')
    p.click('#unhide')
    p.fill('#hiddenFilter','测试文件夹')
    expect(p.locator('#hiddenItems button')).to_have_count(1)
    p.fill('#hiddenFilter','second')
    p.click('#hiddenItems button')
    expect(p.locator('#unhide')).to_contain_text('2')
    assert p.evaluate("""() => {
        const m=desktopGrid(),[a,b,c,d,f]=current().items
        const cells=DeskGrid.partition(m,current().items.filter(x=>!x.hidden))[0].cells
        return a.hidden==='tablet' && f.items[0].hidden==='tablet' && !b.hidden &&
         cells.get(c)===m.available[2] && cells.get(d)===m.available[5] &&
         [m.available[1],m.available[3],m.available[2]+m.cols].includes(cells.get(b))
    }""")
    p.click('#undoRestore')
    expect(p.locator('#unhide')).to_contain_text('3')
    p.click('#hiddenItems button')
    p.reload()
    p.wait_for_function('ready')
    assert p.evaluate('current().items.filter(item=>item.hidden).length') == 1

    # A full first sheet must not lose an existing cell or change the home page.
    p.evaluate("""() => {
        const m=desktopGrid()
        current().items=m.available.map((n,i)=>{
            const item=site('tile'+i,'https://example.org/'+i)
            pinToCell(item,m,n)
            return item
        })
        const first=current().items[0]
        const next=site('next','https://example.org/next')
        pinToCell(next,m,m.size+m.available[0])
        current().items.push(next)
        current().items.unshift({...first,uid:Core.uid(),name:'overflow',hidden:'tablet'})
        state.home={uid:current().uid,part:0}
        draw()
    }""")
    p.click('#cornerSettings')
    if not p.locator('#pluginNav').is_visible():
        p.click('#studioNav [data-section=plugins]')
    p.click('#pluginNav [data-section=full]')
    p.click('#unhide')
    p.click('#hiddenItems button')
    assert p.evaluate("""() => {
        const m=desktopGrid(),sheets=DeskGrid.partition(m,current().items)
        const occupied=sheets[0].cells.get(current().items.at(-1))
        return sheets.length===2 && sheets[1].items.length===2 && occupied===m.size+m.available[0] &&
         sheets[1].items.some(x=>x.name==='overflow') &&
         sheets[0].items.every((item,i)=>item.name==='tile'+i) && state.home.part===0
    }""")

    p.click('#studioNav [data-section=plugins]')
    p.locator('[data-toggle=omni]').check()
    p.click('#pluginNav [data-section=omni]')
    manager=p.locator('#studio #tablay-omnisearch #workspace[open]')
    manager.locator('nav [data-page=presets]').click()
    shopping=manager.locator('[data-preset=shopping]')
    shopping.get_by_role('button', name='添加', exact=True).click()
    expect(shopping).to_contain_text('已添加')
    manager.locator('nav [data-page=groups]').click()
    group=manager.locator('.g-row').first
    trigger=group.locator('.g-tools .tool')
    before=group.bounding_box()
    trigger.click()
    group.get_by_role('button',name='删除',exact=True).click()
    confirm=manager.locator('.confirm')
    expect(confirm).to_be_visible()
    expect(confirm).to_contain_text(group.locator('strong').first.inner_text())
    assert group.bounding_box()==before
    p.keyboard.press('Escape')
    expect(confirm).to_be_hidden()
    expect(trigger).to_be_focused()
    trigger.click()
    group.get_by_role('button',name='删除',exact=True).click()
    confirm.get_by_role('button',name='确认删除',exact=True).click()
    expect(group).to_have_count(0)
    assert not errors, errors
    print(target, 'settings search, local actions and single-item recovery OK')


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome','firefox','extension']:
            with isolated(pw,target,ROOT / 'dist') as (ctx,url):
                check(ctx.pages[0] if ctx.pages else ctx.new_page(),url,target)
