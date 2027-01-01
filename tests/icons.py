"""Isolated Chromium icon checks. All HTTPS responses are simulated locally."""
import argparse
import json
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def check(pw, folder):
    ext = folder / 'extension'
    ext.mkdir()
    # Exercise the real selected build, without booting the rest of the UI.
    subprocess.run(['node', '-e',
                    "require('./build.cjs').buildProfile({dir:process.argv[1],browser:'chrome',plugins:['bookmarks']})",
                    str(ext)], cwd=ROOT, check=True)
    scripts = ('plugins.js','core.js','land.js','boot.js','platform.js','plugins/bookmarks/access.js',
               'basic.js','common.js','site-icons.js','plugins/bookmarks/icon-handoff.js','plugins/bookmarks/icon-cache.js')
    (ext / 'basic.js').write_text('const BASIC=[];let saved=null')
    (ext / 'index.html').write_text('<!doctype html><meta charset="utf-8"><body><dialog id="modal"></dialog><button id="layoutUndo"></button><button id="layoutRedo"></button>' + ''.join(f'<script src="{s}"></script>' for s in scripts))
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
            const mark=window.mark=size=>{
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
            state.bookmarks=true
            state.enhanceIcons=true
            addIcon('small','local16.example')
        }""")
        p.wait_for_selector('#off .siteLetter')
        # Rebuilding a tile should show the fallback immediately on a known miss.
        p.evaluate("addIcon('redraw','apple.example')")
        expect(p.locator('#redraw img')).to_have_count(0)
        expect(p.locator('#redraw .siteLetter')).to_have_text('T')
        expect(p.locator('#small img')).to_have_js_property('naturalWidth', 128)
        assert not p.evaluate('sent')
        # A warmed 16px PNG must not replace a better packaged icon, even when
        # its derived bitmap happens to be stored in a 128px canvas. Prefer a
        # genuine higher-resolution local icon when one is available.
        p.evaluate("""async()=>{
            state.bookmarks=true
            state.onlineIcons=false
            state.enhanceIcons=true
            const catalog=[16,32,64,96].map(n=>({id:String(n),url:'https://local'+n+'.example/',icon:mark(n)}))
            loadCatalog(catalog,[{}])
            const items=[]
            for(const [size,prior] of [[96,16],[32,16],[64,128]]){
                const item={name:'Test',bookmarkId:'v'+size,url:'https://local'+size+'.example/private?token=secret'}
                items.push(item)
                const u=new URL(chrome.runtime.getURL('/_favicon/'))
                u.searchParams.set('pageUrl',item.url)
                u.searchParams.set('size','128')
                const {key}=await iconStore.lookup(u.href)
                await iconStore.put(key,mark(prior),prior,600000,false)
            }
            await siteIcon.prime({...state,pages:[{items}]})
            for(const n of [96,32,64])addIcon('warm'+n,'local'+n+'.example')
            const box=document.createElement('div')
            box.id='packaged'
            box.innerHTML=siteIcon({name:'Tiny',url:'https://local16.example/'})
            document.body.append(box)
            // A cold view still has to see the better original.
            const cold='https://local64.example/other'
            const u=new URL(chrome.runtime.getURL('/_favicon/'))
            u.searchParams.set('pageUrl',cold)
            u.searchParams.set('size','128')
            const {key}=await iconStore.lookup(u.href)
            await iconStore.put(key,mark(128),128,600000,false)
            const other=document.createElement('div')
            other.id='cold'
            other.innerHTML=siteIcon({name:'Local',url:cold,bookmarkId:'cold'})
            document.body.append(other)
        }""")
        for name, size in [('warm96',96),('warm32',128),('warm64',128),('packaged',128),('cold',128)]:
            expect(p.locator(f'#{name} img')).to_have_js_property('naturalWidth',size)
        # Reopening Start should immediately reuse the decoded image, even
        # for a bookmark that never entered the top-level warmup batch.
        p.evaluate("""()=>{
            window.startItem={uid:'sample',name:'Sample',url:'https://local64.example/other',bookmarkId:'cold'}
            window.startBoard=document.body.appendChild(document.createElement('div'))
            window.startSession=new AbortController()
            startBoard.id='firstBoard'
            siteIcon.renderer(startBoard,startSession.signal)(startBoard,startItem)
        }""")
        expect(p.locator('#firstBoard img')).to_have_js_property('naturalWidth',128)
        assert p.evaluate("""()=>{
            const original=startBoard.querySelector('img')
            startSession.abort()
            startBoard.remove()
            const board=document.body.appendChild(document.createElement('div'))
            const next=new AbortController()
            siteIcon.renderer(board,next.signal)(board,startItem)
            const same=board.firstChild===original&&original.complete&&original.naturalWidth===128
            next.abort()
            siteIcon.renderer(board,new AbortController().signal)(board,{...startItem,url:'https://local32.example/'})
            return same&&!board.contains(original)
        }""")
        assert not p.evaluate('sent')
        p.evaluate("""() => {
            state.bookmarks=false
            state.onlineIcons=true
            addIcon('disabled','disabled.example')
            Core.setInstalled(state,'bookmarks',false)
            addIcon('removed','removed.example')
            Core.setInstalled(state,'bookmarks',true)
            Core.setEnabled(state,'bookmarks',true)
            addIcon('large','local96.example')
            addIcon('internal','127.0.0.1')
            Platform.icons.allowed=false
            addIcon('denied','apple.example')
            Platform.icons.allowed=true
            addIcon('touch','apple.example')
            addIcon('ico','fallback.example')
            addIcon('failed','missing.example')
        }""")
        for name in ['disabled', 'removed', 'internal', 'denied', 'failed']:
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
        ctx.set_offline(True)
        p.wait_for_function('!navigator.onLine')
        p.evaluate("addIcon('offline','offline.example')")
        p.wait_for_selector('#offline .siteLetter')
        ctx.set_offline(False)
        p.wait_for_function('navigator.onLine')
        p.evaluate("""() => {
            addIcon('pending','stopped.example')
            state.onlineIcons=false
            addIcon('stopped','stopped.example')
        }""")
        for name in ['pending', 'stopped']:
            p.wait_for_selector(f'#{name} .siteLetter')
        assert requests == p.evaluate('sent')
        # A dialog can delay configuration reload. A second tab revoking
        # access must still stop requests, and a later grant cannot opt us in.
        p.evaluate("""() => {
            state.onlineIcons=true
            saved=JSON.stringify(state)
            localStorage.setItem(storeKey,saved)
            window.eventsSeen=0
            addEventListener('storage',e=>{if(e.key===storeKey)eventsSeen++})
        }""")
        other = ctx.new_page()
        other.goto('chrome://newtab/')
        other.evaluate("""() => localStorage.setItem(storeKey,JSON.stringify({...state,bookmarks:true,onlineIcons:false}))""")
        p.wait_for_function('eventsSeen===1')
        p.evaluate("addIcon('revoked','revoked.example')")
        p.wait_for_selector('#revoked .siteLetter')
        assert requests == p.evaluate('sent')
        p.evaluate("state.onlineIcons=false")
        other.evaluate("""() => localStorage.setItem(storeKey,JSON.stringify({...state,bookmarks:true,onlineIcons:true}))""")
        p.wait_for_function('eventsSeen===2')
        p.evaluate("addIcon('keptLocal','keptlocal.example')")
        p.wait_for_selector('#keptLocal .siteLetter')
        assert requests == p.evaluate('sent')
        p.evaluate("""() => {
            saved=localStorage.getItem(storeKey)
            state=JSON.parse(saved)
            addIcon('resumed','resumed.example')
        }""")
        p.wait_for_selector('#resumed .siteLetter')
        assert p.evaluate('sent.slice(-2).map(pair=>pair[0])') == [
            'https://resumed.example/apple-touch-icon.png', 'https://resumed.example/favicon.ico']
        assert not errors, errors
        print('OK: catalog, low-resolution enhancement, Chrome placeholder, HTTPS fallback and privacy')
    finally:
        ctx.close()


def compare(pw, target, folder):
    # A file fixture also runs on branded browsers that disable unpacked extensions.
    # Reuse the production resolver with the extension capability and HTTPS mocked.
    browser = pw.chromium.launch(channel='msedge' if target == 'edge' else target, headless=True)
    try:
        p = browser.new_page()
        p.set_default_timeout(4000)
        unexpected = []
        def block(route):
            unexpected.append(route.request.url)
            route.abort()
        p.route('https://**/*', block)
        p.goto((folder / 'extension' / 'index.html').as_uri())
        p.evaluate("""() => {
            Platform.extension=true
            Platform.icons.allowed=true
            state.bookmarks=true
            window.sent=[]
            const mark=n=>{
                const c=document.createElement('canvas')
                c.width=c.height=n
                const ctx=c.getContext('2d')
                ctx.fillStyle='blue'
                ctx.fillRect(1,1,n-2,n-2)
                return c.toDataURL()
            }
            const prop=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src')
            Object.defineProperty(HTMLImageElement.prototype,'src',{
                ...prop,
                set(url){
                    if(url.startsWith('https:')){
                        sent.push([url,this.referrerPolicy])
                        url=mark(128)
                    }
                    prop.set.call(this,url)
                }
            })
            const entries=[16,32,64,128].map(n=>({id:n,name:'Sample',bookmarkId:String(n),
                url:'https://size'+n+'.example/',icon:mark(n)}))
            loadCatalog(entries,[{}])
            window.showIcons=online=>{
                state.onlineIcons=online
                document.body.innerHTML=entries.map(item=>siteIcon(item)).join('')
            }
            showIcons(false)
        }""")
        def widths():
            p.wait_for_function("""() => document.images.length===4 &&
                Array.from(document.images).every(i=>i.complete && !i.hasAttribute('data-resolve'))""")
            return p.evaluate('Array.from(document.images,i=>i.naturalWidth)')
        local = widths()
        assert local == [16, 32, 64, 128] and not p.evaluate('sent')
        p.evaluate('showIcons(true)')
        p.wait_for_function('Array.from(document.images).slice(0,2).every(i=>i.naturalWidth===128)')
        online = widths()
        assert online == [128, 128, 64, 128]
        assert sorted(p.evaluate('sent')) == [
            [f'https://size{n}.example/apple-touch-icon.png', 'no-referrer'] for n in (16, 32)]
        assert not unexpected, unexpected
        print(target, browser.version, 'local', local, 'online', online, 'requests 0/2, failures 0/0')
    finally:
        browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('targets', nargs='*', help='Optional branded browsers: chrome edge')
    args = parser.parse_args()
    with TemporaryDirectory(prefix='tablay-icons-') as temp, sync_playwright() as playwright:
        check(playwright, Path(temp))
        for target in args.targets:
            if target not in ('chrome', 'edge'):
                parser.error('Expected chrome or edge')
            compare(playwright, target, Path(temp))
