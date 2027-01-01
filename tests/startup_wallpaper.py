"""Compare real Edge new tabs in offline, temporary Full extension profiles.

python -B -X utf8 tests/startup_wallpaper.py --before dist/previous-edge --runs 20
Uses generated images and video only. No access to a real Steam directory.
"""
import argparse
import base64
from contextlib import ExitStack
import json
import math
from pathlib import Path
import statistics
import subprocess
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright
from startup import ROOT, fixtures


PROBE = """(()=>{
    if (window!==top) return
    const t=window.tablayTimings={}
    const mark=key=>t[key]??=Math.round(performance.now()*10)/10
    let complete
    window.tablayReady=new Promise(resolve=>{complete=resolve})
    document.addEventListener('input',event=>{
        if(event.isTrusted&&event.target.id==='q'&&event.target.value==='g'&&
            document.querySelector('#suggest:not([hidden]) .result'))mark('input')
    })
    let last
    function frame(){
        const now=performance.now()
        if (last) t.gap=Math.max(t.gap||0,Math.round(now-last))
        last=now
        if (!t.end) requestAnimationFrame(frame)
    }
    const ready=new MutationObserver(()=>{
        if (!document.body?.classList.contains('painted')) return
        ready.disconnect()
        mark('ready')
        frame()
        complete()
    })
    ready.observe(document,{subtree:true,attributes:true,attributeFilter:['class']})
    const video=new MutationObserver(()=>{
        if (!document.querySelector('video.wePlayer.weOn')) return
        video.disconnect()
        mark('live')
    })
    video.observe(document,{subtree:true,childList:true,attributeFilter:['class']})
    const animate=Element.prototype.animate
    Element.prototype.animate=function(...args){
        const animation=animate.apply(this,args)
        if (this.closest('#paperIntro')){
            mark('fade')
            animation.finished.then(()=>{
                mark('end')
                document.documentElement.dataset.sampleDone='1'
            })
        }
        return animation
    }
})()"""


def media(folder):
    def render(source, *args):
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-f', 'lavfi', '-i', source,
                        '-an', *args], cwd=folder, check=True, timeout=60)
    render('testsrc2=s=3840x2160:r=1,noise=alls=15:allf=t', '-frames:v', '1',
           '-q:v', '2', 'wall.jpg')
    render('testsrc2=s=1920x1080:r=12', '-t', '1', '-c:v', 'libvpx',
           '-deadline', 'realtime', 'wall.webm')


def seed(ctx, folder, scenario, configs):
    page=ctx.new_page()
    page.goto('edge://newtab/')
    page.locator('body.painted').wait_for(state='attached')
    page.evaluate("""()=>{
        state.motion=true
        state.paperEntrance='soft'
        state.onlineIcons=false
        PaperMedia.choose('','silver')
    }""")
    if scenario=='thousand':
        config=dict(configs['thousand'],motion=True)
        page.evaluate('cfg=>localStorage.setItem(storeKey,JSON.stringify(cfg))',config)
    elif scenario in ('desktop','tiles'):
        config=dict(configs['desktop'],motion=True)
        if scenario=='tiles':
            config.update(tileDesktopPinned=True,layout='tiles')
        page.evaluate('cfg=>localStorage.setItem(storeKey,JSON.stringify(cfg))',config)
    elif scenario in ('uncached','photo','video'):
        page.evaluate("settings('home')")
        file='wall.webm' if scenario=='video' else 'wall.jpg'
        page.set_input_files('#wallFile',str(folder/file))
        page.locator('#photo:not([hidden]),#wallMedia video').wait_for()
    elif scenario=='project':
        # Use an origin-private directory, never an existing folder or helper.
        page.evaluate("""async encoded=>{
            const root=await navigator.storage.getDirectory()
            const folder=await root.getDirectoryHandle('Film',{create:true})
            async function write(name,data){
                const f=await folder.getFileHandle(name,{create:true})
                const out=await f.createWritable()
                await out.write(data)
                await out.close()
            }
            await write('project.json',JSON.stringify({type:'video',file:'clip.webm',title:'Film'}))
            await write('clip.webm',Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)))
            window.showDirectoryPicker=async()=>folder
            settings('wallengine')
        }""",base64.b64encode((folder/'wall.webm').read_bytes()).decode())
        page.click('#wallProject')
        page.locator('#weGrid .weTile').first.click()
        page.locator('#wallName').filter(has_text='Film').wait_for()
        assert page.evaluate('!!PaperMedia.record?.project?.ref')
    return page


def sample(ctx, control, scenario):
    if scenario=='uncached':
        control.evaluate("localStorage.removeItem('tablay.paper.curve.v1')")
    page=ctx.new_page()
    try:
        page.goto('edge://newtab/',wait_until='commit')
        if scenario in ('input','thousand'):
            # Resolve at the same DOM milestone in both builds. Avoid the
            # variable polling delay of waiting for a selector before typing.
            page.evaluate("""async()=>{
                await Promise.race([window.tablayReady,new Promise((_,reject)=>
                    setTimeout(()=>reject(Error('Tablay did not finish loading')),10000))])
                document.getElementById('q').focus()
            }""")
            page.keyboard.press('g')
        page.locator('html[data-sample-done]').wait_for(state='attached')
        if scenario=='project':
            page.locator('video.weOn').wait_for(state='attached')
            assert page.locator('.wePlayer').count()==1
        if scenario in ('uncached','photo'):
            assert page.evaluate("document.querySelector('#photo').naturalWidth===3840")
        if scenario=='video':
            assert page.evaluate("document.querySelector('#wallMedia video').videoWidth===1920")
        if scenario in ('desktop','tiles'):
            assert page.evaluate("currentStyleId()")==('tiles' if scenario=='tiles' else 'tablet')
        timing=page.evaluate('window.tablayTimings')
        if scenario in ('input','thousand'):
            assert 'input' in timing and timing['input']>=timing['ready'],timing
            assert not page.locator('script[src="catalog.js"]').count()
            if scenario=='thousand':
                assert page.evaluate('!state.full&&state.pages[0].items.length===1000')
        assert 'ready' in timing and 'end' in timing and ('live' in timing)==(scenario=='project'),timing
        return timing
    finally:
        page.close()


def benchmark(pw, folder, builds, scenarios, runs):
    configs=fixtures()
    results={}
    for scenario in scenarios:
        with ExitStack() as stack:
            sessions={}
            errors=[]
            for name, path in builds.items():
                ext=str(path.resolve(strict=True))
                ctx=stack.enter_context(pw.chromium.launch_persistent_context(
                    '',channel='msedge',headless=True,offline=True,reduced_motion='no-preference',
                    viewport=dict(width=1920,height=1080),color_scheme='light',
                    args=['--disable-extensions-except='+ext,'--load-extension='+ext]))
                ctx.on('weberror',lambda error:errors.append(str(error.error)))
                ctx.set_default_timeout(10000)
                ctx.add_init_script(PROBE)
                sessions[name]=(ctx,seed(ctx,folder,scenario,configs))
                results[name+' '+scenario]=[]
            # Discard one priming tab per build, then alternate build order.
            for i in range(runs+1):
                for name in (list(builds) if i%2 else reversed(builds)):
                    timing=sample(*sessions[name],scenario)
                    assert not errors,errors
                    if i:results[name+' '+scenario].append(timing)
            for name in builds:
                samples=results[name+' '+scenario]
                def summary(k):
                    values=sorted(t[k] for t in samples)
                    return [round(statistics.median(values)),round(values[math.ceil(runs*.90)-1])]
                print(name,scenario,'n',runs,'ms p50/p90',
                      {k:summary(k) for k in ('ready','fade','live','input','end','gap') if k in samples[0]},flush=True)
    return results


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--before',type=Path,help='previous unpacked Edge Full directory')
    parser.add_argument('--current',type=Path,default=ROOT/'dist/edge')
    parser.add_argument('--runs',type=int,default=20)
    parser.add_argument('--json',type=Path)
    choices=['silver','desktop','tiles','uncached','photo','video','project','input','thousand']
    parser.add_argument('--cases',nargs='+',choices=choices,default=choices)
    args=parser.parse_args()
    if args.runs<1:parser.error('expected a positive --runs count')
    builds={'before':args.before} if args.before else {}
    builds['current']=args.current
    with TemporaryDirectory(prefix='tablay-measure-') as temp, sync_playwright() as pw:
        folder=Path(temp)
        if set(args.cases)&{'uncached','photo','video','project'}:media(folder)
        results=benchmark(pw,folder,builds,args.cases,args.runs)
        if args.json:args.json.write_text(json.dumps(results,indent=2),encoding='utf-8')
