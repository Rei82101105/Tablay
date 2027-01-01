"""Exercise local wallpaper accents in disposable, offline Full and Lite profiles."""
import argparse
import base64
import subprocess
from pathlib import Path

from directory import ROOT, expect, open_page, sync_playwright
from wallpaper_local import wait


def movie():
    """A silent red lead-in followed by a sustained blue shot, entirely in memory."""
    return subprocess.run([
        'ffmpeg', '-nostdin', '-loglevel', 'error',
        '-f', 'lavfi', '-i', 'color=c=red:s=160x90:r=10:d=1.5',
        '-f', 'lavfi', '-i', 'color=c=blue:s=160x90:r=10:d=12',
        '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0', '-an', '-threads', '1',
        '-c:v', 'libvpx', '-deadline', 'realtime', '-f', 'webm', 'pipe:1'
    ], check=True, stdout=subprocess.PIPE).stdout


def image(page, color):
    page.evaluate("""async color=>{
      const canvas=document.createElement('canvas')
      canvas.width=160;canvas.height=90
      const c=canvas.getContext('2d')
      c.fillStyle=color;c.fillRect(0,0,160,90)
      const blob=await new Promise(resolve=>canvas.toBlob(resolve))
      const transfer=new DataTransfer(),input=document.querySelector('#wallFile')
      transfer.items.add(new File([blob],'sample.png',{type:'image/png'}))
      input.files=transfer.files
      input.dispatchEvent(new Event('change'))
    }""", color)


def probe(page):
    # Only the tiny accent surface. Intro effects and preview canvases have
    # separate lifetimes and must not trip the idle/paused assertions.
    page.evaluate("""()=>{
      window.accentProbe={reads:0,denied:false,player:false}
      window.accentSeed=()=>document.documentElement.style.getPropertyValue('--theme-seed')
      const ctx=CanvasRenderingContext2D.prototype,draw=ctx.drawImage,read=ctx.getImageData
      ctx.drawImage=function(source,...args){
        if(this.canvas.width===24&&this.canvas.height===14)
          accentProbe.player=source.matches('video.wePlayer.weOn')
        return draw.call(this,source,...args)
      }
      ctx.getImageData=function(...args){
        if(this.canvas.width===24&&this.canvas.height===14){
          accentProbe.reads++
          if(accentProbe.denied)throw new DOMException('Display only','SecurityError')
        }
        return read.apply(this,args)
      }
    }""")


def stills(page):
    page.evaluate("settings('home')")
    mode = page.locator('#accentMode')
    expect(mode).to_have_value('default')
    field = page.get_by_role('combobox', name='搜索设置')
    field.fill('跟随壁纸')
    field.press('Enter')
    expect(mode).to_be_focused()
    mode.select_option('custom')
    page.click('[data-swatch="#7653b7"]')
    image(page, '#12b435')
    expect(page.locator('#photo')).to_be_visible()
    page.wait_for_timeout(200)
    assert page.evaluate("accentProbe.reads===0&&accentSeed()==='#7653b7'")
    mode.select_option('wallpaper')
    expect(page.locator('#accentTools')).to_be_hidden()
    wait(page, "accentSeed()===WallpaperPalette.seed(['#12b435'])")
    assert page.evaluate("accentProbe.reads===1")
    # Wait for a replacement image to decode. The old surface must own the
    # colour continuously until then, including the asynchronous transition.
    page.evaluate("""()=>{
      const decode=HTMLImageElement.prototype.decode
      HTMLImageElement.prototype.decode=async function(){
        HTMLImageElement.prototype.decode=decode
        await decode.call(this)
        await new Promise(resolve=>window.finishImage=resolve)
      }
    }""")
    image(page, '#ed2200')
    wait(page, "typeof finishImage==='function'")
    assert page.evaluate("accentProbe.reads===1&&accentSeed()===WallpaperPalette.seed(['#12b435'])")
    page.evaluate('finishImage()')
    wait(page, "accentSeed()===WallpaperPalette.seed(['#ed2200'])")
    page.reload()
    wait(page, "ready&&document.documentElement.style.getPropertyValue('--theme-seed')===WallpaperPalette.seed(['#ed2200'])")
    probe(page)
    page.evaluate("settings('home')")
    expect(mode).to_have_value('wallpaper')
    page.click('[data-mode=mango]')
    wait(page, "accentSeed()===WallpaperPalette.seed(Core.palettes.get('mango').colors)")
    page.click('[data-scene=tide]')
    wait(page, "accentSeed()===WallpaperPalette.seed(['#08294c','#10657c','#64c4bc','#7fffdc','#1164b7','#d5ffdd'])")
    assert page.evaluate("accentProbe.reads===0")
    page.evaluate('accentProbe.denied=true')
    image(page, '#1133ff')
    wait(page, "accentProbe.reads===1&&accentSeed()===WallpaperPalette.seed(Core.palettes.get('mango').colors)")
    page.evaluate('accentProbe.denied=false')
    image(page, '#ab00dd')
    wait(page, "accentSeed()===WallpaperPalette.seed(['#ab00dd'])")
    assert page.evaluate("accentProbe.reads===2")


def video(page, clip):
    # Reduced motion takes one still sample. Resuming playback, pausing by
    # hand and resuming again must never create concurrent update loops.
    page.set_input_files('#wallFile', dict(name='colors.webm', mimeType='video/webm', buffer=clip))
    wait(page, """document.querySelector('#wallMedia video')?.paused&&
        parseInt(accentSeed().slice(1,3),16)>170&&parseInt(accentSeed().slice(5),16)<80""")
    expect(page.locator('#wallPause')).to_be_disabled()
    count = page.evaluate('accentProbe.reads')
    page.emulate_media(reduced_motion='no-preference')
    wait(page, "!document.querySelector('#wallMedia video').paused")
    page.click('#wallPause')
    wait(page, "state.wallPaused&&document.querySelector('#wallMedia video').paused")
    page.wait_for_timeout(2800)
    assert page.evaluate('accentProbe.reads') == count
    page.click('#wallPause')
    page.evaluate("""()=>{
      window.previousConfig=configStore.read()
      accentProbe.writes=0
      const write=Storage.prototype.setItem
      Storage.prototype.setItem=function(key,value){
        if(key===configStore.key)accentProbe.writes++
        return write.call(this,key,value)
      }
    }""")
    wait(page, """parseInt(accentSeed().slice(5),16)>170&&
        parseInt(accentSeed().slice(1,3),16)<80""")
    assert count+2 <= page.evaluate('accentProbe.reads') <= count+3
    assert page.evaluate("accentProbe.writes===0&&previousConfig===configStore.read()")
    assert page.evaluate('JSON.parse(configStore.read()).uiAccent') == {'mode': 'wallpaper', 'color': '#7653b7'}
    assert page.evaluate("""()=>Object.entries(TablayAccent.tones(accentSeed())).every(([key,value])=>
      document.documentElement.style.getPropertyValue('--theme-'+key)===value)""")


def project(page, clip):
    # Supply a generated project from the temporary profile's own storage.
    # Hovering the project may preheat a decoder but must not change the seed.
    page.evaluate("settings('wallengine')")
    page.evaluate("""async encoded=>{
      const root=await navigator.storage.getDirectory()
      const library=await root.getDirectoryHandle('myprojects',{create:true})
      const dir=await library.getDirectoryHandle('Colors',{create:true})
      async function write(name,content){
        const handle=await dir.getFileHandle(name,{create:true}),stream=await handle.createWritable()
        await stream.write(content);await stream.close()
      }
      await write('project.json',JSON.stringify({type:'video',file:'clip.webm',title:'Colors'}))
      await write('clip.webm',Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)))
      window.showDirectoryPicker=async()=>library
    }""", base64.b64encode(clip).decode())
    page.click('#wallProject')
    tile = page.locator('#weGrid .weTile').filter(has_text='Colors')
    old = page.evaluate('accentSeed()')
    tile.hover()
    wait(page, "document.querySelector('video.wePlayer:not(.weOn)')?.readyState>=2")
    assert page.evaluate('accentSeed()') == old
    tile.click()
    wait(page, "accentProbe.player&&parseInt(accentSeed().slice(1,3),16)>170")
    page.evaluate("settings('home')")


def disable(page):
    mode = page.locator('#accentMode')
    mode.select_option('custom')
    expect(page.locator('#accentHex')).to_have_value('#7653B7')
    count = page.evaluate('accentProbe.reads')
    page.wait_for_timeout(2800)
    assert page.evaluate('accentProbe.reads') == count
    assert page.evaluate("accentSeed()==='#7653b7'")
    mode.select_option('default')
    image(page, '#11de66')
    expect(page.locator('#photo')).to_be_visible()
    page.wait_for_timeout(200)
    assert page.evaluate("!accentSeed()")
    assert page.evaluate('accentProbe.reads') == count


def check(pw, target, dist, clip):
    lite = target.startswith('lite-')
    browser = target.removeprefix('lite-')
    ext = (dist/'lite' if lite else dist)/browser
    if not (ext/'manifest.json').is_file():
        raise ValueError('Build the requested extension first')
    edge = browser == 'edge'
    with pw.chromium.launch_persistent_context(
        '', headless=True, channel='msedge' if edge else 'chromium', offline=True, reduced_motion='reduce',
        args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}']
    ) as ctx:
        remote = []
        ctx.on('request', lambda req: remote.append(True) if req.url.startswith(('http:', 'https:')) else None)
        page, errors = open_page(ctx, 'edge://newtab/' if edge else 'chrome://newtab/')
        page.set_default_timeout(9000)
        probe(page)
        stills(page)
        video(page, clip)
        if not lite and page.evaluate("typeof ProjectPlayer!=='undefined'&&enabled('wallengine')"):
            project(page, clip)
            print(target, 'active project player OK', flush=True)
        disable(page)
        assert not errors, errors
        assert not remote
    print(target, 'wallpaper accents OK', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('targets', nargs='*')
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    options = parser.parse_args()
    clip = movie()
    with sync_playwright() as pw:
        for name in options.targets or ['edge', 'lite-edge']:
            check(pw, name, options.dist.resolve(), clip)
