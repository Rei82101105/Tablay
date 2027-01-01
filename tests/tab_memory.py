"""Count each renderer once while multiple real Edge tabs are hidden.

Default: a separate reading tab in front of four Full new tabs. --tiles
loads the offline fixture, or pass --book a local HTML. --repeat reuses
those tabs for several trips to the foreground page. --cycles instead
runs the existing open / jump / close workload without a network recorder.
Only counts and timings are emitted. No personal browser profile is used.
"""
import argparse
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import time

import psutil

from edge_session import offline_edge
from tile_fixture import generate
from tile_performance import ICON_COVERAGE, ROOT, renderer_id, run


def make_video(directory):
    path = Path(directory) / 'motion.webm'
    subprocess.run([
        'ffmpeg', '-nostdin', '-loglevel', 'error', '-f', 'lavfi', '-i',
        'testsrc2=size=1920x1080:rate=30:duration=4', '-an', '-threads', '2',
        '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-g', '30', '-b:v', '4M', str(path),
    ], check=True)
    return path


def install_video(tab, path, *, foreground=False):
    # Use a native File so a base64 copy does not affect the measured heap.
    ref = tab.send('Runtime.evaluate', {'expression':
        "document.body.appendChild(Object.assign(document.createElement('input'),{type:'file',hidden:true}))"
    })['result']['objectId']
    try:
        tab.send('DOM.setFileInputFiles', {'objectId': ref, 'files': [str(path)]})
        install = """async function(){
          this.remove()
          const video=document.createElement('video')
          video.loop=video.muted=true
          video.src=URL.createObjectURL(this.files[0])
          document.body.replaceChildren(video)
          await video.play()
          return true
        }""" if foreground else "function(){this.remove();return PaperMedia.local(this.files[0],()=>true)}"
        result = tab.send('Runtime.callFunctionOn', dict(
            objectId=ref, awaitPromise=True, returnByValue=True, userGesture=True,
            functionDeclaration=install))
        if result.get('result', {}).get('value') is not True:
            raise RuntimeError('Could not import the generated video')
    finally:
        tab.send('Runtime.releaseObject', {'objectId': ref})


# Install while the page is still warm. Measure from the visibility event,
# independent of the round trip to the test process. Check the actual links
# in the viewport at frame two. Keep no references to their DOM nodes.
ARM_WAKE = """([tiles,video])=>{
    const coverage=""" + ICON_COVERAGE + """
    function view(){
      if(!tiles)return null
      const scroller=document.querySelector('.t-scroll')
      if(!scroller)throw Error('Expected a board')
      const box=scroller.getBoundingClientRect()
      const ids=[...scroller.querySelectorAll('.t-board .t-pin:not(.t-widget)')].flatMap(el=>{
        const r=el.getBoundingClientRect()
        return el.site&&r.width&&r.height&&r.bottom>box.top&&r.top<box.bottom?[el.site.uid]:[]
      })
      return {top:scroller.scrollTop,ids:ids.sort(),...coverage()}
    }
    const initial=view()
    window.testWake=new Promise(resolve=>{
      function visible(){
        if(document.hidden)return
        document.removeEventListener('visibilitychange',visible,true)
        const start=performance.now()
        if(video)window.testPlayback=new Promise(done=>{
          const v=document.querySelector('#wallMedia video')
          if(!v)return done(null)
          const cancel=setTimeout(()=>done(null),5000)
          v.requestVideoFrameCallback((_,first)=>{
            function next(now,frame){
              if(v.paused||frame.mediaTime===first.mediaTime)return v.requestVideoFrameCallback(next)
              clearTimeout(cancel)
              done(performance.now()-start)
            }
            v.requestVideoFrameCallback(next)
          })
        })
        requestAnimationFrame(()=>{
          const frame1=performance.now()-start
          requestAnimationFrame(()=>{
            const frame2=performance.now()-start
            try{
              const after=view()
              const ok=!tiles||initial.ids.length>0&&Math.abs(initial.top-after.top)<=1&&
                JSON.stringify(initial.ids)===JSON.stringify(after.ids)&&after.displayed>=initial.displayed
              resolve({ok:ok&&!document.hidden,frame1,frame2,sites:after?.ids.length,icons:after?.displayed})
            }catch{resolve({ok:false})}
          })
        })
      }
      document.addEventListener('visibilitychange',visible,true)
    })
}"""


def sample(tabs):
    totals = dict(private_MiB=0, uss_MiB=0, js_MiB=0, nodes=0, listeners=0)
    processes = {pid: tab for tab, pid in tabs}
    for pid, tab in processes.items():
        memory = psutil.Process(pid).memory_full_info()
        totals['uss_MiB'] += memory.uss / 1048576
        if hasattr(memory, 'private'):
            totals['private_MiB'] += memory.private / 1048576
        else:
            totals.pop('private_MiB', None)
        totals['js_MiB'] += tab.send('Runtime.getHeapUsage')['usedSize'] / 1048576
        dom = tab.send('Memory.getDOMCounters')
        totals['nodes'] += dom['nodes']
        totals['listeners'] += dom['jsEventListeners']
    result = {key: round(value, 2) for key, value in totals.items()}
    flags = [t.evaluate("""()=>[
        document.hidden, typeof PageStandby!=='undefined'&&PageStandby.asleep,
        typeof clockTimer!=='undefined'&&!!clockTimer,
        document.querySelectorAll('.t-pin').length,
        document.querySelectorAll('video[src],iframe.wePlayer').length
    ]""") for t, _ in tabs]
    result['processes'] = len(processes)
    for index, name in enumerate(('hidden', 'asleep', 'clocks', 'mounted', 'media')):
        result[name] = sum(row[index] for row in flags)
    return result


def cpu_seconds(tabs):
    total = 0
    for pid in {pid for _, pid in tabs}:
        times = psutil.Process(pid).cpu_times()
        total += times.user + times.system
    return total


def foreground_frames(tab):
    return tab.evaluate("""()=>{
        const video=document.querySelector('video')
        if(video.paused||video.error||document.hidden)throw Error('Playback stopped')
        const q=video.getVideoPlaybackQuality()
        return {total:q.totalVideoFrames,dropped:q.droppedVideoFrames}
    }""")


def residency(browser, count, delay, book, clip=None, foreground_clip=None, repeat=1):
    tabs = []
    result = dict(browser=browser.version, tabs=count, tiles=bool(book), video=bool(clip))
    for i in range(count):
        tab = browser.open(motion=bool(clip))
        if not i:
            result['version'] = tab.evaluate('chrome.runtime.getManifest().version')
            if book:
                initial = run(tab, book, True, True, 1, direct=True)
                result.update(links=initial['import']['links'], pins=initial['total_pins'],
                              icons=initial['synthetic_icons'])
                tab.evaluate("async()=>await view(true,'tiles')")
                time.sleep(.5)
            if clip:
                install_video(tab, clip)
        if clip:
            deadline = time.monotonic() + 10
            while not tab.evaluate("!!document.querySelector('#wallMedia video:is([src])')&&"
                                   "!document.querySelector('#wallMedia video').paused"):
                if time.monotonic() >= deadline:
                    raise RuntimeError('The generated video did not start')
                time.sleep(.05)
        if book:
            tab.evaluate("""fraction=>{
              const scroller=document.querySelector('.t-scroll')
              scroller.scrollTop=scroller.scrollHeight*fraction
            }""", (i + 1) / max(8, count + 1))
        time.sleep(.7)
        tabs.append((tab, renderer_id(tab, tab)))
    for tab, _ in tabs[:-1]:
        tab.activate()
        time.sleep(.16)
    tabs[-1][0].activate()
    time.sleep(.6)
    # Keep the same renderers, scroll positions and players across rounds.
    # Arm callbacks before switching so even the first visible frame counts.
    rounds = []
    for lap in range(repeat):
        for tab, _ in tabs:
            tab.evaluate(ARM_WAKE, [bool(book), bool(clip)])
        active = sample(tabs)
        if lap == 0:
            other = browser.open(reading=True)
            if foreground_clip:
                install_video(other, foreground_clip, foreground=True)
        else:
            other.activate()
        time.sleep(.5)
        if lap == 0 and renderer_id(other, other) in {pid for _, pid in tabs}:
            raise RuntimeError('Reading tab shares the measured renderer')
        rounds.append(dict(active=active, **measure_absence(tabs, other, delay, clip, foreground_clip)))
    for tab, pid in tabs:
        if pid != renderer_id(tab, tab):
            raise RuntimeError('Tab changed renderer')
    if repeat == 1:
        result.update(rounds[0])
    else:
        result['rounds'] = rounds
    return result


def measure_absence(tabs, other, delay, clip, foreground_clip):
    result = {}
    if foreground_clip:
        first = foreground_frames(other)
    cpu_start = cpu_seconds(tabs)
    start = time.monotonic()
    for elapsed in sorted({0, 5, 15, 35, delay}):
        if elapsed > delay:
            continue
        time.sleep(max(0, start + elapsed - time.monotonic()))
        point = sample(tabs)
        if point['hidden'] != len(tabs) or other.evaluate('document.hidden'):
            raise RuntimeError('Tab visibility changed during measurement')
        point['cpu_ms'] = round(1000 * (cpu_seconds(tabs) - cpu_start), 1)
        result[f'hidden_{elapsed}s'] = point
    if foreground_clip:
        playing = {k: v-first[k] for k, v in foreground_frames(other).items()}
        if playing['total'] <= playing['dropped']:
            raise RuntimeError('No video frames presented in the foreground tab')
        result['foreground_video'] = playing
    # Never force GC during residency or before the timed switches.
    frames, wake = [], []
    for tab, _ in tabs:
        begin = time.perf_counter()
        tab.activate()
        detail = tab.evaluate('window.testWake')
        frames.append(round((time.perf_counter() - begin) * 1000, 1))
        if not detail or not detail['ok']:
            raise RuntimeError('Page not visible or lost tiles, position or icons on return')
        if clip:
            detail['playback'] = tab.evaluate('window.testPlayback')
            if not detail['playback']:
                raise RuntimeError('Video did not resume on return')
        wake.append({k: round(v, 1) for k, v in detail.items() if k != 'ok'})
    result.update(return_two_frames_ms=frames, wake=wake, returned=sample(tabs))
    time.sleep(.6)
    result['settled'] = sample(tabs)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--build', type=Path, default=ROOT / 'dist' / 'edge')
    parser.add_argument('--edge', type=Path, help='Edge executable (defaults to the Windows installation)')
    parser.add_argument('--tabs', type=int, default=4)
    parser.add_argument('--seconds', type=int, default=65)
    parser.add_argument('--repeat', type=int, default=1, help='Repeat the absence with the same set of tabs')
    parser.add_argument('--tiles', action='store_true')
    parser.add_argument('--book', type=Path)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument('--cycles', type=int, default=0)
    modes.add_argument('--video', action='store_true', help='Use a generated 1080p local video. Requires FFmpeg')
    parser.add_argument('--foreground-video', action='store_true',
                        help='Play an independent 1080p video in the foreground tab. Requires FFmpeg')
    parser.add_argument('--natural', action='store_true', help='Do not trigger garbage collection in --cycles')
    args = parser.parse_args()
    if args.tabs < 1 or args.seconds < 1 or args.repeat < 1 or args.cycles < 0:
        parser.error('Use positive tabs, seconds and repeat, and nonnegative cycles')
    if args.cycles and args.repeat != 1:
        parser.error('--repeat is for the multi-tab test, omit --cycles')
    if args.natural and not args.cycles:
        parser.error('--natural requires --cycles')
    if args.cycles and args.foreground_video:
        parser.error('--foreground-video requires the multi-tab test, omit --cycles')
    with TemporaryDirectory(prefix='tablay-fixture-') as temp:
        book = args.book
        if not book and (args.tiles or args.cycles):
            book = Path(temp) / 'bookmarks.html'
            book.write_text(generate(), encoding='utf-8')
        clip = make_video(temp) if args.video or args.foreground_video else None
        with offline_edge(args.build, args.edge) as browser:
            if args.cycles:
                result = run(browser.open(), book, True, True, args.cycles, direct=True, natural=args.natural)
                result['natural'] = args.natural
            else:
                result = residency(browser, args.tabs, args.seconds, book, clip if args.video else None,
                                   clip if args.foreground_video else None, args.repeat)
    print(json.dumps(result, indent=2))


if __name__ == '__main__':
    main()
