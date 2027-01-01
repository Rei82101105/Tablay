"""Exercise a real zero-area scroll boundary and short switches in offline Edge."""
from base64 import b64encode
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import time

from audit10_media import ROOT, SEED, check_visible, fixtures, offline_edge

# Use a fresh observation at each stop to measure geometry independently of
# the deck's long-lived observer (whose threshold crossings are under test).
BOUNDARY = """offset=>new Promise(resolve=>{
    const scroller=document.querySelector('.t-scroll')
    const cells=[...document.querySelectorAll('.t-photo')]
    const bottom=Math.max(...cells.map(el=>el.getBoundingClientRect().bottom))
    scroller.scrollTop+=bottom-scroller.getBoundingClientRect().top+offset
    const probe=new IntersectionObserver(entries=>{
        probe.disconnect()
        const height=Math.max(...entries.map(e=>e.intersectionRect.height))
        const touching=entries.some(e=>e.isIntersecting)
        const initial=auditVideos().map(v=>v.decoded)
        setTimeout(()=>resolve({offset,height,touching,initial,painted:auditPaint(),videos:auditVideos()}),300)
    })
    for(const cell of cells)probe.observe(cell)
})"""

# Pixel readbacks are intentionally outside the timing benchmark.
PIXELS = """()=>{
    window.firstPaint=new Promise(resolve=>{
        function visible(){
            if(document.hidden)return
            document.removeEventListener('visibilitychange',visible,true)
            const frames=[]
            function sample(){
                const good=[...document.querySelectorAll('.t-photo canvas')].filter(c=>{
                    const {data}=c.getContext('2d').getImageData(0,0,c.width,c.height)
                    return data.some((x,i)=>i%4!==3&&x>60)&&data.some((x,i)=>i%4===3&&x>0)
                })
                frames.push(good.length)
                if(frames.length===2)resolve(frames)
                else requestAnimationFrame(sample)
            }
            requestAnimationFrame(sample)
        }
        document.addEventListener('visibilitychange',visible,true)
    })
}"""


# Use a distinctive idle delay and count just that group's timers. The
# observer must never leave a timer armed for an offscreen or hidden group.
GROUP = """async()=>{
    await view(true,'tablet')
    const model=JSON.parse(state.desktopData.tiles), group=model.groups[0]
    group.live={source:'wallpaper',effect:'fade',order:'together',idle:170}
    for(const p of group.pins)p.play='hover'
    state.desktopData.tiles=JSON.stringify(model)
    const pending=new Set(), schedule=window.setTimeout, cancel=window.clearTimeout
    window.setTimeout=(fn,ms,...args)=>{
        const id=schedule(fn,ms,...args)
        if(ms===170000)pending.add(id)
        return id
    }
    window.clearTimeout=id=>{pending.delete(id);cancel(id)}
    window.groupTimers=()=>pending.size
    await view(true,'tiles')
}"""


def idle_group(tab, other):
    tab.evaluate(GROUP)
    counts = []
    for _ in range(3):
        time.sleep(.6)
        counts.append(tab.evaluate('groupTimers()'))
        assert not tab.evaluate('auditVideos().some(v=>v.playing)')
        tab.evaluate("document.querySelector('.t-scroll').scrollTop=2000")
        time.sleep(.3)
        counts.append(tab.evaluate('groupTimers()'))
        tab.evaluate("document.querySelector('.t-scroll').scrollTop=0")
        time.sleep(.4)
        counts.append(tab.evaluate('groupTimers()'))
        other.activate()
        time.sleep(.3)
        counts.append(tab.evaluate('groupTimers()'))
        tab.activate()
        time.sleep(.4)
        counts.append(tab.evaluate('groupTimers()'))
        assert not tab.evaluate('auditVideos().some(v=>v.playing)')
        tab.evaluate("async()=>{await view(true,'tablet');await view(true,'tiles')}")
    print('group timers', counts, flush=True)
    assert counts == [1, 0, 1, 0, 1]*3
    time.sleep(.6)
    timers = []
    for offset in (0, 4, 0, -60):
        tab.evaluate(BOUNDARY, offset)
        timers.append(tab.evaluate('groupTimers()'))
    print('group boundary timers', timers, flush=True)
    assert timers == [0, 0, 0, 1], timers


def exercise(browser, clip, windows):
    tab = browser.open(motion=True)
    style = tab.evaluate(SEED, [clip, windows])
    time.sleep(1)
    check_visible(tab, False, True)
    other = browser.open(reading=True)
    tab.activate()
    check_visible(tab, False, True)
    failures = []
    for lap in range(3):
        stops = [tab.evaluate(BOUNDARY, offset) for offset in (0, 4, 0, -60)]
        print(style, lap, json.dumps(stops), flush=True)
        assert [s['height'] for s in stops] == [0, 0, 0, 60], stops
        assert [s['touching'] for s in stops] == [True, False, True, True], stops
        if any(s['videos'] or s['painted'] for s in stops[:3]):
            failures.append('playing at zero area')
        active = stops[-1]['videos']
        if stops[-1]['painted'] != 4 or len(active) != 1 or not active[0]['playing'] or not active[0]['muted']:
            failures.append('no shared muted player after re-entry')
        # Reset even on a broken baseline to check the next path in isolation.
        tab.evaluate("document.querySelector('.t-scroll').scrollTop=2000")
        time.sleep(.3)
        tab.evaluate("document.querySelector('.t-scroll').scrollTop=0")
        check_visible(tab, False, True)
        if lap == 2:
            # An open dialog keeps the desktop busy and can skip board-level release.
            tab.evaluate("""()=>{window.busyDialog=document.body.appendChild(document.createElement('dialog'))
                busyDialog.showModal()}""")
        tab.evaluate(PIXELS)
        other.activate()
        time.sleep(.5)
        assert tab.evaluate('document.hidden&&!PageStandby.asleep&&!auditVideos().length')
        if lap:
            tab.evaluate("document.dispatchEvent(new Event('freeze'))")
            assert tab.evaluate('PageStandby.asleep&&!auditVideos().length')
            if not tab.evaluate("""()=>{
                const cells=[...document.querySelectorAll('.t-photo canvas')]
                return cells.length===4&&cells.every(c=>Math.max(c.width,c.height)<=128)
            }"""):
                failures.append('missing or oversized standby poster')
        tab.activate()
        pixels = tab.evaluate('window.firstPaint')
        print(style, lap, 'pixels', pixels, flush=True)
        if pixels != [4, 4]:
            failures.append('empty video frame on return')
        if lap == 2:
            tab.evaluate("busyDialog.close();busyDialog.remove()")
        check_visible(tab, False, True)
        time.sleep(.35)
        assert tab.evaluate("""()=>auditVideos().length===1&&auditVideos()[0].decoded>2&&
            document.querySelectorAll('.t-photo canvas').length===4&&
            [...document.querySelectorAll('.t-photo canvas')].every(c=>c.width>128)""")
    idle_group(tab, other)
    return failures


if __name__ == '__main__':
    with TemporaryDirectory(prefix='tablay-audit10-edge-') as tmp:
        clip = b64encode(fixtures(Path(tmp))[0].read_bytes()).decode()
        errors = []
        for windows in (False, True):
            with offline_edge(ROOT / 'dist' / 'edge') as browser:
                errors.extend(exercise(browser, clip, windows))
        assert not errors, errors
