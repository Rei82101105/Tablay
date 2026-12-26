"""Offline Chromium extension test for copying the bookmarks bar to Tablay.

Run after building with python -X utf8 tests/bookmarks.py [chrome edge].
Only a temporary copy of the extension is pre-authorized. Both the Chromium
profile and every bookmark created by this test live in a temporary directory.
"""

import argparse
import json
import re
import shutil
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright

from integration import ROOT, VIEW, desktop_menu, leave_studio, plugin_nav, studio


@contextmanager
def test_extension(pw, package, channel='chromium'):
    with TemporaryDirectory(prefix='tablay-bookmarks-') as temp:
        folder = Path(temp)
        extension = folder / 'extension'
        shutil.copytree(package, extension)
        manifest_path = extension / 'manifest.json'
        manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
        assert 'bookmarks' in manifest['optional_permissions']
        assert 'bookmarks' not in manifest['permissions']
        manifest['optional_permissions'].remove('bookmarks')
        if not manifest['optional_permissions']:
            del manifest['optional_permissions']
        manifest['permissions'].append('bookmarks')
        manifest_path.write_text(json.dumps(manifest, ensure_ascii=False), encoding='utf-8')
        ctx = pw.chromium.launch_persistent_context(
            str(folder / 'profile'), channel=channel, headless=True,
            offline=True, viewport=VIEW, reduced_motion='reduce',
            args=[f'--disable-extensions-except={extension}', f'--load-extension={extension}'])
        try:
            yield ctx
        finally:
            ctx.close()


def seed(p):
    return p.evaluate("""async () => {
        if (location.protocol !== 'chrome-extension:' ||
            !chrome.runtime.getManifest().permissions.includes('bookmarks')) {
            throw Error('Only the pre-authorized extension fixture may create test data')
        }
        const api = chrome.bookmarks
        const [root] = await api.getTree()
        const folder = (type,id) => root.children.find(n => n.folderType === type)
            || root.children.find(n => n.id === id)
        const bar = folder('bookmarks-bar', '1')
        const other = folder('other', '2')
        if (!bar || !other || bar.id === other.id) throw Error('Missing bookmark folders')
        await api.create({parentId:bar.id, title:'测试入口', url:'https://example.org/root'})
        const library = await api.create({parentId:bar.id, title:'测试资料'})
        await api.create({parentId:library.id, title:'论文索引', url:'https://example.org/index'})
        const child = await api.create({parentId:library.id, title:'实验数据'})
        await api.create({parentId:child.id, title:'样本记录', url:'https://example.org/data'})
        await api.create({parentId:other.id, title:'仅在其他收藏夹', url:'https://example.org/other'})
        return bar.id
    }""")


def tree(p):
    # Preserve IDs and order, ignoring browser-maintained timestamps.
    return p.evaluate("""async () => {
        const copy = n => [n.id, n.parentId, n.title, n.url, n.children?.map(copy)]
        return (await chrome.bookmarks.getTree()).map(copy)
    }""")


def current_page(p):
    active = p.locator('#pager [aria-current=true]')
    expect(active).to_have_count(1)
    index = active.evaluate('el => Array.from(el.parentElement.children).indexOf(el)')
    assert index >= 0
    sheet = p.locator('#pages .sheet').nth(index)
    expect(sheet).to_be_in_viewport()
    return index, sheet


def entry(scope, title):
    return scope.locator('.launch').filter(has_text=title)


def verify_copy(p, index, count, extra=False):
    expect(p.locator('#pages .sheet')).to_have_count(count)
    selected, sheet = current_page(p)
    assert selected == index, (selected, index)
    expect(entry(sheet, '测试入口')).to_have_attribute('href', 'https://example.org/root')
    expect(entry(sheet, '测试资料')).to_have_count(1)
    for name in ('仅在其他收藏夹', '论文索引', '实验数据', '样本记录'):
        expect(entry(sheet, name)).to_have_count(0)
    expect(entry(sheet, '新增网页')).to_have_count(int(extra))
    if extra:
        expect(entry(sheet, '新增网页')).to_have_attribute('href', 'https://example.org/new')
    return sheet


def nested_folders(p, sheet):
    inside = p.locator('#inside')
    entry(sheet, '测试资料').click()
    expect(p.locator('#folderTitle')).to_contain_text('测试资料')
    expect(entry(inside, '论文索引')).to_have_attribute('href', 'https://example.org/index')
    entry(inside, '实验数据').click()
    expect(p.locator('#folderTitle')).to_contain_text('实验数据')
    expect(entry(inside, '样本记录')).to_have_attribute('href', 'https://example.org/data')
    expect(entry(inside, '论文索引')).to_have_count(0)
    p.click('#folderBack')
    expect(p.locator('#folderTitle')).to_contain_text('测试资料')
    expect(entry(inside, '论文索引')).to_have_count(1)
    expect(entry(inside, '实验数据')).to_have_count(1)
    expect(entry(inside, '样本记录')).to_have_count(0)
    p.click('#folderClose')
    expect(inside).to_be_hidden()


def import_toolbar(p):
    desktop_menu(p)
    p.click('#importToolbar')
    p.click('#appendLocal')
    expect(p.locator('#deskMenu')).to_be_hidden()
    expect(p.locator('#msg')).to_be_visible()


def run(ctx, target):
    requests, errors = [], []

    def deny(route):
        requests.append(route.request.url.split('?')[0])
        route.abort()

    ctx.route(re.compile(r'^https?://'), deny)
    p = ctx.pages[0] if ctx.pages else ctx.new_page()
    p.set_default_timeout(5000)
    p.on('pageerror', lambda error: errors.append(str(error)))
    p.goto('chrome://newtab/')
    expect(p.locator('#clock')).to_be_visible()
    p.evaluate("()=>{state.bookmarks=false;state.onlineIcons=false;state.menuItems.push('importToolbar');draw()}")
    bar = seed(p)
    source = tree(p)
    p.click('#clock')
    expect(p.locator('#pages .sheet').first).to_be_visible()
    original_count = p.locator('#pages .sheet').count()
    original_index, _ = current_page(p)
    studio(p)
    plugin_nav(p, 'bookmarks', False)
    leave_studio(p)

    desktop_menu(p)
    expect(p.locator('#bookmarkIconMode')).to_have_text('仅本地')
    p.click('#bookmarkIconMode')
    icon_switch = p.locator('#studioContent [data-toggle=onlineIcons]')
    expect(icon_switch).not_to_be_checked()
    icon_switch.check()
    expect(p.locator('#bookmarkIconMode')).to_contain_text('仅本地')
    p.locator('#studioPower [data-toggle=bookmarks]').check()
    expect(p.locator('#bookmarkIconMode')).to_contain_text('从网站补全')
    leave_studio(p)
    desktop_menu(p)
    expect(p.locator('#bookmarkIconMode')).to_have_text('从网站补全')
    assert p.locator('#deskMenu').evaluate('el => el.scrollWidth <= el.clientWidth')
    p.click('#bookmarkIconMode')
    p.locator('#studioPower [data-toggle=bookmarks]').uncheck()
    expect(icon_switch).to_be_checked()
    expect(p.locator('#bookmarkIconMode')).to_contain_text('仅本地')
    icon_switch.uncheck()
    leave_studio(p)
    import_toolbar(p)
    expect(p.locator('#msg')).to_contain_text('已有 0')
    count = original_count + 1
    expect(p.locator('#pages .sheet')).to_have_count(count)
    index, _ = current_page(p)
    assert index != original_index
    sheet = verify_copy(p, index, count)
    nested_folders(p, sheet)
    assert tree(p) == source, 'Import changed the source bookmarks'
    print(target, 'separate desktop, toolbar only, nested folders and back navigation')

    def reopen_copy():
        p.reload()
        assert current_page(p)[0] == 0
        p.locator('#pager button').nth(index).click()

    reopen_copy()
    sheet = verify_copy(p, index, count)
    size = sheet.locator('.launch').count()
    import_toolbar(p)
    sheet = verify_copy(p, index, count)
    expect(sheet.locator('.launch')).to_have_count(size)
    nested_folders(p, sheet)
    assert tree(p) == source, 'Repeat import changed the source bookmarks'

    p.evaluate("""bar => chrome.bookmarks.create({
        parentId:bar, title:'新增网页', url:'https://example.org/new'
    })""", bar)
    updated = tree(p)
    assert updated != source
    reopen_copy()
    verify_copy(p, index, count)
    import_toolbar(p)
    sheet = verify_copy(p, index, count, extra=True)
    expect(sheet.locator('.launch')).to_have_count(size + 1)
    p.click('#msg button')
    verify_copy(p, index, count)
    reopen_copy()
    sheet = verify_copy(p, index, count)
    nested_folders(p, sheet)
    assert tree(p) == updated, 'Undo changed the source bookmarks'
    studio(p)
    plugin_nav(p, 'bookmarks', False)
    leave_studio(p)
    # Simulate an external backup carrying reused IDs. Only the desktop
    # copies are changed, never the browser bookmarks or profile identifier.
    backup = p.evaluate("""() => {
        const data=JSON.parse(localStorage.getItem(storeKey))
        const items=data.pages.find(page=>page.toolbar).items
        if(!items[0].bookmarkSource)throw Error('Missing source')
        items[0].bookmarkSource='foreign'
        items[0].url='https://foreign.example/old'
        items[0].name='其他来源'
        items[1].name='本地改名'
        items[1].slot=7
        localStorage.setItem(storeKey,JSON.stringify(data))
        return JSON.stringify(data)
    }""")
    p.reload()
    expect(p.locator('#pages .sheet').first).to_be_visible()
    desktop_menu(p)
    p.click('#importToolbar')
    p.click('#appendLocal')
    expect(p.locator('#modal')).to_contain_text('https://foreign.example/old')
    expect(p.locator('#modal')).to_contain_text('https://example.org/root')
    p.click('#cancelImport')
    assert p.evaluate('localStorage.getItem(storeKey)') == backup
    desktop_menu(p)
    p.click('#importToolbar')
    p.click('#appendLocal')
    p.click('#keepBookmarks')
    expect(p.locator('#msg')).to_contain_text('冲突 1')
    expect(p.locator('#msg')).to_contain_text('已有 4')
    expect(p.locator('#msg')).to_contain_text('无效 0')
    import_toolbar(p)
    expect(p.locator('#msg')).to_contain_text('已有 6')
    expect(p.locator('#msg')).to_contain_text('冲突 0')
    entries = p.evaluate('state.pages.find(page=>page.toolbar).items')
    assert entries[0]['url'] == 'https://foreign.example/old'
    assert entries[1]['name'] == '本地改名' and entries[1]['slot'] == 7
    assert [x.get('url') for x in entries[2:]] == ['https://example.org/root', 'https://example.org/new']
    assert tree(p) == updated
    print(target, 'package, Chromium', ctx.browser.version, 'conflict preview, cancel, keep both, repeat and icon settings')
    assert not errors, errors
    assert not requests, requests
    print(target, 'reload, deduplication, incremental import and persisted undo')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    parser.add_argument('targets', nargs='*', default=['chrome', 'edge'])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            if target not in ('chrome', 'edge'):
                parser.error('Expected a chrome or edge extension package')
            with test_extension(pw, args.dist.resolve() / target) as ctx:
                run(ctx, target)
