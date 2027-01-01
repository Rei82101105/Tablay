"""Run unpacked release ZIPs in fresh, offline Windows browser profiles.

Check a path with non-ASCII characters and spaces, the version and optional file access.
"""
import hashlib
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import zipfile

from playwright.sync_api import expect, sync_playwright
from full_defaults import check
from batch import check as check_batch
from free_arrangement import check as check_arrangement
from shortcut_removal import check as check_removal
from tile_drag_workflow import check as check_tiles
from tile_mixed import check as check_mixed
from tile_release_merge import check as check_direct_drop
from tile_workshop import art, artwork_tiles, check_artwork, download, file, start
from integration import ROOT


def check_workshop(ctx, url):
    """Use the shipped lazy bundle and its real extension CSP, from Start."""
    p=ctx.new_page()
    errors=[]
    p.on('pageerror',lambda error: errors.append(str(error)))
    p.set_default_timeout(6000)
    p.goto(url)
    p.locator('#tileStart').click()
    w=start(p)
    expect(w.locator('.picked')).to_have_count(0)
    w.locator('[aria-label="编辑 github.com"]').click()
    w.locator('#theme').click()
    w.locator('[aria-label="选择 youtube.com"]').check()
    w.locator('#paintAll').click()
    color=w.locator('#hex').input_value()
    data=download(p,'download')
    w.locator('#close').click()
    assert not art(p)
    w=start(p)
    file(w,data)
    expect(w.locator('.picked')).to_have_count(2)
    w.locator('#apply').click()
    check_artwork(p,color)
    original=art(p)['items']
    assert set(original)=={'github.com','youtube.com'}
    assert all(x['bg'].upper()==color.upper() for x in original.values())
    p.keyboard.press('Control+z')
    expect(artwork_tiles(p)).to_have_count(0)
    assert not art(p)
    p.keyboard.press('Control+y')
    check_artwork(p,color)
    p.reload()
    p.locator('#tileStart').click()
    check_artwork(p,color)
    assert art(p)['items']==original
    assert not errors,errors


def check_browser(pw, folder, version, target):
    path = folder / f'Tablay-Full-{version}-{target}.zip'
    with TemporaryDirectory(prefix='Tablay 发布验证 ') as scratch, zipfile.ZipFile(path) as z:
        z.extractall(scratch)
        extension = str(Path(scratch))
        edge = target == 'edge'
        url = 'edge://newtab/' if edge else 'chrome://newtab/'
        def fresh_profile():
            return pw.chromium.launch_persistent_context(
                '', headless=True, offline=True, reduced_motion='reduce',
                channel='msedge' if edge else 'chromium',
                args=['--disable-extensions-except=' + extension, '--load-extension=' + extension])
        ctx = fresh_profile()
        try:
            page = ctx.pages[0] if ctx.pages else ctx.new_page()
            page.goto(url)
            page.wait_for_function("typeof ready!=='undefined'&&ready", timeout=8000)
            actual, installed = page.evaluate('[chrome.runtime.id, chrome.runtime.getManifest().version]')
            digest = hashlib.sha256((extension[:1].upper() + extension[1:]).encode('utf-16-le')).hexdigest()
            expected = ''.join(chr(ord('a') + int(digit,16)) for digit in digest[:32])
            assert actual == expected and installed == version, (actual, expected, installed)
            # No bookmark access should be silently granted by the new defaults.
            assert not page.evaluate("chrome.permissions.contains({permissions:['bookmarks']})")
            assert page.evaluate("!chrome.runtime.getManifest().optional_permissions?.includes('nativeMessaging')")
            assert not page.evaluate("chrome.permissions.contains({origins:['file:///*']})")
            page.evaluate("settings('wallengine')")
            page.locator('#wallProject').wait_for(state='visible')
            assert page.locator('.weConnect,#weGuide,#weConnect,#weInstructions').count() == 0
            page.evaluate('closeStudio()')
            check(ctx, url)
            print(target, 'unpacked Full, extension ID, optional permissions and Start OK')
        finally:
            ctx.close()
        with fresh_profile() as ctx:
            check_workshop(ctx, url)
            print(target, 'workshop import, apply, undo and reload OK')
        # The defaults check disables plugins. Test dragging on a clean installation.
        ctx = fresh_profile()
        try:
            check_direct_drop(ctx, url)
            check_tiles(ctx, url)
            print(target, 'unpacked Full tile dragging and folders OK')
        finally:
            ctx.close()
        # Keep bookmark fixtures, layout history and preferences isolated
        # while testing the startup bundle delivered in the ZIP.
        with fresh_profile() as ctx:
            check_mixed(ctx, url)
            print(target, 'unpacked Full bookmark rows, local pictures and backup recovery OK')
        for exercise in (check_removal, check_batch):
            with fresh_profile() as ctx:
                exercise(ctx, url)
        with fresh_profile() as ctx:
            check_arrangement(ctx, url, target)
        print(target, 'unpacked Full shortcut removal, page deletion, undo and free layout OK')


if __name__ == '__main__':
    version = json.loads((ROOT/'package.json').read_text(encoding='utf-8'))['version']
    folder = Path(sys.argv[1]) if len(sys.argv)>1 else ROOT/'dist'/('release-v'+version)
    with sync_playwright() as pw:
        for target in ('edge','chrome'):
            check_browser(pw, folder, version, target)
