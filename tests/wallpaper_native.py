"""Optional Windows test. Run with --live to use an already-running Wallpaper Engine.

Uses an isolated Edge profile and an exact-origin temporary registration. Never
uses the user's extension settings or switches the Windows desktop wallpaper.
"""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
from uuid import uuid4

from playwright.sync_api import sync_playwright, expect
from integration import ROOT


def test_library(page, total, live, screens, video_title=None, clip=False):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(12000)
    expect(page.locator('body.painted')).to_be_attached()
    page.evaluate("settings('home')")
    page.click('#wallQuickProjects')
    expect(page.locator('#weRescan')).to_be_enabled(timeout=60000)
    assert not page.locator('#weCopy').is_visible(), page.locator('#weMessage').inner_text()
    tiles = page.locator('#weGrid .weTile')
    expect(tiles).to_have_count(total)
    print('Edge connected to native host, projects', total, flush=True)
    if total:
        if page.locator('#weGrid .weTile').first.evaluate('el=>el.project.cover'):
            expect(page.locator('#weGrid .weTile').first.locator('img')).to_be_visible()
        for width in [1440, 920, 520, 390, 320]:
            page.set_viewport_size(dict(width=width, height=900 if width > 520 else 760))
            page.wait_for_timeout(360)
            assert page.evaluate('content.scrollWidth<=content.clientWidth+1'), width
            assert page.locator('#wallWEPanel').evaluate('el=>el.scrollWidth<=el.clientWidth+1'), width
            if screens and width in (1440,390):
                page.screenshot(path=str(ROOT / ('dist/screens/we-projects-%s.png' % width)))
        page.set_viewport_size(dict(width=1440, height=900))
        page.fill('#weSearch','No results %400001')
        expect(tiles).to_have_count(0)
        expect(page.locator('#weEmpty')).to_be_visible()
        page.fill('#weSearch','')
        expect(tiles).to_have_count(total)
    if video_title:
        page.fill('#weSearch',video_title)
        card=tiles.first
        expect(card).to_be_visible()
        expected=card.evaluate('b=>b.project.movieSize')
        # Starting the same item twice must leave the newest action in charge.
        card.evaluate('b=>{b.click();b.click()}')
        video=page.locator('#wallMedia video')
        expect(video).to_be_visible(timeout=28000)
        expect(page.locator('#wallKind')).to_contain_text('原视频播放')
        expect(page.locator('#weSave')).to_be_visible()
        assert video.evaluate("""async v=>{
            const poster=await createImageBitmap(PaperMedia.record.blob)
            try{return poster.width===v.videoWidth && poster.height===v.videoHeight}
            finally{poster.close()}
        }""")
        print('Video / poster pixels',video.evaluate('v=>[v.videoWidth,v.videoHeight]'),flush=True)
        assert video.evaluate("v=>v.loop&&v.muted&&!v.paused&&v.videoWidth>0")
        page.click('#wallPause')
        expect(page.locator('#wallKind')).to_contain_text('已暂停')
        assert video.evaluate("v=>v.paused")
        page.click('#wallPause')
        expect(page.locator('#wallKind')).to_contain_text('原视频播放')
        page.reload()
        expect(page.locator('body.painted')).to_be_attached()
        page.evaluate("settings('wallengine')")
        expect(page.locator('#wallKind')).to_contain_text('原视频播放',timeout=28000)
        expect(page.locator('#wallWEPanel')).to_be_visible()
        expect(page.locator('#weRescan')).to_be_enabled(timeout=60000)
        page.select_option('#weOrder','used')
        expect(tiles.first).to_have_attribute('aria-pressed','true')
        page.select_option('#weOrder','name')
        print('Original video, pause/resume, restore and recent order OK',expected,flush=True)
        page.click('#wallClear')
        expect(video).to_have_count(0)
    if clip:
        title=tiles.evaluate_all('buttons=>buttons.find(b=>b.project.clip)?.project.title')
        assert title is not None, 'No scene with an embedded MP4'
        # Exercise fallback without stopping the user's running engine.
        page.evaluate("""()=>{
            const fn=WallpaperEngine.scan
            WallpaperEngine.scan=async(...args)=>({...await fn(...args),running:false})
            window.restoreScanner=()=>{WallpaperEngine.scan=fn}
        }""")
        page.click('#weRescan')
        expect(page.locator('#weRescan')).to_be_enabled(timeout=60000)
        page.fill('#weSearch',title)
        tiles.first.click()
        expect(page.locator('#wallKind')).to_contain_text('场景视频 · 原视频播放',timeout=28000)
        expect(page.locator('#weSave')).to_be_visible()
        page.click('#wallClear')
        page.evaluate("restoreScanner()")
        page.fill('#weSearch','')
        page.click('#weRescan')
        expect(page.locator('#weRescan')).to_be_enabled(timeout=60000)
        print('Embedded MP4 fallback OK',flush=True)
    if live:
        for title in ['Deep Space','CORSAIR Collection']:
            page.fill('#weSearch',title)
            button = tiles.filter(has_text=title).first
            button.click()
            expect(page.locator('#wallName')).to_have_text(title, timeout=26000)
            expect(page.locator('#wallKind')).to_contain_text('实时播放',timeout=26000)
            expect(button).to_have_attribute('aria-pressed','true')
            assert page.evaluate('document.querySelector("#photo").src.startsWith("data:image/jpeg")')
            print('Live wallpaper',title,flush=True)
            if title=='Deep Space':
                page.evaluate("""()=>{
                    const img=document.querySelector('#photo'), first=img.src
                    const check=new MutationObserver(()=>{
                        if (img.src===first) return
                        check.disconnect()
                        img.dataset.updated='true'
                    })
                    check.observe(img,{attributes:true, attributeFilter:['src']})
                }""")
                expect(page.locator('#photo')).to_have_attribute('data-updated','true')
                # A detailed UHD frame exceeds one native message. Check decoded pixels.
                for w,h in [(3840,2160),(1273,741),(1440,900)]:
                    page.set_viewport_size(dict(width=w,height=h))
                    pixels=page.evaluate('wallpaperPixels()')
                    photo=page.locator('#photo')
                    for attr,key in [('naturalWidth','width'),('naturalHeight','height')]:
                        expect(photo).to_have_js_property(attr,pixels[key],timeout=16000)
                    print('Live decoded frame',pixels,flush=True)
                page.click('#wallPause')
                expect(page.locator('#wallKind')).to_contain_text('已暂停')
                page.click('#wallPause')
                expect(page.locator('#wallKind')).to_contain_text('实时播放',timeout=26000)
                page.reload()
                expect(page.locator('body.painted')).to_be_attached()
                page.evaluate("settings('wallengine')")
                expect(page.locator('#wallKind')).to_contain_text('实时播放',timeout=26000)
                expect(page.locator('#wallWEPanel')).to_be_visible()
                expect(page.locator('#weRescan')).to_be_enabled(timeout=60000)
        page.click('#wallClear')
        expect(page.locator('#photo')).to_be_hidden()
    assert not errors, errors


def main():
    import winreg
    parser = argparse.ArgumentParser()
    parser.add_argument('--live', action='store_true')
    parser.add_argument('--screens', action='store_true')
    parser.add_argument('--standalone', action='store_true', help='install only the Wallpaper Engine plugin')
    parser.add_argument('--video', help='test a specific locally installed MP4 title')
    parser.add_argument('--clip', action='store_true', help='test the first embedded MP4')
    args=parser.parse_args()
    exe=ROOT/'dist/wallpaper-engine/TablayWallpaper.exe'
    summary=json.loads(subprocess.check_output([str(exe),'--check']))
    if args.live:
        assert summary['running'], 'Please start Wallpaper Engine first'
    with tempfile.TemporaryDirectory(prefix='tablay-wallpaper-') as tmp, sync_playwright() as pw:
        folder=Path(tmp).resolve()
        ext=folder/'extension'
        if args.standalone:
            ext.mkdir()
            subprocess.run(['node', '-e', "require('./build.cjs').buildProfile({dir:process.argv[1],"
                            "browser:'edge',plugins:['wallengine']})",str(ext)], cwd=ROOT,check=True)
            assert not (ext/'plugins/wallpaper').exists()
        else:
            shutil.copytree(ROOT/'dist/edge',ext)
        manifest_path=ext/'manifest.json'
        manifest=json.loads(manifest_path.read_bytes())
        manifest['optional_permissions'].remove('nativeMessaging')
        manifest['permissions'].append('nativeMessaging')
        manifest_path.write_text(json.dumps(manifest),encoding='utf-8')
        test_name='io.tablay.wallpaper.test_'+uuid4().hex
        script=ext/'plugins/wallengine/engine.js'
        script.write_text(script.read_text(encoding='utf-8').replace("'io.tablay.wallpaper'",repr(test_name)),encoding='utf-8')
        digest=hashlib.sha256(str(ext).encode('utf-16le')).hexdigest()[:32]
        ext_id=''.join(chr(97+int(n,16)) for n in digest)
        native=folder/'test.json'
        native.write_text(json.dumps(dict(name=test_name,type='stdio',path=str(exe),description='Tablay test',
                                        allowed_origins=['chrome-extension://'+ext_id+'/'])),encoding='utf-8')
        key_path='Software\\Microsoft\\Edge\\NativeMessagingHosts\\'+test_name
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER,key_path) as key:
            winreg.SetValueEx(key,'',0,winreg.REG_SZ,str(native))
        try:
            ctx=pw.chromium.launch_persistent_context(str(folder/'profile'),channel='msedge',headless=True,
                offline=True,viewport={'width':1440,'height':900},reduced_motion='no-preference',
                ignore_default_args=['--disable-extensions'],args=[f'--load-extension={ext}'])
            try:
                page=ctx.pages[0]
                page.goto('chrome-extension://'+ext_id+'/index.html')
                if args.standalone:
                    page.wait_for_function('ready')
                    assert page.evaluate("Core.plugins.map(p=>p.id)") == ['wallengine']
                    assert not page.evaluate("typeof Wallpaper!=='undefined'")
                test_library(page,summary['count'],args.live,args.screens,args.video,args.clip)
            finally:
                ctx.close()
        finally:
            winreg.DeleteKey(winreg.HKEY_CURRENT_USER,key_path)
    print('Native messaging library OK')


if __name__=='__main__':
    main()
