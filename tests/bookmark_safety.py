"""Protect both generations of local settings and keep browser duplicate rules separate."""
import sys
from bookmarks import ROOT, expect, seed, sync_playwright, test_extension, tree
from directory import command, drop, open_page


def import_safety(p):
    p.evaluate("async()=>{state.onlineIcons=false;await view(true,'tablet');settings('bookmarks')}")
    original = tree(p)
    panel = p.locator('#bookmarkPanel')
    note = panel.locator('#note')

    def pin(html):
        with p.expect_file_chooser() as chooser:
            p.click('#htmlCopy')
        chooser.value.set_files({'name': 'sample.html', 'mimeType': 'text/html',
            'buffer': ('<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><DT><H3>文档组</H3><DL>' +
                       html + '</DL></DL>').encode()})
        panel.locator('.bookmark').filter(has_text='文档组').locator('[title="添加到桌面"]').click()

    pin('<DT><A HREF="https://example.org/root">一级</A><DT><H3>子文档</H3></DT>'
        '<DL><DT><A HREF="https://example.org/nested">二级</A></DL>')
    expect(note).to_contain_text('已添加到当前桌面')
    nested = "current().items.find(x=>x.name==='文档组').items[1].items[0].url"
    assert p.evaluate(nested) == 'https://example.org/nested'
    records = "[localStorage.getItem(storeKey),localStorage.getItem(storeKey+'.previous')]"
    before = p.evaluate(records)
    pin(''.join(f'<DT><A HREF="https://example.org/{i}">A{i}</A>' for i in range(10000)))
    expect(note).to_contain_text('原桌面已保留')
    assert p.evaluate(records) == before
    assert p.evaluate("current().items.filter(x=>x.name==='文档组').length") == 1
    p.locator('[data-toggle=bookmarkRepeats]').uncheck()
    assert p.evaluate(records+'.every(s=>!!Core.validate(JSON.parse(s),TARGET_INDEX))')
    p.reload()
    p.wait_for_function('ready')
    assert p.evaluate(nested) == 'https://example.org/nested'
    assert tree(p) == original


def original_safety(p, bar):
    folder = p.evaluate("""async id=>{
        const dest=(await chrome.bookmarks.search({title:'测试资料'}))[0]
        await chrome.bookmarks.create({parentId:dest.id,title:'另一个入口',url:'https://example.org/root'})
        await chrome.bookmarks.create({parentId:id,title:'同网址',url:'https://example.org/index'})
        await view(true,'directory'); settings('bookmarks')
        return dest.id
    }""", bar)
    panel = p.locator('#bookmarkPanel')
    p.locator('[data-toggle=bookmarkRepeats]').uncheck()
    panel.locator('#makeMark').click()
    link = 'https://example.org/parallel'
    panel.locator('#url').fill(link)
    panel.locator('#title').fill('尚未保存的草稿')
    duplicate = p.evaluate("""async ([id,url])=>
        (await chrome.bookmarks.create({parentId:id,title:'来自另一页',url})).id""", [bar, link])
    before = tree(p)
    panel.locator('#ok').click()
    expect(panel.locator('#note')).to_have_text('此位置已有该网址')
    expect(panel.locator('#title')).to_have_value('尚未保存的草稿')
    assert tree(p) == before
    p.evaluate("id=>chrome.bookmarks.remove(id)", duplicate)
    panel.locator('#ok').click()
    expect(panel.locator('.bookmark').filter(has_text='尚未保存的草稿')).to_be_visible()
    p.locator('.barCopy').click()
    expect(p.locator('#dirLive.active')).to_be_visible()

    def destination():
        command(p, '添加到其他文件夹', p.locator('.dirLinks .siteLink').filter(has_text='测试入口').first)
        return p.locator('#copyFolders label input').first

    expect(destination()).to_be_disabled()
    p.keyboard.press('Escape')
    before = tree(p)
    drop(p, p.locator('.dirLinks .siteLink').filter(has_text='同网址'), p.locator('.dirHeading').first, .5)
    expect(p.locator('#msg')).to_contain_text('此位置已有该网址')
    assert tree(p) == before
    p.evaluate("settings('bookmarks')")
    p.locator('[data-toggle=bookmarkRepeats]').check()
    p.evaluate("settings('data')")
    p.locator('[data-toggle=allowRepeats]').uncheck()
    p.click('#studioClose')
    destination().check()
    p.click('#modal #ok')
    expect(p.locator('#modal')).to_be_hidden()
    assert p.evaluate("""async id=>(await chrome.bookmarks.getChildren(id))
        .filter(x=>x.url==='https://example.org/root').length""", folder) == 2


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['chrome']:
            with test_extension(pw, ROOT/'dist'/target) as ctx:
                page, errors = open_page(ctx, 'chrome://newtab/')
                toolbar = seed(page)
                import_safety(page)
                original_safety(page, toolbar)
                assert not errors, errors
                print(target, 'bookmark safety OK')
