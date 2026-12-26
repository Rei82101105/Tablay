"""Add presets and single sites without enabling OmniSearch."""
import sys
from playwright.sync_api import expect, sync_playwright
from directory import open_page
from integration import ROOT, isolated, desktop_menu


def check(ctx, url, target):
    p, errors = open_page(ctx, url)
    p.evaluate("()=>{Core.setEnabled(state,'omni',false);return view(true,'tablet')}")
    assert not p.evaluate('state.omni')
    before = p.evaluate("current().items.length")
    desktop_menu(p)
    expect(p.locator('#deskMenu')).not_to_contain_text('添加网址')
    expect(p.locator('#adjustLayout,#manage,#quickSite')).to_have_count(0)
    p.click('#add')
    actions = p.locator('#modal .action')
    actions.get_by_text('从组预设添加').click()
    entries = p.locator('.catalogEntry')
    expect(entries).to_have_count(200)
    expect(entries.first.locator('img')).to_have_count(3)
    expect(entries.filter(has_text='编程开发').first).to_be_disabled()
    p.select_option('.catalogTools select', label='学术科研')
    p.fill('#filter', 'zzzzzzzz')
    expect(p.locator('.catalogList')).to_contain_text('没有匹配')
    p.fill('#filter', 'arxiv')
    expect(entries.first).to_be_visible()
    p.click('#catalogBack')
    actions.get_by_text('从平台库中添加').click()
    expect(entries).to_have_count(579)
    p.fill('#filter', 'duckduckgo.com')
    entry = entries.filter(has_text='DuckDuckGo').first
    expect(entry.locator('img')).to_be_visible()
    entry.click()
    expect(p.locator('dialog[open]')).to_have_count(0)
    assert p.evaluate('current().items.length') == before + 1
    added = p.evaluate('current().items.at(-1)')
    assert added['id'] == 'duckduckgo' and added['url'] == 'https://duckduckgo.com/'
    p.click('#msg button')
    assert p.evaluate('current().items.length') == before
    desktop_menu(p)
    p.click('#add')
    actions.get_by_text('从平台库中添加').click()
    p.fill('#filter', 'github')
    expect(entries.filter(has_text='GitHub').first).to_be_enabled()
    p.click('#close')
    expect(p.locator('dialog[open]')).to_have_count(0)
    p.evaluate("()=>{state.allowRepeats=false;draw()}")
    desktop_menu(p)
    p.click('#add')
    actions.get_by_text('从平台库中添加').click()
    expect(entries.filter(has_text='GitHub').first).to_be_disabled()
    p.click('#catalogBack')
    actions.get_by_text('从组预设添加').click()
    p.set_viewport_size(dict(width=360, height=550))
    p.fill('#filter','视频评测')
    assert p.evaluate("box.scrollWidth<=box.clientWidth && box.scrollHeight<=box.clientHeight")
    entries.first.click()
    p.reload()
    p.wait_for_function('ready')
    folder = p.evaluate("current().items.at(-1)")
    assert folder['name'] == '视频评测'
    assert [x['url'] for x in folder['items']] == ['https://www.bilibili.com/','https://www.youtube.com/']
    if target == 'extension':
        # A Chromium cache miss must never paint a generic file icon.
        p.set_viewport_size(dict(width=1440, height=900))
        p.evaluate("""()=>{
            insert(current(),{uid:Core.uid(),name:'上网认证',url:'https://missing.invalid/login',bookmarkId:'test'})
            draw()
        }""")
        glyph = p.locator('.app .launch').filter(has_text='上网认证').locator('.glyph')
        expect(glyph.locator('.siteLetter')).to_have_text('上')
        assert p.evaluate("""()=>{
            renderDesk()
            const tile=[...document.querySelectorAll('.app .launch')].find(b=>b.member.name==='上网认证')
            return tile.querySelector('.glyph').textContent==='上' && !tile.querySelector('img')
        }""")
        # Simulate a validated Chromium cache hit without visiting a real site.
        p.evaluate("""()=>{
            insert(current(),{uid:Core.uid(),name:'图标测试',url:'https://hit.invalid/',bookmarkId:'hit'})
            draw()
            window.hitTile=()=>[...document.querySelectorAll('.app .launch')].find(b=>b.member.name==='图标测试')
            hitTile().querySelector('img').src=builtin.github.icon
        }""")
        hit = p.locator('.app .launch').filter(has_text='图标测试')
        expect(hit.locator('.glyph > img')).to_be_visible()
        assert p.evaluate("""()=>{
            const loaded=hitTile().querySelector('img')
            renderDesk()
            const kept=hitTile().querySelector('.glyph > img')===loaded && loaded.naturalWidth>0
            hitTile().member.url='https://different.invalid/'
            renderDesk()
            return kept&&!loaded.isConnected
        }""")
        expect(hit.locator('.siteLetter')).to_have_text('图')
    assert not errors, errors
    print(target, 'catalog, domains, duplicate setting, undo, narrow preset picker OK')


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge', 'chrome', 'firefox', 'extension']:
            with isolated(pw, target, ROOT / 'dist') as (ctx, url):
                check(ctx, url, target)
