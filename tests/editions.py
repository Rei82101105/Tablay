"""Offline Full / Lite parity tests. Build both editions before running this file."""
import json
import re
import subprocess
import sys
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory

from integration import (ROOT, VIEW, desktop_menu, expect, isolated, leave_studio,
                         plugin_list, studio, sync_playwright)


DIST = ROOT / 'dist'
LITE = DIST / 'lite'
SUGGEST_HOSTS = {'https://suggestqueries.google.com/*',
                 'https://suggestion.baidu.com/*'}
CORE_SCRIPTS = [
    'recovery.js',
    'base.js', 'core.js', 'land.js', 'basic.js', 'platform.js', 'common.js', 'engines.js',
    'paper-media.js', 'controls.js', 'studio.js', 'brand.js', 'minimal.js', 'menu.js', 'completion.js',
    'suggestions.js', 'app.js'
]
CORE_STYLES = ['style.css', 'studio.css', 'paper-media.css', 'minimal.css', 'suggestions.css']
CORE_MARKS = {'baidu.png', 'bing.svg', 'duckduckgo.svg', 'google.svg', 'so360.svg',
              'sogou.png', 'yahoo.svg', 'sources.txt'}


def check_packages(lite_dir=LITE):
    for target in ('chrome', 'edge', 'firefox'):
        root = lite_dir / target
        manifest = json.loads((root / 'manifest.json').read_text(encoding='utf-8'))
        assert manifest['name'] == 'Tablay Lite'
        assert manifest['permissions'] == ['search'], manifest
        assert set(manifest.get('optional_host_permissions', [])) == SUGGEST_HOSTS
        assert manifest['host_permissions'] == ['https://api.bing.com/*']
        for key in ('background', 'content_scripts', 'optional_permissions',
                    'web_accessible_resources'):
            assert not manifest.get(key), (target, key)
        if target == 'firefox':
            assert manifest['browser_specific_settings']['gecko']['id'] == 'tablay-lite@rei82101105.github.io'
        html = (root / manifest['chrome_url_overrides']['newtab']).read_text(encoding='utf-8')
        assert 'data-edition="lite"' in html and '{{' not in html
        assert re.findall(r'<script[^>]*src="([^"]+)"', html) == CORE_SCRIPTS
        assert re.findall(r'<link rel="stylesheet" href="([^"]+)"', html) == CORE_STYLES
        expected = {'manifest.json', 'index.html', 'Tablay-Original.svg', 'icon-license.txt',
                    *manifest['icons'].values(), *CORE_SCRIPTS, *CORE_STYLES}
        expected.update('wordmark-' + mark for mark in CORE_MARKS)
        actual = {path.name for path in root.iterdir() if path.is_file()}
        assert actual == expected, (target, expected ^ actual)
        assert all(path.is_file() for path in root.iterdir())
        for name in ['index.html', *CORE_SCRIPTS, *CORE_STYLES]:
            text = (root / name).read_text(encoding='utf8')
            text = re.sub(r'data:image/[\w+.-]+;base64,[\w+/=]+', '', text)
            leak = re.search(r'plugin|desktop|phoneEdit|miniClock|#clock|bookmark|OmniSearch|TablayOmni|'
                             r'nowPlaying|miniPlayer|wallStop|wallCredit|tileStart|privateHost|TARGET_INDEX|'
                             r'wikimedia\.org|Wallpaper Engine|HPImageArchive|installed\(', text, re.I)
            assert not leak, (target, name, leak)


def standalone(p, lite=True):
    assert p.evaluate('Core.lite') == lite
    assert p.evaluate("""() => state.kernelVersion===1 && state.full===false &&
        ['plugins','installed','active','setEnabled','setInstalled','layouts','adapters'].every(k=>!(k in Core)) &&
        typeof TablayPlugins==='undefined' && typeof RuntimeProfile==='undefined' &&
        typeof DesktopWidgets==='undefined' && typeof Wallpaper==='undefined' &&
        typeof TablayOmni==='undefined' && typeof PrivacySpace==='undefined'""")
    expect(p.locator('#clock,#pages,#directory,#pager,#nowPlaying,#multi,#quickOpen,'
                     '#pluginNav,#studioPower,#wallStop,#wallCredit,[data-plugin]')).to_have_count(0)


def start(context, url, errors):
    p = context.pages[0] if context.pages else context.new_page()
    p.set_default_timeout(5000)
    p.on('pageerror', lambda error: errors.append(str(error)))
    p.goto(url)
    p.wait_for_function('ready')
    return p


def backup(p):
    studio(p)
    p.click('#studioNav [data-section=data]')
    with p.expect_download() as event:
        p.click('#export')
    result = json.loads(event.value.path().read_text(encoding='utf-8'))
    leave_studio(p)
    return result


def restore(p, data):
    studio(p)
    p.click('#studioNav [data-section=data]')
    p.set_input_files('#backup', dict(name='Tablay.json', mimeType='application/json',
                                     buffer=json.dumps(data).encode()))
    preview = p.locator('#apply')
    expect(preview).to_be_visible()
    preview.click()
    expect(p.locator('#studio')).to_be_hidden()
    p.reload()
    p.wait_for_function('ready')


def minimal_only(p):
    if p.evaluate('Core.lite'):
        standalone(p)
    else:
        assert p.evaluate("""() => !state.full && !Core.layouts(state).length && Core.plugins.length>0 &&
            Core.plugins.every(({id}) => !feature(id) && !Core.installed(state,id) && !Core.active(state,id)) &&
            ![...document.scripts].some(el=>el.getAttribute('src')?.startsWith('plugins/'))""")
    expect(p.locator('#q')).to_be_visible()
    expect(p.locator('#clock:visible,#pages:visible,#directory:visible,#pager:visible,'
                     '#nowPlaying:visible,#multi:visible,#quickOpen:visible')).to_have_count(0)
    p.keyboard.press('Alt+m')
    assert not p.evaluate('state.full')
    desktop_menu(p)
    assert p.eval_on_selector_all('#deskMenu button:visible', 'els=>els.map(e=>e.id)') == [
        'editMode', 'settings']
    p.click('#editMode')
    p.click('#doneEditing')


def check_minimal(p, lite):
    assert p.evaluate('Core.lite') == lite
    minimal_only(p)
    studio(p)
    nav = p.eval_on_selector_all('#studioNav [data-section]', 'els=>els.map(e=>e.dataset.section)')
    expected = ['home', 'search', 'menu', 'data'] + ([] if lite else ['plugins'])
    assert nav == expected, nav
    p.click('#studioNav [data-section=home]')
    expect(p.locator('[data-section=minimal],#miniPreview')).to_have_count(0)
    p.click('[data-scene=tide]')
    p.locator('#wallBlur').press('End')
    assert p.evaluate("state.wall==='tide'&&state.wallBlur===40")
    if lite:
        clip = subprocess.check_output(['ffmpeg','-loglevel','error','-f','lavfi','-i',
            'color=c=blue:s=96x64:r=12','-t','1','-c:v','libvpx','-f','webm','pipe:1'])
        p.set_input_files('#wallFile',dict(name='test.webm',mimeType='video/webm',buffer=clip))
        expect(p.locator('#wallMedia video')).to_be_visible()
        p.reload()
        expect(p.locator('#wallMedia video')).to_be_visible()
        expect(p.locator('#wallMedia video')).to_have_js_property('readyState',4)
        assert p.evaluate("state.wallBlur===40&&!window.Wallpaper&&typeof Wallpaper==='undefined'")
        p.evaluate("settings('home')")
    p.click('#wallClear')
    p.locator('#wallBlur').press('Home')
    expect(p.locator('#layoutStyles, #mini-clock').filter(visible=True)).to_have_count(0)
    p.click('#studioNav [data-section=search]')
    if lite:
        for word in ('OmniSearch','壁纸库','Wallpaper Engine','背景音乐','时钟与日期','网页侧栏','插件'):
            p.fill('#findSetting',word)
            expect(p.locator('#settingResults [role=option]')).to_have_count(0)
            expect(p.locator('#noSetting')).to_be_visible()
        p.fill('#findSetting','')
    expect(p.locator('#engineSettings')).to_be_visible()
    expect(p.locator('#suggestSource')).to_be_visible()
    expect(p.locator('#suggestTabs, #omniSidebar, [name=desktopSearch]')).to_have_count(0)
    p.uncheck('[data-toggle=basicSuggestions]')
    leave_studio(p)
    p.fill('#q', '没有联想')
    expect(p.locator('#suggest')).to_be_hidden()
    studio(p)
    p.click('#studioNav [data-section=search]')
    p.check('[data-toggle=basicSuggestions]')
    leave_studio(p)

    p.evaluate("()=>{window.queries=[];Platform.search=async text=>window.queries.push(text)}")
    p.fill('#q', '中文搜索')
    expect(p.locator('#suggest .tab')).to_have_text('搜索联想')
    p.locator('#suggest .wordList .result').first.click()
    assert p.evaluate("queries.length===1 && queries[0].includes('中文搜索')")
    p.fill('#q', '回车搜索')
    p.press('#q', 'Escape')
    p.press('#q', 'Enter')
    assert p.evaluate('queries[1]') == '回车搜索'


@contextmanager
def lite_context(pw, target, full):
    if target == 'extension':
        with isolated(pw, target, LITE) as page:
            yield page
    else:
        # Use the same browser binary with two independent storage contexts.
        with full.browser.new_context(offline=True, viewport=VIEW, reduced_motion='reduce') as ctx:
            yield ctx, (LITE / target / 'index.html').as_uri()


def check(pw, target):
    errors = []
    with isolated(pw, target, DIST) as (ctx, url), lite_context(pw, target, ctx) as (small, lite_url):
        full = start(ctx, url, errors)
        lite = start(small, lite_url, errors)
        # Include actual catalog IDs, a nested folder and private widget settings.
        studio(full)
        full.click('#studioNav [data-section=home]')
        full.click('[data-style=tablet]')
        expect(full.locator('#pages .launch').first).to_be_visible()
        leave_studio(full)
        full.evaluate("""() => {
            state.pages[0].items[0].name='保留的网站'
            state.pages[0].items[0].bookmarkId='123'
            state.directoryWidth=880
            state.seconds=true
            state.brand.mode='google'
            draw()
        }""")
        source = backup(full)
        assert source['full'] and any('items' in item for item in source['pages'][0]['items'])
        plugin_list(full)
        for key in full.evaluate('Core.plugins.map(m=>m.id).reverse()'):
            if not full.evaluate('key=>Core.installed(state,key)', key):
                continue
            if not full.locator('#studio').is_visible():
                studio(full)
            full.click('#studioNav [data-section=plugins]')
            full.click(f'[data-uninstall={key}]')
            # Unloading a module discards its listeners, timers and global bindings.
            with full.expect_event('framenavigated', predicate=lambda frame: frame == full.main_frame):
                full.click(f'[data-confirm-remove={key}]')
            expect(full.locator(f'[data-install={key}]')).to_be_visible()
            assert full.evaluate('id=>!feature(id) && !Core.installed(state,id)', key)
        leave_studio(full)
        check_minimal(full, False)
        check_minimal(lite, True)
        assert not errors, errors

        # A fresh Lite backup has no sites and must preserve local data.
        clean = backup(lite)
        assert 'pages' not in clean and 'uninstalled' not in clean
        before = full.evaluate('state.menuItems')
        restore(full, clean)
        minimal_only(full)
        assert full.evaluate('state.menuItems') == before
        assert backup(full)['pages'] == source['pages']

        # Keep personal data across editions without reactivating removed plugins.
        restore(lite, source)
        minimal_only(lite)
        transfer = backup(lite)
        assert transfer['kernelVersion'] == 1 and transfer['full'] is False
        restore(full, transfer)
        minimal_only(full)
        for exported in (transfer, backup(full)):
            for key in ('pages', 'directoryWidth', 'seconds', 'brand', 'engineOptions'):
                assert exported[key] == source[key], key
        assert not errors, errors
    print(target, 'Full / Lite parity and backup round trip PASS')


def check_in_place(pw):
    """Upgrade the actual extension in place without exporting a backup."""
    build = """
        const {createManager}=require('./tools/plugin-manager.cjs')
        const manager=createManager({root:process.argv[1], ...require('./build.cjs')})
        manager.run({browser:'chrome',command:process.argv[2],args:[]})
    """
    errors = []
    with TemporaryDirectory(prefix='tablay-upgrade-') as temp:
        root = Path(temp).resolve()
        package = root / 'dist' / 'installed' / 'chrome'
        for step, command in enumerate(('all', 'core', 'all')):
            subprocess.run(['node', '-e', build, str(root), command], cwd=ROOT, check=True)
            with pw.chromium.launch_persistent_context(
                str(root / 'profile'), headless=True, channel='chromium', offline=True,
                viewport=VIEW, reduced_motion='reduce',
                args=[f'--disable-extensions-except={package}', f'--load-extension={package}']
            ) as ctx:
                p = start(ctx, 'chrome://newtab/', errors)
                if step == 0:
                    origin = p.evaluate('location.origin')
                    p.evaluate("()=>view(true,'tablet')")
                    expect(p.locator('#pages .launch').first).to_be_visible()
                    p.evaluate("""()=>{
                        const item=state.pages[0].items[0]
                        item.name='保留的网站'
                        item.bookmarkId='123'
                        state.seconds=true
                        state.directoryWidth=910
                        state.minimal.timeSize=82
                        draw()
                        settings('home')
                    }""")
                    p.set_input_files('#wallFile', ROOT / 'assets' / '48.png')
                    expect(p.locator('#photo')).to_be_visible()
                    source = p.evaluate('JSON.parse(saved)')
                    assert source['wall']
                else:
                    assert p.evaluate('location.origin') == origin
                    expect(p.locator('#photo')).to_be_visible()
                    restored = p.evaluate('JSON.parse(saved)')
                    for key in ('wall', 'pages', 'seconds', 'directoryWidth', 'minimal'):
                        assert restored[key] == source[key], key
                    if command == 'core':
                        standalone(p, lite=False)
                        assert not p.evaluate("'pages' in state")
                        p.click('#engine')
                        p.click('[data-engine=bing]')
                    else:
                        assert p.evaluate("feature('full') && !state.full && state.engine==='bing'")
                        p.evaluate("()=>view(true,'tablet')")
                        expect(p.locator('#pages .launch').first).to_be_visible()
                assert not errors, errors
    print('extension in-place Full / Core / Full upgrade PASS')


if __name__ == '__main__':
    check_packages()
    with sync_playwright() as pw:
        for name in sys.argv[1:] or ['edge', 'chrome', 'firefox', 'extension']:
            check(pw, name)
            if name == 'extension':
                check_in_place(pw)
