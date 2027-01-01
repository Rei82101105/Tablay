"""Offline first-use journeys with a temporary extension and synthetic bookmarks."""
import argparse
import traceback
from pathlib import Path

from bookmarks import ROOT, expect, seed, sync_playwright, test_extension, tree
from directory import open_page


SAMPLE = """<!DOCTYPE NETSCAPE-Bookmark-file-1><DL>
<DT><H3>设计资料</H3><DL>
<DT><A HREF="https://may.invalid/">云杉手册</A>
<DT><A HREF="https://oct.invalid/">栀子图集</A>
</DL><DT><A HREF="https://feb.invalid/">尺规工具</A></DL>"""


def upload(p, text=SAMPLE, *, filename='学习书签.html'):
    p.evaluate("settings('bookmarks')")
    with p.expect_file_chooser() as pick:
        p.click('#htmlCopy')
    payload = text.encode() if isinstance(text, str) else text
    pick.value.set_files(dict(name=filename, mimeType='text/html', buffer=payload))
    panel = p.locator('#bookmarkPanel')
    expect(panel.locator('.bookmark').first).to_be_visible()
    return panel


def scope(p):
    return p.evaluate("""async()=>{
        const [book]=await BookStore.list()
        return [book.layouts, !!book.globalSearch, (await BookStore.searchable(null)).books.length]
    }""")


def selected_library(p):
    tab = p.locator('#bookFiles')
    expect(tab).to_have_attribute('aria-pressed', 'true')
    expect(p.locator('#browserOriginal')).to_have_attribute('aria-pressed', 'false')
    expect(tab).to_be_focused()
    expect(tab).to_be_in_viewport(ratio=.98)
    row = p.locator('#bookmarkPanel [data-open-book]').filter(has_text='学习书签')
    expect(row).to_be_visible()
    return row


def find_library(p):
    upload(p)
    # Exercise both an in-page tab change and a jump from a different page.
    for origin in ('#browserOriginal', '#studioNav [data-section=data]'):
        p.click(origin)
        p.fill('#findSetting', '本机书签库')
        p.press('#findSetting', 'Enter')
        selected_library(p)
        p.set_viewport_size(dict(width=390, height=560))


def backup_export(p):
    upload(p, """<!DOCTYPE NETSCAPE-Bookmark-file-1><DL>
        <DT><H3>设计 &amp; 资料</H3><DL><DT><H3>子目录</H3><DL>
        <DT><A HREF="https://may.invalid/?q=1&amp;b=2">云杉 &lt;手册&gt;</A>
        <DD>描述 &amp; &quot;书签&quot;
        </DL><DT><A HREF="https://oct.invalid/">栀子图集</A></DL>
        <DT><A HREF="https://feb.invalid/">尺规工具</A></DL>""")
    expected = p.evaluate('async()=> (await BookStore.open((await BookStore.list())[0].id)).nodes')
    assert expected[0]['children'][0]['children'][0]['description'] == '描述 & "书签"'
    upload(p, filename='另一份书签.html')
    p.set_viewport_size(dict(width=320, height=480))
    p.click('#studioNav [data-section=data]')
    expect(p.locator('.backupWarning')).to_contain_text('逐份导出 HTML')
    p.click('#backupBooks')
    selected_library(p).click()
    p.click('#bookManage')
    with p.expect_download() as saved:
        p.click('#bookExport')
    download = saved.value
    assert download.suggested_filename == '学习书签.html'
    return download.suggested_filename, download.path().read_bytes(), expected


def restore_export(p, filename, payload, expected):
    # A new profile rules out reopening the old copy via deduplication.
    assert not p.evaluate('BookStore.list()')
    upload(p, payload, filename=filename)
    actual = p.evaluate('async()=> (await BookStore.open((await BookStore.list())[0].id)).nodes')
    assert actual == expected, actual
    assert scope(p) == [[], False, 0]


def export_limit(p):
    p.set_viewport_size(dict(width=320, height=480))
    panel = upload(p)
    panel.locator('#bookManage').click()
    note = panel.locator('#note')
    # Report boundary sizes on small, real blobs. No 64 MiB fixture is needed.
    p.evaluate("""()=>{window.Blob=class extends Blob {
        get size(){return this.type.startsWith('text/html') ? window.htmlSize : super.size}
    }}""")
    limit = 64 * 1024 * 1024
    for size in (limit, limit + 1):
        p.evaluate('size=>{window.htmlSize=size}', size)
        with p.expect_download() as saved:
            panel.locator('#bookExport').click()
        html = saved.value.path().read_text(encoding='utf-8')
        assert '云杉手册' in html
        error = p.evaluate("""async html=>{
            const file=new File([html], 'copy.html')
            Object.defineProperty(file,'size',{value:window.htmlSize})
            try{await BookStore.ingest(file);return ''}catch(e){return e.message}
        }""", html)
        if size == limit:
            assert not error, error
            expect(note).to_be_empty()
        else:
            assert '64 MB' in error
            expect(note).to_contain_text('64 MB', timeout=1200)
            expect(note).to_contain_text('保留原文件')
            expect(note).to_contain_text('分拆')
            expect(note).to_be_in_viewport(ratio=.98)


def first_search(p):
    before = p.evaluate('readDesktop()')
    panel = upload(p)
    assert scope(p) == [[], False, 0]
    panel.locator('#bookMount').click()
    panel.locator('#bookGlobal').check()
    panel.locator('#bookApply').click()
    note = panel.locator('#note')
    expect(note).to_contain_text('主页搜索')
    assert '移除' not in note.inner_text(), note.inner_text()
    assert scope(p) == [[], True, 1]
    panel.locator('#bookMount').click()
    panel.locator('[data-book-layout=directory]').check()
    panel.locator('#bookApply').click()
    expect(note).to_contain_text('网页导航')
    assert '加入所有主页搜索' not in note.inner_text()
    panel.locator('#bookMount').click()
    panel.locator('#bookGlobal').uncheck()
    panel.locator('#bookApply').click()
    expect(note).to_contain_text('仅在有入口的桌面搜索')
    assert scope(p) == [['directory'], False, 0]
    panel.locator('#bookMount').click()
    panel.locator('[data-book-layout=directory]').uncheck()
    panel.locator('#bookApply').click()
    expect(note).to_contain_text('移除')
    expect(note).to_contain_text('网页导航')
    assert scope(p) == [[], False, 0]
    assert p.evaluate('readDesktop()') == before


def recommended_search(p):
    before = p.evaluate('readDesktop()')
    panel = upload(p)
    assert scope(p) == [[], False, 0]
    assert '仅保存' in panel.inner_text()
    panel.get_by_role('button', name='加入所有主页搜索').click()
    expect(panel.locator('#note')).to_contain_text('主页搜索')
    assert scope(p) == [[], True, 1]
    assert p.evaluate('readDesktop()') == before
    p.click('#studioClose')
    p.reload()
    expect(p.locator('body.painted')).to_be_attached()
    p.fill('#q', '云杉手册')
    expect(p.locator('#suggest .localHit').filter(has_text='书签库')).to_have_count(1)
    p.fill('#q', '')
    # A duplicate file must not reset the user's search or entry choices.
    panel = upload(p)
    expect(panel.locator('#note')).to_contain_text('相同内容')
    assert scope(p) == [[], True, 1]
    assert '仅保存' not in panel.inner_text()
    panel.locator('#bookManage').click()
    assert 'WebDAV' in panel.inner_text() and '配置备份' in panel.inner_text()


def stale_scope(p):
    panel = upload(p)
    panel.get_by_role('button', name='加入所有主页搜索').click()
    expect(panel.locator('#note')).to_contain_text('主页搜索')
    panel.locator('#bookMount').click()
    panel.locator('[data-book-layout=directory]').check()
    # A stale form must not restore search access revoked in another tab.
    other = p.context.new_page()
    other.goto(p.evaluate("chrome.runtime.getURL('index.html')"))
    expect(other.locator('body.painted')).to_be_attached()
    other.evaluate("async()=>BookStore.update((await BookStore.list())[0].id,{globalSearch:false})")
    other.close()
    panel.locator('#bookApply').click()
    expect(panel.locator('#note')).not_to_be_empty()
    assert scope(p) == [[], False, 0]
    expect(panel.locator('#note')).to_contain_text('重新打开')


def copy_from_minimal(p):
    panel = upload(p)
    panel.locator('#lookup').fill('云杉手册')
    panel.locator('.bookmark input').check()
    panel.locator('#bookSend').click()
    assert '独立副本' in panel.inner_text() and '网站来源' in panel.inner_text()
    panel.locator('#bookApply').click()
    expect(panel.locator('#note')).to_contain_text('已复制到')
    assert '网站来源' in panel.locator('#note').inner_text()
    assert p.evaluate("!state.full && Core.siteSource(state,'tablet').startsWith('file-')")
    assert scope(p) == [[], False, 0]
    panel.get_by_role('button', name='前往桌面').click()
    expect(p.locator('#studio')).to_be_hidden()
    expect(p.locator('.plane .launch').filter(has_text='云杉手册')).to_have_count(1)
    assert p.evaluate("state.full && state.layout==='tablet' && state.pages[0].items.length===1")
    p.evaluate("settings('bookmarks')")
    p.locator('[data-site-source=tablet]').select_option('local')
    expect(p.locator('[data-site-source=tablet]')).to_have_value('local')
    assert p.evaluate("Core.fileSources(state,'tablet').length") == 1


def short_window(p):
    p.set_viewport_size(dict(width=1100, height=540))
    panel = upload(p)
    expect(panel.locator('#bookSend')).to_be_in_viewport(ratio=.98, timeout=1000)
    panel.locator('#bookSend').click()
    panel.locator('#bookApply').click()
    undo = panel.get_by_role('button', name='撤销')
    expect(undo).to_be_in_viewport(ratio=.98, timeout=1000)
    assert '仅保存' not in panel.inner_text()
    undo.click()
    expect(panel.locator('#note')).to_contain_text('已撤销')
    assert p.evaluate("Core.siteSource(state,'tablet')") == 'local'
    assert scope(p) == [[], False, 0]
    # The row shortcut has always opened eligible desktops immediately.
    # Its preview and result should say so before and after the switch.
    shortcut = panel.locator('.bookmark .icon').last
    expect(panel.locator('.bookFooter')).to_contain_text('切换桌面和来源')
    shortcut.click()
    expect(panel.locator('#note')).to_contain_text('已复制到桌面', timeout=1500)
    expect(panel.locator('#note')).to_contain_text('已离开极简模式')
    assert p.evaluate("state.full && state.layout==='tablet'")
    undo.click()
    expect(panel.locator('#note')).to_contain_text('已撤销')
    assert not p.evaluate('state.full')


def large_book(p):
    # The folder itself is row 10,000. Its children alone still fit.
    panel = upload(p, '<DL><DT><H3>完整资料</H3><DL>' + ''.join(
        f'<DT><A HREF="https://many.invalid/{i}">资料 {i}</A>' for i in range(9999)) + '</DL></DL>')
    assert '10,000' in panel.inner_text() and '12 层' in panel.inner_text()
    expect(panel.locator('#bookSend')).to_contain_text('入口')
    panel.locator('#bookSend').click()
    expect(panel.locator('#bookGlobal')).not_to_be_checked()
    panel.locator('#bookCancel').click()
    panel.locator('.bookmark .name').click()
    expect(panel.locator('#bookSend')).to_contain_text('复制')
    panel.locator('#lookup').fill('资料 7890')
    panel.locator('#bookSend').click()
    expect(panel.locator('#bookApply')).to_contain_text('复制')
    assert scope(p) == [[], False, 0]


def deep_selection(p):
    panel = upload(p, '<DL>' + '<DT><H3>目录</H3><DL>' * 11 +
                   '<DT><A HREF="https://deep.invalid/">深层资料</A>' + '</DL>' * 12)
    expect(panel.locator('#bookSend')).to_contain_text('入口')
    panel.locator('#lookup').fill('深层资料')
    panel.locator('#bookSend').click()
    panel.locator('#bookPaths').check()
    expect(panel.locator('#bookApply')).to_be_disabled(timeout=1000)
    expect(panel.locator('#note')).to_contain_text('上级目录')
    panel.locator('#bookPaths').uncheck()
    expect(panel.locator('#bookApply')).to_be_enabled()
    panel.locator('#bookApply').click()
    expect(panel.locator('#note')).to_contain_text('已复制到')
    assert p.evaluate('state.pages[0].items[0].name') == '深层资料'


def default_targets(p):
    p.evaluate("settings('bookmarks')")
    p.click('.copyOnly')
    selected = p.locator('[data-bookmark-target]:checked')
    assert selected.count() == 0
    expect(p.locator('#previewSource')).to_be_disabled()
    expect(p.locator('#appendLocal')).to_have_count(0)
    p.locator('#bookmarkAll').check()
    expect(selected).to_have_count(3)
    p.keyboard.press('Escape')
    p.click('#studioClose')
    p.evaluate("""async()=>{
        Core.setEnabled(state,'tiles',false)
        await view(true,'directory')
        settings('bookmarks')
    }""")
    p.click('.copyOnly')
    expect(selected).to_have_count(1)
    expect(selected).to_have_attribute('data-bookmark-target', 'directory')
    expect(p.locator('[data-bookmark-target=tiles]')).not_to_be_checked()
    expect(p.locator('#sourceHint')).to_contain_text('收藏夹栏')
    p.locator('.sourceModes label').filter(has_text='手动副本').click()
    expect(p.locator('#sourceHint')).to_contain_text('确认')
    p.click('#previewSource')
    expect(p.locator('#applySource')).to_be_visible()
    p.keyboard.press('Escape')
    assert p.evaluate("Core.siteSource(state,'directory')==='local' && !LiveBar.active()")


def original_banner(p):
    p.evaluate("settings('bookmarks')")
    p.click('.barCopy')
    expect(p.locator('#dirLive.active')).to_be_visible()
    exit_button = p.get_by_role('button', name='退出原件编辑')
    assert exit_button.count() == 1
    p.locator('.dirHeading').first.click()
    for width in (1366, 390, 320):
        p.set_viewport_size(dict(width=width, height=650))
        expect(exit_button).to_be_in_viewport(ratio=.98)
        assert '浏览器原件' in p.locator('#directory').inner_text()
    exit_button.click()
    expect(p.locator('#dirLive')).to_have_count(0)
    assert not p.evaluate('LiveBar.active() || state.linkedBar')
    p.reload()
    expect(p.locator('body.painted')).to_be_attached()
    assert not p.evaluate('LiveBar.active() || state.linkedBar')


def run_in_profile(pw, args, test, *params):
    channel = 'msedge' if args.target == 'edge' else 'chromium'
    with test_extension(pw, args.dist.resolve()/args.target, channel) as ctx:
        p, errors = open_page(ctx, args.target+'://newtab/')
        seed(p)
        original = tree(p)
        p.evaluate("()=>{state.onlineIcons=false;state.suggestSource='local';draw()}")
        result = test(p, *params)
        assert tree(p) == original
        assert not errors, errors
        return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    parser.add_argument('target', choices=('chrome', 'edge'), default='edge', nargs='?')
    args = parser.parse_args()
    failed = []
    with sync_playwright() as pw:
        for test in (find_library, backup_export, export_limit, first_search, recommended_search, stale_scope,
                     copy_from_minimal, short_window, large_book, deep_selection, default_targets,
                     original_banner):
            try:
                result = run_in_profile(pw, args, test)
                if test is backup_export:
                    run_in_profile(pw, args, restore_export, *result)
                print('PASS', test.__name__, flush=True)
            except Exception:
                traceback.print_exc()
                failed.append(test.__name__)
    assert not failed, failed
