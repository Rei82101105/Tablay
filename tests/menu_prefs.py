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
        return p.locator('#deskMenu button:visible').evaluate_all('els => els.map(e => e.id)')

    def prefs():
        p.click('#settings')
        p.click('#studioNav [data-section=menu]')
        expect(p.locator('#studioTitle')).to_have_text('右键菜单')
        expect(p.locator('[data-menu=settings]')).to_have_count(0)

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
        assert open_menu() == ['deskModes','editMode','add','settings']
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
        assert 'bookmarks' not in ids and 'multi' not in ids
        if p.evaluate('Platform.extension'):
            assert 'importToolbar' in ids and 'bookmarkIconMode' in ids
            expect(p.locator('#importToolbar')).to_be_visible()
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
