"""Search tabs, keyboard and privacy checks in temporary offline profiles."""
import sys
from playwright.sync_api import expect, sync_playwright
from integration import ROOT, isolated, plugin_list, toggle, leave_studio


def check(p, url, target):
    errors = []
    p.on('pageerror', lambda error: errors.append(str(error)))
    p.set_default_timeout(4500)
    p.goto(url)
    panel = p.locator('#suggest')
    q = p.locator('#q')
    active = panel.locator('.tab[aria-pressed=true]')
    q.focus()
    if target == 'firefox':
        q.evaluate("""q => {
            q.dispatchEvent(new CompositionEvent('compositionstart'))
            q.value='mingtian'
            q.dispatchEvent(new InputEvent('input',{isComposing:true}))
        }""")
        expect(panel).to_be_hidden()
        q.evaluate("""q => {
            q.value='明天'
            q.dispatchEvent(new InputEvent('input',{isComposing:true}))
            q.dispatchEvent(new CompositionEvent('compositionend',{data:q.value}))
        }""")
    else:
        cdp = p.context.new_cdp_session(p)
        cdp.send('Input.imeSetComposition', dict(text='mingtian', selectionStart=8, selectionEnd=8))
        expect(panel).to_be_hidden()
        cdp.send('Input.insertText', dict(text='明天'))
        cdp.detach()
    expect(panel.locator('.result').first).to_contain_text('明天')
    expect(q).to_be_focused()
    q.fill('ff')
    row = p.locator('#engineRow')
    p.click('#engine')
    expect(row).to_be_visible()
    expect(panel).to_be_hidden()
    expect(p.locator('dialog[open]')).to_have_count(0)
    expect(row.locator('button')).to_have_count(6)
    assert row.bounding_box()['y'] > p.locator('form').bounding_box()['y']
    row.locator('[data-engine=bing]').click()
    expect(q).to_be_focused()
    expect(q).to_have_value('ff')
    expect(row).to_be_hidden()
    expect(panel).to_be_hidden()
    p.reload()
    p.locator('#engine').press('ArrowDown')
    expect(row.locator('[data-engine=bing]')).to_be_focused()
    p.keyboard.press('ArrowLeft')
    expect(row.locator('[data-engine=google]')).to_be_focused()
    p.keyboard.press('Escape')
    expect(row).to_be_hidden()
    p.click('#engine')
    row.locator('[data-engine=browser]').click()
    q.fill('ff')
    expect(panel.locator('.tab')).to_have_count(1)
    expect(panel.locator('.result').first).to_have_text('FFmpeg')
    assert panel.bounding_box()['height'] == 372
    panel.locator('.complete').first.click()
    expect(q).to_have_value('FFmpeg')
    p.evaluate('() => { window.submissions=[]; Platform.search=text=>window.submissions.push(text) }')
    panel.locator('.result').first.click()
    assert p.evaluate('window.submissions') == ['FFmpeg 官方文档']
    expect(panel).to_be_hidden()

    plugin_list(p)
    toggle(p, 'omni', True)
    p.click('#studioNav [data-section=search]')
    expect(p.locator('#omniSidebar,#suggestTabs,[name=desktopSearch]')).to_have_count(0)
    p.evaluate("settings('omni','preferences')")
    if target == 'extension':
        expect(p.locator('#omniSidebar')).to_be_enabled()
        expect(p.locator('#omniSidebar')).not_to_be_checked()
    p.click('[aria-label=上移搜索组]')
    p.click('[aria-label=上移搜索组]')
    p.click('[aria-label=显示常用引擎]')
    p.click('#studioNav [data-section=search]')
    p.select_option('#suggestRows', '8')
    leave_studio(p)
    p.reload()
    q.fill('论文')
    expect(active).to_have_text('搜索组')
    expect(panel.locator('.tab')).to_have_text(['搜索组', '搜索联想'])
    expect(panel.locator('.groupHit').first).to_be_visible()
    assert panel.bounding_box()['height'] == 464
    # A mislabeled SVG used to fail decoding only on extension origins.
    q.fill('c语言')
    github = panel.locator('.groupHit[title*="GitHub"] i img:first-child')
    expect(github).to_have_count(2)
    github.evaluate_all("nodes => Promise.all(nodes.map(img => img.decode()))")
    assert github.evaluate_all("nodes => nodes.every(img=>img.naturalWidth>0 && img.src===builtin.github.icon)")
    panel.locator('[data-tab=words]').click()
    q.fill('城市热岛')
    expect(active).to_have_text('搜索联想')
    expect(panel.locator('.groupHit')).to_have_count(0)
    panel.locator('[data-tab=groups]').click()
    q.focus()
    q.evaluate("""q => {
        q.dispatchEvent(new CompositionEvent('compositionstart'))
        q.value+='效应'
        q.dispatchEvent(new CompositionEvent('compositionend'))
    }""")
    expect(active).to_have_text('搜索组')
    panel.locator('.panelSettings').click()
    expect(p.locator('#suggestTabs')).to_be_visible()
    p.click('[aria-label=显示搜索联想]')
    p.click('[aria-label=显示搜索组]')
    leave_studio(p)
    q.fill('FFmpeg')
    expect(panel).to_be_hidden()
    assert p.evaluate('state.engine') == 'browser'

    # Hiding all OmniSearch tabs must not disable standalone suggestions.
    plugin_list(p)
    toggle(p, 'omni', False)
    leave_studio(p)
    p.reload()
    q.fill('搜索联想')
    expect(active).to_have_text('搜索联想')
    panel.locator('.panelSettings').click()
    p.uncheck('[data-toggle=basicSuggestions]')
    leave_studio(p)
    q.fill('关闭联想')
    expect(panel).to_be_hidden()
    plugin_list(p)
    p.click('#studioNav [data-section=search]')
    p.check('[data-toggle=basicSuggestions]')
    plugin_list(p)
    toggle(p, 'omni', True)
    leave_studio(p)
    q.fill('保持隐藏')
    expect(panel).to_be_hidden()

    # Only simulate permission grants and network responses. Never send typed queries.
    p.evaluate("""() => {
        Platform.extension=true
        window.origins=[]
        window.queries=[]
        Platform.api={permissions:{
            request: async ({origins})=>{window.origins.push(...origins);return true},
            contains: async ()=>true
        }}
        window.fetch=async url=>{
            window.queries.push(url)
            return {ok:true,json: async ()=>['example',['example online']]}
        }
    }""")
    plugin_list(p)
    p.evaluate("settings('omni','preferences')")
    p.click('[aria-label=显示搜索组]')
    p.click('[aria-label=显示搜索联想]')
    p.click('#studioNav [data-section=search]')
    p.select_option('#suggestSource', 'bing')
    p.select_option('#suggestRows', '4')
    leave_studio(p)
    assert p.evaluate('window.origins') == ['https://api.bing.com/*']
    q.fill('example')
    expect(active).to_have_text('搜索组')
    p.wait_for_timeout(320)
    assert not p.evaluate('window.queries')
    panel.locator('[data-tab=words]').click()
    expect(panel.locator('.result').first).to_have_text('example online')
    q.fill('https://example.org/')
    p.wait_for_timeout(320)
    assert len(p.evaluate('window.queries')) == 1
    assert panel.bounding_box()['height'] == 280
    panel.locator('.panelSettings').click()
    tabs = p.locator('#suggestTabs > div')
    tabs.nth(1).drag_to(tabs.first)
    expect(tabs.first).to_contain_text('搜索联想')
    leave_studio(p)
    p.reload()
    p.set_viewport_size({'width': 390, 'height': 650})
    q.fill('中文')
    expect(active).to_have_text('搜索联想')
    rect = panel.bounding_box()
    assert 0 <= rect['y'] <= 650 - rect['height']
    assert panel.evaluate('n=>n.scrollWidth<=n.clientWidth')
    p.click('#engine')
    expect(row).to_be_visible()
    assert row.evaluate('n=>n.scrollWidth<=n.clientWidth')
    p.mouse.click(5, 5)
    expect(row).to_be_hidden()
    assert not errors, errors
    print(target, 'tabs, settings, height, IME, online permission and persistence OK')


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge', 'chrome', 'firefox', 'extension']:
            with isolated(pw, target, ROOT / 'dist') as (ctx, url):
                check(ctx.pages[0] if ctx.pages else ctx.new_page(), url, target)
