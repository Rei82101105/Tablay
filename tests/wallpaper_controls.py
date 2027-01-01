"""Offline extension tests. Synthetic WAV tone only, never reads the user's Steam library."""
import base64
import json
import subprocess
import sys
from tempfile import TemporaryDirectory
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from wallpaper_local import ROOT, wait


def fixtures(base):
    tone = base/'tone.wav'
    movie = base/'movie.webm'
    subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','sine=frequency=440:duration=3',
                    str(tone)],check=True)
    subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','color=c=blue:s=640x360:r=12',
                    '-i',str(tone),'-t','3','-c:v','libvpx','-deadline','realtime','-c:a','libopus',str(movie)],check=True)
    settings = dict(light=dict(text='亮度',type='slider',min=0,max=1,step=.1,value=.5),
                    visible=dict(text='启用',type='bool',value=True),
                    tint=dict(text='颜色',type='color',value='1 0 0',condition='visible.value && choice.value==1'),
                    caption=dict(text='字幕',type='textinput',value='demo'),
                    choice=dict(text='选择',type='combo',options=[dict(label='A',value=1),dict(label='B',value=2)],value=1),
                    unsafe=dict(text='<img src="https://invalid.test">',type='file'))
    settings.update({f'line{i}':dict(text=f'标题 {i}',type='textinput',value='') for i in range(7)})
    scene = dict(general=dict(orthogonalprojection=dict(width=640,height=360),clearenabled=True,
                              clearcolor='0.02 0.22 0.75',cameraparallax=True,cameraparallaxamount=.1),
                 objects=[dict(id=1,name='Ambient',sound=['tone.wav'],volume=1,playbackmode='loop')])
    return {name: {k:base64.b64encode(v).decode() for k,v in files.items()} for name,files in {
        'Movie':{'movie.webm':movie.read_bytes(),'project.json':json.dumps(dict(type='video',file=movie.name,title='Movie')).encode()},
        'Sound':{'tone.wav':tone.read_bytes(),'scene.json':json.dumps(scene).encode(),
                 'project.json':json.dumps(dict(type='scene',file='scene.json',title='Sound',general=dict(properties=settings,supportsaudioprocessing=True))).encode()},
        'Still':{'preview.png':(ROOT/'dist/edge/128.png').read_bytes(),
                 'project.json':json.dumps(dict(type='image',file='preview.png',title='Still')).encode()}
    }.items()}


def check(pw, target):
    ext=ROOT/'dist'/target
    with TemporaryDirectory() as temp:
        projects=fixtures(Path(temp))
        ctx=pw.chromium.launch_persistent_context('',channel='msedge' if target=='edge' else 'chromium',
            headless=True,offline=True,viewport=dict(width=1200,height=840),reduced_motion='no-preference',
            # --mute-audio also suppresses Chrome's audible tab flag. Drive
            # the virtual sink instead and never touch the user's speakers.
            ignore_default_args=['--mute-audio'],
            args=['--disable-audio-output','--disable-extensions-except='+str(ext),'--load-extension='+str(ext),'--enable-unsafe-swiftshader'])
        errors=[]
        try:
            ctx.add_init_script("""(()=>{
              window.tracks=[]; window.messages=[]
              const create=Document.prototype.createElement
              Document.prototype.createElement=function(...args){
                const el=create.apply(this,args)
                if(el.tagName==='AUDIO')tracks.push(el)
                return el
              }
              const send=MessagePort.prototype.postMessage
              MessagePort.prototype.postMessage=function(msg,...args){
                if(['pointer','configure','volume'].includes(msg?.type))messages.push(msg)
                if(msg?.type==='audio'&&msg.bins?.some(n=>n>0))window.spectrumSeen=true
                return send.call(this,msg,...args)
              }
              const gain=AudioContext.prototype.createGain
              AudioContext.prototype.createGain=function(){
                const node=gain.call(this)
                window.meter=this.createAnalyser()
                node.connect(meter)
                return node
              }
            })()""")
            p=ctx.new_page()
            p.on('pageerror',lambda err:errors.append(str(err)[:200]))
            p.set_default_timeout(9000)
            p.goto('edge://newtab/' if target=='edge' else 'chrome://newtab/')
            wait(p,"typeof ready!=='undefined'&&ready")
            p.evaluate("settings('wallengine')")
            expect(p.locator('#weBrowse')).to_have_attribute('aria-selected','true')
            p.locator('#weBrowse').press('ArrowRight')
            expect(p.locator('#weNoProject')).to_be_visible()
            expect(p.locator('#weCatalogue')).to_be_hidden()
            p.click('#wePickCurrent')
            expect(p.locator('#weCatalogue')).to_be_visible()
            p.evaluate("locateSetting('wallengine','#weTune')")
            expect(p.locator('#weAdjust')).to_be_visible()
            p.locator('#weTune').press('Home')
            expect(p.locator('#weCatalogue')).to_be_visible()
            p.evaluate("""async files=>{
             const root=await navigator.storage.getDirectory()
             const lib=await root.getDirectoryHandle('myprojects',{create:true})
             for(const [title,entries] of Object.entries(files)){
              const folder=await lib.getDirectoryHandle(title,{create:true})
              for(const [key,encoded] of Object.entries(entries)){
               const blob=await folder.getFileHandle(key,{create:true})
               const w=await blob.createWritable()
               await w.write(Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)));await w.close()
              }
             }
             window.showDirectoryPicker=async()=>lib
            }""",projects)
            p.click('#wallProject')
            cards=p.locator('#weGrid .weTile')
            expect(cards).to_have_count(3)

            def select(title):
                cards.filter(has_text=title).click()
                wait(p,"s=>PaperMedia.record?.label===s&&!$('#weStar').hidden",title)

            def slider(label,value):
                p.locator('#weEditor label').filter(has_text=label).locator('input').evaluate(
                    "(el,v)=>{el.value=v;el.dispatchEvent(new Event('input'))}",value)
            select('Movie')
            p.click('#weStar')
            p.fill('#weSearch','Mov')
            p.click('#weTune')
            expect(p.locator('#weCatalogue')).to_be_hidden()
            expect(p.locator('#weEditor')).to_be_visible()
            expect(p.locator('#wePicture input[type=range]').first).to_be_visible()
            expect(p.locator('#weEditor summary')).to_have_count(0)
            expect(p.locator('#weEditor [role=switch]')).to_have_count(2)
            slider('原声音量',36)
            slider('播放速度',1.5)
            p.get_by_text('水平翻转',exact=True).click()
            wait(p,"Array.from(document.querySelectorAll('video.weOn')).some(v=>!v.muted&&!v.paused&&v.volume===.36&&v.playbackRate===1.5&&v.style.scale==='-1 1')")
            p.keyboard.press('Alt+Shift+p')
            wait(p,"state.wallPaused&&$('video.weOn').muted")
            p.keyboard.press('Alt+Shift+p')
            wait(p,"!state.wallPaused&&!$('video.weOn').muted")
            other=ctx.new_page()
            other.goto(p.url)
            wait(other,"typeof ready!=='undefined'&&ready")
            wait(other,"!!document.querySelector('video.weOn')")
            other.mouse.click(12,12)
            other.wait_for_timeout(400)
            assert p.evaluate("$('video.weOn').muted") or other.evaluate("$('video.weOn').muted")
            other.close()
            p.bring_to_front()
            wait(p,"!$('video.weOn').muted")
            expect(p.locator('#weTune')).to_have_attribute('aria-selected','true')
            p.click('#weBrowse')
            expect(p.locator('#weEditor')).to_be_hidden()
            expect(p.locator('#weSearch')).to_have_value('Mov')
            expect(cards).to_have_count(1)
            p.fill('#weSearch','')
            select('Sound')
            p.click('#weStar')
            p.click('#weTune')
            expect(p.locator('#weAuthor label')).to_have_count(12)
            search=p.locator('#weFieldSearch')
            expect(search).to_be_visible()
            search.fill('亮度')
            expect(p.locator('#weAuthor label:visible')).to_have_count(1)
            expect(p.locator('#weAuthor input[type=range]')).to_be_visible()
            search.fill('没有这个设置')
            expect(p.locator('#weAuthor .weNoField')).to_be_visible()
            search.press('Escape')
            expect(search).to_have_value('')
            expect(p.locator('#weAuthor label:visible')).to_have_count(12)
            expect(p.locator('#weAudio')).to_be_visible()
            expect(p.locator('#weShare')).to_have_text('共享音频')
            p.evaluate("""()=>{window.requestCount=0
              navigator.mediaDevices.getDisplayMedia=async()=>{
               requestCount++
               throw new DOMException('cancelled','NotAllowedError')
              }
            }""")
            p.click('#weShare')
            wait(p,'requestCount===1&&!ProjectSignal.info().pending')
            assert not p.evaluate('ProjectSignal.info().connected')
            slider('原声音量',40)
            p.locator('#weEditor select').first.select_option(label='30 FPS')
            frame=next(f for f in p.frames if 'scene.html' in f.url)
            print('audio',frame.evaluate("tracks.map(t=>[t.muted,t.volume,t.paused,t.currentTime,t.error?.message,window.meter?.context.state])"),flush=True)
            wait(frame,"tracks.some(t=>!t.muted&&!t.paused&&t.currentTime>0)")
            wait(frame,"(()=>{const samples=new Float32Array(2048);meter.getFloatTimeDomainData(samples);return samples.some(n=>Math.abs(n)>.00001)})()")
            expect(p.locator('#weAuthor input[type=range]')).to_be_visible()
            tint=p.locator('#weAuthor input[type=color]')
            expect(tint).to_be_visible()
            p.locator('#weAuthor select').select_option(label='B')
            expect(tint).to_be_hidden()
            p.locator('#weAuthor select').select_option(label='A')
            expect(tint).to_be_visible()
            p.locator('#weAuthor label').filter(has_text='启用').click()
            expect(tint).to_be_hidden()
            p.locator('#weAuthor label').filter(has_text='启用').click()
            expect(tint).to_be_visible()
            # Exercise a real audio graph without screen, microphone or speaker access.
            p.evaluate("""()=>{navigator.mediaDevices.getDisplayMedia=async()=>{
              requestCount++
              const ctx=window.sharedContext=new AudioContext()
              const tone=ctx.createOscillator(),out=ctx.createMediaStreamDestination()
              tone.connect(out);tone.start();await ctx.resume()
              const video=window.sharedVideo=document.createElement('canvas').captureStream().getVideoTracks()[0]
              const audio=window.sharedAudio=out.stream.getAudioTracks()[0]
              return new MediaStream([video,audio])
            }}""")
            p.click('#weShare')
            wait(p,"ProjectSignal.info().connected&&window.spectrumSeen")
            assert p.evaluate("sharedVideo.readyState==='ended'&&sharedAudio.readyState==='live'")
            slider('亮度',.8)
            p.click('#weBrowse')
            p.click('#weTune')
            expect(p.locator('#weAuthor input[type=range]')).to_have_value('0.8')
            p.click('#weAuthor button')
            wait(p,"!$('#weEditor').inert&&ProjectPrefs.get(PaperMedia.record.project.key).properties.light===.8")
            expect(p.locator('#weAuthor input[type=range]')).to_be_visible()
            expect(p.locator('#weCatalogue')).to_be_hidden()
            expect(p.locator('#weShare')).to_have_text('停止共享')
            assert p.evaluate("requestCount===2&&sharedAudio.readyState==='live'")
            p.click('#wallPause')
            wait(p,"sharedAudio.readyState==='ended'&&!ProjectSignal.info().connected")
            expect(p.locator('#weShare')).to_be_disabled()
            p.click('#wallPause')
            expect(p.locator('#weShare')).to_be_enabled()
            p.evaluate('sharedContext.close();studio.close()')
            p.mouse.move(400,320)
            wait(p,"messages.some(m=>m.type==='pointer'&&m.value&&Math.abs(m.value[0]-1/3)<.01)")
            assert p.evaluate("messages.some(m=>m.type==='configure'&&m.fps===30)")
            # The selection rectangle captures the pointer on #pages even for a tap.
            p.evaluate("""async()=>{
              await view(true,'tablet');state.snapGrid=false;state.motion=false
              state.pages=[{uid:'blank',items:[]}];state.placements=[];draw()
              window.taps=()=>messages.filter(m=>m.type==='pointer'&&m.click).length
            }""")
            wait(p,"!!document.querySelector('#pages .plane')&&!!document.querySelector('iframe.weOn')")
            p.mouse.click(510,400)
            wait(p,"taps()===1")
            p.mouse.move(510,400)
            p.mouse.down()
            p.mouse.move(750,470,steps=6)
            p.mouse.move(510,400,steps=6)
            p.mouse.up()
            p.keyboard.down('Control')
            p.mouse.click(510,400)
            p.keyboard.up('Control')
            p.mouse.click(850,475)
            p.wait_for_timeout(100)
            assert p.evaluate('taps()')==2, p.evaluate('taps()')
            p.evaluate("settings('wallengine')")
            expect(cards).to_have_count(3)
            p.click('#weFilter')
            p.click('#weStars')
            expect(cards).to_have_count(2)
            p.click('#weStars')
            p.click('#weLive')
            expect(cards).to_have_count(2)
            p.click('#weRandom')
            wait(p,"PaperMedia.record.label==='Movie'&&$('video.weOn')?.playbackRate===1.5")
            p.click('#weTune')
            p.click('#weEditor .weFoot button')
            wait(p,"$('video.weOn').playbackRate===1&&$('video.weOn').muted")
            p.click('#weBrowse')
            p.select_option('#weCycle','1')
            p.evaluate("studio.close();ProjectPrefs.write('due',Date.now()-100);ProjectLibrary.changed()")
            wait(p,"PaperMedia.record.label==='Sound'&&messages.some(m=>m.type==='volume'&&m.value===.4)")
            # Hold the sandbox handshake to open settings before the scene is ready.
            ctx.add_init_script("""(()=>{
              if(!location.pathname.endsWith('/scene.html'))return
              const send=MessagePort.prototype.postMessage
              MessagePort.prototype.postMessage=function(data,...rest){
                if(data?.type==='ready'){
                  window.finishScene=()=>send.call(this,data,...rest)
                  return
                }
                return send.call(this,data,...rest)
              }
            })()""")
            p.reload()
            wait(p,"typeof ready!=='undefined'&&ready&&PaperMedia.record?.label==='Sound'")
            p.evaluate("settings('wallengine')")
            p.click('#weTune')
            expect(p.locator('#weWait')).to_be_visible()
            expect(p.locator('#weEditor')).to_be_hidden()
            for _ in range(120):
                page_scene=next((f for f in p.frames if 'scene.html' in f.url),None)
                if page_scene:break
                p.wait_for_timeout(50)
            assert page_scene is not None
            wait(page_scene,"!!window.finishScene")
            page_scene.evaluate("finishScene()")
            expect(p.locator('#weWait')).to_be_hidden()
            expect(p.locator('#weAuthor input[type=range]')).to_have_value('0.8')
            expect(p.locator('#weShare')).to_be_enabled()
            p.evaluate("""()=>{
              studio.close()
              ProjectPlayer.clear()
              window.signals=[]
              ProjectSignal.bind('test',{sceneItem:{bank:true},signal:data=>signals.push(data.audible)},true,false)
            }""")
            other=ctx.new_page()
            other.goto('data:text/html,<button>test</button>')
            other.evaluate("""()=>document.querySelector('button').onclick=()=>{
              const ctx=window.testCtx=new AudioContext(),tone=ctx.createOscillator(),gain=ctx.createGain()
              gain.gain.value=.002
              tone.connect(gain).connect(ctx.destination)
              tone.start();tone.stop(ctx.currentTime+1.6)
            }""")
            other.click('button')
            p.bring_to_front()
            wait(p,'signals.includes(true)')
            wait(p,'signals.at(-1)===false')
            other.close()
            p.evaluate("ProjectSignal.bind(null,null,false,true)")
            assert not errors,errors
            print(target,'movie, sound layer, pointer, props, pause, favorites, rotation OK',flush=True)
        finally:
            ctx.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        for name in sys.argv[1:] or ('edge','chrome'):
            check(pw,name)

