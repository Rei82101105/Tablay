"""Exercise the real browser permission and file: directory listing against generated media only."""
import json
import shutil
import sys
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright, expect
from wallpaper_local import ROOT, wait, scene_files


def check(pw, target, build):
    with TemporaryDirectory(prefix="Tablay Steam 授权 ") as scratch:
        root=Path(scratch)
        if sys.platform=='darwin':
            base='file:///Users/'
            library=root/'Users'
            workshop=library/'Test #1/Library/Application Support/WallpaperMachine/Library'
            workshop.mkdir(parents=True)
            (library/'Shared').mkdir()
        else:
            base='file:///D:/Steam/'
            library=root/'Steam'
            workshop=library/'steamapps/workshop/content/431960'
            workshop.mkdir(parents=True)
            (library/'steamapps/libraryfolders.vdf').write_text('"libraryfolders"\n{\n"path" "D:\\\\Steam"\n}')
        scene_files(workshop/'1', True)
        scene_files(workshop/'2', False)
        movie=workshop/'3'
        movie.mkdir()
        name='海边 #1.webm'
        (movie/'project.json').write_text(json.dumps(dict(title='Test film',type='video',file=name)))
        subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','color=c=blue:s=1280x720:r=12',
                        '-an','-t','1','-c:v','libvpx','-deadline','realtime',str(movie/name)],check=True)
        image=workshop/'4'
        image.mkdir()
        (image/'project.json').write_text(json.dumps(dict(title='Test picture',type='image',file='test.png')))
        shutil.copyfile(build/'128.png',image/'test.png')
        ext=root/'Tablay'
        shutil.copytree(build,ext)
        manifest=json.loads((ext/'manifest.json').read_bytes())
        assert 'nativeMessaging' not in manifest.get('permissions',[])+manifest.get('optional_permissions',[])
        assert 'file:///*' in manifest['optional_host_permissions']
        assert 'file:///*' not in manifest.get('host_permissions',[])
        # Map the fixed discovery entry points to this disposable tree before any
        # application code runs. Reject every other local path, including on reload.
        fixture=r"""
        (()=>{
         const real=window.fetch
         window.fileLog=[]
         window.fetch=(url,opts)=>{
          if(!String(url).startsWith('file:'))return real(url,opts)
          fileLog.push([url,opts.headers?.Range||''])
          const base=BASE
          if(!url.startsWith(base))return Promise.reject(Error('No such library'))
          return real(ROOT+'/'+url.slice(base.length),opts)
         }
        })()
        """.replace('BASE',json.dumps(base)).replace('ROOT',json.dumps(library.as_uri()))
        (ext/'fixture.js').write_text(fixture,encoding='utf-8')
        html=ext/'index.html'
        html.write_text(html.read_text(encoding='utf-8').replace('<script src="plugins.js">',
            '<script src="fixture.js"></script><script src="plugins.js">'),encoding='utf-8')
        assert 'fixture.js' in html.read_text(encoding='utf-8')
        channel='msedge' if target=='edge' else 'chromium'
        ctx=pw.chromium.launch_persistent_context(str(root/'profile'),channel=channel,headless=True,
             viewport={'width':1120,'height':780},offline=True,reduced_motion='no-preference',
             args=['--disable-extensions-except='+str(ext),'--load-extension='+str(ext),'--enable-unsafe-swiftshader'])
        errors=[]
        try:
            p=ctx.new_page()
            p.set_default_timeout(12000)
            p.on('pageerror',lambda e:errors.append(str(e)[:100]))
            p.goto(target+'://newtab/')
            wait(p,'typeof ready!=="undefined" && ready')
            p.evaluate("settings('wallengine')")
            expect(p.locator('#weAuto')).to_have_text('自动查找壁纸')
            expect(p.locator('#weExtras')).to_be_hidden()
            assert p.evaluate("fileLog.length===0")
            expect(p.locator('#weConnect,#weInstructions,#weGuide,#weOriginal,.weConnect')).to_have_count(0)
            expect(p.locator('#weManage')).to_be_hidden()
            p.evaluate("""() => {
                window.requestSteam=SteamWallpapers.request
                SteamWallpapers.request=async()=>false
            }""")
            p.click('#weAuto')
            expect(p.locator('#wallProject')).to_be_visible()
            assert p.evaluate("fileLog.length===0")
            p.evaluate("()=>{ SteamWallpapers.request=window.requestSteam }")
            p.click('#weAuto')
            expect(p.locator('#weGrid .weTile')).to_have_count(4)
            assert p.evaluate("SteamWallpapers.access()")=='allowed'
            if sys.platform=='darwin':
                assert p.evaluate("fileLog.every(([url])=>url==='file:///Users/'||url.startsWith('file:///Users/Test%20%231/Library/Application%20Support/WallpaperMachine/Library/'))")
            assert not p.evaluate("fileLog.some(([url])=>url.endsWith('.webm'))")
            for title in ['Test picture','Blue packet','Blue loose','Test film']:
                p.locator('#weGrid .weTile').filter(has_text=title).click()
                wait(p,"s=>PaperMedia.record?.label===s||$('#wallNote')?.classList.contains('bad')",title)
                assert p.evaluate("PaperMedia.record?.label")==title,p.locator('#wallNote').inner_text()
            wait(p,"document.querySelector('video.weOn')?.videoWidth===1280")
            assert p.evaluate("fileLog.filter(([url])=>url.endsWith('.webm')).every(([,range])=>range.startsWith('bytes='))")
            assert p.evaluate("PaperMedia.record.project.ref.root.startsWith('steam:')")
            # Exercise the save path with an in-memory destination, never the user's Downloads.
            p.evaluate("""() => {
                window.savedParts=[]
                window.showSaveFilePicker=async({suggestedName})=>{
                    window.suggested=suggestedName
                    return {createWritable:async()=>({
                        write:async chunk=>savedParts.push(chunk),
                        close:async()=>{window.saved=new Blob(savedParts).size},
                        abort:async()=>{window.aborted=true}
                    })}
                }
            }""")
            p.click('#weSave')
            wait(p,'window.saved>0')
            assert p.evaluate('window.suggested')==name
            assert p.evaluate('window.saved')==(movie/name).stat().st_size
            assert p.evaluate("fileLog.filter(([url])=>url.endsWith('.webm')).every(([,range])=>range.startsWith('bytes='))")
            p.evaluate("""()=>{ window.showSaveFilePicker=async()=>{throw new DOMException('cancelled','AbortError')} }""")
            p.click('#weSave')
            expect(p.locator('#weSave')).to_be_enabled()
            assert not p.evaluate("$('#wallNote')?.classList.contains('bad')")
            for w in [390,720,1120]:
                p.set_viewport_size({'width':w,'height':780})
                assert p.evaluate("$('#wallWEPanel').scrollWidth<=$('#wallWEPanel').clientWidth+1")
            p.reload()
            wait(p,"typeof ready!=='undefined'&&ready&&document.querySelector('video.weOn')?.videoWidth===1280")
            p.evaluate("settings('wallengine')")
            expect(p.locator('#weGrid .weTile')).to_have_count(4)
            expect(p.locator('#weManage')).to_have_accessible_name('管理目录')
            p.click('#weManage')
            p.click('#weDisable')
            expect(p.locator('#weAuto')).to_have_text('自动查找壁纸')
            expect(p.locator('#weGrid .weTile')).to_have_count(0)
            expect(p.locator('video.wePlayer')).to_have_count(0)
            expect(p.locator('#wallKind')).to_contain_text('静态预览')
            assert p.evaluate('SteamWallpapers.access()')=='prompt'
            expect(p.locator('#weConnect,#weInstructions,#weGuide,#weOriginal,.weConnect')).to_have_count(0)
            expect(p.locator('#weManage')).to_be_hidden()
            assert not errors,errors
            print(target,'optional file permission, discovery, playback, reload and revocation OK',flush=True)
        finally:
            ctx.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        for name in sys.argv[1:] or ['edge','chrome']:
            check(pw,name,ROOT/'dist/store'/name)
