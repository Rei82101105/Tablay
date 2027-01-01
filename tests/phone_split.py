"""Build temporary desktop combinations and exercise their shared UI offline.

Run with python -X utf8 tests/phone_split.py [chrome edge firefox extension].
Each package and browser profile runs in a temporary directory.
"""
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from directory import ROOT, expect, isolated, open_page, sync_playwright


def seed(p, layout):
    p.evaluate("""async layout=>{
        await view(true,layout)
        if(layout==='tablet')state.snapGrid=true
        state.motion=false
        state.page=0
        delete state.home
        delete state.otherDesktop
        state.placements=[]
        state.pages=[
            {uid:'first',items:[{uid:'folder',name:'Folder',slot:0,
                items:[{uid:'link',name:'Link',url:'https://example.org/',slot:0}]}]},
            {uid:'second',items:[{uid:'other',name:'Other',url:'https://example.net/',slot:0}]},
            {uid:'third',items:[]}
        ]
        draw()
    }""", layout)
    assert p.evaluate('currentStyleId()') == layout


def exercise(p, layout):
    phone = layout == 'tablet'
    seed(p, layout)
    folder = p.locator('#pages .launch' if phone else '.dirHeading').first
    menu = p.locator('#dirMenu')
    folder.click(button='right')
    expect(menu).to_contain_text('新建子文件夹')
    assert ('放大文件夹' in menu.inner_text()) == phone
    p.keyboard.press('Escape')
    expect(menu).to_be_hidden()
    folder.click()
    expect(p.locator('#folderLayer')).to_be_visible()
    p.locator('#inside .launch').first.click(button='right')
    expect(menu).to_contain_text('复制网址')
    p.keyboard.press('Escape')
    p.click('#folderTitle')
    p.fill('#folderRename', 'Renamed')
    p.press('#folderRename', 'Enter')
    p.click('#folderClose')
    expect(folder).to_contain_text('Renamed')
    p.keyboard.press('Control+z')
    expect(folder).to_contain_text('Folder')
    p.keyboard.press('Escape')
    expect(p.locator('#folderLayer')).to_be_hidden()
    p.keyboard.press('PageDown')
    assert p.evaluate('state.page') == 1
    p.locator('#pager button.current' if phone else '.dirBar .active').click(button='right')
    expect(menu).to_contain_text('删除页面')
    menu.get_by_text('设为主屏', exact=True).click()
    assert p.evaluate('homeIndex()') == 1
    p.keyboard.press('Control+z')
    assert p.evaluate('homeIndex()') == 0
    p.keyboard.press('Home')
    assert p.evaluate('state.page') == 0
    p.evaluate('view(false)')
    expect(p.locator('#pages' if phone else '#directory')).to_be_hidden()


def edit_without_phone(p):
    assert p.evaluate("typeof WidgetPicker==='undefined'")
    p.evaluate("Widgets.change('brand',true,'google')")
    logo = p.locator('#brand')
    logo.click(button='right')
    p.locator('#layoutActions').get_by_text('标志设置', exact=True).click()
    expect(p.locator('#widgetPicker,#widgetBrowse')).to_have_count(0)
    editor = p.locator('#widgetEditor')
    expect(editor).to_be_visible()
    editor.locator('[name=mode]').select_option('baidu')
    editor.locator('#widgetApply').click()
    expect(logo).to_have_attribute('data-mark', 'baidu')


def switch_repeatedly(p):
    for _ in range(3):
        p.evaluate("()=>view(true,'tablet')")
        expect(p.locator('#pages')).to_be_visible()
        p.evaluate("()=>view(true,'directory')")
        expect(p.locator('#directory')).to_be_visible()
        expect(p.locator('#pages')).to_be_hidden()
        assert p.evaluate('pages.childElementCount') == 0
    p.evaluate("()=>view(true,'tablet')")
    p.mouse.move(15, 250)
    p.mouse.wheel(0, 120)
    p.wait_for_function('state.page===1')
    expect(p.locator('#pager .current')).to_have_count(1)


def uninstall_and_restore(p):
    # Removing the last desktop must leave the search page usable, and a
    # subsequent install must restore the saved folders without enabling itself.
    for key in ('full', 'directory'):
        p.evaluate("settings('plugins')")
        p.click(f'[data-uninstall={key}]')
        p.click(f'[data-confirm-remove={key}]')
        expect(p.locator(f'[data-install={key}]')).to_be_visible()
        assert p.evaluate("typeof renderPhone==='undefined' && typeof PhoneEdit==='undefined'")
        expect(p.locator('#pages,#pager')).to_have_count(0)
        p.click('#studioClose')
        if key == 'full':
            p.evaluate("()=>view(true,'directory')")
            p.locator('.dirHeading').first.click()
            expect(p.locator('#folderTitle')).to_have_text('Folder')
            p.click('#folderClose')
    expect(p.locator('#q')).to_be_visible()
    expect(p.locator('#dirMenu,#directory,#folderLayer')).to_have_count(0)
    assert p.evaluate("typeof DeskContext==='undefined' && typeof renderDirectory==='undefined'")
    p.evaluate("settings('plugins')")
    p.click('[data-install=full]')
    toggle = p.locator('#studioContent [data-toggle=full]')
    expect(toggle).to_be_visible()
    expect(toggle).not_to_be_checked()
    toggle.check()
    p.click('#studioClose')
    p.evaluate("()=>view(true,'tablet')")
    p.locator('#pages .launch').first.click()
    expect(p.locator('#folderTitle')).to_have_text('Folder')
    expect(p.locator('#inside .launch').first).to_contain_text('Link')


def run(pw, target, plugins):
    browser = 'chrome' if target == 'extension' else target
    with TemporaryDirectory(prefix='tablay-desktops-') as temp:
        root = Path(temp)
        package = root / browser
        package.mkdir()
        subprocess.run(['node', '-e', """
            const [dir,browser,...plugins]=process.argv.slice(1)
            require('./build.cjs').buildProfile({dir,browser,plugins})
        """, str(package), browser, *plugins], cwd=ROOT, check=True)
        # isolated() looks up the locally cached Firefox executable under dist.
        browsers = ROOT / 'dist' if target == 'firefox' else root
        with isolated(pw, target, browsers) as (ctx, url):
            if target == 'firefox':
                url = (package / 'index.html').as_uri()
            p, errors = open_page(ctx, url)
            try:
                assert p.evaluate("typeof LiveBar!=='undefined'") == ('bookmarks' in plugins and 'directory' in plugins)
                if 'full' not in plugins:
                    expect(p.locator('#pages,#pager')).to_have_count(0)
                    assert p.evaluate("""typeof renderPhone==='undefined' && typeof DeskBatch==='undefined'
                        && typeof PhoneEdit==='undefined' && typeof DesktopWidgets==='undefined'""")
                if 'directory' not in plugins:
                    expect(p.locator('#directory')).to_have_count(0)
                    assert p.evaluate("typeof renderDirectory==='undefined' && typeof renderNavigation==='undefined'")
                if 'full' in plugins:
                    exercise(p, 'tablet')
                if 'directory' in plugins:
                    exercise(p, 'directory')
                if 'full' not in plugins:
                    edit_without_phone(p)
                if 'full' in plugins and 'directory' in plugins:
                    switch_repeatedly(p)
                    uninstall_and_restore(p)
            finally:
                assert not errors, errors
    print(target, '+'.join(plugins), 'standalone desktop OK')


if __name__ == '__main__':
    with sync_playwright() as playwright:
        for target in sys.argv[1:] or ['chrome']:
            for plugins in [('full',), ('directory',), ('full', 'directory'), ('directory', 'bookmarks')]:
                run(playwright, target, plugins)
