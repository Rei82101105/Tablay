# Return-key choices are independent from OmniSearch and desktop navigation.
import sys
from playwright.sync_api import expect, sync_playwright
from integration import ROOT, isolated, plugin_list, toggle, leave_studio


def check(p, url, target):
    errors = []
    p.on('pageerror', lambda error: errors.append(str(error)))
    p.set_default_timeout(5000)
    p.goto(url)
    p.click('#clock')
    expect(p.locator('#pages .launch').first).to_be_visible()
    def positions():
        return p.locator('.sheet:first-child .launch').evaluate_all(
            'tiles=>tiles.map(t=>{const r=t.getBoundingClientRect();return [r.x,r.y]})')
    before = positions()
    plugin_list(p)
    toggle(p, 'omni', True)
    leave_studio(p)
    p.fill('#q','天文台')
    row = p.locator('#engineRow')
    p.click('#engine')
    assert positions() == before
    assert abs(row.bounding_box()['width']-p.locator('form').first.bounding_box()['width'])<1
    row.locator('[data-engine=bing]').hover()
    p.mouse.wheel(0,120)
    expect(row.locator('.preview')).to_have_count(0)
    assert row.evaluate('el=>el.scrollWidth===el.clientWidth && el.scrollLeft===0')
    assert row.locator('button').evaluate_all("""items=>items.every(b=>
        b.lastElementChild.getBoundingClientRect().top>b.firstElementChild.getBoundingClientRect().bottom)""")
    viewport=p.viewport_size
    p.set_viewport_size({'width':340,'height':740})
    row.hover()
    p.mouse.wheel(0,65)
    p.wait_for_function("document.querySelector('#engineRow').scrollLeft>0")
    expect(row.locator('.preview')).to_have_count(0)
    assert p.evaluate("state.engine==='browser' && document.querySelector('#q').value==='天文台'")
    p.mouse.wheel(0,900)
    p.wait_for_function("()=>{const r=document.querySelector('#engineRow');return r.scrollLeft+r.clientWidth>=r.scrollWidth-1}")
    p.mouse.wheel(0,-900)
    p.wait_for_function("document.querySelector('#engineRow').scrollLeft===0")
    p.set_viewport_size(viewport)
    expect(row.locator('[aria-pressed=true]')).to_have_attribute('data-engine', 'browser')
    expect(p.locator('#pager .current')).to_have_attribute('aria-label', '第 1 屏，主屏')
    p.keyboard.press('Escape')
    assert p.evaluate('state.engine') == 'browser'
    p.click('#cornerSettings')
    p.click('#studioNav [data-section=search]')
    def click(label):
        p.locator('#engineSettings').get_by_role('button',name=label,exact=True).click()
    click('管理备选引擎')
    click('添加引擎')
    fields=p.locator('.engineEditor input')
    fields.first.fill('自建搜索')
    fields.last.fill('javascript:alert("%s")')
    click('保存')
    expect(p.locator('.engineEditor [role=alert]')).to_be_visible()
    # Switching sections and refusing to close must preserve errors as well as values.
    p.click('#studioNav [data-section=plugins]')
    p.once('dialog', lambda d: d.dismiss())
    p.click('#studioClose')
    expect(p.locator('#studio')).to_be_visible()
    p.click('#studioNav [data-section=search]')
    expect(fields.first).to_have_value('自建搜索')
    expect(fields.last).to_have_value('javascript:alert("%s")')
    expect(p.locator('.engineEditor [role=alert]')).to_contain_text('%s')
    fields.last.fill('https://example.org/test?q=%s')
    click('保存')
    assert p.evaluate('state.engineOptions.length') == 7
    click('添加引擎')
    fields.first.fill('取消这条')
    click('取消')
    assert p.evaluate('state.engineOptions.length') == 7
    click('编辑自建搜索')
    fields.first.fill('天文检索')
    p.click('#studioNav [data-section=home]')
    p.click('#studioNav [data-section=search]')
    expect(fields.first).to_have_value('天文检索')
    click('保存')
    click('上移天文检索')
    click('从 OmniSearch 导入')
    p.fill('[aria-label=查找备选引擎]', 'DuckDuckGo')
    p.locator('.optionsImport label').filter(has_text='DuckDuckGo').first.locator('input').check()
    click('添加备选')
    click('管理备选引擎完成')
    assert p.evaluate('state.engine') == 'browser'
    toggle_page=p.locator('.engineList button')
    expect(toggle_page).to_have_count(8)
    choices=toggle_page.evaluate_all('items=>items.map(i=>i.dataset.id)')
    plugin_list(p)
    toggle(p,'omni',False)
    leave_studio(p)
    p.reload()
    p.click('#engine')
    assert row.locator('button').evaluate_all('items=>items.map(i=>i.dataset.engine)') == choices
    row.get_by_role('button',name='DuckDuckGo').click()
    p.reload()
    expect(p.locator('#q')).to_have_attribute('placeholder','DuckDuckGo')
    p.fill('#q','论文')
    expect(p.locator('#suggest .result').first).to_be_visible()
    p.click('#engine')
    row.get_by_role('button',name='天文检索').click()
    assert p.evaluate("Core.query(Engines.find(state.engine).url,'A & B')") == 'https://example.org/test?q=A%20%26%20B'
    p.click('#cornerSettings')
    p.click('#studioNav [data-section=search]')
    click('管理备选引擎')
    click('移除天文检索')
    click('确认移除')
    assert p.evaluate('state.engine') == 'browser'
    click('添加引擎')
    p.keyboard.press('Escape')
    expect(p.locator('#studio')).to_be_hidden()
    p.click('#cornerSettings')
    p.click('#studioNav [data-section=search]')
    click('管理备选引擎')
    click('添加引擎')
    fields.first.fill('舍弃草稿')
    p.once('dialog', lambda d: d.accept())
    p.keyboard.press('Escape')
    expect(p.locator('#studio')).to_be_hidden()
    p.click('#cornerSettings')
    p.click('#studioNav [data-section=search]')
    expect(fields).to_have_count(0)
    assert not errors,errors
    print(target,'engine selection, wheel scrolling, import, editing, persistence and layout OK')


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','chrome','firefox','extension']:
            with isolated(pw,target,ROOT / 'dist') as (ctx,url):
                check(ctx.pages[0] if ctx.pages else ctx.new_page(),url,target)
