"""Check background release and resume with synthetic offline media only."""
import argparse
import base64
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from accent_wallpaper import movie
from directory import ROOT, expect, open_page, sync_playwright
from wallpaper_local import scene_files, wait


def visibility(page):
    # Headless Chromium can report every tab as visible. A freeze delivers
    # the shared standby signal immediately, independent of the idle delay.
    page.evaluate("""()=>{
      let hidden=false
      Object.defineProperties(document,{
        hidden:{configurable:true,get:()=>hidden},
        visibilityState:{configurable:true,get:()=>hidden?'hidden':'visible'}
      })
      window.background=(away,expire=false)=>{
        if(away!==hidden){
          hidden=away
          document.dispatchEvent(new Event('visibilitychange'))
        }
        if(away&&expire)document.dispatchEvent(new Event('freeze'))
      }
      window.promptCount=0
      const refuse=async()=>{promptCount++;throw Error('unexpected permission request')}
      if(navigator.mediaDevices)navigator.mediaDevices.getDisplayMedia=refuse
      if(window.FileSystemHandle)FileSystemHandle.prototype.requestPermission=refuse
      window.firstPlay=[]
      document.addEventListener('play',e=>{if(e.target.tagName==='VIDEO')firstPlay.push(e.target.currentTime)},true)
    }""")


def park_video(page, selector):
    wait(page, f"document.querySelector('{selector}')?.paused===false")
    page.evaluate("""selector=>{
      window.original=document.querySelector(selector)
      window.record=PaperMedia.record
      original.currentTime=4
    }""", selector)
    wait(page, 'original.currentTime>=3.9&&!original.seeking')
    page.evaluate("background(true)")
    assert page.evaluate("original.paused&&original.hasAttribute('src')")
    page.evaluate("background(false)")
    wait(page, '!original.paused')
    assert page.evaluate('original.isConnected&&PaperMedia.record===record')
    page.evaluate("background(true,true);firstPlay.length=0")
    assert page.evaluate("original.paused&&!original.hasAttribute('src')&&original.readyState===0"), 'decoder still loaded'


def returned(page, selector):
    page.evaluate("background(false)")
    wait(page, f"document.querySelector('{selector}')?.paused===false&&firstPlay.length")
    assert page.evaluate("firstPlay[0]>=3.8&&PaperMedia.record===record&&!state.wallPaused"), 'restarted from the beginning'
    expect(page.locator(selector)).to_have_count(1)


def failed_video_wake(page, selector):
    # Fail only the first reattachment, through the real decoder. Keep the
    # saved Blob and URL intact so a subsequent wake can play the same file.
    page.evaluate("""()=>{
      background(true,true);firstPlay.length=0
      window.wakeAttempts=0
      window.wakeFailed=false
      window.cover=original.poster
      const bad=URL.createObjectURL(new Blob(['invalid'],{type:'video/webm'}))
      const src=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'src')
      Object.defineProperty(original,'src',{configurable:true,get:src.get,set(value){
        src.set.call(this,++wakeAttempts===1?bad:value)
      }})
      original.addEventListener('error',()=>{wakeFailed=true;URL.revokeObjectURL(bad)},{once:true})
      background(false)
    }""")
    wait(page, 'wakeFailed')
    assert page.evaluate("""()=>{
      background(true);background(false)
      return wakeAttempts===1&&!firstPlay.length&&PaperMedia.record===record&&
        original.paused&&!original.hasAttribute('src')&&!!cover&&original.poster===cover
    }"""), 'failed decoder retained or lost its standby poster'
    page.evaluate('background(true,true)')
    returned(page, selector)
    assert page.evaluate("wakeAttempts===2&&!original.hasAttribute('poster')")
    page.evaluate('delete original.src')


def replace_while_sleeping(page, peer):
    page.evaluate("""()=>{
      window.loads=0;window.holdNext=false;window.originalLock=paperLock(state.wall)
      const proto=HTMLMediaElement.prototype,src=Object.getOwnPropertyDescriptor(proto,'src')
      Object.defineProperty(proto,'src',{...src,set(value){
        if(this.tagName==='VIDEO'&&value.startsWith('blob:')){
          loads++
          if(holdNext){holdNext=false;return}
        }
        src.set.call(this,value)
      }})
    }""")

    def replace(name):
        assert peer.evaluate("""name=>PaperMedia.local(
          new File([PaperMedia.record.blob],name,{type:'video/webm'}))""", name)
        wait(peer, 's=>PaperMedia.record?.label===s', name)
        wait(page, 's=>state.wall===s&&PaperMedia.current===s', peer.evaluate('state.wall'))

    # Only the latest committed source is needed on wake. The original
    # source must no longer hold a file lock or a resumable element.
    for name in ['B.webm', 'C.webm']:
        replace(name)
        assert page.evaluate('!original.isConnected&&!PaperMedia.record&&!loads'), 'decoded a sleeping replacement'
    assert page.evaluate("navigator.locks.request(originalLock,{signal:AbortSignal.timeout(2000)},()=>true)")
    page.evaluate('background(false)')
    wait(page, "PaperMedia.record?.label==='C.webm'&&!$('#wallMedia video').paused")
    assert page.evaluate('loads===1')
    # Freeze during a cross-tab preload. A cancelled read must neither
    # erase the wallpaper setting nor resurrect its predecessor on wake.
    page.evaluate("holdNext=true")
    replace('D.webm')
    wait(page, 'loads===2')
    page.evaluate('background(true,true)')
    assert page.evaluate("!PaperMedia.record&&!$('#wallMedia video')&&!!state.wall")
    page.evaluate('background(false)')
    wait(page, "PaperMedia.record?.label==='D.webm'&&!$('#wallMedia video').paused")
    assert page.evaluate('loads===3&&state.wall===JSON.parse(configStore.read()).wall')
    page.evaluate('background(true,true)')

    # The peer's latest wallpaper is valid. Fail one read of that exact
    # record. Unrelated paints and quick switches must not retry the file.
    replace('E.webm')
    page.evaluate("""()=>{
      const proto=IDBObjectStore.prototype,get=proto.get,id=state.wall
      window.retryReads=0
      proto.get=function(key){
        if(this.name==='media'&&key===id){
          if(++retryReads===1)throw new DOMException('Transient wallpaper read','AbortError')
          proto.get=get
        }
        return get.call(this,key)
      }
      background(false)
    }""")
    expect(page.locator('#msg')).to_have_text('Transient wallpaper read')
    assert page.evaluate("""async()=>{
      await PaperMedia.paint()
      background(true);background(false)
      return retryReads===1&&loads===3&&!PaperMedia.record&&!!state.wall&&
        state.wall===JSON.parse(configStore.read()).wall
    }""")
    page.evaluate('background(true,true);background(false)')
    wait(page, "PaperMedia.record?.label==='E.webm'&&!$('#wallMedia video').paused")
    assert page.evaluate('retryReads===2&&loads===4')
    page.evaluate('background(true,true)')


def local_video(page, clip):
    page.evaluate("settings('home')")
    page.set_input_files('#wallFile', dict(name='standby.webm', mimeType='video/webm', buffer=clip))
    selector = '#wallMedia video'
    park_video(page, selector)
    assert page.evaluate("original.hasAttribute('poster')")
    returned(page, selector)
    failed_video_wake(page, selector)
    page.click('#wallPause')
    page.evaluate("""()=>{
      background(true);document.dispatchEvent(new Event('freeze'))
      if(original.hasAttribute('src'))throw Error('freeze kept the decoder')
      // Suspend once more while the previous seek is still pending.
      background(false);background(true,true);background(false)
    }""")
    wait(page, "original.readyState>=2&&!original.seeking")
    assert page.evaluate("state.wallPaused&&original.paused&&original.currentTime>=3.8")
    page.click('#wallPause')
    wait(page, '!original.paused')
    page.evaluate("background(true,true)")
    page.emulate_media(reduced_motion='reduce')
    page.evaluate("background(false)")
    wait(page, 'original.readyState>=2&&!original.seeking')
    assert page.evaluate('original.paused&&!state.wallPaused')
    page.emulate_media(reduced_motion='no-preference')
    wait(page, '!original.paused')
    page.click('#studioClose')
    # A committed replacement in another tab wins while this movie sleeps.
    page.evaluate("background(true,true)")
    peer = page.context.new_page()
    try:
        peer.goto(page.url)
        wait(peer, "typeof ready!=='undefined'&&ready&&PaperMedia.record?.video")
        replace_while_sleeping(page, peer)
        assert peer.evaluate("PaperMedia.choose('', 'silver')")
        wait(page, '!state.wall&&!PaperMedia.record')
    finally:
        peer.close()
    page.evaluate("background(false)")
    assert page.evaluate("!original.isConnected&&!original.hasAttribute('src')&&!PaperMedia.record")


def project_video(page, clip):
    page.evaluate("settings('wallengine')")
    page.evaluate("""async encoded=>{
      const root=await navigator.storage.getDirectory()
      const dir=await root.getDirectoryHandle('Standby',{create:true})
      async function write(name,data){
        const file=await dir.getFileHandle(name,{create:true}),out=await file.createWritable()
        await out.write(data);await out.close()
      }
      await write('project.json',JSON.stringify({type:'video',file:'standby.webm',title:'Standby'}))
      await write('standby.webm',Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)))
      window.showDirectoryPicker=async()=>dir
    }""", base64.b64encode(clip).decode())
    page.click('#wallProject')
    page.locator('#weGrid .weTile').filter(has_text='Standby').click()
    wait(page, "PaperMedia.record?.label==='Standby'&&$('video.weOn')?.paused===false")
    page.evaluate("""()=>{
      const id=PaperMedia.record.project.key
      ProjectPrefs.save(id,{...ProjectPrefs.get(id),volume:42,x:23})
      ProjectPlayback.refresh()
    }""")
    wait(page, "$('video.weOn').volume===.42")
    park_video(page, 'video.weOn')
    assert page.evaluate('original.muted&&!original.isConnected')
    assert page.evaluate("navigator.locks.request('tablay-background-audio',{ifAvailable:true},lock=>!!lock)")
    returned(page, 'video.weOn')
    wait(page, "$('video.weOn').volume===.42")
    assert page.evaluate("!$('video.weOn').muted&&$('video.weOn').style.objectPosition==='23% 50%'")
    # Simulate a revoked grant. Return to the poster without prompting.
    page.evaluate("""()=>{
      background(true,true)
      window.permission=FileSystemHandle.prototype.queryPermission
      FileSystemHandle.prototype.queryPermission=async()=>'prompt'
      background(false)
    }""")
    expect(page.locator('#wallKind')).to_contain_text('静态预览')
    expect(page.locator('.wePlayer')).to_have_count(0)
    expect(page.locator('#photo')).to_be_visible()
    page.evaluate("()=>{FileSystemHandle.prototype.queryPermission=permission}")
    page.click('#studioClose')


def scenes(page):
    with TemporaryDirectory() as tmp:
        root = Path(tmp)/'431960'
        root.mkdir()
        scene_files(root/'1', True)
        scene_files(root/'2', False)
        meta = root/'2'/'project.json'
        data = json.loads(meta.read_text())
        data['general']['supportsaudioprocessing'] = True
        meta.write_text(json.dumps(data))
        page.evaluate("settings('wallengine')")
        page.set_input_files('#wallFolder', str(root))
        for title in ('Blue packet', 'Blue loose'):
            page.locator('#weGrid .weTile').filter(has_text=title).click()
            wait(page, "s=>PaperMedia.record?.label===s&&!!$('iframe.weOn')", title)
            if title=='Blue loose':
                # A silent generated stream stands in for an explicit share.
                # No display, speaker, microphone or system audio is opened.
                page.evaluate("""async()=>{
                  const probe=new AudioContext()
                  window.probeTrack=probe.createMediaStreamDestination().stream.getAudioTracks()[0]
                  const refuse=navigator.mediaDevices.getDisplayMedia
                  navigator.mediaDevices.getDisplayMedia=async()=>new MediaStream([probeTrack])
                  try{await ProjectSignal.connect()}finally{navigator.mediaDevices.getDisplayMedia=refuse}
                  background(true);background(false)
                  if(!ProjectSignal.info().connected)throw Error('short switch dropped the share')
                  window.probeContext=probe
                }""")
            page.evaluate("window.record=PaperMedia.record;background(true,true)")
            expect(page.locator('iframe.wePlayer')).to_have_count(0)
            page.evaluate("background(false)")
            expect(page.locator('#wallKind')).to_contain_text('本地实时渲染', timeout=12000)
            expect(page.locator('iframe.wePlayer.weOn')).to_have_count(1)
            assert page.evaluate("record===PaperMedia.record&&!!ProjectPlayer.sceneItem(record.project.key)")
            if title=='Blue loose':
                assert page.evaluate("!ProjectSignal.info().connected&&probeTrack.readyState==='ended'")
                page.evaluate("probeContext.close()")


def check(pw, target, dist, clip, case):
    lite = target.startswith('lite-')
    browser = target.removeprefix('lite-')
    ext = (dist/'lite' if lite else dist)/browser
    assert (ext/'manifest.json').is_file()
    with pw.chromium.launch_persistent_context(
        '', headless=True, channel='msedge' if browser=='edge' else 'chromium', offline=True,
        reduced_motion='no-preference', viewport=dict(width=960, height=640),
        args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}', '--enable-unsafe-swiftshader']
    ) as ctx:
        page, errors = open_page(ctx, 'edge://newtab/' if browser=='edge' else 'chrome://newtab/')
        visibility(page)
        if not case or case=='local':
            local_video(page, clip)
        if not lite:
            if not case or case=='project':
                project_video(page, clip)
            if not case or case=='scene':
                scenes(page)
        assert not page.evaluate('promptCount')
        assert not errors, errors
    print(target, 'wallpaper standby OK', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    parser.add_argument('--case', choices=['local', 'project', 'scene'])
    parser.add_argument('targets', nargs='*')
    args = parser.parse_args()
    clip = movie()
    with sync_playwright() as pw:
        for target in args.targets or ['edge', 'lite-edge']:
            check(pw, target, args.dist.resolve(), clip, args.case)
