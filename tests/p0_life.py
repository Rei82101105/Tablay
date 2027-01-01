"""Exercise large media desktops in a single disposable offline Edge session.

python -B -X utf8 tests/p0_life.py --tabs 3 --cycles 5 --out dist/p0/smoke
python -B -X utf8 tests/p0_life.py --duration-hours 72 --seconds 65 --out dist/p0/soak

Each lap closes/reopens the large board, visits another desktop, scrolls
offscreen, switches tabs briefly, freezes/resumes, then waits out the real
standby deadline. --seconds 0 skips only the timed absence. --gc-every N
adds diagnostic GC AFTER every Nth settled lap, off by default. Never mix
those runs with natural residency measurements. Checkpoints stream to
JSON Lines. Only counts, versions, timings and process metrics leave Edge.
"""
import argparse
from base64 import b64encode
from datetime import datetime, timezone
import json
import math
from pathlib import Path
from tempfile import TemporaryDirectory
import time

from edge_session import offline_edge
from tab_memory import ROOT, cpu_seconds, install_video, make_video, renderer_id, sample
from tile_fixture import generate
from tile_media import fixtures
from tile_performance import run


PROBE = Path(__file__).with_suffix('.js').read_text(encoding='utf-8')
ERRORS = ('errors', 'rejections', 'consoleErrors', 'mediaErrors', 'missing', 'unmuted')


class Log:
    def __init__(self, out):
        self.out = out
        self.start = time.monotonic()
        self.lap = self.completed = self.failed = 0
        self.trends = {}

    def write(self, stage, **data):
        row = dict(lap=self.lap, stage=stage, seconds=round(time.monotonic()-self.start, 2),
                   utc=datetime.now(timezone.utc).isoformat(timespec='seconds'), **data)
        with (self.out/'checkpoints.jsonl').open('a', encoding='utf-8') as stream:
            stream.write(json.dumps(row)+'\n')

    def track(self, stage, values):
        # Bounded per-phase summaries. Even a multi-day run keeps only the
        # latest reading and extrema in Python. The JSONL retains every point.
        trend = self.trends.setdefault(stage, {})
        for key, value in values.items():
            if type(value) in (int, float):
                item = trend.setdefault(key, dict(first=value, min=value, max=value, count=0))
                item.update(last=value, min=min(item['min'], value), max=max(item['max'], value),
                            count=item['count']+1)

    def check(self, condition, reason):
        if not condition:
            self.failed += 1
            self.write('failure', reason=reason)
            raise RuntimeError(reason)

    def status(self, state):
        result = dict(status=state, completed=self.completed, failures=self.failed,
                      elapsed_s=round(time.monotonic()-self.start, 2), trends=self.trends)
        tmp = self.out/'summary.tmp'
        tmp.write_text(json.dumps(result, indent=2), encoding='utf-8')
        tmp.replace(self.out/'summary.json')
        print(state, self.completed, 'laps,', result['elapsed_s'], 's', flush=True)


def checkpoint(log, tabs, stage, **metrics):
    # sample deduplicates the renderer, including when Edge hosts all the
    # tabs in one process. Its 'media' metric misses detached tile players.
    memory = sample(tabs)
    memory.pop('media')
    pages = [tab.evaluate('p0.point()') for tab, _ in tabs]
    log.write(stage, renderer=memory, pages=pages, **metrics)
    counts = {k: sum(p[k] for p in pages) for k in
              (*ERRORS, 'videos', 'attached', 'playing', 'tilePlayers', 'sources', 'reads')}
    log.track(stage, {**memory, **metrics, **counts})
    log.check(not any(counts[k] for k in ERRORS), stage+' page or media error')
    return pages


def visible(tab, log):
    deadline = time.monotonic()+8
    while time.monotonic() < deadline:
        p = tab.evaluate('p0.point()')
        if (not p['hidden'] and not p['asleep'] and p['top'] == 0 and p['painted'] == 4
                and p['tilePlayers'] == 1 and p['playing'] == p['videos'] == 2 and p['wallReady'] >= 2
                and p['decoded'] and tab.evaluate("!!document.querySelector('.t-photo[data-media=slides] img')")):
            return
        time.sleep(.05)
    log.write('unready', page=p)
    log.check(False, 'Expected four painted video tiles, one shared decoder and one wallpaper')


def prepare(browser, args, log, temp):
    book = temp/'synthetic.html'
    book.write_text(generate(), encoding='utf-8')
    clip = b64encode(fixtures(temp)[0].read_bytes()).decode()
    movie = make_video(temp)
    tabs = []
    for index in range(args.tabs):
        tab = browser.open(motion=True)
        if not index:
            initial = run(tab, book, True, True, 1, direct=True)
            log.write('fixture', browser=browser.version, version=initial['version'], tabs=args.tabs,
                      links=initial['import']['links'], pins=initial['total_pins'],
                      icons=initial['synthetic_icons'], gallery=args.photos,
                      duration_hours=args.duration_hours, cycles=args.cycles,
                      absence_s=args.seconds, remounts=args.remounts, gc_every=args.gc_every)
            log.check(initial['import']['links'] == 5000 and initial['total_pins'] >= 4700, 'Wrong fixture')
            install_video(tab, movie)
        tab.evaluate(PROBE)
        if index:
            # Startup can create a detached decoder before instrumentation.
            # Rebuild once so this tab, too, is measured from its first play.
            tab.evaluate('renderDesk()')
        else:
            log.check(tab.evaluate('data=>p0.seed(data)', [clip, args.photos]), 'Cannot seed media')
        visible(tab, log)
        tabs.append((tab, renderer_id(tab, tab)))
    other = browser.open(reading=True)
    log.check(renderer_id(other, other) not in {pid for _, pid in tabs}, 'Reader shares a renderer')
    for tab, _ in tabs:
        tab.activate()
        visible(tab, log)
    time.sleep(.55)
    checkpoint(log, tabs, 'initial')
    return tabs, other


def absence(tabs, other, log, kind, seconds):
    for tab, _ in tabs:
        tab.evaluate('p0.arm()')
    other.activate()
    start = time.monotonic()
    cpu = cpu_seconds(tabs)
    if kind == 'freeze':
        for tab, _ in tabs:
            tab.send('Page.setWebLifecycleState', {'state': 'frozen'})
        time.sleep(.2)
        for tab, _ in tabs:
            tab.send('Page.setWebLifecycleState', {'state': 'active'})
    time.sleep(max(0, start+seconds-time.monotonic()))
    pages = checkpoint(log, tabs, kind, cpu_ms=round((cpu_seconds(tabs)-cpu)*1000, 1),
                       hidden_s=round(time.monotonic()-start, 2))
    log.check(not other.evaluate('document.hidden'), 'Reader lost focus')
    for p in pages:
        sleep = kind != 'short'
        log.check(p['hidden'] and p['asleep'] == sleep and not p['playing'] and not p['tilePlayers']
                  and p['attached'] == int(not sleep) and p['videos'] == 1, kind+' retained a decoder')
        if sleep:
            log.check(p['poster'] and not p['wallReady'] and not p['sources'], kind+' failed to park media')
        if kind == 'freeze':
            log.check(p['freeze'] >= log.lap and p['resume'] >= log.lap, 'Missing native freeze or resume')
    for index, (tab, _) in enumerate(tabs):
        tab.activate()
        wake = tab.evaluate('window.p0Wake')
        playback = tab.evaluate('window.p0Playback')
        stage = kind+'_wake'
        log.write(stage, tab=index, wake=wake, playback_ms=playback)
        log.track(stage, dict(frame1=wake['times'][0], frame2=wake['times'][1], **playback))
        log.check(wake['sameView'] and all(wake['covers']) and wake['painted'] == [4, 4]
                  and 'tile' in playback and 'wall' in playback, stage+' lost content or playback')
        visible(tab, log)


def exercise(tabs, other, args, log):
    tab = tabs[-1][0]
    for _ in range(args.remounts):
        for name in ('minimal', 'tiles', 'tablet', 'tiles'):
            elapsed = tab.evaluate('name=>p0.switchTo(name)', name)
            if name == 'tiles':
                visible(tab, log)
            time.sleep(.32)
            pages = checkpoint(log, tabs, name, switch_ms=elapsed)
            if name != 'tiles':
                log.check(pages[-1]['top'] is None and not pages[-1]['tilePlayers'], name+' retained a board')
    tab.evaluate("""()=>{
      const s=document.querySelector('.t-scroll')
      s.scrollTop=s.scrollHeight*.5
    }""")
    time.sleep(.55)
    off = checkpoint(log, tabs, 'offscreen')[-1]
    log.check(off['top'] > 1040 and off['playing'] == 1 and not off['tilePlayers'], 'Offscreen video')
    tab.evaluate("document.querySelector('.t-scroll').scrollTop=0")
    for t, _ in tabs:
        t.activate()
        visible(t, log)
    time.sleep(.55)
    checkpoint(log, tabs, 'active')
    absence(tabs, other, log, 'short', .6)
    absence(tabs, other, log, 'freeze', .6)
    if args.seconds:
        absence(tabs, other, log, 'standby', args.seconds)
    time.sleep(.7)
    checkpoint(log, tabs, 'settled')
    if args.gc_every and log.lap % args.gc_every == 0:
        for t in {pid: t for t, pid in tabs}.values():
            t.send('HeapProfiler.collectGarbage')
        checkpoint(log, tabs, 'post_gc')


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--build', type=Path, default=ROOT/'dist'/'edge')
    parser.add_argument('--edge', type=Path)
    parser.add_argument('--out', type=Path, required=True, help='New output directory')
    parser.add_argument('--tabs', type=int, default=3)
    parser.add_argument('--seconds', type=int, default=15, help='Timed absence per lap, at least 14 or 0')
    parser.add_argument('--remounts', type=int, default=1)
    parser.add_argument('--photos', type=int, default=64)
    parser.add_argument('--gc-every', type=int, default=0)
    limit = parser.add_mutually_exclusive_group()
    limit.add_argument('--cycles', type=int)
    limit.add_argument('--duration-hours', type=float, help='Finish the first lap reaching this duration')
    args = parser.parse_args()
    if args.duration_hours is None and args.cycles is None:
        args.cycles = 4
    if (min(args.tabs, args.remounts, args.photos) < 1 or args.gc_every < 0 or 0 != args.seconds < 14
            or args.cycles is not None and args.cycles < 1
            or args.duration_hours is not None and not 0 < args.duration_hours < math.inf):
        parser.error('Invalid limits, use positive counts and durations or see --help')
    args.out.mkdir(parents=True)
    log = Log(args.out)
    try:
        with TemporaryDirectory(prefix='tablay-p0-life-') as temp, offline_edge(args.build, args.edge) as browser:
            tabs, other = prepare(browser, args, log, Path(temp))
            start = time.monotonic()
            while True:
                log.lap += 1
                exercise(tabs, other, args, log)
                log.completed = log.lap
                log.status('running')
                if args.cycles and log.lap >= args.cycles or (
                        args.duration_hours and time.monotonic()-start >= args.duration_hours*3600):
                    break
            log.check(all(renderer_id(t, t) == pid for t, pid in tabs), 'Renderer changed')
    except BaseException as error:
        if not log.failed:
            log.failed = 1
            log.write('failure', reason=type(error).__name__)
        log.status('failed')
        raise
    log.status('passed')


if __name__ == '__main__':
    main()
