"""Check a stale Edge runtime without registering a host or reading any wallpaper."""
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4
import json
import shutil
import sys

from playwright.sync_api import expect, sync_playwright
from integration import ROOT


def check(pw, browser):
    with TemporaryDirectory(prefix='tablay-permission-') as temp:
        ext = Path(temp) / 'extension'
        shutil.copytree(ROOT / 'dist' / browser, ext)
        # Grant in this temporary test manifest. Remove the method from the
        # parent only, as seen just after Edge's optional permission dialog.
        manifest = ext / 'manifest.json'
        data = json.loads(manifest.read_bytes())
        data['optional_permissions'].remove('nativeMessaging')
        data['permissions'].append('nativeMessaging')
        manifest.write_text(json.dumps(data), encoding='utf8')
        engine = ext / 'plugins/wallengine/engine.js'
        source = engine.read_text(encoding='utf8')
        name = "'io.tablay.wallpaper'"
        assert source.count(name) == 1
        engine.write_text(source.replace(name, repr('io.tablay.absent_' + uuid4().hex)), encoding='utf8')
        ctx = pw.chromium.launch_persistent_context(
            str(Path(temp) / 'profile'), channel='msedge' if browser == 'edge' else 'chromium',
            headless=True, offline=True, reduced_motion='reduce',
            args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}'])
        try:
            page = ctx.pages[0]
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.goto(browser + '://newtab/')
            page.wait_for_function("typeof ready!=='undefined' && ready")
            assert page.evaluate('WallpaperEngine.allowed()')
            page.evaluate("""()=>{
                chrome.runtime.connectNative=undefined
                const connect=WallpaperEngine.connect
                window.attempts=0
                WallpaperEngine.connect=()=>{attempts++;return connect()}
                settings('wallengine')
            }""")
            channel = page.locator('iframe[src$="/wallengine/channel.html"]')
            retry = page.locator('#weConnect')
            expect(page.locator('#weManage')).to_be_visible()
            expect(page.locator('#weExtras')).to_be_hidden()
            page.click('#weManage')
            for attempt in range(1, 4):
                expect(page.locator('#weMessage')).to_contain_text('未找到本机壁纸助手')
                expect(channel).to_have_count(1)
                expect(channel).to_be_hidden()
                expect(retry).to_have_text('重试连接')
                expect(page.locator('#weCopy')).to_be_hidden()
                assert page.evaluate('attempts') == attempt
                if attempt == 1:
                    page.evaluate("window.dispatchEvent(new Event('focus'))")
                elif attempt == 2:
                    page.evaluate("window.dispatchEvent(new Event('focus'))")
                    assert page.evaluate('attempts') == 2
                    retry.click()
            page.evaluate("settings('home')")
            page.evaluate("window.dispatchEvent(new Event('focus'))")
            assert page.evaluate('attempts') == 3
            page.evaluate('WallpaperEngine.shutdown()')
            expect(channel).to_have_count(0)
            assert not errors, errors
            print(browser, 'stale runtime, missing host, retry and cleanup OK')
        finally:
            ctx.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge', 'chrome']:
            check(pw, target)
