"""Offline extensions only. Verify the typed text actually reaching the network boundary."""
import re
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from backup_safety import choose
from bookmarks import seed, test_extension
from integration import ROOT, leave_studio


def check(ctx, origin):
    blocked, errors = [], []

    def intercept(route):
        blocked.append(route.request.url)
        route.abort()

    ctx.route(re.compile('^https?://'), intercept)
    p = ctx.pages[0] if ctx.pages else ctx.new_page()
    p.set_default_timeout(5500)
    p.on('pageerror', lambda error: errors.append(str(error)))
    p.goto('chrome://newtab/')
    expect(p.locator('body.painted')).to_be_attached()
    q, panel = p.locator('#q'), p.locator('#suggest')
    basic = p.locator('[data-toggle=basicSuggestions]')
    words = p.locator('[aria-label=显示搜索联想]')
    provider = p.locator('#suggestSource')
    seed(p)
    p.evaluate("()=>{state.bookmarks=true;state.onlineIcons=false;draw()}")

    def input_without_requests(term):
        q.fill(term)
        p.wait_for_timeout(450)
        assert not blocked, (term, blocked)
        expect(panel.locator('.wordLine')).to_have_count(0)

    def reload():
        p.reload()
        expect(p.locator('body.painted')).to_be_attached()

    def preview(data):
        p.evaluate("settings('data')")
        choose(p, data)
        expect(p.locator('#apply')).to_be_enabled()

    def apply():
        p.click('#apply')
        expect(p.locator('#modal')).to_be_hidden()
        expect(p.locator('#msg button')).to_have_text('撤销')

    q.fill('fixture')
    p.wait_for_timeout(450)
    assert blocked == ['https://api.bing.com/qsonhs.aspx?mkt=zh-CN&q=fixture'], blocked
    blocked.clear()
    assert p.evaluate("state.engine==='browser'")
    p.evaluate("settings('search')")
    expect(p.locator('#engineSettings [data-id=browser]')).to_have_attribute('aria-pressed', 'true')
    expect(p.locator('.suggestionStatus')).to_contain_text('发送给 Bing')
    expect(p.locator('#studioContent')).to_contain_text('仅本地')
    if origin == 'omni':
        p.evaluate("settings('omni','preferences')")
        expect(p.locator('#suggestionTabNote')).to_contain_text('发送给 Bing')
        expect(p.locator('#suggestionTabNote')).to_contain_text('仅本地')
        words.uncheck()
        expect(p.locator('#suggestionTabNote')).to_contain_text('不发送')
    else:
        basic.uncheck()
        expect(p.locator('.suggestionStatus')).to_contain_text('不发送')
    p.evaluate("settings('search')")
    expect(basic).not_to_be_checked()
    leave_studio(p)
    input_without_requests('关闭后')
    # A late local match must not move the engine under the pointer.
    p.evaluate("""()=>{
      const api=Platform.api.bookmarks, search=api.search
      const held=new Promise(resolve=>window.releaseMatch=resolve)
      api.search=async text=>{
        if(text==='论文索引'){api.search=search;await held}
        return search(text)
      }
    }""")
    q.fill('论文索引')
    panel.locator('.result').first.hover()
    p.evaluate('releaseMatch()')
    p.wait_for_timeout(390)
    expect(panel.locator('.localHit')).to_have_count(0)
    q.hover()
    expect(panel.locator('.localHit')).to_contain_text('论文索引')
    assert not blocked, blocked
    p.evaluate("settings('plugins')")
    p.uncheck('[data-toggle=omni]')
    leave_studio(p)
    reload()
    input_without_requests('停用后')
    expect(panel).to_be_hidden()
    input_without_requests('论文索引')
    expect(panel.locator('.localHit')).to_contain_text('论文索引')
    p.evaluate("settings('plugins')")
    p.click('[data-uninstall=omni]')
    p.click('[data-confirm-remove=omni]')
    expect(p.locator('[data-install=omni]')).to_be_visible()
    leave_studio(p)
    reload()
    input_without_requests('移除后')
    input_without_requests('样本记录')
    expect(panel.locator('.localHit')).to_contain_text('样本记录')
    p.evaluate("settings('search')")
    expect(basic).not_to_be_checked()
    expect(p.locator('#studioContent')).to_contain_text('不发送')
    p.select_option('#suggestSource', 'local')
    p.select_option('#suggestSource', 'bing')
    leave_studio(p)
    input_without_requests('切源仍关闭')
    # Default Bing permission is present. Neither a file nor the permission alone can opt in.
    online = p.evaluate("({...Core.initial(),basicSuggestions:true,suggestSource:'bing',onlineIcons:false})")
    preview(online)
    expect(p.locator('[data-restore=suggestions]')).not_to_be_checked()
    apply()
    reload()
    q.fill('仅本地')
    expect(panel.locator('.wordLine').first).to_be_visible()
    p.wait_for_timeout(450)
    assert not blocked, blocked
    # An old minimal transfer may carry a Full panel setting while its
    # desktop data has already been removed.
    minimal = dict(schemaVersion=1, kernelVersion=1, engine='browser', mode='silver',
                   basicSuggestions=True, suggestSource='bing', hiddenTabs=['words'])
    preview(minimal)
    expect(p.locator('[data-restore=suggestions]')).to_have_count(0)
    apply()
    reload()
    input_without_requests('旧极简备份')
    legacy = dict(online, hiddenTabs=['words','groups'])
    preview(legacy)
    expect(p.locator('[data-restore=suggestions]')).to_have_count(0)
    apply()
    reload()
    input_without_requests('旧版隐藏记录')
    p.evaluate("settings('search')")
    expect(basic).not_to_be_checked()
    basic.check()
    expect(provider).to_have_value('local')
    leave_studio(p)
    q.fill('明确选择前')
    p.wait_for_timeout(450)
    assert not blocked, blocked
    preview(online)
    p.check('[data-restore=suggestions]')
    apply()
    reload()
    q.fill('consented')
    p.wait_for_timeout(450)
    assert blocked == ['https://api.bing.com/qsonhs.aspx?mkt=zh-CN&q=consented'], blocked
    q.fill('')
    blocked.clear()
    preview(online)
    expect(p.locator('[data-restore=suggestions]')).to_be_checked()
    p.keyboard.press('Escape')
    preview(dict(online, suggestSource='google'))
    expect(p.locator('[data-restore=suggestions]')).not_to_be_checked()
    p.keyboard.press('Escape')
    leave_studio(p)
    # Opting out on another tab must stop this tab too, including after a
    # delayed permission check completes.
    other = ctx.new_page()
    other.goto('chrome://newtab/')
    expect(other.locator('body.painted')).to_be_attached()
    other.evaluate("settings('search')")
    p.bring_to_front()
    p.evaluate("""()=>{
      const permissions=Platform.api.permissions, contains=permissions.contains
      permissions.contains=spec=>{
        if(!spec.origins?.includes('https://api.bing.com/*'))return contains(spec)
        permissions.contains=contains
        return new Promise(resolve=>window.finishCheck=()=>resolve(true))
      }
    }""")
    q.fill('pending')
    p.wait_for_timeout(400)
    assert p.evaluate("typeof window.finishCheck==='function'")
    other.uncheck('[data-toggle=basicSuggestions]')
    expect(panel).to_be_hidden()
    assert p.evaluate('!state.basicSuggestions')
    p.evaluate("()=>{finishCheck();window.dispatchEvent(new Event('online'))}")
    input_without_requests('其他标签关闭后')
    other.close()
    assert not errors, errors
    print(origin, 'off, local matches, disable, remove, reload, switch, legacy and consent OK')


if __name__ == '__main__':
    dist = Path(sys.argv[1]).resolve() if sys.argv[1:] else ROOT / 'dist'
    with sync_playwright() as pw:
        for origin in ['omni', 'basic']:
            with test_extension(pw, dist / 'chrome') as ctx:
                check(ctx, origin)
