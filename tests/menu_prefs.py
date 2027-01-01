"""Blank-space menu preferences with disposable profiles, including Lite."""
import sys
from directory import ROOT, isolated, open_page, sync_playwright, expect
from integration import leave_studio


def check(ctx, url):
    p, errors = open_page(ctx, url)
    lite = p.evaluate('Core.lite')
    def open_menu():
        p.mouse.click(8, 80, button='right')
        expect(p.locator('#deskMenu')).to_be_visible()
        # Windows adds generated submenus without IDs. Keep their order and
        # labels in the assertion, alongside the configurable command IDs.
        return p.locator('#deskMenu button:visible').evaluate_all(
            'els => els.map(e => e.id || e.textContent.trim())')

    def prefs():
        p.click('#settings')
        p.click('#studioNav [data-section=menu]')
        expect(p.locator('#studioTitle')).to_have_text('右键菜单')
        expect(p.locator('[data-menu=settings]')).to_have_count(0)

    def cancel_market(*, phone):
        # Exercise the two real entry points. Cancelling must leave the
        # current widgets intact and return to the same editing session.
        placements = p.evaluate('state.placements')
        p.click('#editMode')
        if phone:
            expect(p.locator('#editWidgets')).to_be_hidden()
            p.click('#phoneWidgets')
        else:
            expect(p.locator('#phoneWidgets')).to_be_hidden()
            p.click('#editWidgets')
            p.locator('#deskMenu').get_by_role('button', name='小组件市场', exact=True).click()
        expect(p.locator('#widgetBrowse')).to_be_visible()
        p.keyboard.press('Escape')
        expect(p.locator('#widgetPicker')).to_be_hidden()
        expect(p.locator('#doneEditing')).to_be_visible()
        p.click('#doneEditing')
        assert p.evaluate('state.placements') == placements

    before = ['editMode', 'settings'] if lite else ['deskModes', 'editMode', 'settings']
    assert open_menu() == before
    prefs()
    if lite:
        expect(p.locator('[data-menu]')).to_have_count(1)
    else:
        p.uncheck('[data-menu=deskModes]')
        p.uncheck('[data-menu=add]')
    p.uncheck('[data-menu=editMode]')
    leave_studio(p)
    p.reload()
    p.wait_for_function('ready')
    assert open_menu() == ['settings']
    prefs()
    p.click('#startMenuEdit')
    expect(p.locator('#doneEditing')).to_be_visible()
    p.click('#doneEditing')
    assert open_menu() == ['settings']
    prefs()
    p.click('#resetMenu')
    expect(p.locator('#startMenuEdit')).to_be_hidden()
    leave_studio(p)
    assert open_menu() == before
    p.click('#editMode')
    open_menu()
    expect(p.locator('#layoutActions [data-widget=search]')).to_be_visible()
    expect(p.locator('#deskModes')).to_be_hidden()
    p.click('#editMode')
    if not lite:
        p.evaluate("()=>view(true,'tablet')")
        assert p.evaluate('windowsDesktop() && !state.snapGrid')
        windows = ['deskModes','查看','排序方式','editMode','add','settings']
        assert open_menu() == windows
        expect(p.locator('#editMode')).to_have_text('编辑小组件')
        menu = p.locator('#deskMenu')
        view = menu.get_by_role('button', name='查看', exact=True)
        view.press('ArrowRight')
        expect(view).to_have_attribute('aria-expanded', 'true')
        expect(menu.locator('#actionFlyout button:visible')).to_have_text(
            ['大图标','中等图标','小图标','显示桌面图标','显示图标名称'])
        expect(menu.get_by_role('button', name='中等图标', exact=True)).to_be_focused()
        p.keyboard.press('ArrowLeft')
        expect(view).to_be_focused()
        sort = menu.get_by_role('button', name='排序方式', exact=True)
        sort.press('ArrowRight')
        expect(menu.locator('#actionFlyout button:visible')).to_have_text(
            ['名称','类型','域名','自定义排列…','整理一次','自动排列图标'])
        p.keyboard.press('ArrowLeft')
        expect(sort).to_be_focused()
        cancel_market(phone=False)
        assert open_menu() == windows
        prefs()
        for id in ('newPage', 'gridMode', 'bookmarks', 'multi'):
            p.check('[data-menu='+id+']')
        if p.evaluate('Platform.extension'):
            p.check('[data-menu=importToolbar]')
        assert p.evaluate('Core.validate(JSON.parse(Core.backupText(state)),TARGET_INDEX).menuItems') == p.evaluate('state.menuItems')
        leave_studio(p)
        if p.evaluate('Platform.extension'):
            assert 'importToolbar' in open_menu()
            p.keyboard.press('Escape')
        p.reload()
        p.wait_for_function('ready')
        ids = open_menu()
        assert 'gridMode' in ids and 'newPage' in ids
        assert 'bookmarks' in ids and 'multi' in ids
        assert [item for item in ids if item in windows] == windows
        if p.evaluate('Platform.extension'):
            assert 'importToolbar' in ids and 'bookmarkIconMode' in ids
            expect(p.locator('#importToolbar')).to_be_visible()
        # Switching styles preserves configured commands, but Windows-only
        # view and sorting commands must leave the phone layout entirely.
        expect(p.locator('#gridMode')).to_have_text('切换到手机桌面')
        p.click('#gridMode')
        assert p.evaluate('state.snapGrid && !windowsDesktop()')
        phone = [item for item in ids if item not in ('查看','排序方式')]
        assert open_menu() == phone
        expect(p.locator('#editMode')).to_have_text('编辑模式')
        cancel_market(phone=True)
        assert open_menu() == phone
        expect(p.locator('#gridMode')).to_have_text('切换到 Windows 桌面')
        p.click('#gridMode')
        assert p.evaluate('windowsDesktop() && !state.snapGrid')
        assert open_menu() == ids
        p.keyboard.press('Escape')
        p.evaluate("()=>{Core.setEnabled(state,'bookmarks',false);Core.setEnabled(state,'omni',false);draw()}")
        ids = open_menu()
        assert 'bookmarks' not in ids and 'multi' not in ids
        p.keyboard.press('Escape')
        p.evaluate("()=>{Core.setInstalled(state,'bookmarks',false);Core.setInstalled(state,'full',false);draw()}")
        p.wait_for_function("typeof ready!=='undefined' && ready && !feature('full') && !feature('bookmarks')")
        p.evaluate("()=>view(true,'directory')")
        ids = open_menu()
        assert 'gridMode' not in ids and 'importToolbar' not in ids and 'bookmarkIconMode' not in ids
        assert 'newPage' in ids
        prefs()
        expect(p.locator('[data-menu=bookmarks],[data-menu=importToolbar],[data-menu=gridMode]')).to_have_count(0)
        leave_studio(p)
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','extension','lite-edge','lite-extension']:
            root = ROOT / 'dist'
            with isolated(pw,target.removeprefix('lite-'),root/'lite' if target.startswith('lite-') else root) as (ctx,url):
                check(ctx,url)
            print(target,'menu preferences OK')
