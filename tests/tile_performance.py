"""Compare unpacked Full builds against the same local HTML in a fresh offline profile.

Print only aggregate measurements. No bookmark, URL, screenshot or browser profile
is exported. Times cover page work through two animation frames, not network latency.
"""
import argparse
import json
import statistics
import time
from pathlib import Path

import psutil
from playwright.sync_api import expect, sync_playwright

from directory import open_page
from integration import ROOT, tile_tool


class MeasurementError(RuntimeError):
    """Safe to report without including page contents or fixture paths."""


def renderer_id(page, cdp):
    """Locate the actual new-tab renderer instead of summing unrelated processes."""
    frame = cdp.send('Page.getFrameTree')['frameTree']['frame']['id']
    found = {}

    def frames(batch):
        for entry in batch['value']:
            if entry.get('name') == 'TracingStartedInBrowser':
                found.update({f['frame']: f['processId']
                              for f in entry['args']['data']['frames'] if 'processId' in f})

    cdp.on('Tracing.dataCollected', frames)
    try:
        cdp.send('Tracing.start', {'categories': 'disabled-by-default-devtools.timeline',
                                   'transferMode': 'ReportEvents'})
        cdp.send('Tracing.end')
        for _ in range(30):
            page.wait_for_timeout(40)
            if frame in found:
                return found[frame]
    finally:
        cdp.remove_listener('Tracing.dataCollected', frames)
    raise RuntimeError('Could not identify the new-tab renderer')


def seed_artwork(page):
    """Use distinct, local 96px bitmaps to include per-site image decoding in the cost."""
    return page.evaluate("""async()=>{
      const canvas=document.createElement('canvas')
      canvas.width=canvas.height=96
      const g=canvas.getContext('2d'),names=new Set()
      function add(item){
        if(item.items)return item.items.forEach(add)
        if(!item.url||!Core.web(item.url))return
        const u=new URL(item.url)
        u.protocol='https:'
        names.add('book-icon/2/host/'+u.origin)
      }
      Core.siteLibrary(state,Core.siteSource(state,'tiles')).pages.forEach(add)
      const list=[...names]
      for(let i=0;i<list.length;i+=180){
        const rows=await iconStore.lookupMany(list.slice(i,i+180))
        const ok=await Promise.all(rows.map(({key},j)=>{
          g.fillStyle='hsl('+((i+j)*137%360)+' 45% 40%)'
          g.fillRect(0,0,96,96)
          g.fillStyle='white'
          g.font='600 26px sans-serif'
          g.fillText(String(i+j),12,58)
          return iconStore.put(key,canvas.toDataURL(),96,86400000,true)
        }))
        if(!ok.every(Boolean)||ok.length!==Math.min(180,list.length-i))throw Error('Seeding failed')
      }
      return list.length
    }""")


def total_pins(page):
    return page.evaluate("""()=>{
      const key='tiles-'+Core.siteSource(state,'tiles')
      return JSON.parse(state.desktopData[key]).groups.reduce((n,g)=>n+g.pins.length,0)
    }""")


def seed_wallpaper(page):
    """Create and install a reproducible local image outside the measured intervals."""
    if not page.evaluate("""async()=>{
      const c=document.createElement('canvas'),w=c.width=1920,h=c.height=1040
      const g=c.getContext('2d'),bg=g.createLinearGradient(0,0,w,h)
      ;['#17395c','#2d8791','#f8c55c','#d1586d','#442763'].forEach((color,i)=>bg.addColorStop(i/4,color))
      g.fillStyle=bg
      g.fillRect(0,0,w,h)
      for(let i=0;i<360;i++){
        const x=i*727%w,y=i*389%h,r=26+i*23%180
        const spot=g.createRadialGradient(x,y,0,x,y,r)
        spot.addColorStop(0,'hsla('+i*137%360+',85%,65%,.58)')
        spot.addColorStop(1,'transparent')
        g.fillStyle=spot
        g.fillRect(x-r,y-r,2*r,2*r)
      }
      for(let i=-h;i<w;i+=19){
        g.beginPath()
        g.moveTo(i,0);g.lineTo(i+h,h)
        g.strokeStyle='rgba(255,255,255,.13)'
        g.stroke()
      }
      const blob=await new Promise(resolve=>c.toBlob(resolve,'image/png'))
      return !!blob&&await PaperMedia.local(new File([blob],'benchmark.png',{type:'image/png'}),()=>true)
    }"""):
        raise MeasurementError('Could not apply the generated wallpaper')
    check_wallpaper(page)


def check_wallpaper(page):
    page.wait_for_function("""()=>{
      const photo=document.querySelector('#photo')
      return state.wall&&PaperMedia.current===state.wall&&photo?.complete&&!photo.hidden&&
        photo.naturalWidth===1920&&photo.naturalHeight===1040&&photo.getBoundingClientRect().width>0
    }""")


def check_material(page, requested, panel=False):
    actual = page.evaluate("""panel=>{
      const win=state.windowsSettings
      const ui=document.documentElement.dataset.ui
      const material=win?'windows':'modern'
      const global=typeof syncMaterial==='function'||ui!==undefined
      if(typeof win!=='boolean'||JSON.parse(readDesktop()).windowsSettings!==win||
         (panel&&document.querySelector('#studio').classList.contains('winSettings')!==win)||
         (global&&ui!==material))return null
      return {material,material_scope:global?'global':'settings'}
    }""", panel)
    if not actual or (requested and actual['material'] != requested):
        raise MeasurementError('Material does not match the visible and saved settings')
    return actual


LAYOUTS = {'current': None, 'square': 'm', 'strip': 'strip', 'full': 'full'}
GLASS_MODES = ('classic', 'clear')


def select_glass(page, glass):
    """Use the open tile settings panel, in the same order for every effect."""
    corners = page.locator('#studio select[aria-label=磁贴边角]')
    toggle = page.locator('#studio input[aria-label=半透明磁贴]')
    if corners.count() != 1 or toggle.count() != 1 or toggle.is_disabled():
        raise MeasurementError('This build does not provide the requested WinUI glass controls')
    corners.select_option('soft')
    expect(corners).to_have_value('soft')
    toggle.set_checked(glass == 'clear')
    if toggle.is_checked() != (glass == 'clear'):
        raise MeasurementError('The WinUI transparency preference was not saved')


def batch_layout(page, layout):
    if layout == 'current':
        return
    tile_tool(page, '批量调整磁贴').press('Enter')
    command = page.locator(f'.t-batch-menu [data-size="{LAYOUTS[layout]}"]')
    if command.is_disabled():
        page.keyboard.press('Escape')  # The requested size is already applied.
    else:
        command.press('Enter')
    expect(page.locator('.t-batch-menu')).to_have_count(0)
    # Keyboard selection can leave the expanded rail covering the measured board.
    if page.locator('.tileHome.expanded .t-rail').is_visible():
        page.locator('.t-rail [aria-label=菜单]').click()
    expect(page.locator('.tileHome.expanded')).to_have_count(0)
    page.wait_for_timeout(500)


def check_layout(page, layout, total, glass=None):
    """Check every persisted pin plus the actual rendered subset of a virtualized layout."""
    sizes = page.evaluate("""([size,total,glass])=>{
      const key='tiles-'+Core.siteSource(state,'tiles'),raw=state.desktopData[key]
      if((typeof configRepository==='undefined'?JSON.parse(readDesktop()):configRepository.value(readDesktop())).desktopData[key]!==raw)return null
      const saved=JSON.parse(raw)
      if(glass!==null){
        const home=document.querySelector('#extras .tileHome')
        if(document.documentElement.dataset.ui!=='windows'||saved.glass!==glass||saved.bookCorners!=='soft'||
           home?.dataset.glass!==glass||home.dataset.bookCorners!=='soft'||
           !getComputedStyle(home).backdropFilter?.includes('blur('))return null
      }
      const pins=saved.groups.flatMap(g=>g.pins),counts={}
      if(pins.length!==total)return null
      for(const pin of pins){
        if(!pin.card&&(size&&pin.size!==size||!['s','m','w','l','short','strip','full'].includes(pin.size)))
          return null
        const name=pin.card?'widgets':pin.size
        counts[name]=(counts[name]||0)+1
      }
      const rendered=[...document.querySelectorAll('.t-board .t-grid > .t-pin:not(.t-widget)')]
      if(!rendered.some(pin=>pin.offsetWidth&&pin.offsetHeight))return null
      for(const el of rendered){
        const kind=el.dataset.size,bookmark=['short','strip','full'].includes(kind)
        if((size&&kind!==size)||!counts[kind]||el.classList.contains('t-bookmark')!==bookmark||
           !!el.querySelector('.t-copy .t-name')!==bookmark)return null
      }
      return counts
    }""", [LAYOUTS[layout], total, glass])
    if not sizes:
        if glass is not None:
            raise MeasurementError('Saved or rendered glass effect, soft corners or tile layout does not match')
        raise MeasurementError('Tile count, saved sizes or rendered tile styles do not match the layout')
    return sizes


# Only count fully visible site tiles. Exclude widgets, folders, text fallbacks
# and pending images. Reuse exactly the same check for jumps and steady motion.
ICON_COVERAGE = """()=>{
  const view=document.querySelector('.t-scroll').getBoundingClientRect()
  const tiles=[...document.querySelectorAll('.t-board .t-pin:not(.t-widget,[aria-expanded])')].filter(el=>{
    const r=el.getBoundingClientRect()
    return r.width>0&&r.height>0&&r.top>=Math.max(0,view.top)&&r.bottom<=Math.min(innerHeight,view.bottom)&&
      r.left>=Math.max(0,view.left)&&r.right<=Math.min(innerWidth,view.right)
  })
  const displayed=tiles.filter(el=>[...el.querySelectorAll('.t-mark img,.t-mark canvas.mini')].some(img=>
    (img.naturalWidth??img.width)>=8&&img.offsetWidth>0&&img.offsetHeight>0&&!img.closest('.pendingIcon')&&
    img.checkVisibility({opacityProperty:true,visibilityProperty:true})))
  return {visible:tiles.length,displayed:displayed.length}
}"""


def scroll_coverage(page):
    # A separate pass keeps layout reads out of the timed 120 frame sample.
    return page.evaluate("""async()=>{
      const inspect=""" + ICON_COVERAGE + """
      const el=document.querySelector('.t-scroll'),counts=[]
      el.scrollTop=0
      for(let i=1;i<=125;i++){
        await new Promise(r=>requestAnimationFrame(r))
        if(i>5&&(i-5)%30===0)counts.push(inspect())
        el.scrollTop+=60
      }
      return counts
    }""")


def measure_edits(page):
    """Time real Enter/Ctrl+Z events. Keep all site identifiers and titles in the page."""
    result = {'rename_ms': [], 'undo_ms': []}
    for i in range(5):
        page.locator('.t-board .t-pin:not(.t-widget,[aria-expanded])').first.click(button='right')
        page.locator('.t-menu [aria-label="重命名"]').click()
        field = page.locator('.t-pin-name')
        field.fill(f'Tablay performance sample {i + 1}')
        probe = field.evaluate_handle("""input=>{
          const {uid,caption}=input.renameTarget, alias=input.value
          const key='tiles-'+Core.siteSource(state,'tiles')
          const layout=()=>(typeof configRepository==='undefined'?JSON.parse(readDesktop()):configRepository.value(readDesktop())).desktopData[key]
          const original=layout()
          return {
            arm(undo){
              this.ms=null
              const start=e=>{
                if(!e.isTrusted||e.code!==(undo?'KeyZ':'Enter')||e.ctrlKey!==undo)return
                window.removeEventListener('keydown',start,true)
                const time=performance.now()
                requestAnimationFrame(()=>requestAnimationFrame(()=>{this.ms=performance.now()-time}))
              }
              window.addEventListener('keydown',start,true)
            },
            check(undo){
              // Exclude validation and JSON parsing from the measured interval.
              const raw=layout()
              const pin=[...document.querySelectorAll('.t-board .t-pin')].find(el=>el.site?.uid===uid)
              if(!uid||alias===caption||raw!==state.desktopData[key]||
                 pin?.getAttribute('aria-label')!==(undo?caption:alias))return false
              return undo?raw===original:raw!==original&&JSON.parse(raw).names?.[uid]===alias
            }
          }
        }""")
        try:
            for action, key in [('rename', 'Enter'), ('undo', 'Control+z')]:
                undo = action == 'undo'
                probe.evaluate('(probe,undo)=>probe.arm(undo)', undo)
                page.keyboard.press(key)
                page.wait_for_function('probe=>probe.ms!==null', arg=probe)
                if not probe.evaluate('(probe,undo)=>probe.check(undo)', undo):
                    raise MeasurementError(f'Tile {action} did not update the visible and saved layout')
                result[action+'_ms'].append(round(probe.evaluate('probe=>probe.ms'), 1))
        finally:
            probe.dispose()
    for action in ('rename', 'undo'):
        result[action+'_median_ms'] = statistics.median(result[action+'_ms'])
    return result


def run(page, file, warm, raw, cycles, edits=False, material=None, layout='current', complex_wallpaper=False, glass=None,
        *, direct=False, natural=False):
    # The long residency probe uses one tab session with no request recording.
    # Short timing / layout comparisons keep their Playwright driver.
    if direct:
        if not cycles or edits or material or layout != 'current' or complex_wallpaper or glass:
            raise ValueError('Direct mode is only for the default cycle workload')
        cdp, browser = page, page.browser
    else:
        cdp, browser = page.context.new_cdp_session(page), page.context.browser
        page.set_default_timeout(20000)
    pid = renderer_id(page, cdp)
    detailed = edits or material is not None or layout != 'current' or complex_wallpaper
    peak = {}

    def memory():
        mem = psutil.Process(pid).memory_full_info()
        data = {'uss_MiB': round(mem.uss / 1048576)}
        if hasattr(mem, 'private'):
            data['private_MiB'] = round(mem.private / 1048576)
        if detailed:
            for key, value in data.items():
                peak[key] = max(peak.get(key, 0), value)
        return data

    def mounted():
        if direct:
            return page.evaluate("document.querySelectorAll('.t-board .t-pin').length")
        return page.locator('.t-board .t-pin').count()

    def sample(gc=False):
        if gc and not natural:
            if detailed:
                memory()
            cdp.send('HeapProfiler.collectGarbage')
        return {**memory(), 'mounted': mounted(),
                'nodes': cdp.send('Memory.getDOMCounters')['nodes']}

    def timed(js):
        return round(page.evaluate('async()=>{const t=performance.now();' + js + ';'
                                   'await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));'
                                   'return performance.now()-t}'), 1)

    result = {'version': page.evaluate('chrome.runtime.getManifest().version'),
              'browser': browser.version}
    if detailed:
        result['peak'] = peak
    sample(gc=True)
    # Apply the same divider rule to both builds, even those that predate it.
    result['import'] = page.evaluate(r"""async ([text,raw,material])=>{
      await view(false)
      state.tileDesktopPinned=true
      state.motion=false
      if(material!==null)state.windowsSettings=material==='windows'
      await ensureCatalog()
      const start=performance.now()
      const meta=await BookStore.ingest(new File([text],'sample.html'))
      const book=await BookStore.open(meta.id)
      const bar=/^https?:\/\/separator\.mayastudios\.com\/index\.php\?t=horz(?:[&#]|$)/i
      const strip=xs=>xs.flatMap(x=>x.children?[{...x,children:strip(x.children)}]:
        /[─━═—_-]{3,}/u.test(x.title)&&bar.test(x.url)?[]:[x])
      const copy=Core.copyBook(state,book,raw?book.nodes:strip(book.nodes),['tiles'],TARGET_INDEX)
      state=copy.state
      return {links:meta.links,added:copy.added,duplicates:copy.duplicates,raw,ms:Math.round(performance.now()-start)}
    }""", [file.read_text(encoding='utf-8-sig'), raw, material])
    if complex_wallpaper:
        seed_wallpaper(page)
    if warm:
        result['synthetic_icons'] = seed_artwork(page)
    result['initial_layout_ms'] = timed("await view(true,'tiles')")
    page.wait_for_timeout(400)
    page.evaluate("settings('tiles')")
    if detailed:
        appearance = check_material(page, material, panel=True)
        if glass is not None:
            if appearance['material_scope'] != 'global':
                raise MeasurementError('WinUI glass requires a build with global material support')
            select_glass(page, glass)
    page.click('[aria-label="将文件夹转为分组"]')
    page.click('[aria-label="确认转换"]')
    page.click('#studioClose')
    page.wait_for_timeout(900)
    result['total_pins'] = total_pins(page)
    if detailed:
        batch_layout(page, layout)
        sizes = check_layout(page, layout, result['total_pins'], glass)
        result['scenario'] = dict(appearance, layout=layout, sizes=sizes, complex_wallpaper=complex_wallpaper)
        if glass is not None:
            result['scenario'].update(glass=glass, book_corners='soft')

    def verify_board(when):
        if (check_material(page, material) != appearance
                or check_layout(page, layout, result['total_pins'], glass) != sizes):
            raise MeasurementError('Material or tile sizes changed '+when)
        if complex_wallpaper:
            check_wallpaper(page)

    def reload_board():
        start = time.perf_counter()
        page.reload()
        expect(page.locator('.t-pin').first).to_be_visible()
        elapsed = round((time.perf_counter()-start)*1000)
        if detailed:
            page.wait_for_timeout(600)
            verify_board('on reload')
        return elapsed

    sample(gc=True)
    timed('await view(false)')
    sample(gc=True)
    result['expanded_ms'] = timed("await view(true,'tiles')")
    page.wait_for_timeout(1300)
    if detailed:
        verify_board('after reopening')
    result['expanded_idle'] = sample(gc=True)
    if cycles:
        # Repeat the same 15 routes. Beyond round 15 the working set is
        # familiar, so continued growth warrants investigation. Keep
        # unforced samples separate from explicit collection checkpoints.
        result['cycles'] = []
        for lap in range(1, cycles + 1):
            duration = result['expanded_ms'] if lap == 1 else timed("await view(true,'tiles')")
            page.wait_for_timeout(210)
            if not page.evaluate("!!document.querySelector('.t-board .t-pin:not(.t-widget)')"):
                raise MeasurementError('No website or folder after reopening')
            for index in range(1, 9):
                fraction = (((lap-1) % 15 + 1)*13 + index*17) % 100 / 100
                timed(f"const s=document.querySelector('.t-scroll');s.scrollTop=s.scrollHeight*{fraction}")
                page.wait_for_timeout(40)
            page.wait_for_timeout(230)
            current = {'cycle': lap, 'reopen_ms': duration, 'open': sample()}
            timed('await view(false)')
            page.wait_for_timeout(180)
            current['closed'] = sample()
            if current['closed']['mounted']:
                raise MeasurementError('Tiles still mounted after closing')
            if lap == 1 or lap % 5 == 0 or lap == cycles:
                if not natural:
                    current['reclaimed'] = sample(gc=True)
                current['js_MiB'] = round(cdp.send('Runtime.getHeapUsage')['usedSize']/1048576, 1)
                current['dom'] = cdp.send('Memory.getDOMCounters')
            result['cycles'].append(current)
        if glass is not None:
            # The final cycle saved the minimal view. Reopen the tiles before
            # checking reload, outside the measured memory series.
            page.evaluate("()=>view(true,'tiles')")
            reload_board()
        return result
    jumps, coverage, settled = [], [], []
    for i in range(1, 26):
        jumps.append(timed(f"const s=document.querySelector('.t-scroll');s.scrollTop=s.scrollHeight*{i}/25"))
        if detailed and i % 5 == 0:
            if warm:
                coverage.append(page.evaluate(ICON_COVERAGE))
            memory()
        page.wait_for_timeout(100)
        if detailed and warm and i % 5 == 0:
            settled.append(page.evaluate(ICON_COVERAGE))
    result['after_25_jumps'] = sample()
    result['jump_median_ms'] = statistics.median(jumps)
    result['jump_max_ms'] = max(jumps)
    if detailed:
        result['jump_samples_ms'] = jumps
        result['jump_p95_ms'] = sorted(jumps)[23]
    page.wait_for_timeout(600)
    result['after_gc'] = sample(gc=True)
    result['catalog_ms'] = timed("document.querySelector('.t-rail [aria-label=全部网站]').click()")
    page.wait_for_timeout(650)
    result['catalog_idle'] = sample(gc=True)
    timed('await view(false)')
    result['closed'] = sample(gc=True)
    runs = []
    for i in range(3):
        runs.append(timed("await view(true,'tiles')"))
        page.wait_for_timeout(620)
        sample(gc=True)
        if i != 2:
            timed('await view(false)')
    result['reopens_ms'] = runs
    result['reopen_median_ms'] = statistics.median(runs)
    page.wait_for_timeout(600)
    frames = page.evaluate("""async()=>{
      const el=document.querySelector('.t-scroll'),times=[]
      el.scrollTop=0
      for(let i=0;i<125;i++){
        times.push(await new Promise(r=>requestAnimationFrame(r)))
        el.scrollTop+=60
      }
      return times.slice(5).map((t,i)=>t-times[i+4])
    }""")
    result['frame_mean_ms'] = round(statistics.mean(frames), 1)
    result['frame_p95_ms'] = round(sorted(frames)[113], 1)
    if detailed:
        memory()
        result['frame_samples_ms'] = [round(t, 1) for t in frames]
    if warm:
        result['in_motion'] = page.evaluate("""()=>{
          const tiles=[...document.querySelectorAll('.t-board .t-pin:not(.t-widget)')].filter(el=>{
            const r=el.getBoundingClientRect()
            return r.top>=0&&r.bottom<=innerHeight
          })
          const displayed=tiles.filter(el=>[...el.querySelectorAll('.t-mark img,.t-mark canvas.mini')]
            .some(img=>(img.naturalWidth??img.width)>=8&&!img.closest('.pendingIcon')))
          return {visible:tiles.length,displayed:displayed.length}
        }""")
        if detailed:
            result['coverage'] = {'jumps': coverage, 'settled': settled, 'scroll': scroll_coverage(page)}
            if not all(s['visible'] for s in coverage + settled + result['coverage']['scroll']):
                raise MeasurementError('No visible site tiles at an icon coverage checkpoint')
            memory()
    page.wait_for_timeout(350)
    result['reload_ms'] = reload_board()
    if detailed:
        pid = renderer_id(page, cdp)
        memory()
    if edits:
        # Finish the original route first so the extra writes never warm its caches.
        result['edits'] = measure_edits(page)
        memory()
    return result


def benchmark(args, ext):
    channel = 'chromium' if args.chromium else 'msedge'
    with sync_playwright() as pw:
        with pw.chromium.launch_persistent_context('', headless=True, offline=True,
                channel=channel, reduced_motion='reduce', viewport={'width': 1920, 'height': 1040},
                args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}']) as ctx:
            ctx.route('https://**/*', lambda route: route.abort())
            ctx.route('http://**/*', lambda route: route.abort())
            page, errors = open_page(ctx, 'chrome://newtab/' if args.chromium else 'edge://newtab/')
            result = run(page, args.book, args.warm_art, args.raw, args.cycles, args.edits,
                         args.material, args.layout, args.complex_wallpaper, args.glass)
            if 'scenario' in result:
                if errors:
                    raise MeasurementError('Page errors during tile benchmark')
                result['channel'] = channel
            assert not errors, errors
            return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('book', type=Path, help='A local Netscape bookmarks HTML with folders')
    parser.add_argument('--build', type=Path, default=ROOT/'dist'/'edge')
    parser.add_argument('--chromium', action='store_true')
    parser.add_argument('--warm-art', action='store_true',
                        help='Seed synthetic PNGs in the 0.7.28 file icon cache before layout')
    parser.add_argument('--raw', action='store_true', help='Leave the original divider links in the desktop copy')
    parser.add_argument('--cycles', type=int, default=0,
                        help='Repeat opening, jumping and closing instead of the short speed test')
    parser.add_argument('--edits', action='store_true',
                        help='After reload, time five real tile rename and undo pairs and verify each write')
    parser.add_argument('--material', choices=['modern', 'windows'], help='Set and verify the material on initial import')
    parser.add_argument('--glass', choices=GLASS_MODES,
                        help='Select soft tile corners and a glass effect. Requires --material windows')
    parser.add_argument('--layout', choices=LAYOUTS, default='current', help='Select an actual batch layout after grouping')
    parser.add_argument('--complex-wallpaper', action='store_true', help='Apply a deterministic local 1920x1040 PNG')
    args = parser.parse_args()
    if args.glass is not None and args.material != 'windows':
        parser.error('--glass requires --material windows')
    if args.cycles < 0:
        parser.error('Expected a non-negative number of cycles')
    if args.edits and args.cycles:
        parser.error('--edits needs the short speed test, omit --cycles')
    ext = args.build.resolve()
    if not (ext/'manifest.json').is_file():
        parser.error('Expected an unpacked Full package')
    try:
        print(json.dumps(benchmark(args, ext), indent=2))
    except Exception as error:
        if not (args.edits or args.material or args.layout != 'current' or args.complex_wallpaper):
            raise
        # Browser exceptions can contain page HTML, filenames and URLs.
        reason = str(error) if isinstance(error, MeasurementError) else type(error).__name__
        parser.error('Tile benchmark failed. '+reason)
