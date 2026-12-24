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
def test_extension(pw, package):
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
            str(folder / 'profile'), channel='chromium', headless=True,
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
    bar = seed(p)
    source = tree(p)
    p.click('#clock')
    expect(p.locator('#pages .sheet').first).to_be_visible()
    original_count = p.locator('#pages .sheet').count()
    original_index, _ = current_page(p)
    studio(p)
    plugin_nav(p, 'bookmarks', False)
    leave_studio(p)

    import_toolbar(p)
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
