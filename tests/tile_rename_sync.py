"""Cross-tab drafts in an offline Chromium profile with synthetic bookmarks."""
from bookmarks import ROOT, expect, seed, sync_playwright, test_extension, tree
from tile_drag_workflow import pin, rename


def check(ctx):
    errors = []

    def tab():
        p = ctx.new_page()
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.set_default_timeout(6000)
        p.goto('chrome://newtab/')
        p.wait_for_function('ready')
        return p

    p = tab()
    bar = seed(p)
    site = p.evaluate("""bar=>chrome.bookmarks.create({
        parentId:bar,title:'Project',url:'https://github.com/test'})""", bar)
    p.evaluate("async()=>{await view(true,'tablet');settings('bookmarks')}")
    p.locator('.copyOnly').click()
    p.locator('#bookmarkAll').check()
    p.locator('#previewSource').click()
    p.locator('#applySource').click()
    expect(p.locator('#modal')).to_be_hidden()
    p.evaluate("""async()=>{
        if(studio.open)closeStudio()
        state.motion=false
        state.tileDesktopPinned=true
        await view(true,'tiles')
    }""")
    other = tab()
    p.bring_to_front()
    expect(pin(other, 'Project')).to_be_visible()

    def draft(label):
        f = p.get_by_role('textbox', name=label)
        f.fill('未提交的名称')
        f.evaluate("e=>e.setSelectionRange(1,4,'backward')")
        return f

    def begin(name):
        pin(p, name).click(button='right')
        p.locator('.t-menu [aria-label=重命名]').click()
        return draft('磁贴名称')

    def retained(f):
        # Check after the initial ResizeObserver delivery on the remounted board.
        p.evaluate('()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())))')
        expect(f).to_be_focused()
        expect(f).to_have_value('未提交的名称')
        assert f.evaluate('e=>[e.selectionStart,e.selectionEnd,e.selectionDirection]') == [1, 4, 'backward']
        assert '未提交的名称' not in p.evaluate('readDesktop()')

    def refresh(f):
        motion = other.evaluate("()=>{state.motion=!state.motion;save();return state.motion}")
        p.wait_for_function('motion=>state.motion===motion', arg=motion)
        retained(f)
        f.press('Escape')

    p.locator('.t-head .t-header').first.click()
    refresh(draft('分组名称'))
    expect(p.locator('.t-head .t-header[aria-label="测试资料"]')).to_be_visible()
    pin(p, '实验数据').click()
    p.locator('.t-content .t-header').click()
    refresh(draft('文件夹名称'))
    refresh(begin('样本记录'))
    p.keyboard.press('Escape')

    # A second tab can refresh the copy even while this one defers its own read.
    f = begin('测试入口')
    other.evaluate("id=>chrome.bookmarks.update(id,{title:'Project A'})", site['id'])
    expect(pin(p, 'Project A')).to_be_visible()
    retained(f)
    original = tree(p)
    f.press('Enter')
    expect(pin(other, '未提交的名称')).to_be_visible()
    p.keyboard.press('Control+z')
    expect(pin(other, '测试入口')).to_be_visible()
    expect(pin(p, 'Project A')).to_be_visible()
    assert tree(p) == original

    # A conflicting rename, removal, or library switch must end the stale edit.
    f = begin('Project A')
    other.evaluate("id=>chrome.bookmarks.update(id,{title:'Project B'})", site['id'])
    expect(pin(p, 'Project B')).to_be_visible()
    expect(f).to_have_count(0)
    f = begin('Project B')
    other.evaluate('id=>chrome.bookmarks.remove(id)', site['id'])
    expect(pin(p, 'Project B')).to_have_count(0)
    expect(f).to_have_count(0)
    f = begin('测试入口')
    rename(other, pin(other, '测试入口'), '另一页的别名')
    expect(pin(p, '另一页的别名')).to_be_visible()
    expect(f).to_have_count(0)
    f = begin('另一页的别名')
    assert other.evaluate("()=>{Core.setSiteSource(state,'tiles','local');return draw()}")
    p.wait_for_function("()=>Core.siteSource(state,'tiles')==='local'")
    expect(f).to_have_count(0)
    assert '未提交的名称' not in p.evaluate('readDesktop()')
    assert not errors, errors
    print('Cross-tab tile, folder and group rename drafts and conflict handling OK')


if __name__ == '__main__':
    with sync_playwright() as pw, test_extension(pw, ROOT / 'dist' / 'chrome') as ctx:
        check(ctx)
