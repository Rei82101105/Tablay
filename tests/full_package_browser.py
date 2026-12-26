"""Run unpacked release ZIPs in fresh, offline Windows browser profiles.

The path includes non-ASCII text and spaces. Verify that the browser's own
extension ID is the one accepted by the optional wallpaper assistant, without
registering or executing that assistant on the host.
"""
import hashlib
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import zipfile

from playwright.sync_api import sync_playwright
from full_defaults import check
from tile_drag_workflow import check as check_tiles
from integration import ROOT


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
            assert not page.evaluate("chrome.permissions.contains({permissions:['nativeMessaging']})")
            assert not page.evaluate("chrome.permissions.contains({origins:['file:///*']})")
            check(ctx, url)
            print(target, 'unpacked Full, native extension ID, optional permissions and Start OK')
        finally:
            ctx.close()
        # The defaults check disables plugins. Test dragging on a clean installation.
        ctx = fresh_profile()
        try:
            check_tiles(ctx, url)
            print(target, 'unpacked Full tile dragging and folders OK')
        finally:
            ctx.close()


if __name__ == '__main__':
    version = json.loads((ROOT/'package.json').read_text(encoding='utf-8'))['version']
    folder = Path(sys.argv[1]) if len(sys.argv)>1 else ROOT/'dist'/('release-v'+version)
    with sync_playwright() as pw:
        for target in ('edge','chrome'):
            check_browser(pw, folder, version, target)
