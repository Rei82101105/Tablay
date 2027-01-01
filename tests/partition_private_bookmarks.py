"""Private moves from a synced source in disposable, pre-authorized extension profiles."""
import argparse
import json
from pathlib import Path

from backup_safety import export
from bookmarks import seed, test_extension, tree
from directory import ROOT, expect, open_page, sync_playwright
from privacy_partition import open_transfer, records, unlock
from restore_config import apply, preview

TITLE = 'Transferred bookmark'
FOLDER = 'Private source folder'
URL = 'https://moved-bookmark.invalid/only'


def check(p, mode):
    # seed() refuses to run on an ordinary browser profile.
    bar = seed(p)
    p.evaluate("""async ([bar,folder,title,url])=>{
        const parentId=folder?(await chrome.bookmarks.create({parentId:bar,title:folder})).id:bar
        await chrome.bookmarks.create({parentId,title,url})
    }""", [bar, FOLDER if mode == 'auto' else None, TITLE, URL])
    original = tree(p)
    assert p.evaluate("""async mode=>{
        await view(true,'tablet')
        Object.assign(state,{bookmarks:true,onlineIcons:false,motion:false,suggestSource:'local'})
        const [root]=await chrome.bookmarks.getTree()
        state=Core.syncToolbar(state,root,TARGET_INDEX,localBookmarkSource(),mode,['tablet']).state
        for(let i=0;i<180;i++)insert(current(),site('Public '+i,'https://public.invalid/'+i))
        return draw() && Core.siteSource(state)===mode && JSON.parse(saved).schemaVersion===2
    }""", mode)
    frame = unlock(p, create=True)
    open_transfer(frame, FOLDER if mode == 'auto' else TITLE).click()
    expect(frame.locator('#transferList')).to_be_hidden()
    assert frame.evaluate('url=>current().items.flatMap(x=>x.items||x).some(x=>x.url===url)', URL)
    frame.locator('#privateExit').click()
    expect(p.locator('#privateView')).to_have_count(0)
    assert p.evaluate('configStore.previous()===null')
    assert tree(p) == original

    def verify(phase):
        assert p.evaluate('url=>!current().items.some(x=>x.url===url)', URL)
        data = export(p)
        assert 'public.invalid/179' in json.dumps(data['pages'])
        p.click('#studioClose')
        exposed = [key for key, value in data.items() if any(m in json.dumps(value) for m in (FOLDER, TITLE, URL))]
        assert not exposed, (mode, phase, 'public backup', exposed)
        for value in records(p).values():
            assert all(marker not in value for marker in (FOLDER, TITLE, URL)), (mode, phase, 'public database')
        return data

    data = verify('move')
    preview(p, data)
    apply(p)
    verify('restore')
    assert tree(p) == original
    p.evaluate("""parentId=>chrome.bookmarks.create({
        parentId,title:'Normal update',url:'https://ordinary-new.invalid/'})""", bar)
    updated = tree(p)
    if mode == 'manual':
        p.evaluate("settings('bookmarks')")
        p.locator('[data-check-source=manual]').click()
        expect(p.locator('#sourceSummary')).to_contain_text('新增 1')
        p.locator('#applySource').click()
        p.click('#studioClose')
    p.wait_for_function("()=>current().items.some(x=>x.name==='Normal update')")
    verify('resync')
    assert tree(p) == updated


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('dist', nargs='?', type=Path, default=ROOT / 'dist')
    parser.add_argument('--sources', nargs='+', default=['manual', 'auto'])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for source in args.sources:
            with test_extension(pw, args.dist.resolve() / 'chrome') as ctx:
                page, errors = open_page(ctx, 'chrome://newtab/')
                page.set_default_timeout(7000)
                check(page, source)
                assert not errors, errors
                print(source, 'moved bookmark absent from public records after restore and resync')
