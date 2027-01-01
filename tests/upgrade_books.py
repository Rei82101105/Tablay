"""Upgrade two unpacked Full builds in place, using only temporary profiles."""
import argparse
import json
import zipfile
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright
from directory import open_page


SAMPLE = """<!DOCTYPE NETSCAPE-Bookmark-file-1><DL>
<DT><H3>开发文档</H3><DL>
<DT><A HREF="https://docs.invalid/guide">MDN 文档</A>
<DT><A HREF="https://docs.invalid/reference">参考手册</A>
</DL><DT><A HREF="https://learn.invalid/">课程</A></DL>"""


def unpack(folder, browser, dest):
    archive, = folder.glob(f'Tablay-Full-*-{browser}.zip')
    with zipfile.ZipFile(archive) as z:
        names = set(z.namelist())
        assert all(not Path(n).drive and not Path(n).root and '..' not in Path(n).parts for n in names)
        z.extractall(dest)
        return json.loads(z.read('manifest.json'))['version']


def snapshot(page):
    return page.evaluate("""async()=>{
      const files=await BookStore.list()
      const book=await BookStore.open(files[0].id)
      const entries=['tablet','directory','tiles'].map(layout=>{
        const key=Core.siteSource(state,layout)
        return [key,Core.siteLibrary(state,key).pages]
      })
      return {id:chrome.runtime.id,files,entries,search:book.index.find('MDN').map(x=>x.node.url)}
    }""")


def check(pw, previous, current, browser, scratch):
    folder = scratch/'Tablay'
    url = browser+'://newtab/'

    def launch():
        return pw.chromium.launch_persistent_context(
            str(scratch/'user'), channel='msedge' if browser=='edge' else 'chromium',
            offline=True, headless=True, reduced_motion='reduce',
            args=['--disable-extensions-except='+str(folder), '--load-extension='+str(folder)])

    version = unpack(previous, browser, folder)
    with launch() as ctx:
        page, errors = open_page(ctx, url)
        assert page.evaluate('chrome.runtime.getManifest().version') == version
        page.evaluate("""async sample=>{
          const row=await BookStore.ingest(new File([sample],'测试.html'))
          const layouts=['tablet','directory','tiles']
          await BookStore.update(row.id,{globalSearch:true,layouts})
          const book=await BookStore.open(row.id)
          state=Core.copyBook(state,book,book.nodes,layouts,TARGET_INDEX).state
          if(!draw())throw Error('save failed')
        }""", SAMPLE)
        page.reload()
        expect(page.locator('body.painted')).to_be_attached()
        before = snapshot(page)
        assert len(before['files']) == 1 and before['search'] == ['https://docs.invalid/guide']
        assert len(set(key for key,_ in before['entries'])) == 3
        assert all(key.startswith('file-') and pages[0]['items'] for key,pages in before['entries'])
        assert not errors, errors

    # The same absolute path keeps the unpacked extension identity stable.
    # Keep the previous payload separate so no stale scripts mask a packaging bug.
    folder.rename(scratch/'previous')
    updated = unpack(current, browser, folder)
    with launch() as ctx:
        page, errors = open_page(ctx, url)
        assert page.evaluate('chrome.runtime.getManifest().version') == updated
        assert snapshot(page) == before
        page.evaluate('async()=>{await view(false)}')
        page.fill('#q','MDN')
        expect(page.locator('#suggest .localHit').filter(has_text='书签库').first).to_be_visible()
        assert not page.evaluate("chrome.permissions.contains({permissions:['bookmarks']})")
        assert not errors, errors
        print(browser, version, 'to', updated, 'book library, global search and three copies OK')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('previous', type=Path)
    parser.add_argument('current', type=Path)
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in ('edge','chrome'):
            with TemporaryDirectory(prefix='Tablay 升级 ') as tmp:
                check(pw, args.previous, args.current, target, Path(tmp))
