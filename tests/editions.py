"""Offline Full / Lite parity tests. Build both editions before running this file."""
import json
import re
import sys
from contextlib import contextmanager

from integration import (ROOT, VIEW, desktop_menu, expect, isolated, leave_studio,
                         plugin_list, studio, sync_playwright)


DIST = ROOT / 'dist'
LITE = DIST / 'lite'
SUGGEST_HOSTS = {'https://api.bing.com/*', 'https://suggestqueries.google.com/*',
                 'https://suggestion.baidu.com/*'}
CORE_SCRIPTS = {'paper-media.js','app.js', 'basic.js', 'brand.js', 'common.js', 'core.js', 'engines.js',
                'land.js', 'menu.js', 'minimal.js', 'platform.js', 'plugins.js',
                'studio.js', 'widgets.js', 'suggestions.js'}


def check_packages():
    for target in ('chrome', 'edge', 'firefox'):
        root = LITE / target
        manifest = json.loads((root / 'manifest.json').read_text(encoding='utf-8'))
        assert manifest['permissions'] == ['search'], manifest
        assert set(manifest.get('optional_host_permissions', [])) <= SUGGEST_HOSTS
        for key in ('background', 'content_scripts', 'optional_permissions',
                    'web_accessible_resources', 'host_permissions'):
            assert not manifest.get(key), (target, key)
        html = (root / manifest['chrome_url_overrides']['newtab']).read_text(encoding='utf-8')
        assert 'data-edition="lite"' in html
        scripts = set(re.findall(r'<script[^>]*src="([^"]+)"', html))
        assert scripts <= CORE_SCRIPTS, scripts - CORE_SCRIPTS
        for path in root.rglob('*'):
            if path.suffix in {'.js', '.mjs', '.wasm'}:
                assert path.relative_to(root).as_posix() in CORE_SCRIPTS, path
        assert not (root / 'omni').exists()
        assert not list(root.rglob('wallpaper.*'))
        assert 'paper-media.js' in html and 'paper-media.css' in html
        assert not any(x in (root/'paper-media.js').read_text(encoding='utf8') for x in ('wikimedia.org','Wallpaper Engine','HPImageArchive'))
        assert 'wallpaper.js' not in html and 'wallpaper.css' not in html
        assert not (root / 'plugin-catalog.json').exists()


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
    if not preview.is_visible():
        p.wait_for_function("document.querySelector('#apply') || document.body.innerText.includes('无法导入')")
    assert preview.is_visible(), p.locator('dialog[open]').all_inner_texts()
    preview.click()
    expect(p.locator('#studio')).to_be_hidden()
    p.reload()
    p.wait_for_function('ready')


def minimal_only(p):
    assert p.evaluate("""() => !state.full && !Core.layouts(state).length &&
        Core.plugins.every(({id}) => !Core.installed(state,id) && !Core.active(state,id))""")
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
        import subprocess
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
            expect(p.locator('#studioNav [data-section]')).to_have_count(0)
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
        for key in full.evaluate('Core.plugins.map(m=>m.id)'):
            full.click(f'[data-uninstall={key}]')
            full.click(f'[data-confirm-remove={key}]')
        leave_studio(full)
        full.reload()
        full.wait_for_function('ready')
        check_minimal(full, False)
        check_minimal(lite, True)
        assert not errors, errors

        # Keep personal data across editions without reactivating removed plugins.
        restore(lite, source)
        minimal_only(lite)
        assert lite.evaluate("Core.plugins.every(m=>!Core.setInstalled(state,m.id,true))")
        transfer = backup(lite)
        restore(full, transfer)
        minimal_only(full)
        for exported in (transfer, backup(full)):
            for key in ('pages', 'directoryWidth', 'seconds', 'brand', 'engineOptions'):
                assert exported[key] == source[key], key
        assert not errors, errors
    print(target, 'Full / Lite parity and backup round trip PASS')


if __name__ == '__main__':
    check_packages()
    with sync_playwright() as pw:
        for name in sys.argv[1:] or ['edge', 'chrome', 'firefox', 'extension']:
            check(pw, name)
