"""Exercise source switching with real bookmark events inside a temporary profile."""
from playwright.sync_api import expect, sync_playwright
from bookmarks import test_extension, seed, tree
from integration import ROOT


def wait_ready(p):
    # Storage hydration can finish after navigation. Wait on rendered DOM
    # instead of string polling, which extension script policies can block.
    expect(p.locator('body.painted')).to_be_attached()
    assert p.evaluate('ready')


def preview_with_held_enter(p, trigger):
    """A repeated keystroke from checking must never authorize a write."""
    before = p.evaluate('readDesktop()')
    apply = p.locator('#applySource')
    trigger.focus()
    p.keyboard.down('Enter')
    try:
        expect(apply).to_be_visible()
        p.keyboard.down('Enter')
    finally:
        p.keyboard.up('Enter')
    expect(apply).to_be_enabled()
    expect(apply).not_to_be_focused()
    expect(p.locator('#sourceSummary')).to_be_in_viewport(ratio=.99)
    expect(apply).to_be_in_viewport(ratio=.99)
    assert p.evaluate('readDesktop()') == before


def shared_copy(p):
    # Navigation has a saved manual copy with a link since deleted in the browser.
    manual = p.locator('.sourceModes label').filter(has_text='手动副本')
    saved_only = p.get_by_role('button', name='仅用现有副本')
    scope = p.locator('#sourceScope')
    before = p.evaluate('readDesktop()')
    manual.click()
    directory = p.locator('[data-bookmark-target=directory]')
    directory.uncheck()
    expect(saved_only).to_be_hidden()
    directory.check()
    expect(saved_only).to_be_hidden()
    p.locator('#bookmarkAll').check()
    directory.uncheck()
    expect(scope).to_contain_text('桌面、磁贴桌面将改用「手动副本」')
    expect(scope).to_contain_text('共用副本，更新也会影响网页导航')
    p.set_viewport_size(dict(width=911, height=512))
    preview_with_held_enter(p, p.locator('#previewSource'))
    expect(p.locator('#sourceSummary')).to_contain_text('删除 1')
    expect(saved_only).to_be_visible()
    expect(p.locator('#applySource')).to_have_text('更新并切换')
    p.keyboard.press('Escape')
    assert p.evaluate('readDesktop()') == before
    p.set_viewport_size(dict(width=1440, height=900))

    # Keep the browser API and storage real. Count calls from this action only.
    p.locator('[data-module=bookmarks] .copyOnly').click()
    expect(saved_only).to_be_hidden()
    manual.click()
    p.locator('#bookmarkAll').check()
    directory.uncheck()
    p.evaluate("""() => {
        window.copyCalls = []
        for (const [api, key] of [[chrome.permissions, 'request'], [chrome.bookmarks, 'getTree'],
                                   [Storage.prototype, 'setItem']]) {
            const original = api[key]
            api[key] = function(...args) {
                if (key !== 'setItem' || args[0] === storeKey) copyCalls.push(key)
                return original.apply(this, args)
            }
        }
    }""")
    saved_only.click()
    expect(p.locator('#modal')).to_be_hidden()
    assert p.evaluate('copyCalls') == ['setItem']
    p.reload()
    wait_ready(p)
    assert p.evaluate('state.siteSources') == dict(tablet='manual', directory='manual', tiles='manual')
    assert p.evaluate("state.pages[0].items.some(x=>x.name==='预览后新增')")
    # This time accept the update. The unchecked navigation copy changes too.
    p.evaluate("settings('bookmarks')")
    p.locator('select[data-site-source=tablet]').select_option('local')
    p.locator('.copyOnly').click()
    manual.click()
    directory.uncheck()
    p.locator('[data-bookmark-target=tablet]').check()
    p.locator('#previewSource').click()
    expect(scope).to_contain_text('共用副本，更新也会影响网页导航、磁贴桌面')
    p.locator('#applySource').click()
    expect(p.locator('#modal')).to_be_hidden()
    assert p.evaluate("state.layout==='directory' && !state.pages[0].items.some(x=>x.name==='预览后新增')")
    assert p.evaluate('state.siteSources') == dict(tablet='manual', directory='manual', tiles='manual')


def check(ctx):
    p = ctx.pages[0] if ctx.pages else ctx.new_page()
    p.set_default_timeout(4900)
    errors = []
    p.on("pageerror", lambda error: errors.append(str(error)))
    p.goto('chrome://newtab/')
    wait_ready(p)
    bar = seed(p)
    original = tree(p)
    p.evaluate("async()=>{await view(true,'tablet');settings('bookmarks')}")
    local = p.evaluate('state.pages')
    p.locator('.copyOnly').click()
    # A cancelled first preview must not even establish a browser profile ID.
    initial = p.evaluate("[readDesktop(),localStorage.getItem(storeKey+'.bookmarkSource')]")
    assert initial[1] is None
    p.locator('#previewSource').click()
    expect(p.locator('#applySource')).to_be_visible()
    p.keyboard.press('Escape')
    assert p.evaluate("[readDesktop(),localStorage.getItem(storeKey+'.bookmarkSource')]") == initial
    p.locator('.copyOnly').click()
    controls = p.locator('[data-bookmark-target]')
    expect(controls).to_have_count(3)
    expect(p.locator('[data-bookmark-target]:checked')).to_have_attribute('data-bookmark-target', 'tablet')
    p.locator('[data-bookmark-target=tablet]').uncheck()
    expect(p.locator('#previewSource')).to_be_disabled()
    for key in ['tablet','tiles']:
        p.locator('[data-bookmark-target='+key+']').check()
    assert p.locator('#bookmarkAll').evaluate('el=>el.indeterminate')
    p.locator('.sourceModes label').filter(has_text='手动副本').click()
    expect(p.get_by_role('button', name='仅用现有副本')).to_be_hidden()
    p.locator('.sourceModes label').filter(has_text='跟随浏览器更新').click()
    p.locator('#previewSource').click()
    expect(p.locator('#sourceSummary')).to_contain_text('新增 5')
    p.locator('#applySource').click()
    expect(p.locator('#modal')).to_be_hidden()
    p.evaluate("()=>{if(studio.open)closeStudio()}")
    expect(p.locator('.plane .launch').filter(has_text='测试入口')).to_have_count(1)
    p.evaluate("()=>view(true,'tiles')")
    titles = p.locator('.t-board .t-pin :is(.t-label,.t-name)')
    # Top-level folders become groups. Their child folders remain tiles.
    library = p.locator('.t-board .t-section').filter(has=p.locator('.t-header',has_text='测试资料'))
    expect(library.locator('.t-header')).to_have_text('测试资料')
    expect(library.locator('.t-pin :is(.t-label,.t-name)')).to_have_text(['论文索引','实验数据'])
    p.evaluate("()=>view(true,'directory')")
    assert p.evaluate('state.pages.map(p=>p.uid)') == [x['uid'] for x in local]
    p.evaluate("()=>view(true,'tiles')")
    assert tree(p) == original
    new_id = p.evaluate("""async id=>(await chrome.bookmarks.create({parentId:id,title:'后加入',url:'https://example.org/added'})).id""",bar)
    label = titles.filter(has_text='后加入')
    expect(label).to_have_count(1)
    assert label.evaluate("""el=>{
      const site=el.closest('.t-pin').site
      const source=Core.siteSource(state,'tiles')
      const item=Core.siteLibrary(state,source).pages[0].items.find(x=>x.uid===site.uid)
      return [source,item.bookmarkId,site.url]
    }""") == ['auto',new_id,'https://example.org/added']
    p.evaluate("id=>chrome.bookmarks.update(id,{title:'已更新'})",new_id)
    expect(titles.filter(has_text='已更新')).to_have_count(1)
    expect(label).to_have_count(0)
    p.evaluate("()=>view(true,'tablet')")
    expect(p.locator('.plane .launch').filter(has_text='已更新')).to_have_count(1)
    p.evaluate("settings('bookmarks')")
    p.locator('.copyOnly').click()
    p.locator('[data-bookmark-target=tablet]').uncheck()
    p.locator('[data-bookmark-target=directory]').check()
    expect(p.locator('#sourceScope')).to_contain_text('网页导航将改用「跟随浏览器更新」')
    expect(p.locator('#sourceScope')).to_contain_text('共用副本，更新也会影响桌面、磁贴桌面')
    p.keyboard.press('Escape')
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
    preview_with_held_enter(p, p.locator('[data-check-source=manual]'))
    expect(p.locator('#sourceSummary')).to_contain_text('删除 1')
    p.locator('#applySource').click()
    assert not p.evaluate("state.pages[0].items.some(x=>x.name==='已更新')")
    p.evaluate("settings('directory')")
    p.locator('select[data-site-source=directory]').select_option('local')
    expect(p.locator('select[data-site-source=directory]')).to_have_value('local')
    assert p.evaluate('state.pages.map(p=>p.uid)') == [x['uid'] for x in local]
    assert tree(p) == original
    p.reload()
    wait_ready(p)
    p.evaluate("()=>view(true,'tiles')")
    expect(titles.filter(has_text='已更新')).to_have_count(0)
    expect(titles.filter(has_text='测试入口')).to_have_count(1)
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
    expect(p.locator('#sourceSummary')).to_contain_text('已是最新')
    expect(p.locator('#applySource')).to_have_text('完成')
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
    wait_ready(p)
    p.evaluate("()=>view(true,'directory')")
    assert p.evaluate("state.pages[0].items.some(x=>x.name==='预览后新增')")
    assert tree(p) == original
    # The short path in plugin management should never open a writable view.
    p.evaluate("settings('plugins')")
    p.locator('[data-module=bookmarks] .copyOnly').click()
    expect(p.locator('[data-bookmark-target]:checked')).to_have_attribute('data-bookmark-target', 'directory')
    assert not p.evaluate('LiveBar.active()')
    shared_copy(p)
    p.evaluate("settings('bookmarks')")
    p.locator('.barCopy').click()
    expect(p.locator('#dirLive.active')).to_be_visible()
    p.evaluate("settings('bookmarks')")
    p.locator('.copyOnly').click()
    p.locator('.sourceModes label').filter(has_text='手动副本').click()
    expect(p.locator('#sourceScope')).to_contain_text('退出原件编辑')
    expect(p.get_by_role('button', name='仅用现有副本')).to_be_visible()
    p.locator('[data-bookmark-target=directory]').uncheck()
    expect(p.locator('#sourceScope')).not_to_contain_text('退出原件编辑')
    expect(p.get_by_role('button', name='仅用现有副本')).to_be_hidden()
    p.keyboard.press('Escape')
    assert p.evaluate('LiveBar.active() && state.linkedBar')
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
