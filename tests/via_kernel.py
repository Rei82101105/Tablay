"""Build Via without any host files, then exercise both offline formats on mobile Edge."""
import json
import re
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
STORE = 'tablay.config.v1'


def build(temp):
    shutil.copytree(ROOT / 'kernel', temp / 'kernel')
    shutil.copytree(ROOT / 'assets/wordmarks', temp / 'assets/wordmarks')
    (temp / 'via').mkdir()
    for name in ('package.json', 'via-build.cjs', 'via/userscript.template.js',
                 'assets/Tablay-Original.svg', 'assets/icon-license.txt'):
        shutil.copy2(ROOT / name, temp / name)
    for file in (ROOT / 'via').glob('kernel*'):
        shutil.copy2(file, temp / 'via' / file.name)
    for name in ('plugins', 'src', 'tools', 'assets/targets.json', 'assets/groups.json'):
        assert not (temp / name).exists()
    subprocess.run(['node', 'via-build.cjs', '--core'], cwd=temp, check=True)
    api = temp / 'api'
    subprocess.run(['node', '-e', """
        const {buildVia}=require('./via-build.cjs')
        buildVia({dir:process.argv[1],plugins:[]})
        const assert=require('node:assert/strict')
        for(const plugins of [['--core','clock'],['omni'],['clock','clock'],'clock'])
            assert.throws(()=>buildVia({dir:process.argv[1],plugins}))
        // Capture the URI locally, without invoking an external protocol handler.
        const code=require('node:fs').readFileSync('via/kernel-platform.js','utf8')
        let url
        require('node:vm').runInNewContext(code+"\\nPlatform.search('中文 C++ &')",
            {ViaWordmarks:{}, location:{assign:s=>{url=s}}})
        assert.equal(url,'via://search?q='+encodeURIComponent('中文 C++ &'))
    """, str(api)], cwd=temp, check=True)
    cli = temp / 'dist' / 'via-core'
    assert {p.name for p in cli.iterdir()} == {
        'Tablay.html', 'Tablay.user.js', 'README.md', 'icon-license.txt', 'wordmark-sources.txt'}
    for file in cli.iterdir():
        assert file.read_bytes() == (api / file.name).read_bytes()
    for file in ('Tablay.html', 'Tablay.user.js'):
        source = (cli / file).read_text(encoding='utf8')
        source = re.sub(r'data:image/[\w+.-]+;base64,[\w+/=]+', '', source)
        assert 'via://search?q=' in source
        assert not re.search(r'TablayBundle|RuntimeProfile|TablayPlugins|registerPlugin|'
                             r'pluginNav|desktopWidgets|desktopHost|core\.plugins|wallStop|'
                             r'openLibrary|privateHost|OmniSearch|miniClock|nowPlaying|'
                             r'TARGET_INDEX|__SHELL__|__APP__|{{(head|scripts|edition|version)}}', source, re.I), file
        assert not re.search(r'<script[^>]+src=|<link rel="stylesheet"', source)
    return cli


def inject(p, code, data):
    p.goto('about:blank#tablay')
    p.evaluate("""data=>{
        window.kv=data
        window.GM_getValue=(key,fallback)=>kv[key]??fallback
        window.GM_setValue=(key,value)=>{kv[key]=value}
        window.GM_deleteValue=key=>{delete kv[key]}
    }""", data)
    p.evaluate(code)


def open_menu(p):
    touch = p.context.new_cdp_session(p)
    try:
        touch.send('Input.dispatchTouchEvent', dict(type='touchStart', touchPoints=[dict(x=12, y=75)]))
        expect(p.locator('#deskMenu')).to_be_visible()
        touch.send('Input.dispatchTouchEvent', dict(type='touchEnd', touchPoints=[]))
    finally:
        touch.detach()


def back(p):
    p.wait_for_function('!!window.watcher')
    p.evaluate('()=>{const w=watcher;window.watcher=null;w.onclose()}')


def check(browser, folder, script):
    errors, requests = [], []
    code = (folder / 'Tablay.user.js').read_text(encoding='utf8')
    url = (folder / 'Tablay.html').as_uri()
    with browser.new_context(offline=True, is_mobile=True, has_touch=True,
                             viewport={'width': 390, 'height': 844}, reduced_motion='reduce') as ctx:
        ctx.set_default_timeout(5000)
        ctx.add_init_script("""window.CloseWatcher=class{
            constructor(){window.watcher=this}
            destroy(){if(window.watcher===this)window.watcher=null}
        }""")
        ctx.on('page', lambda page: page.on('pageerror', lambda err: errors.append(err.stack)))
        ctx.on('request', lambda req: requests.append(req.url[:150])
               if req.url != url and not req.url.startswith(('blob:', 'data:')) else None)
        p = ctx.new_page()
        if script:
            p.goto('about:blank#unrelated')
            p.evaluate(code)
            expect(p.locator('#q')).to_have_count(0)
            inject(p, code, {})
        else:
            p.goto(url)
            assert p.evaluate("ready && !('plugins' in Core) && typeof RuntimeProfile==='undefined'")
        expect(p.locator('body.painted #q')).to_be_visible()
        expect(p.locator('#cornerSettings,#clock,#pages,#directory,#bookmarks,#multi,'
                         '#nowPlaying,#folderLayer,#pluginNav')).to_have_count(0)
        p.fill('#q', 'ff')
        expect(p.locator('.wordLine .result').first).to_have_text('FFmpeg')
        expect(p.locator('#suggest .provider')).to_have_text('本地联想')
        back(p)
        expect(p.locator('#suggest')).to_be_hidden()
        p.fill('#q', '')
        p.locator('#engine').tap()
        expect(p.locator('#engineRow [data-engine]')).to_have_count(6)
        p.locator('[data-engine=bing]').tap()
        open_menu(p)
        p.locator('#settings').tap()
        nav = p.locator('#studioNav [data-section]')
        assert nav.evaluate_all('buttons=>buttons.map(b=>b.dataset.section)') == ['home', 'search', 'menu', 'data']
        expect(p.locator('[name=pinSettings]')).to_have_count(0)
        p.set_input_files('#wallFile', ROOT / 'assets' / '48.png')
        expect(p.locator('#photo')).to_be_visible()
        p.locator('[data-section=search]').tap()
        expect(p.locator('#suggestSource')).to_have_count(0)
        p.select_option('#suggestRows', '4')
        p.locator('#editSearch').tap()
        p.locator('#editWidgets').tap()
        p.locator('[data-widget=brand]').tap()
        p.locator('[data-mark=google]').tap()
        expect(p.locator('#brand img')).to_be_visible()
        assert p.locator('#brand img').get_attribute('src').startswith('data:image/svg+xml;base64,')
        back(p)
        expect(p.locator('#doneEditing')).to_be_hidden()
        if script:
            p.evaluate(code)
            storage = p.evaluate('kv')
            state = json.loads(storage[STORE])
            assert state['bg'].startswith('data:image/png;base64,')
            p.close()
            p = ctx.new_page()
            inject(p, code, storage)
        else:
            state = p.evaluate('JSON.parse(saved)')
            assert state['wall'] and 'bg' not in state
            p.reload()
        assert state['kernelVersion'] == 1 and not state['full']
        assert state['engine'] == 'bing' and state['suggestRows'] == 4
        expect(p.locator('#q')).to_have_attribute('placeholder', 'Bing')
        expect(p.locator('#photo')).to_be_visible()
        expect(p.locator('#brand img')).to_be_visible()
        assert p.locator('#brand img').evaluate('img=>img.complete && img.naturalWidth>0')
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        assert not errors, errors
        assert not requests, requests
    print('Via', 'user script' if script else 'HTML', 'standalone mobile controls and persistence PASS')


if __name__ == '__main__':
    with TemporaryDirectory(prefix='tablay-via-core-') as directory:
        package = build(Path(directory))
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel='msedge', headless=True)
            for userscript in (False, True):
                check(browser, package, userscript)
            browser.close()
