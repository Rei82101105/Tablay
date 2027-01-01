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
    expect(p.locator('body.painted')).to_be_attached()
    check_default_words(p, panel, q, target)
    active = panel.locator('.tab[aria-pressed=true]')
    # Start with standalone completion even in a fresh Full install.
    if p.evaluate("state.omni"):
        plugin_list(p)
        toggle(p, 'omni', False)
        leave_studio(p)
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
    assert fits_all(panel)
    panel.locator('.complete').first.click()
    expect(q).to_have_value('FFmpeg')
    p.evaluate('() => { window.submissions=[]; Platform.search=text=>window.submissions.push(text) }')
    panel.locator('.result').first.click()
    assert p.evaluate('window.submissions') == ['FFmpeg 官方文档']
    expect(panel).to_be_hidden()

    plugin_list(p)
    toggle(p, 'omni', True)
    leave_studio(p)
    q.fill('gta6')
    words = panel.locator('.wordLine')
    expect(words).to_have_count(8)
    expect(words.first.locator('b')).to_have_text('gta6')
    results = panel.locator('.resultList')
    def results_shape():
        return results.evaluate("""list=>{
          const row=list.querySelector('.result'),label=row.querySelector('span')
          const rect=el=>el.getBoundingClientRect()
          return [rect(row).height,rect(label).x-rect(list).x,rect(row.firstElementChild).width]
        }""")
    shape = results_shape()
    q.press('ArrowUp')
    expect(words.last.locator('.result')).to_be_focused()
    assert fits_all(panel)
    p.keyboard.press('Tab')
    expect(q).to_have_value('gta6 相关资料')
    q.fill('gta6')
    panel.locator('[data-tab=engines]').click()
    assert results_shape() == shape
    n = results.locator('.result').count()
    assert results.bounding_box()['height'] == n * shape[0]
    panel.locator('[data-tab=groups]').click()
    assert results_shape() == shape
    expect(results.locator('.groupHit small')).to_have_count(0)
    p.keyboard.press('Escape')
    q.fill('')
    plugin_list(p)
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
    assert panel.locator('.resultList').bounding_box()['height'] == 8 * shape[0]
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

    # Both controls describe one choice, including when the extra tabs go away.
    plugin_list(p)
    toggle(p, 'omni', False)
    leave_studio(p)
    p.reload()
    q.fill('搜索联想')
    expect(panel).to_be_hidden()
    plugin_list(p)
    p.click('#studioNav [data-section=search]')
    expect(p.locator('[data-toggle=basicSuggestions]')).not_to_be_checked()
    p.check('[data-toggle=basicSuggestions]')
    plugin_list(p)
    toggle(p, 'omni', True)
    leave_studio(p)
    q.fill('重新开启')
    expect(active).to_have_text('搜索联想')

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
            return {ok:true,json: async ()=>({AS:{Results:[{Suggests:[{Txt:'example online'}]}]}})}
        }
    }""")
    plugin_list(p)
    p.evaluate("settings('omni','preferences')")
    p.click('[aria-label=显示搜索组]')
    expect(p.locator('[aria-label=显示搜索联想]')).to_be_checked()
    p.click('#studioNav [data-section=search]')
    p.select_option('#suggestSource', 'local')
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
    assert panel.locator('.resultList').bounding_box()['height'] == 4 * shape[0]
    panel.locator('.panelSettings').click()
    tabs = p.locator('#suggestTabs > div')
    tabs.nth(1).drag_to(tabs.first)
    expect(tabs.first).to_contain_text('搜索联想')
    leave_studio(p)
    p.reload()
    p.set_viewport_size({'width': 390, 'height': 650})
    q.fill('中文')
    expect(active).to_have_text('搜索联想')
    start = p.locator('#tileStart')
    expect(start).to_be_hidden()
    rect = panel.bounding_box()
    assert 0 <= rect['y'] <= 650 - rect['height']
    assert panel.evaluate('n=>n.scrollWidth<=n.clientWidth')
    p.click('#engine')
    expect(row).to_be_visible()
    assert row.evaluate('n=>n.scrollWidth<=n.clientWidth')
    expect(start).to_be_hidden()
    p.mouse.click(5, 5)
    expect(row).to_be_hidden()
    if start.count():
        expect(start).to_be_visible()
    assert not errors, errors
    print(target, 'tabs, settings, height, IME, online permission and persistence OK')


def fits_all(panel):
    return panel.locator('.resultList').evaluate('el=>el.scrollHeight===el.clientHeight')


def check_default_words(p, panel, q, target):
    # A short prefix must not force a short completion into an ellipsis.
    q.fill('DS')
    expect(panel.locator('.suggestParts').first).to_have_text('DS 是什么')
    expect(panel.locator('.panelFoot,.provider,.dismiss')).to_have_count(0)
    assert panel.evaluate("""el=>Array.from(el.querySelectorAll('.suggestParts>span'))
        .every(s=>s.clientWidth>=s.scrollWidth)""")
    assert panel.locator('.wordLine .result').first.evaluate("""b=>
        parseFloat(getComputedStyle(b).fontSize)<=13 && b.offsetHeight<=34""")
    assert fits_all(panel)
    q.press('Escape')
    if target == 'extension':
        # Exercise the real permission, but never contact a provider.
        assert p.evaluate("state.suggestSource==='bing' && state.engine==='browser'")
        assert p.evaluate("Platform.api.permissions.contains({origins:['https://api.bing.com/*']})")
        p.evaluate("""()=>{
            window.network=window.fetch
            window.lookups=[]
            window.fetch=async (url,init)=>{
              lookups.push([url,init.credentials,init.referrerPolicy])
              return {ok:true,json:async()=>({AS:{Query:'DS',Results:[
                {Type:'VS',Suggests:[{Txt:'DS 结果 0'},null,{Txt:'DS'},{Txt:'ds 结果 0 '}]},
                {Type:'AS',Suggests:Array.from({length:11},(_,i)=>({Txt:'DS 结果 '+(i+1)}))}
              ]}})}
            }
        }""")
        q.fill('DS')
        expect(panel.locator('.wordLine')).to_have_count(12)
        expect(panel.locator('.wordLine').last).to_have_text('DS 结果 11')
        assert fits_all(panel)
        original = p.viewport_size
        p.set_viewport_size(dict(width=1280,height=664))
        p.wait_for_function("""()=>{const list=document.querySelector('.wordList')
          return list.clientHeight===list.scrollHeight&&list.firstChild.offsetHeight>=28&&
            list.getBoundingClientRect().bottom<innerHeight}""")
        p.set_viewport_size(dict(width=980,height=480))
        q.press('ArrowUp')
        expect(panel.locator('.wordLine .result').last).to_be_focused()
        expect(panel.locator('.wordLine .result').last).to_be_in_viewport()
        p.set_viewport_size(original)
        assert p.evaluate("""lookups.length===1 && lookups[0][0]==='https://api.bing.com/qsonhs.aspx?mkt=zh-CN&q=DS'
            && lookups[0][1]==='omit' && lookups[0][2]==='no-referrer'""")
        q.press('Escape')
        # A late answer cannot replace a newer word, remove a selected
        # result or reopen a panel after Escape. Simulate a non-cooperative
        # network that resolves even after the request is cancelled.
        p.evaluate("""()=>{
            window.pending=[]
            window.fetch=()=>new Promise(resolve=>pending.push(()=>resolve({
              ok:true,json:async()=>({AS:{Results:[{Suggests:[{Txt:'stale answer'}]}]}})
            })))
        }""")
        q.fill('旧词')
        p.wait_for_function('()=>window.pending.length===1')
        q.fill('新词')
        p.evaluate('pending.shift()()')
        expect(panel.locator('.wordLine').first).to_contain_text('新词')
        p.wait_for_function('()=>window.pending.length===1')
        q.press('ArrowDown')
        p.evaluate('pending.shift()()')
        expect(panel.locator('.wordLine .result').first).to_be_focused()
        q.fill('收起')
        p.wait_for_function('()=>window.pending.length===1')
        q.press('Escape')
        p.evaluate('pending.shift()()')
        expect(panel).to_be_hidden()
        p.evaluate("()=>{window.fetch=window.network}")
    q.fill('')


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge', 'chrome', 'firefox', 'extension']:
            with isolated(pw, target, ROOT / 'dist') as (ctx, url):
                check(ctx.pages[0] if ctx.pages else ctx.new_page(), url, target)
