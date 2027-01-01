"""Offline image lifetime regression. Each case gets its own temporary Edge profile.

Use --trace on a failing build to inspect native retainers before querying
wrappers. No DevTools groups, page observers or retained JS handles span laps.
"""
import argparse
from base64 import b64encode
from collections import Counter, deque
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import time

from edge_session import offline_edge
from integration import ROOT
from tile_media import fixtures

CASES = ('none', 'same', 'different', 'video')

# Match audit10_media's four visible media slots and 160 offline sites, without
# the player probe. Only the media inputs change between the four profiles.
SEED = """async ([kind, clip, windows])=>{
    await view(true,'tablet')
    Core.setEnabled(state,'tiles',true)
    Object.assign(state,{onlineIcons:false,suggestSource:'local',motion:true,seconds:false,
                         tileDesktopPinned:true,page:0,windowsSettings:windows})
    syncMaterial()
    delete state.home
    const sync=Core.adapters.find(a=>a.id==='tiles').tileMediaSync()
    const pins=[],video=kind==='video'
    const c=document.createElement('canvas')
    c.width=160;c.height=96
    const ctx=c.getContext('2d')
    let media
    if(kind!=='none')for(let i=0;i<4;i++){
        if(!i||kind==='different'){
            ctx.fillStyle=['#3388bb','#993355','#006644','#553399'][i]
            ctx.fillRect(0,0,c.width,c.height)
            const file=video?
                new Blob([Uint8Array.from(atob(clip),s=>s.charCodeAt(0))],{type:'video/webm'}):
                await new Promise(resolve=>c.toBlob(resolve))
            media=(await sync.stage(String(i+1).repeat(32),file)).id
        }
        pins.push({card:'imageCard',size:'m',media,kind:video?'video':undefined})
    }
    const sites=Array.from({length:160},(_,i)=>({uid:Core.uid(),name:'Test '+i,url:'https://example.org/'+i}))
    state.pages=[{name:'Demo',uid:Core.uid(),items:sites}]
    state.desktopData={tiles:JSON.stringify({auto:false,size:96,columns:4,lanes:1,
        searchCard:'off',timeCard:'off',groups:[{name:'Media',pins},
        {name:'Sites',pins:sites.map(({uid})=>({uid,size:'m'}))}]})}
    draw()
    await view(true,'tiles')
    return document.documentElement.dataset.ui
}"""

# Exercise synchronous history-like replacement separately, after the unprobed
# run. Keep the old objects only inside this one evaluation. URLs never leave it.
HANDOFF = """async()=>{
  const images=()=>[...document.querySelectorAll('.t-photo>img')]
  const refs=images(), urls=refs.map(i=>i.src)
  if(new Set(urls).size!==4||urls.some(url=>!url.startsWith('blob:')))throw Error('missing tile URL')
  const revoked=urls.map(()=>0), fn=URL.revokeObjectURL
  URL.revokeObjectURL=url=>{
    const k=urls.indexOf(url)
    if(k>=0)revoked[k]++
    return fn.call(URL,url)
  }
  const snap=()=>({
    adopted:refs.filter((i,k)=>i.isConnected&&i.src===urls[k]&&i.complete&&i.naturalWidth).length,
    waiting:refs.filter(i=>!i.isConnected&&i.hasAttribute('src')).length,
    cleared:refs.filter(i=>!i.isConnected&&!i.hasAttribute('src')&&!i.onerror).length,
    revoked:revoked.reduce((a,b)=>a+b,0)
  })
  try {
    const before=state.desktopData.tiles, model=JSON.parse(before)
    model.groups[0].pins.pop()
    state.desktopData.tiles=JSON.stringify(model)
    renderDesk()
    const mounted=snap()
    await Promise.resolve()
    const microtask=snap()
    unmountStyle()
    const disposed=snap()
    await Promise.resolve()
    const released=snap()
    state.desktopData.tiles=before
    // Interrupt two new mounts before their IndexedDB requests can settle.
    renderDesk(); renderDesk(); renderDesk()
    return {mounted,microtask,disposed,released,revoked}
  } finally {URL.revokeObjectURL=fn}
}"""


def wait_for_paint(tab, kind):
    deadline = time.monotonic() + 8
    while time.monotonic() < deadline:
        ok = tab.evaluate("""kind=>{
            if(document.hidden||!document.querySelector('.t-board'))return false
            const pins=[...document.querySelectorAll('.t-photo')]
            if(kind==='none')return !pins.length
            return pins.length===4&&pins.every(p=>kind==='video'?
                p.querySelector('canvas')?.width>128:p.querySelector('img')?.naturalWidth===160)
        }""", kind)
        if ok:
            return
        time.sleep(.05)
    raise AssertionError(('media not painted', kind))


def detached(tab):
    # Other images include independent preloads with a source. Count only the
    # specific picture elements when checking for abandoned tile surfaces.
    group = {'objectGroup': 'picture-retention'}
    try:
        proto = tab.send('Runtime.evaluate', dict(expression='HTMLImageElement.prototype', **group))
        objects = tab.send('Runtime.queryObjects', dict(prototypeObjectId=proto['result']['objectId'], **group))
        report = tab.send('Runtime.callFunctionOn', dict(
            objectId=objects['objects']['objectId'], returnByValue=True, functionDeclaration="""function(){
                const gone=this.filter(i=>!i.isConnected)
                const pictures=gone.filter(i=>i.matches('img[alt=""][draggable=false][style*="object-fit"]'))
                return {all:gone.length,withSource:gone.filter(i=>i.hasAttribute('src')).length,
                        pictures:pictures.length,withHandler:pictures.filter(i=>i.onerror).length,
                        loaded:pictures.filter(i=>i.currentSrc||i.naturalWidth).length}
            }"""))
        return report['result']['value']
    finally:
        tab.send('Runtime.releaseObjectGroup', group)


def trace(tab):
    """Summarize strong root paths in memory, without keeping page objects."""
    parts = []
    event = 'HeapProfiler.addHeapSnapshotChunk'

    def add(part):
        parts.append(part['chunk'])

    tab.on(event, add)
    try:
        tab.send('HeapProfiler.takeHeapSnapshot', dict(reportProgress=False))
    finally:
        tab.remove_listener(event, add)
    data = json.loads(''.join(parts))
    parts.clear()
    meta = data['snapshot']['meta']
    nodes, edges, strings = data['nodes'], data['edges'], data['strings']
    fields, links = meta['node_fields'], meta['edge_fields']
    width, stride = len(fields), len(links)
    name, count, state = map(fields.index, ('name', 'edge_count', 'detachedness'))
    kind, target = map(links.index, ('type', 'to_node'))
    weak = meta['edge_types'][kind].index('weak')

    def label(node):
        return strings[nodes[node + name]]

    starts, pictures = [0], set()
    for node in range(0, len(nodes), width):
        starts.append(starts[-1] + nodes[node + count] * stride)
        if nodes[node + state] == 2 and '<img ' in label(node) and 'object-fit:' in label(node):
            pictures.add(node)

    parent, queue = {0: None}, deque([0])
    paths = Counter()
    while queue and pictures:
        node = queue.popleft()
        idx = node // width
        for edge in range(starts[idx], starts[idx + 1], stride):
            child = edges[edge + target]
            if child in parent or edges[edge + kind] == weak:
                continue
            parent[child] = node
            queue.append(child)
            if child in pictures:
                pictures.remove(child)
                path = ['detached tile img']
                while child:
                    child = parent[child]
                    path.append(label(child).split('<')[0].split('chrome-extension:')[0].rstrip(' /') or 'root')
                paths[' -> '.join(reversed(path))] += 1
    return dict(paths=paths, unresolved=len(pictures))


def observe(tab, case, step, diagnose=False):
    tab.send('HeapProfiler.collectGarbage')
    result = dict(case=case, step=step, counters=tab.send('Memory.getDOMCounters'))
    if diagnose:
        result['retainers'] = trace(tab)
    result['detached'] = detached(tab)
    print(json.dumps(result), flush=True)
    return result['detached']['pictures']


def scenario(args, case, clip):
    failures = []
    with offline_edge(args.build) as browser:
        tab = browser.open(motion=True)
        style = tab.evaluate(SEED, [case, clip if case == 'video' else None, args.windows])
        print(json.dumps(dict(case=case, edge=browser.version, style=style)), flush=True)
        for lap in range(25):
            if lap:
                tab.evaluate("async()=>{await view(true,'tablet');await view(true,'tiles')}")
            wait_for_paint(tab, case)
            time.sleep(.8)
            if lap not in (0, 1, 12, 24):
                continue
            time.sleep(6)
            # In trace mode the snapshot comes before the first object group.
            if args.trace and lap != 24:
                continue
            if observe(tab, case, lap, args.trace):
                failures.append((case, lap))
        if case in ('same', 'different'):
            report = tab.evaluate(HANDOFF)
            print(json.dumps(dict(case=case, handoff=report)), flush=True)
            assert report['mounted'] == dict(adopted=3, waiting=1, cleared=0, revoked=0)
            assert report['microtask'] == dict(adopted=3, waiting=0, cleared=1, revoked=1)
            assert report['disposed'] == dict(adopted=0, waiting=3, cleared=1, revoked=1)
            assert report['released'] == dict(adopted=0, waiting=0, cleared=4, revoked=4)
            assert report['revoked'] == [1] * 4
            wait_for_paint(tab, case)
            time.sleep(6)
            if observe(tab, case, 'handoff'):
                failures.append((case, 'handoff'))
    return failures


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--build', type=Path, default=ROOT / 'dist' / 'edge')
    parser.add_argument('--cases', nargs='+', choices=CASES, default=CASES)
    parser.add_argument('--windows', action='store_true')
    parser.add_argument('--trace', action='store_true')
    args = parser.parse_args()
    clip = None
    if 'video' in args.cases:
        with TemporaryDirectory() as temp:
            clip = b64encode(fixtures(Path(temp))[0].read_bytes()).decode()
    with ThreadPoolExecutor(max_workers=2) as pool:
        jobs = [pool.submit(scenario, args, case, clip) for case in args.cases]
        failures = [item for job in jobs for item in job.result()]
    assert not failures, ('detached tile images after idle', failures)


if __name__ == '__main__':
    main()
