"""Opt-in local compatibility checks for authorized scene.pkg directories.

Offline temporary Chromium, no saved frames, no project code or audio output.
A successful frame is not a claim that every effect matches the original.
"""
import argparse
import json
from pathlib import Path

from playwright.sync_api import sync_playwright
from wallpaper_local import ROOT, wait


def projects(paths):
    found = {}
    for folder in paths:
        if not folder.is_dir():
            raise ValueError('Expected a project folder or local collection')
        for packet in ([folder/'scene.pkg'] if (folder/'scene.pkg').is_file()
                       else sorted(folder.glob('*/scene.pkg'))):
            manifest = packet.parent/'project.json'
            if packet.is_file() and manifest.is_file():
                found[packet.resolve()] = manifest
    if not found:
        raise ValueError('No scene packages found')
    return found


def check(page, packet, manifest, day_night):
    if packet.stat().st_size > 512*1024**2 or manifest.stat().st_size > 4*1024**2:
        raise ValueError('Above the test size limit')
    meta = json.loads(manifest.read_bytes())
    if str(meta.get('type', 'scene')).lower() != 'scene':
        raise ValueError('Unexpected project type')
    page.goto('chrome://newtab/')
    wait(page, "typeof ready!=='undefined'&&ready")
    page.evaluate("""async()=>{
        const input=document.createElement('input')
        input.type='file';input.id='packet'
        const frame=document.createElement('iframe')
        frame.sandbox='allow-scripts';frame.allow='autoplay'
        frame.style.cssText='position:fixed;inset:0;width:960px;height:540px;border:0'
        frame.src=chrome.runtime.getURL('plugins/wallengine/scene.html')+'?resources=native'
        const loaded=new Promise(resolve=>frame.onload=()=>resolve())
        document.body.append(input,frame)
        await loaded
        const {port1,port2}=new MessageChannel()
        window.exchange=(data,reply)=>new Promise((resolve,reject)=>{
            const t=setTimeout(()=>reject(Error('Scene reply timeout')),30000)
            port1.onmessage=({data:m})=>{
                if(m.type==='error')reject(Error('Scene failed'))
                if(m.type!==reply)return
                clearTimeout(t);resolve(m)
            }
            if(data.type==='tablay-scene')frame.contentWindow.postMessage(data,'*',[port2])
            else port1.postMessage(data)
        })
        window.send=data=>port1.postMessage(data)
    }""")
    frame = next(f for f in page.frames if '/scene.html' in f.url)
    assert frame.evaluate("origin==='null' && !globalThis.chrome?.runtime?.connectNative")
    if day_night:
        # Only the opaque scene clock sees test time. No OS time changes.
        frame.evaluate("""()=>{
            window.hour=10
            const RealDate=Date
            window.Date=class extends RealDate {
                constructor(...args){super(...args);if(!args.length)this.setHours(hour,0,0,0)}
            }
        }""")
    page.set_input_files('#packet', packet)
    info = page.evaluate("""async general=>{
        const meta={type:'scene',file:'scene.pkg',general}
        const data=await exchange({type:'tablay-scene',file:document.querySelector('#packet').files[0],
            meta,properties:{},pixels:{width:960,height:540}},'ready')
        send({type:'configure',fps:24,fit:'cover',x:50,y:50,pointer:true})
        return {fields:ProjectPrefs.fields(meta).filter(f=>f.type!=='text').length,
                images:data.imageKeys.length,bank:data.bank}
    }""", meta.get('general', {}))
    samples = []
    for hour in ([10, 22, 10] if day_night else [None]):
        if day_night:
            frame.evaluate("h=>{window.hour=h;SceneClock.update()}", hour)
        page.wait_for_timeout(1400 if day_night else 250)
        sample = page.evaluate("""async()=>{
            const {blob}=await exchange({type:'capture'},'poster')
            const bitmap=await createImageBitmap(blob)
            const g=new OffscreenCanvas(80,45).getContext('2d')
            g.drawImage(bitmap,0,0,80,45);bitmap.close()
            const pixels=g.getImageData(0,0,80,45).data,avg=[0,0,0]
            let lo=765,hi=0
            for(let i=0;i<pixels.length;i+=4){
                const sum=pixels[i]+pixels[i+1]+pixels[i+2]
                lo=Math.min(lo,sum);hi=Math.max(hi,sum)
                for(let j=0;j<3;j++)avg[j]+=pixels[i+j]
            }
            return {range:hi-lo,rgb:avg.map(n=>Math.round(n/360)/10)}
        }""")
        if sample['range'] < 20:
            raise AssertionError('Uniform frame, check solid-color scenes manually')
        samples.append(sample['rgb'])
    page.evaluate("send({type:'stop'})")
    if day_night:
        def distance(a, b):
            return max(abs(x-y) for x, y in zip(a, b))
        change = min(distance(samples[0], samples[1]), distance(samples[2], samples[1]))
        drift = distance(samples[0], samples[2])
        if change < max(3, 2*drift):
            raise AssertionError('No repeatable day/night difference')
    return info, samples


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folders', nargs='+', type=Path)
    parser.add_argument('--day-night', action='store_true', help='Only for scenes with distinct day and night palettes')
    args = parser.parse_args()
    items = projects(args.folders)
    ext = ROOT/'dist'/'chrome'
    if not (ext/'plugins/wallengine/scene.html').is_file():
        parser.error('Build the Full profile first')
    failures = 0
    with sync_playwright() as pw:
        ctx = pw.chromium.launch_persistent_context('', channel='chromium', headless=True,
            offline=True, viewport=dict(width=960, height=540), args=[
                '--disable-extensions-except='+str(ext), '--load-extension='+str(ext),
                '--enable-unsafe-swiftshader', '--mute-audio', '--disable-audio-output'])
        try:
            for packet, manifest in items.items():
                page = ctx.new_page()
                errors = []
                page.on('pageerror', lambda error: errors.append(type(error).__name__))
                try:
                    info, samples = check(page, packet, manifest, args.day_night)
                    if errors:
                        raise AssertionError('Page error')
                    print(packet.parent.name, 'OK', info, samples, flush=True)
                except Exception as error:
                    failures += 1
                    # Avoid logging paths, author metadata, scripts, or image data.
                    detail = str(error) if type(error) is AssertionError else type(error).__name__
                    print(packet.parent.name, 'FAIL', detail, flush=True)
                finally:
                    page.close()
        finally:
            ctx.close()
    print(len(items)-failures, 'of', len(items), 'passed')
    return int(bool(failures))


if __name__ == '__main__':
    raise SystemExit(main())
