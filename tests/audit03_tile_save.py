"""Offline Edge regression. Only use --runs N in the reserved performance slot.

python -B -X utf8 tests/audit03_tile_save.py edge [--runs 15 --raw]
Without --runs check pixels, rollback and reload on an unmodified build.
--runs instead uses in-memory probes on the Full bundle, leaving dist untouched.
All times are milliseconds. Frame and flush are concurrent event-to-callback
latencies, never additional costs. measured sums only outermost calls. change
includes persist. Other stages are exclusive, including history (remount minus
its nested work). A frame is the first rAF callback, not pixel presentation.
"""
import argparse
import json
import statistics
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from config_database import flush
from directory import open_page
from integration import ROOT, isolated
from store_recovery import fail_once, records, reload
from tile_drag_workflow import center, pin, rename, settle, start
from tile_standby import decoded, seed_media
from tile_virtual_cards import frames


OPS = ('rename', 'move', 'delete', 'undo', 'failure')
KEY = 'tiles-file-' + '3' * 32
UNPIN = '从“开始”屏幕取消固定'

# Use fixed IDs, not a random export. Keep the first two groups visible and
# exercise the windowed board with the same 8 remaining groups at both sizes.
SEED = """async ([n,windows])=>{
  await view(true,'tablet')
  Object.assign(state,{motion:false,onlineIcons:false,enhanceIcons:false,
    tileDesktopPinned:true,windowsSettings:windows})
  Core.setEnabled(state,'tiles',true)
  const host='https://cards.example',source='file-'+'3'.repeat(32)
  const c=document.createElement('canvas'),g=c.getContext('2d')
  c.width=c.height=80
  g.fillStyle='#369'
  g.fillRect(0,0,80,80)
  const {key}=await iconStore.lookup('book-icon/2/host/'+host)
  if(!await iconStore.put(key,c.toDataURL(),80,86400000,true))throw Error('icon seed')
  const items=Array.from({length:n},(_,i)=>({
    uid:String(i+1).padStart(24,'0'),slot:i,name:'S'+i,url:host+'/'+i
  }))
  state.fileSources={[source]:{layout:'tiles',id:'audit03',name:'Audit'}}
  state.siteLibraries={[source]:{layout:'tablet',initialized:true,page:0,
    pages:[{uid:'audit03page',name:'Audit',items}]}}
  state.siteSources={tiles:source}
  const ids=items.map(s=>s.uid),folder={uid:'tile-folder-audit',name:'资料',items:ids.slice(-4)}
  const groups=Array.from({length:10},(_,i)=>({name:'组'+i,lane:i%2,pins:[]}))
  ids.slice(0,-4).forEach((uid,i)=>{
    const index=i<16?Math.floor(i/8):2+(i-16)%8
    groups[index].pins.push({uid,size:'m'})
  })
  groups[0].pins.push({uid:folder.uid,size:'m'})
  state.desktopData={['tiles-'+source]:JSON.stringify({auto:false,columns:4,lanes:2,
    timeCard:'off',searchCard:'off',groups,imported:ids,folders:[folder]})}
  await view(true,'tiles')
}"""


# Instrument only the intended calls. Never patch JSON globally or run
# TextEncoder, assertions, icon pixel reads or a trace in the timed interval.
PROBE = """(()=>{
  let active,done
  function wrap(key,fn){
    return function(...args){
      const s=active
      if(!s)return fn.apply(this,args)
      const parent=s.top,scope=s.top={nested:0},start=performance.now()
      let result
      try{return result=fn.apply(this,args)}
      finally{
        const elapsed=performance.now()-start
        s.top=parent
        parent.nested+=elapsed
        s.ms[key]=(s.ms[key]||0)+elapsed-scope.nested
        if(key==='changeSelf')s.ms.change=(s.ms.change||0)+elapsed
        s.calls[key]=(s.calls[key]||0)+1
        if(key==='persist'&&result)s.flush=configRepository.flush().then(()=>{
          s.ms.flush=performance.now()-s.start
        })
        if(typeof result==='string')s.texts.push([key,result])
      }
    }
  }
  function arm(op){
    const type=op==='move'?'pointerup':op==='undo'||op==='rename'?'keydown':'click'
    done=new Promise(resolve=>{
      const timer=setTimeout(()=>resolve({error:'edit did not finish'}),15000)
      function begin(e){
        if(type==='keydown'&&e.code!==(op==='undo'?'KeyZ':'Enter'))return
        window.removeEventListener(type,begin,true)
        if(document.hidden)return resolve({error:'hidden sample'})
        const s=active={ms:{},calls:{},texts:[],top:{nested:0},start:performance.now()}
        requestAnimationFrame(async()=>{
          s.ms.frame=performance.now()-s.start
          active=null
          await s.flush
          clearTimeout(timer)
          const bytes={},encoder=new TextEncoder()
          for(const [k,text] of s.texts)bytes[k]=(bytes[k]||0)+encoder.encode(text).length
          s.ms.measured=s.top.nested
          resolve({ms:s.ms,bytes,calls:s.calls})
        })
      }
      window.addEventListener(type,begin,true)
    })
  }
  window.audit03={wrap,arm,result:()=>done,model:wrap('model',JSON.stringify),
    groups:wrap('groups',JSON.stringify),compare:wrap('compare',JSON.stringify),
    rollback:wrap('rollback',JSON.parse)}
})()"""


def instrument(build):
    js = (build / 'launch-2.js').read_text(encoding='utf-8')
    anchor = ' const {groups}=model\n'
    assert js.count(anchor) == 1
    js = js.replace(anchor, anchor + """
 change=audit03.wrap('changeSelf',change)
 save=audit03.wrap('saveSelf',save)
 setCaption=audit03.wrap('captionSelf',setCaption)
 paint=audit03.wrap('paint',paint)
 refreshCaption=audit03.wrap('caption',refreshCaption)
""")
    for before, after in [
        ('change(JSON.stringify({...model,', 'change(audit03.model({...model,'),
        ('committed=JSON.stringify(groups)', 'committed=audit03.groups(groups)'),
        ('JSON.parse(committed)', 'audit03.rollback(committed)'),
        ('const folders=pinnedFolders(groups)', "const folders=audit03.wrap('folders',pinnedFolders)(groups)"),
        ('JSON.stringify(model.groups)!==JSON.stringify(groups)', 'audit03.compare(model.groups)!==audit03.compare(groups)'),
        ('JSON.stringify(model.folders)!==JSON.stringify(folders)', 'audit03.compare(model.folders)!==audit03.compare(folders)'),
    ]:
        assert before in js, before
        js = js.replace(before, after)
    return js + """
;save=audit03.wrap('persist',save)
renderDesktopHistory=audit03.wrap('history',renderDesktopHistory)
"""


# Monitor already decoded, unedited anchors separately from the timing run.
PIXELS = """()=>{
  const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
  function ready(){
    return ['S0','S1','S8','S10'].every(name=>{
      const b=document.querySelector('.t-board .t-pin[aria-label="'+name+'"]')
      const el=b?.querySelector('canvas.mini,img.mini')
      if(!el||el.closest('.pendingIcon')||!(el.localName==='img'?el.complete&&el.naturalWidth:el.width))return false
      ctx.clearRect(0,0,1,1)
      ctx.drawImage(el,0,0,1,1)
      return ctx.getImageData(0,0,1,1).data.join()==='51,102,153,255'
    })
  }
  let frame,bad,count
  function sample(){
    count++
    if(!ready())bad++
    frame=requestAnimationFrame(sample)
  }
  window.pixels={ready,start(){count=bad=0;sample()},stop(){cancelAnimationFrame(frame);return {bad,count}}}
}"""


def seed(p, n, windows=False):
    p.evaluate(SEED, [n, windows])
    seed_media(p)
    flush(p)
    p.evaluate(PIXELS)
    p.wait_for_function('pixels.ready()')
    assert p.evaluate('document.documentElement.dataset.ui') == ('windows' if windows else 'modern')
    assert p.evaluate('state.pages[0].items.length') == n
    layout = json.loads(raw(p))
    assert len(layout['groups']) == 10 and len(layout['imported']) == n
    assert len(layout['folders'][0]['items']) == 4
    assert media(layout) == [str(i)*32 for i in range(1, 5)]


def raw(p):
    return p.evaluate('key=>state.desktopData[key]', KEY)


def media(layout):
    return [x['media'] for x in layout['groups'][1]['pins'] if 'media' in x]


def prepare(p, op):
    if op == 'undo':
        return lambda: p.keyboard.press('Control+z')
    if op == 'move':
        x, y = center(pin(p, 'S9'))
        start(p, 'S2', (x+42, y), 1)
        expect(p.locator('.t-target')).to_be_visible()
        return p.mouse.up
    pin(p, 'S2').click(button='right')
    if op == 'rename':
        p.locator('.t-menu [aria-label=重命名]').click()
        field = p.locator('.t-pin-name')
        field.fill('改名')
        return lambda: field.press('Enter')
    if op == 'failure':
        fail_once(p, '')
    return p.locator(f'.t-menu [aria-label="{UNPIN}"]').click


def action(p, op, timed=False):
    settle(p)
    p.wait_for_function('pixels.ready()')
    commit = prepare(p, op)
    if timed:
        p.evaluate('op=>audit03.arm(op)', op)
        commit()
        row = p.evaluate('audit03.result()')
        assert 'error' not in row, row
        calls = row['calls']
        assert calls['persist'] == 1 and calls.get('changeSelf', 0) == int(op != 'undo'), row
        assert calls.get('model', 0) == int(op != 'undo'), row
        assert calls.get('paint', 0) == int(op != 'rename'), row
        assert calls.get('groups', 0) == int(op in ('move', 'delete', 'undo')), row
        assert calls.get('caption', 0) == int(op == 'rename'), row
        assert calls.get('history', 0) == int(op == 'undo'), row
        assert calls.get('rollback', 0) == int(op == 'failure'), row
        assert ('flush' in row['ms']) == (op != 'failure'), row
    else:
        p.evaluate('pixels.start()')
        commit()
        frames(p)
        settle(p)
        frames(p)
        row = p.evaluate('pixels.stop()')
    if op == 'failure':
        assert p.evaluate('deniedWrite')
        expect(p.locator('#msg')).to_contain_text('保存失败')
    return row


def rounds(p, count, raw_output):
    # Undo each edit back to the same bytes. Only undo of unpin is sampled.
    p.evaluate('key=>{window.originalLayout=state.desktopData[key]}', KEY)
    samples = {op: [] for op in OPS}
    for i in range(-2, count):
        for op in OPS:
            row = action(p, op, timed=True)
            if i >= 0:
                samples[op].append(row)
                if raw_output:
                    print(op, i+1, json.dumps(row), flush=True)
            if op in ('rename', 'move'):
                p.keyboard.press('Control+z')
            if op != 'delete':
                assert p.evaluate('key=>state.desktopData[key]===originalLayout', KEY), (op, i)
            p.evaluate('configRepository.flush()')
    for op, rows in samples.items():
        sizes = rows[0]['bytes']
        assert all(r['bytes'] == sizes for r in rows), op
        summary = {}
        for key in rows[0]['ms']:
            times = [r['ms'][key] for r in rows]
            summary[key] = [round(statistics.median(times), 3), round(max(times), 3)]
        print(op, len(rows), 'bytes', sizes, 'median/max ms', summary, flush=True)


def check_board(p):
    # DOM sections are grouped by lane. The live pins in each section must
    # match the saved order, including non-mounted rows on a large board.
    assert p.evaluate("""key=>{
      const groups=JSON.parse(state.desktopData[key]).groups
      const live=new Map([...document.querySelectorAll('.t-board .t-section')]
        .map(({group:g})=>[g.name,g]))
      return live.size===groups.length&&groups.every(g=>{
        const mounted=live.get(g.name)
        return mounted?.lane===g.lane&&JSON.stringify(mounted.pins)===JSON.stringify(g.pins)
      })
    }""", KEY)


def reopen(p, expected):
    flush(p)
    reload(p)
    p.wait_for_function('ready&&currentStyleId()==="tiles"')
    decoded(p)
    assert raw(p) == expected
    check_board(p)
    assert p.evaluate('key=>configRepository.value(readDesktop()).desktopData[key]', KEY) == expected
    p.evaluate(PIXELS)
    p.wait_for_function('pixels.ready()')


def regression(p):
    # Verify actual file-backed edits too, without any JS timing wrappers.
    original = raw(p)
    initial = json.loads(original)
    uid = initial['groups'][0]['pins'][2]['uid']
    pixels = []

    def check(op):
        pixels.append((op, action(p, op)))
        flush(p)
        result = json.loads(raw(p))
        assert result['folders'] == initial['folders']
        assert result['imported'] == initial['imported']
        assert result['groups'][2:] == initial['groups'][2:]
        assert media(result) == media(initial)
        return result

    def locations(layout):
        return [g['name'] for g in layout['groups'] for pin in g['pins'] if pin.get('uid') == uid]

    assert not locations(check('delete'))
    expect(pin(p, 'S2')).to_have_count(0)
    assert check('undo') == initial
    expect(pin(p, 'S2')).to_be_visible()
    assert raw(p) == original
    reopen(p, original)

    before = records(p)
    assert check('failure') == initial
    check_board(p)
    expect(pin(p, 'S2')).to_be_visible()
    assert records(p) == before
    reopen(p, original)

    renamed = check('rename')
    assert renamed['names'][uid] == '改名' and renamed['groups'] == initial['groups']
    reopen(p, raw(p))
    expect(pin(p, '改名')).to_be_visible()
    # A second edit after reopening starts a fresh history stack.
    # Rename back via the real editor before the cross-group drop.
    rename(p, pin(p, '改名'), 'S2')
    assert raw(p) == original
    assert locations(check('move')) == ['组1']
    reopen(p, raw(p))
    assert pin(p, 'S2').evaluate('el=>el.group.name') == '组1'
    assert not locations(check('delete'))
    reopen(p, raw(p))
    expect(pin(p, 'S2')).to_have_count(0)
    print('reopen/rollback OK, icon frames', pixels, flush=True)
    return [(op, v) for op, v in pixels if v['count'] < 6 or v['bad']]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('target', choices=['edge'], nargs='?', default='edge')
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    parser.add_argument('--runs', type=int, default=0, help='timed repetitions after two warmup cycles')
    parser.add_argument('--raw', action='store_true')
    args = parser.parse_args()
    if args.runs < 0:
        parser.error('--runs must be non-negative')
    dist = args.dist.resolve()
    build = dist / args.target
    version = json.loads((build / 'manifest.json').read_text(encoding='utf-8'))['version']
    failures = []
    with sync_playwright() as pw:
        for n in (100, 5000):
            with isolated(pw, args.target, dist) as (ctx, url):
                if args.runs:
                    js = instrument(build)
                    ctx.add_init_script(PROBE)
                    ctx.route('**/launch-2.js', lambda r: r.fulfill(body=js, content_type='text/javascript'))
                p, errors = open_page(ctx, url)
                p.set_default_timeout(15000)
                print('Tablay', version, p.evaluate('navigator.userAgent'), n,
                      'timing' if args.runs else 'regression', flush=True)
                seed(p, n, windows=not args.runs and n == 100)
                if args.runs:
                    rounds(p, args.runs, args.raw)
                else:
                    failures.extend((n, op, v) for op, v in regression(p))
                assert not errors, errors
    assert not failures, failures


if __name__ == '__main__':
    main()
