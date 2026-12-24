"""Isolated Chromium icon checks. All HTTPS responses are simulated locally."""
import json
import shutil
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def check(pw, folder):
    ext = folder / 'extension'
    ext.mkdir()
    manifest = dict(name='Icon test', version='1', manifest_version=3,
                    permissions=['favicon'], chrome_url_overrides={'newtab': 'index.html'})
    (ext / 'manifest.json').write_text(json.dumps(manifest))
    scripts = ('core.js', 'platform.js', 'basic.js', 'common.js', 'site-icons.js')
    for script in scripts:
        if script != 'basic.js':
            shutil.copyfile(ROOT / 'src' / script, ext / script)
    (ext / 'basic.js').write_text('const BASIC=[]')
    (ext / 'index.html').write_text('<body>' + ''.join(f'<script src="{s}"></script>' for s in scripts))
    ctx = pw.chromium.launch_persistent_context(
        str(folder / 'profile'), channel='chromium', headless=True,
        args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}'])
    errors = []
    try:
        p = ctx.new_page()
        p.set_default_timeout(4000)
        p.on('pageerror', lambda error: errors.append(str(error)))
        p.goto('chrome://newtab/')
        p.evaluate("""() => {
            window.addIcon = (id,host) => {
                const box=document.createElement('div')
                box.id=id
                box.innerHTML=siteIcon({name:'Test',bookmarkId:id,url:'https://'+host+'/private?token=secret'})
                document.body.append(box)
            }
            const mark=size=>{
                const c=document.createElement('canvas')
                c.width=c.height=size
                const ctx=c.getContext('2d')
                ctx.fillStyle='blue'
                ctx.fillRect(1,1,size-2,size-2)
                ctx.fillStyle='yellow'
                ctx.fillRect(4,4,5,5)
                return c.toDataURL()
            }
            window.sent=[]
            const prop=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src')
            Object.defineProperty(HTMLImageElement.prototype,'src',{
                ...prop,
                set(url){
                    if(url.startsWith('https:')){
                        sent.push([url,this.referrerPolicy])
                        url=['https://apple.example/apple-touch-icon.png',
                            'https://fallback.example/favicon.ico'].includes(url)?mark(180):'data:,'
                    }
                    prop.set.call(this,url)
                }
            })
            loadCatalog([16,96].map(n=>({id:n,url:'https://local'+n+'.example/',icon:mark(n)})),[{}])
            state.onlineIcons=false
            addIcon('off','apple.example')
            state.enhanceIcons=true
            addIcon('small','local16.example')
        }""")
        p.wait_for_selector('#off .siteLetter')
        expect(p.locator('#small img')).to_have_js_property('naturalWidth', 128)
        assert not p.evaluate('sent')
        p.evaluate("""() => {
            state.onlineIcons=true
            addIcon('large','local96.example')
            addIcon('internal','127.0.0.1')
            Platform.icons.allowed=false
            addIcon('denied','apple.example')
            Platform.icons.allowed=true
            addIcon('touch','apple.example')
            addIcon('ico','fallback.example')
            addIcon('failed','missing.example')
        }""")
        for name in ['internal', 'denied', 'failed']:
            p.wait_for_selector(f'#{name} .siteLetter')
        for name, width in [('large', 96), ('ico', 180), ('touch', 180)]:
            expect(p.locator(f'#{name} img')).to_have_js_property('naturalWidth', width)
        requests = p.evaluate('sent')
        assert sorted(requests) == sorted([
            [f'https://{host}.example/{path}', 'no-referrer']
            for host in ['apple', 'fallback', 'missing']
            for path in ['apple-touch-icon.png', 'favicon.ico']
            if host != 'apple' or path != 'favicon.ico'
        ]), requests
        assert not errors, errors
        print('OK: catalog, low-resolution enhancement, Chrome placeholder, HTTPS fallback and privacy')
    finally:
        ctx.close()


if __name__ == '__main__':
    with TemporaryDirectory(prefix='tablay-icons-') as temp, sync_playwright() as playwright:
        check(playwright, Path(temp))
