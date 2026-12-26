"""Exercise source switching with real bookmark events inside a temporary profile."""
from playwright.sync_api import expect, sync_playwright
from bookmarks import test_extension, seed, tree
from integration import ROOT


def check(ctx):
    p = ctx.pages[0] if ctx.pages else ctx.new_page()
    p.set_default_timeout(4900)
    errors = []
    p.on("pageerror", lambda error: errors.append(str(error)))
    p.goto('chrome://newtab/')
    p.wait_for_function("ready")
    bar = seed(p)
    original = tree(p)
    p.evaluate("async()=>{await view(true,'tablet');settings('bookmarks')}")
    local = p.evaluate('state.pages')
    p.locator('.copyOnly').click()
    controls = p.locator('[data-bookmark-target]')
    expect(controls).to_have_count(3)
    p.locator('#bookmarkAll').uncheck()
    expect(p.locator('#previewSource')).to_be_disabled()
    for key in ['tablet','tiles']:
        p.locator('[data-bookmark-target='+key+']').check()
    assert p.locator('#bookmarkAll').evaluate('el=>el.indeterminate')
    p.locator('#previewSource').click()
    expect(p.locator('#sourceSummary')).to_contain_text('新增 5')
    p.locator('#applySource').click()
    expect(p.locator('#modal')).to_be_hidden()
    p.evaluate("()=>{if(studio.open)closeStudio()}")
    expect(p.locator('.plane .launch').filter(has_text='测试入口')).to_have_count(1)
    p.evaluate("()=>view(true,'tiles')")
    expect(p.locator('.t-board .t-label').filter(has_text='测试资料')).to_have_count(1)
    p.evaluate("()=>view(true,'directory')")
    assert p.evaluate('state.pages.map(p=>p.uid)') == [x['uid'] for x in local]
    p.evaluate("()=>view(true,'tiles')")
    assert tree(p) == original
    new_id = p.evaluate("""async id=>(await chrome.bookmarks.create({parentId:id,title:'后加入',url:'https://example.org/added'})).id""",bar)
    label = p.locator('.t-board .t-label').filter(has_text='后加入')
    expect(label).to_have_count(1)
    p.evaluate("id=>chrome.bookmarks.update(id,{title:'已更新'})",new_id)
    expect(p.locator('.t-board .t-label').filter(has_text='已更新')).to_have_count(1)
    p.evaluate("()=>view(true,'tablet')")
    expect(p.locator('.plane .launch').filter(has_text='已更新')).to_have_count(1)
    for section, layout, current in [('full','tablet','auto'),('tiles','tiles','auto'),('directory','directory','local')]:
        p.evaluate("s=>settings(s)", section)
        expect(p.locator('select[data-site-source='+layout+']')).to_have_value(current)
    p.locator('select[data-site-source=directory]').select_option('manual')
    p.locator('#previewSource').click()
    p.locator('#applySource').click()
    p.evaluate("async()=>{if(studio.open)closeStudio();await view(true,'directory')}")
    p.evaluate("id=>chrome.bookmarks.remove(id)",new_id)
    for _ in range(60):
        if p.evaluate("!Core.siteLibrary(state,'auto').pages[0].items.some(x=>x.name==='已更新')"):
            break
        p.wait_for_timeout(50)
    else:
        raise AssertionError('Automatic source did not receive the deletion')
    assert p.evaluate("state.pages[0].items.some(x=>x.name==='已更新')")
    p.evaluate("settings('directory')")
    p.locator('[data-check-source=manual]').click()
    expect(p.locator('#sourceSummary')).to_contain_text('删除 1')
    p.locator('#applySource').click()
    assert not p.evaluate("state.pages[0].items.some(x=>x.name==='已更新')")
    p.evaluate("settings('directory')")
    p.locator('select[data-site-source=directory]').select_option('local')
    expect(p.locator('select[data-site-source=directory]')).to_have_value('local')
    assert p.evaluate('state.pages.map(p=>p.uid)') == [x['uid'] for x in local]
    assert tree(p) == original
    p.reload()
    p.wait_for_function('ready')
    p.evaluate("()=>view(true,'tiles')")
    expect(p.locator('.t-board .t-label').filter(has_text='已更新')).to_have_count(0)
    expect(p.locator('.t-board .t-label').filter(has_text='测试入口')).to_have_count(1)
    assert tree(p) == original
    # A standalone manual snapshot must never apply a stale preview, even
    # with all automatic listeners switched off.
    p.evaluate("settings('bookmarks')")
    for key in ['tablet','tiles']:
        p.locator('select[data-site-source='+key+']').select_option('local')
        expect(p.locator('select[data-site-source='+key+']')).to_have_value('local')
    p.locator('select[data-site-source=directory]').select_option('manual')
    expect(p.locator('select[data-site-source=directory]')).to_have_value('manual')
    p.locator('[data-check-source=manual]').click()
    expect(p.locator('#sourceSummary')).to_contain_text('新增 0')
    added = p.evaluate("""async id=>(await chrome.bookmarks.create({parentId:id,title:'预览后新增',url:'https://example.org/later'})).id""",bar)
    p.locator('#applySource').click()
    expect(p.locator('#sourceSummary')).to_contain_text('重新检查')
    expect(p.locator('#previewSource')).to_be_enabled()
    p.locator('#previewSource').click()
    expect(p.locator('#sourceSummary')).to_contain_text('新增 1')
    p.locator('#applySource').click()
    expect(p.locator('#modal')).to_be_hidden()
    p.evaluate("id=>chrome.bookmarks.remove(id)",added)
    p.reload()
    p.wait_for_function('ready')
    p.evaluate("()=>view(true,'directory')")
    assert p.evaluate("state.pages[0].items.some(x=>x.name==='预览后新增')")
    assert tree(p) == original
    # The short path in plugin management should never open a writable view.
    p.evaluate("settings('plugins')")
    p.locator('[data-module=bookmarks] .copyOnly').click()
    expect(p.locator('#bookmarkAll')).to_be_checked()
    assert not p.evaluate('LiveBar.active()')
    p.keyboard.press('Escape')
    expect(p.locator('#modal')).to_be_hidden()
    p.evaluate("settings('bookmarks')")
    p.locator('.barCopy').click()
    expect(p.locator('#dirLive.active')).to_be_visible()
    p.evaluate("settings('directory')")
    selector=p.locator('select[data-site-source=directory]')
    expect(selector).to_have_value('original')
    selector.select_option('local')
    expect(selector).to_have_value('local')
    assert not p.evaluate('LiveBar.active() || state.linkedBar')
    assert tree(p) == original
    assert not errors,errors


if __name__ == '__main__':
    with sync_playwright() as pw, test_extension(pw,ROOT/'dist/chrome') as ctx:
        check(ctx)
        print('Multi-desktop bookmark source, change detection, isolation and reload OK')
