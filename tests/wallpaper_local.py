"""Play generated local projects in isolated browser profiles and restore older posters."""
import base64
import json
from pathlib import Path
import struct
import subprocess
import sys
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]

def wait(page,check,arg=None):
    # Use the same precompiled predicate on subsequent frames under MV3 CSP.
    return page.evaluate("""arg=>new Promise((resolve,reject)=>{
        const predicate=CHECK
        const deadline=performance.now()+12000
        function tick(){
            if(predicate(arg))resolve(true)
            else if(performance.now()>deadline)reject(Error('Timeout waiting for '+predicate))
            else requestAnimationFrame(tick)
        }
        tick()
    })""".replace('CHECK','('+check+')' if check.startswith('s=>') else '()=>('+check+')'),arg)

def scene_files(folder, packed):
    folder.mkdir()
    name='Blue packet' if packed else 'Blue loose'
    settings=dict(light=dict(type='slider',text='亮度',value=.5,min=0,max=1,step=.1))
    (folder/'project.json').write_text(json.dumps(dict(type='scene',title=name,file='scene.json',general=dict(properties=settings))))
    body = json.dumps(dict(general=dict(orthogonalprojection=dict(width=640,height=360),
                                         clearenabled=True,clearcolor='0.04 0.25 0.78'),objects=[])).encode()
    if packed:
        (folder/'scene.pkg').write_bytes(struct.pack('<I8sII10sII',8,b'PKGV0001',1,10,b'scene.json',0,len(body))+body)
    else:
        (folder/'scene.json').write_bytes(body)

def movies(p,folder,target):
    # Origin-private temporary handles exercise the same file and IndexedDB
    # code as showDirectoryPicker without touching any user folder.
    movie=folder/'sample.webm'
    subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','color=c=blue:s=1280x720:r=12',
                    '-an','-t','1','-c:v','libvpx','-deadline','realtime',str(movie)],check=True)
    p.evaluate("""async encoded=>{
        const root=await navigator.storage.getDirectory()
        const library=await root.getDirectoryHandle('myprojects',{create:true})
        for(const name of ['Film A','Film B','Film C']){
            const dir=await library.getDirectoryHandle(name,{create:true})
            async function write(key,blob){
                const file=await dir.getFileHandle(key,{create:true})
                const w=await file.createWritable()
                await w.write(blob);await w.close()
            }
            await write('project.json',JSON.stringify({type:'video',file:'clip.webm',title:name}))
            await write('clip.webm',Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)))
        }
        window.showDirectoryPicker=async()=>library
    }""",base64.b64encode(movie.read_bytes()).decode())
    p.click('#wallProject')
    expect(p.locator('#weGrid .weTile').filter(has_text='Film')).to_have_count(3)
    # Exercise the drop handler in the temporary browser, including the
    # same directory twice and a simulated grant that needs refreshing.
    p.evaluate("""async()=>{
        const library=await showDirectoryPicker()
        const root=await navigator.storage.getDirectory()
        const extra=await root.getDirectoryHandle('Second',{create:true})
        const dataTransfer={items:[library,extra,library].map(handle=>({
            kind:'file',getAsFileSystemHandle:async()=>handle
        }))}
        await $('#wallWEPanel').ondrop({dataTransfer,preventDefault(){}})
    }""")
    expect(p.locator('#weFolders>div')).to_have_count(3)
    expect(p.locator('#weRescan')).to_be_enabled()
    expect(p.locator('#weGrid .weTile').filter(has_text='Film')).to_have_count(3)
    p.evaluate("""()=>{
        const original=WallpaperProjects.handles
        WallpaperProjects.handles=async(op,id)=>{
            const result=await original(op,id)
            if(op)return result
            for(const record of result)if(record.handle.name==='Second'){
                record.handle.queryPermission=async()=>'prompt'
                record.handle.requestPermission=async()=>{
                    WallpaperProjects.handles=original
                    return 'granted'
                }
            }
            return result
        }
    }""")
    p.click('#weRescan')
    grant=p.locator('#weFolders button').filter(has_text='重新授权')
    expect(grant).to_be_visible()
    grant.click()
    expect(grant).to_have_count(0)
    expect(p.locator('#weRescan')).to_be_enabled()
    p.locator('#weFolders>div').filter(has_text='Second').locator('button').click()
    expect(p.locator('#weFolders>div')).to_have_count(2)
    expect(p.locator('#weRescan')).to_be_enabled()
    p.click('#weManage')
    p.evaluate("""()=>{
        window.pickFilm=name=>{
            const tile=[...document.querySelectorAll('.weTile')].find(c=>c.project.title===name)
            const before=document.querySelector('.wePlayer.weOn')
            window.before=before
            const start=performance.now()
            window.switchTime=null
            const watch=new MutationObserver(()=>{
                const el=[...document.querySelectorAll('video.wePlayer.weOn')].find(e=>e!==before)
                if(el){window.switchTime=performance.now()-start;watch.disconnect()}
            })
            watch.observe(document.body,{subtree:true,attributes:true,attributeFilter:['class']})
            tile.click()
            return before?.isConnected
        }
    }""")
    for name in ['Film A','Film B','Film C']:
        warm=name!='Film A'
        if warm:
            p.locator('#weGrid .weTile').filter(has_text=name).hover()
            wait(p,"document.querySelector('video.wePlayer:not(.weOn)')?.readyState>=2")
            p.evaluate("window.warmMovie=document.querySelector('video.wePlayer:not(.weOn)')")
        assert p.evaluate("s=>pickFilm(s)",name)
        wait(p,"s=>PaperMedia.record?.label===s&&switchTime!==null",arg=name)
        expect(p.locator('.wePlayer')).to_have_count(1)
        wait(p,"!document.querySelector('video.weOn')?.paused")
        assert p.evaluate("""()=>{const v=document.querySelector('video.weOn')
            return v.muted&&v.loop&&v.videoWidth===1280&&v.videoHeight===720&&
                   !PaperMedia.record.project.file&&PaperMedia.record.project.ref.root&&
                   !before.isConnected}""")
        if warm:
            assert p.evaluate("warmMovie===document.querySelector('video.weOn')")
        print(target,name,'preheated' if warm else 'cold','first decoded frame',p.evaluate("Math.round(switchTime)"),'ms',flush=True)
    p.evaluate("""()=>{for(const name of ['Film B','Film C','Film A']){
       [...document.querySelectorAll('.weTile')].find(c=>c.project.title===name).click()
    }}""")
    wait(p,"PaperMedia.record?.label==='Film A'&&!document.querySelector('.weLoading')")
    expect(p.locator('.wePlayer')).to_have_count(1)
    p.evaluate("PaperMedia.blur(10)")
    assert p.evaluate("document.querySelector('video.weOn').style.filter==='blur(10px)'")
    p.click('#wallPause')
    assert p.evaluate("document.querySelector('video.weOn').paused")
    p.reload()
    wait(p,"typeof ready!=='undefined'&&ready&&document.querySelector('video.weOn')?.readyState>=2")
    assert p.evaluate("state.wallPaused&&document.querySelector('video.weOn').paused&&PaperMedia.record.label==='Film A'")
    p.evaluate("settings('wallengine')")
    p.click('#wallPause')
    wait(p,"document.querySelector('video.weOn')?.paused===false")
    p.evaluate("""()=>{[...document.querySelectorAll('.weTile')].find(c=>c.project.title==='Film B').click()
        studio.close()}""")
    wait(p,"PaperMedia.record?.label==='Film B'&&!document.querySelector('video.weOn')?.paused")
    # Hold the poster while the saved handle restores. The video must stay
    # invisible and then become the displayed element without opening again.
    p.add_init_script("""(()=>{
        if(window!==top || !sessionStorage.getItem('holdPoster'))return
        sessionStorage.removeItem('holdPoster')
        const decode=HTMLImageElement.prototype.decode
        HTMLImageElement.prototype.decode=function(){
            const ready=decode.call(this)
            if(this.id!=='photo')return ready
            HTMLImageElement.prototype.decode=decode
            return new Promise((resolve,reject)=>{
                const timer=setTimeout(()=>reject(Error('Poster gate timed out')),15000)
                window.releasePoster=()=>{clearTimeout(timer);resolve(ready)}
            })
        }
    })()""")
    p.evaluate("sessionStorage.setItem('holdPoster','1')")
    p.reload()
    wait(p,"window.releasePoster&&document.querySelector('video.wePlayer')?.readyState>=2")
    assert p.evaluate("""()=>{
        window.firstPlayer=document.querySelector('video.wePlayer')
        return !firstPlayer.classList.contains('weOn')&&getComputedStyle(firstPlayer).opacity==='0'
    }""")
    p.evaluate("releasePoster()")
    wait(p,"PaperMedia.record?.label==='Film B'&&document.querySelector('video.weOn')?.paused===false")
    assert p.evaluate("firstPlayer===document.querySelector('video.weOn')&&document.querySelectorAll('.wePlayer').length===1")
    expect(p.locator('#paperIntro')).to_have_count(0)
    p.evaluate("settings('wallengine')")
    expect(p.locator('#weGrid .weTile')).to_have_count(3)
    p.select_option('#weOrder','used')
    expect(p.locator('#weGrid .weTile').first).to_contain_text('Film B')
    assert not p.evaluate("localStorage.getItem('tablay.wallpaper.library.v1').includes('myprojects')")
    p.fill('#weSearch','no such item')
    p.click('#weClear')
    expect(p.locator('#weGrid .weTile')).to_have_count(3)
    p.click('#studioPower input')
    expect(p.locator('.wePlayer')).to_have_count(0)
    assert p.evaluate("!state.wallengine&&!$('#photo').hidden")

def late_frames(p):
    assert p.evaluate("""()=>{
        const veil=document.createElement('div')
        veil.id='paperIntro'
        document.body.append(veil)
        const a=veil.animate([{opacity:1},{opacity:0}],{duration:300})
        a.pause()
        const at=t=>{a.currentTime=t;return ProjectPlayer.blendDuration()}
        const result=at(0)===0 && at(30)===270 && at(240)===420
        veil.remove()
        return result
    }"""),'expected one opening fade for early frames and an independent fade for late ones'

def saved_covers(p):
    # Upgrading must preserve the poster, without a player or a dead pause button.
    for project in (dict(id='old',kind='web',live=True),
                    dict(id='clip',kind='video',live=True,browser=True,native=True,stream=True,mime='video/mp4',movieSize=100),
                    dict(id='package',kind='scene',live=True,browser=True,native=True,package=True)):
        assert p.evaluate("""async project=>{
            closeStudio()
            const canvas=document.createElement('canvas')
            canvas.width=24;canvas.height=12
            const ctx=canvas.getContext('2d')
            ctx.fillStyle='#355a90';ctx.fillRect(0,0,24,12)
            const blob=await new Promise(resolve=>canvas.toBlob(resolve))
            return PaperMedia.apply({blob,label:'Saved cover',project},PaperMedia.begin())
        }""",project)
        p.reload()
        wait(p,"typeof ready!=='undefined'&&ready&&PaperMedia.record?.label==='Saved cover'&&$('#photo').naturalWidth===24")
        p.evaluate("settings('wallengine')")
        expect(p.locator('#wallKind')).to_contain_text('静态预览')
        expect(p.locator('#wallPause')).to_be_hidden()
        expect(p.locator('.wePlayer')).to_have_count(0)

def check(pw, target, ext):
    with TemporaryDirectory() as temp:
        root=Path(temp)/'431960'
        root.mkdir()
        scene_files(root/'1',True)
        scene_files(root/'2',False)
        for key,kind,entry in [('3','web','index.html'),('4','application','wall.exe'),('5','web','index.html')]:
            folder=root/key
            folder.mkdir()
            (folder/'project.json').write_text(json.dumps(dict(type=kind,title='Cover '+key,file=entry)))
            (folder/entry).write_bytes(b'not a playable project')
            if key!='5':
                (folder/'preview.png').write_bytes((ext/'128.png').read_bytes())
        browser='msedge' if target=='edge' else 'chromium'
        ctx=pw.chromium.launch_persistent_context('',channel=browser,headless=True,offline=True,
            viewport=dict(width=960,height=640),device_scale_factor=1.25,reduced_motion='no-preference',
            args=['--disable-extensions-except='+str(ext),'--load-extension='+str(ext),'--enable-unsafe-swiftshader'])
        errors,requests=[],[]
        try:
            p=ctx.pages[0] if ctx.pages else ctx.new_page()
            p.set_default_timeout(12000)
            p.on('pageerror',lambda e:errors.append(str(e)[:300]))
            p.on('console',lambda m:print(m.type,m.text[:250]) if m.type=='error' else None)
            p.on('request',lambda r:requests.append(r.url[:90]) if r.url.startswith(('https:','http:')) else None)
            p.goto('edge://newtab/' if target=='edge' else 'chrome://newtab/')
            wait(p,"typeof ready!=='undefined'&&ready")
            p.evaluate("settings('wallengine')")
            assert p.evaluate("!chrome.runtime.getManifest().optional_permissions?.includes('nativeMessaging')")
            expect(p.locator('#wallProject')).to_be_visible()
            expect(p.locator('#weSearch')).to_be_hidden()
            expect(p.locator('#weConnect,#weInstructions,#weGuide,#weOriginal,.weConnect')).to_have_count(0)
            expect(p.locator('#weManage')).to_be_hidden()
            p.set_input_files('#wallFolder',str(root))
            expect(p.locator('#weGrid .weTile')).to_have_count(5)
            if p.evaluate('SteamWallpapers.supported()'):
                expect(p.locator('.weToolbar #weAuto')).to_be_visible()
            expect(p.locator('#weGrid .weTile').filter(has_text='Cover 5')).to_be_disabled()
            p.fill('#weSearch','Cover')
            for label in ('Cover 3','Cover 4'):
                card=p.locator('#weGrid .weTile').filter(has_text=label)
                expect(card).to_contain_text('封面')
                if label=='Cover 3':
                    card.click()
                else:
                    # Next can safely select an application poster and skip disabled entries.
                    p.click('#weNext')
                wait(p,"s=>PaperMedia.record?.label===s&&PaperMedia.record.project?.poster",arg=label)
                expect(p.locator('#wallKind')).to_contain_text('仅封面')
                expect(p.locator('#wallPause')).to_be_hidden()
                expect(p.locator('#weSave')).to_be_hidden()
                expect(p.locator('.wePlayer')).to_have_count(0)
            p.fill('#weSearch','')
            for label in ('Blue packet','Blue loose'):
                card=p.locator('#weGrid .weTile').filter(has_text=label)
                if label=='Blue loose':
                    card.hover()
                    expect(p.locator('iframe.wePlayer:not(.weOn)')).to_have_count(1)
                    p.evaluate("window.warmScene=document.querySelector('iframe.wePlayer:not(.weOn)')")
                card.click()
                wait(p,"s=>PaperMedia.record?.label===s||$('#wallNote')?.classList.contains('bad')",arg=label)
                assert p.evaluate('PaperMedia.record?.label')==label,p.locator('#wallNote').inner_text()
                expect(p.locator('iframe.wePlayer.weOn')).to_have_count(1)
                if label=='Blue loose':
                    assert p.evaluate("document.querySelector('iframe.weOn')===warmScene")
                expect(p.locator('#wallKind')).to_contain_text('本地实时渲染')
                frame=next(f for f in p.frames if '/scene.html' in f.url)
                assert frame.evaluate("typeof chrome?.runtime?.connectNative")=='undefined'
                assert frame.evaluate("origin")=='null'
                print(target,label,p.evaluate("devicePixelRatio"),frame.evaluate("devicePixelRatio"),frame.evaluate("Array.from(document.querySelectorAll('canvas'),c=>[c.width,c.height])"),flush=True)
                assert frame.evaluate("([w,h])=>Array.from(document.querySelectorAll('canvas')).some(c=>c.width===w&&c.height===h)",p.evaluate("[Math.round(innerWidth*devicePixelRatio),Math.round(innerHeight*devicePixelRatio)]"))
                if label=='Blue loose':
                    # Even a paused renderer used to allocate a large synthetic
                    # JPEG for an unrelated host benchmark two seconds later.
                    frame.evaluate("""()=>{
                        window.probeCanvases=0
                        const encode=HTMLCanvasElement.prototype.toBlob
                        HTMLCanvasElement.prototype.toBlob=function(...args){
                            if(this.width===2048&&this.height===2048&&args[1]==='image/jpeg')probeCanvases++
                            return encode.apply(this,args)
                        }
                    }""")
                p.click('#wallPause')
                expect(p.locator('#wallKind')).to_contain_text('已暂停')
                if label=='Blue loose':
                    frame.evaluate('()=>new Promise(done=>setTimeout(done,2600))')
                    assert frame.evaluate('probeCanvases')==0, 'renderer ran an idle hardware benchmark'
                p.click('#wallPause')
            # A packet selected with the file input must remain editable without
            # a directory handle. Re-applying changes must keep the saved file.
            p.locator('#weGrid .weTile').filter(has_text='Blue packet').click()
            wait(p,"PaperMedia.record?.label==='Blue packet'")
            p.reload()
            wait(p,"typeof ready!=='undefined'&&ready&&PaperMedia.record?.label==='Blue packet'&&!!$('iframe.weOn')")
            p.evaluate("settings('wallengine')")
            p.click('#weTune')
            expect(p.locator('#weAuthor input[type=range]')).to_have_value('0.5')
            p.evaluate('window.previousRecord=PaperMedia.record;void 0')
            p.locator('#weAuthor input[type=range]').press('ArrowRight')
            p.click('#weAuthor .weApply button')
            wait(p,"PaperMedia.record!==previousRecord&&PaperMedia.record?.label==='Blue packet'")
            assert p.evaluate("PaperMedia.record.project.file instanceof Blob&&!PaperMedia.record.project.ref")
            p.reload()
            wait(p,"typeof ready!=='undefined'&&ready&&PaperMedia.record?.label==='Blue packet'&&!!$('iframe.weOn')")
            p.evaluate("settings('wallengine')")
            p.click('#weTune')
            expect(p.locator('#weAuthor input[type=range]')).to_have_value('0.6')
            p.click('#weBrowse')
            # File-input directories are intentionally session-only. Restore
            # the transient listing for the mixed-source directory test.
            p.set_input_files('#wallFolder',str(root))
            expect(p.locator('#weGrid .weTile')).to_have_count(5)
            movies(p,root,target)
            p.click('#studioPower input')
            late_frames(p)
            saved_covers(p)
            assert not requests,requests
            assert not errors,errors
            print(target,'rapid switches, pause, restore, cleanup OK',flush=True)
        finally:
            ctx.close()

if __name__=='__main__':
    with sync_playwright() as pw:
        for name in sys.argv[1:] or ('edge','chrome'):
            check(pw,name,ROOT/'dist'/name)
