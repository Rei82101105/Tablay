"""Offline, same-path Edge Full upgrade and rollback using a disposable profile."""
import argparse
import json
import shutil
import zipfile
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright
from directory import open_page
from integration import ROOT
from upgrade_books import SAMPLE, snapshot


def seed(page):
    page.evaluate("""async sample=>{
        await view(false)
        await ensureCatalog()
        Core.setEnabled(state,'tiles',true)
        state.tileDesktopPinned=true
        state.motion=false
        const layouts=['tablet','directory','tiles']
        const row=await BookStore.ingest(new File([sample],'临时书签.html'))
        await BookStore.update(row.id,{globalSearch:true,layouts})
        const book=await BookStore.open(row.id)
        state=Core.copyBook(state,book,book.nodes,layouts,TARGET_INDEX).state
        await view(true,'tiles')
        const key='tiles-'+Core.siteSource(state,'tiles')
        const layout=JSON.parse(state.desktopData[key])
        layout.groups[0].name='升级前的分组'
        state.desktopData[key]=JSON.stringify(layout)
        state.wallBlur=7
        if(!draw())throw Error('failed to save fixture')
    }""", SAMPLE)
    page.reload()
    expect(page.locator('body.painted')).to_be_attached()


def check(page, version):
    assert page.evaluate('chrome.runtime.getManifest().version') == version
    expect(page.locator('.t-board .t-pin').first).to_be_visible()
    data = snapshot(page)
    assert len(data['files']) == 1 and data['search'] == ['https://docs.invalid/guide']
    assert len(set(key for key, _ in data['entries'])) == 3
    assert all(key.startswith('file-') and pages[0]['items'] for key, pages in data['entries'])
    data['desktop'] = page.evaluate("""async()=>{
        const book=await BookStore.open((await BookStore.list())[0].id)
        const {groups}=JSON.parse(state.desktopData['tiles-'+Core.siteSource(state,'tiles')])
        return {tree:book.nodes,layout:state.layout,blur:state.wallBlur,
            groups:groups.map(g=>[g.name,g.pins.map(p=>[p.uid,p.size,p.x,p.y])])}
    }""")
    desk = data['desktop']
    assert desk['layout'] == 'tiles'
    assert desk['groups'][0][0] == '升级前的分组' and desk['groups'][0][1]
    assert not page.evaluate("chrome.permissions.contains({permissions:['bookmarks']})")
    return data


def run(pw, previous, build, scratch):
    extension = scratch / 'Tablay'
    version = json.loads((build / 'manifest.json').read_text(encoding='utf-8'))['version']
    assert version != '0.9.0'
    with zipfile.ZipFile(previous) as z:
        assert json.loads(z.read('manifest.json'))['version'] == '0.9.0'
        assert all(not Path(n).anchor and '..' not in Path(n).parts for n in z.namelist())
        z.extractall(extension)

    def launch():
        return pw.chromium.launch_persistent_context(
            str(scratch / 'user'), channel='msedge', headless=True, offline=True, reduced_motion='reduce', timeout=15000,
            args=['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND',
                  f'--disable-extensions-except={extension}', f'--load-extension={extension}'])

    print('Starting disposable Edge 0.9.0 fixture', flush=True)
    with launch() as ctx:
        page, errors = open_page(ctx, 'edge://newtab/')
        seed(page)
        before = check(page, '0.9.0')
        assert before['desktop']['blur'] == 7
        assert not errors, errors
    # Keep the extension path and profile fixed, but never overlay scripts.
    old = scratch / 'original'
    extension.rename(old)
    shutil.copytree(build, extension)
    print('Checking upgrade to', version, flush=True)
    with launch() as ctx:
        page, errors = open_page(ctx, 'edge://newtab/')
        assert check(page, version) == before, 'upgrade changed the original, a copy or a tile'
        assert page.evaluate("()=>{state.wallBlur=8;return draw()}")
        assert not errors, errors
    extension.rename(scratch / 'candidate')
    old.rename(extension)
    print('Checking rollback to 0.9.0', flush=True)
    with launch() as ctx:
        page, errors = open_page(ctx, 'edge://newtab/')
        assert page.evaluate('state.wallBlur') == 8, 'rollback failed to read the new save'
        before['desktop']['blur'] = 8
        assert check(page, '0.9.0') == before, 'rollback changed the original, a copy or a tile'
        assert not errors, errors
    print('PASS Edge 0.9.0 ->', version, '-> 0.9.0, same ID, original, three desktop copies, tiles and new save')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--previous', type=Path, required=True)
    parser.add_argument('--build', type=Path, default=ROOT / 'dist' / 'edge')
    args = parser.parse_args()
    with TemporaryDirectory(prefix='Tablay-upgrade-') as folder, sync_playwright() as playwright:
        run(playwright, args.previous.resolve(), args.build.resolve(), Path(folder).resolve())
