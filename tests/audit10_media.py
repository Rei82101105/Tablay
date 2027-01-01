"""Offline Edge. Run through 00's perf.py run 10 -- during the assigned slot.

One temporary profile per case. Two extension tabs, one separate reading tab.
All four cases use the same motion preference, sites, tile geometry and scroll.
"""
import argparse
from base64 import b64encode
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import time

import psutil

from edge_session import offline_edge
from tab_memory import cpu_seconds, install_video, make_video, renderer_id, ROOT, sample
from tile_media import fixtures

CASES = ('static', 'wall', 'tiles', 'both')

# A tile decoder is intentionally detached. Never keep it alive to count it.
SEED = """async ([clip, windows])=>{
    await view(true,'tablet')
    Core.setEnabled(state,'tiles',true)
    Object.assign(state,{onlineIcons:false,suggestSource:'local',motion:true,seconds:false,
                         tileDesktopPinned:true,page:0,windowsSettings:windows})
    syncMaterial()
    delete state.home
    const sync=Core.adapters.find(a=>a.id==='tiles').tileMediaSync()
    const c=document.createElement('canvas')
    c.width=160;c.height=96
    c.getContext('2d').fillStyle='#3388bb'
    c.getContext('2d').fillRect(0,0,c.width,c.height)
    const file=clip?new Blob([Uint8Array.from(atob(clip),s=>s.charCodeAt(0))],{type:'video/webm'}):
        await new Promise(resolve=>c.toBlob(resolve))
    const {id}=await sync.stage('a'.repeat(32),file)
    const sites=Array.from({length:160},(_,i)=>({uid:Core.uid(),name:'Test '+i,url:'https://example.org/'+i}))
    const pins=Array.from({length:4},()=>({card:'imageCard',size:'m',media:id,kind:clip?'video':undefined}))
    state.pages=[{name:'Demo',uid:Core.uid(),items:sites}]
    state.desktopData={tiles:JSON.stringify({auto:false,size:96,columns:4,lanes:1,
        searchCard:'off',timeCard:'off',groups:[{name:'Media',pins},
        {name:'Sites',pins:sites.map(({uid})=>({uid,size:'m'}))}]})}
    const create=document.createElement.bind(document),refs=new Set()
    document.createElement=(tag,...args)=>{
        const el=create(tag,...args)
        if(el instanceof HTMLVideoElement)refs.add(new WeakRef(el))
        return el
    }
    window.auditVideos=()=>{
        const all=new Set(document.querySelectorAll('video'))
        for(const ref of refs){
            const v=ref.deref()
            if(!v)refs.delete(ref)
            else if(v.hasAttribute('src'))all.add(v)
        }
        return [...all].map(v=>({wall:v.matches('#wallMedia video'),src:v.hasAttribute('src'),
            playing:!v.paused, muted:v.muted, ready:v.readyState,poster:!!v.poster,
            decoded:v.webkitDecodedFrameCount, time:v.currentTime}))
    }
    window.auditPaint=()=>[...document.querySelectorAll('.t-photo canvas,.t-photo img')]
        .filter(el=>el instanceof HTMLCanvasElement?el.width&&el.height:el.naturalWidth).length
    draw()
    await view(true,'tiles')
    return document.documentElement.dataset.ui
}"""

# Measure from the real visibility event, not from the CDP round trip.
ARM = """()=>{
    window.auditWake=new Promise(resolve=>{
        function wake(){
            if(document.hidden)return
            document.removeEventListener('visibilitychange',wake,true)
            const start=performance.now(), times=[], painted=[], cover=[]
            const wall=document.querySelector('#wallMedia video')
            function frame(){
                const elapsed=performance.now()-start, count=auditPaint()
                if(times.length<2){
                    times.push(+elapsed.toFixed(1))
                    painted.push(count)
                    if(wall)cover.push(!!wall.poster||wall.readyState>=2)
                }
                if(times.length<2||count<4&&elapsed<3000)return requestAnimationFrame(frame)
                resolve({times,painted,cover,completeMs:count===4?+elapsed.toFixed(1):null})
            }
            requestAnimationFrame(frame)
        }
        document.addEventListener('visibilitychange',wake,true)
    })
}"""


def pages(tabs):
    return [tab.evaluate("""()=>({hidden:document.hidden,asleep:PageStandby.asleep,
        top:document.querySelector('.t-scroll').scrollTop,painted:auditPaint(),videos:auditVideos()})""")
            for tab, _ in tabs]


def reading(tabs):
    # sample() deduplicates renderer PIDs. Its DOM-only 'media' field omits
    # detached decoders. Use the per-tab lists for all player assertions.
    total = sample(tabs)
    total.pop('media')
    return dict(renderer=total, pages=pages(tabs))


def check_visible(tab, wall, tiles):
    deadline = time.monotonic() + 5
    while True:
        videos = tab.evaluate('auditVideos()')
        if (tab.evaluate("!document.hidden&&!PageStandby.asleep&&auditPaint()===4"
                         "&&document.querySelector('.t-scroll').scrollTop===0")
                and sorted(v['wall'] for v in videos) == [False]*tiles + [True]*wall
                and all(v['playing'] and v['muted'] and v['ready'] >= 2 for v in videos)):
            return
        if time.monotonic() > deadline:
            raise AssertionError((videos, tab.evaluate('auditPaint()')))
        time.sleep(.05)


def away(tabs, other, seconds, wall, tiles):
    for tab, _ in tabs:
        tab.evaluate(ARM)
    other.activate()
    time.sleep(.25)
    start = time.monotonic()
    cpu = cpu_seconds(tabs)
    short = reading(tabs)
    time.sleep(max(0, seconds - (time.monotonic() - start)))
    end = reading(tabs)
    result = dict(early=short, end=end, seconds=round(time.monotonic()-start, 2),
                  cpu_ms=round(1000*(cpu_seconds(tabs)-cpu), 1), wake=[])
    assert not other.evaluate('document.hidden')
    for point, sleeping in [(short, False), (end, seconds > 12)]:
        for page in point['pages']:
            assert page['hidden'] and page['asleep'] == sleeping, page
            assert len(page['videos']) == int(wall), page
            for v in page['videos']:
                assert v['wall'] and v['muted'] and not v['playing'], v
                assert v['src'] != sleeping and (not sleeping or v['poster'] and not v['ready']), v
    for tab, _ in tabs:
        tab.activate()
        wake = tab.evaluate('window.auditWake')
        assert wake['completeMs'] is not None and all(wake['cover']), wake
        check_visible(tab, wall, tiles)
        result['wake'].append(wake)
    time.sleep(.6)
    result['settled'] = reading(tabs)
    return result


def scroll(tabs, wall, tiles):
    tab = tabs[-1][0]
    tab.evaluate("()=>{const s=document.querySelector('.t-scroll');s.scrollTop=s.scrollHeight}")
    time.sleep(.6)
    off = reading(tabs)
    page = off['pages'][-1]
    assert page['top'] > 1040 and not page['hidden'], page
    assert len(page['videos']) == int(wall) and all(v['wall'] and v['playing'] for v in page['videos']), page
    tab.evaluate("document.querySelector('.t-scroll').scrollTop=0")
    check_visible(tab, wall, tiles)
    time.sleep(.6)
    return off


def retained(tab):
    """Count wrappers after repeated mounts, without holding them across samples."""
    objects = {}
    for tag in ('HTMLImageElement', 'HTMLCanvasElement', 'HTMLVideoElement'):
        try:
            proto = tab.send('Runtime.evaluate', dict(expression=tag+'.prototype', objectGroup='audit10'))
            group = tab.send('Runtime.queryObjects', dict(prototypeObjectId=proto['result']['objectId'],
                                                          objectGroup='audit10'))
            result = tab.send('Runtime.callFunctionOn', dict(
                objectId=group['objects']['objectId'], returnByValue=True, functionDeclaration="""function(){
                    const detached=this.filter(n=>!n.isConnected)
                    return {all:this.length,detached:detached.length,withSource:detached.filter(n=>n.src).length}
                }"""))
            objects[tag] = result['result']['value']
        finally:
            tab.send('Runtime.releaseObjectGroup', {'objectGroup': 'audit10'})
    return objects


def scenario(browser, count, repeat, remounts, movie, wallpaper, windows):
    tabs = []
    flags = bool(wallpaper), bool(movie)
    for i in range(count):
        tab = browser.open(motion=True)
        if not i and wallpaper:
            install_video(tab, wallpaper)
        style = tab.evaluate(SEED, [movie, windows])
        time.sleep(1)
        check_visible(tab, *flags)
        tabs.append((tab, renderer_id(tab, tab)))
    other = browser.open(reading=True)
    assert renderer_id(other, other) not in {pid for _, pid in tabs}
    for tab, _ in tabs:
        tab.activate()
        check_visible(tab, *flags)
    time.sleep(.7)
    print(json.dumps(dict(edge=browser.version, version=tab.evaluate('chrome.runtime.getManifest().version'),
                          pids=[p for _, p in tabs], sites=160, style=style, initial=reading(tabs))), flush=True)
    for lap in range(repeat):
        off = scroll(tabs, *flags)
        brief = away(tabs, other, 1, *flags)
        standby = away(tabs, other, 15, *flags)
        print(json.dumps(dict(lap=lap+1, off=off, brief=brief, standby=standby,
                              system_cpu_pct=psutil.cpu_percent())), flush=True)
    assert all(renderer_id(t, t) == pid for t, pid in tabs)
    # Separate retained-state readings from natural residency and wake timing.
    for n in range(remounts + 1):
        if n:
            tab.evaluate("async()=>{await view(true,'tablet');await view(true,'tiles')}")
            time.sleep(.8)
            check_visible(tab, *flags)
        for target in {pid: t for t, pid in tabs}.values():
            target.send('HeapProfiler.collectGarbage')
        point = dict(remounts=n, post_gc=reading(tabs))
        if not repeat and n in (0, remounts):
            point['wrappers'] = retained(tab)
        print(json.dumps(point), flush=True)
    if not repeat:
        time.sleep(6)
        tab.send('HeapProfiler.collectGarbage')
        print(json.dumps(dict(rested=reading(tabs), wrappers=retained(tab))), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--build', type=Path, default=ROOT / 'dist' / 'edge')
    parser.add_argument('--cases', nargs='+', choices=CASES, default=CASES)
    parser.add_argument('--repeat', type=int, default=3)
    parser.add_argument('--remounts', type=int, default=3)
    parser.add_argument('--tabs', type=int, default=2)
    parser.add_argument('--windows', action='store_true')
    args = parser.parse_args()
    if args.tabs < 1 or min(args.repeat, args.remounts) < 0:
        parser.error('Expected positive tabs and nonnegative repeat/remount counts')
    with TemporaryDirectory(prefix='tablay-audit10-') as tmp:
        clip = None
        if set(args.cases) & {'tiles', 'both'}:
            clip = b64encode(fixtures(Path(tmp))[0].read_bytes()).decode()
        paper = make_video(tmp) if set(args.cases) & {'wall', 'both'} else None
        for case in args.cases:
            print(json.dumps(dict(case=case)), flush=True)
            psutil.cpu_percent()
            with offline_edge(args.build) as browser:
                scenario(browser, args.tabs, args.repeat, args.remounts, clip if case in ('tiles', 'both') else None,
                         paper if case in ('wall', 'both') else None, args.windows)


if __name__ == '__main__':
    main()
