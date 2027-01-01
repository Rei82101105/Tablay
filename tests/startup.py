"""Offline first-key benchmark in Edge or startup regression in selected browsers."""

import argparse
import json
import math
import statistics
import subprocess
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SCENARIOS = ('fresh', 'thousand', 'desktop', 'omni')


def fixtures():
    # Use the same deterministic saved configurations in both builds.
    script = """
    const Core = require('./src/core.js')
    const targets = Object.fromEntries(require('./assets/targets.json').map(e=>[e.id,e]))
    const initial = () => {
      const s = Core.initial()
      s.pages[0].uid = 'page'
      s.onlineIcons = false
      return s
    }
    const desktop = initial()
    Core.seed(desktop, targets, require('./assets/groups.json'))
    desktop.full = desktop.initialized = true
    let id = 0
    desktop.pages.forEach(function visit(x){ x.uid='site-'+(++id); x.items?.forEach(visit) })
    const thousand = initial()
    // This fixture exercises deferred grid continuations. See free_scroll
    // for the default, vertically scrollable arrangement.
    thousand.snapGrid = true
    thousand.initialized = true
    thousand.custom = [{id:'local-search',name:'Local',url:'https://example.test/search?q=%s'}]
    thousand.pages[0].items = Array.from({length:1000}, (_,i)=>({
      uid:'site-'+i, name:'示例 '+i, slot:i, url:'https://example.test/'+i,
      id:i===0?'arxiv':i===999?'local-search':undefined
    }))
    console.log(JSON.stringify({fresh:null,thousand,desktop,omni:{...initial(),omni:true}}))
    """
    return json.loads(subprocess.check_output(['node', '-e', script], cwd=ROOT))


# Observe renderEngine's placeholder update after restore. Time the bubbling
# input event, which follows the application's synchronous target handler.
PROBE = """
(() => {
  if (location.protocol !== 'file:') return
  const key = 'tablay.config.v1'
  const config = __CONFIG__
  if (config) localStorage.setItem(key, JSON.stringify(config))
  else localStorage.removeItem(key)
  const sample = window.sample = {seeded:performance.now(), catalog:0}
  const watcher = new MutationObserver(() => {
    const script = document.querySelector('script[src="catalog.js"]')
    if (!script) return
    watcher.disconnect()
    const start = performance.now()
    document.addEventListener('load', e => {
      if (e.target === script) sample.catalog = performance.now() - start
    }, true)
  })
  watcher.observe(document, {subtree:true, childList:true})
  window.canType = new Promise(resolve => {
    const observer = new MutationObserver(() => {
      const input = document.getElementById('q')
      if (!input?.oninput || !ready) return
      observer.disconnect()
      watcher.disconnect()
      input.focus()
      resolve()
    })
    observer.observe(document, {subtree:true, attributes:true, attributeFilter:['placeholder']})
    setTimeout(() => resolve('startup timeout'), 10000)
  })
  document.addEventListener('input', event => {
    if (event.target.id !== 'q') return
    sample.first = performance.now()
    sample.handled = event.isTrusted && event.target.value === 'g' &&
      !document.querySelector('#suggest').hidden && !!document.querySelector('#suggest .result')
  }, {once:true})
})()
"""


def measure(browser, url, config, count):
    with browser.new_context(offline=True, reduced_motion='reduce',
                             viewport={'width': 1440, 'height': 900}) as ctx:
        ctx.add_init_script(PROBE.replace('__CONFIG__', json.dumps(config, ensure_ascii=False)))
        errors = []
        ctx.on('weberror', lambda error: errors.append(str(error.error)))
        for _ in range(count):
            page = ctx.new_page()
            page.goto(url, wait_until='commit')
            error = page.evaluate('window.canType')
            assert not error, error
            page.keyboard.press('g')
            sample = page.evaluate('window.sample')
            assert sample.get('handled') and not errors, (sample, errors)
            # The Full preset enables OmniSearch even on a fresh minimal tab.
            # Derive that option from each tested build, not the Node fixture.
            actual = page.evaluate('[state.full,state.omni,state.pages[0].items.length]')
            expected = ([config['full'], config['omni'], len(config['pages'][0]['items'])]
                        if config else [False, page.evaluate('Core.initial().omni'), 0])
            assert actual == expected, (actual, expected)
            page.close()
            yield sample


def benchmark(pw, builds, configs, runs, output):
    results = {(name, scenario, mode): [] for name in builds
               for scenario in SCENARIOS for mode in ('cold', 'warm')}
    # For cold starts, alternate build order. For warm starts, discard one priming tab.
    for mode, rounds in [('cold', runs), ('warm', 1)]:
        for i in range(rounds):
            for scenario in SCENARIOS:
                order = list(builds) if i % 2 == 0 else list(reversed(builds))
                for name in order:
                    with pw.chromium.launch(channel='msedge', headless=True) as browser:
                        if not i and scenario == 'fresh':
                            print(mode, name, browser.version, flush=True)
                        samples = list(measure(browser, builds[name], configs[scenario],
                                               1 if mode == 'cold' else runs + 1))
                    results[name, scenario, mode].extend(samples if mode == 'cold' else samples[1:])
            print(mode, i + 1, '/', rounds, flush=True)
    if output:
        raw = {' '.join(key): samples for key, samples in results.items()}
        output.write_text(json.dumps(raw, indent=2), encoding='utf-8')
    print('build scenario mode n first_p50_ms first_p95_ms catalog_p50_ms catalog_loads')
    for key, samples in results.items():
        first = sorted(x['first'] for x in samples)
        catalog = [x['catalog'] for x in samples]
        print(*key, len(first), round(statistics.median(first), 2),
              round(first[math.ceil(.95 * len(first))-1], 2),
              round(statistics.median(catalog), 2), sum(x > 0 for x in catalog))


def check_restore(pw, target, configs):
    from integration import STORE, isolated

    with isolated(pw, target, ROOT / 'dist') as (ctx, url):
        page = ctx.pages[0] if ctx.pages else ctx.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.set_default_timeout(10000)
        page.goto(url)
        page.wait_for_function('ready')
        for scenario in ['desktop', 'thousand']:
            data = dict(configs[scenario], full=False)
            page.evaluate('([key, value]) => localStorage.setItem(key, JSON.stringify(value))',
                          [STORE, data])
            page.reload()
            page.wait_for_function('ready')
            assert page.locator('script[src="catalog.js"]').count() == 0
            assert page.evaluate('state.pages') == data['pages']
            # Test validation through restore, including its current-storage guard.
            page.evaluate("""async () => {
                const raw = localStorage.getItem(storeKey)
                for (const kind of ['unknown', 'collision']) {
                    const copy = JSON.parse(raw)
                    if (kind === 'unknown') copy.pages[0].items[0].id = 'missing-target'
                    else copy.custom.push({id:'arxiv',name:'fake',url:'https://example.test/%s'})
                    const bad = JSON.stringify(copy)
                    localStorage.setItem(storeKey,bad)
                    let rejected = false
                    try { await restore(bad) } catch { rejected = true }
                    finally { localStorage.setItem(storeKey,raw) }
                    if (!rejected) throw Error('accepted ' + kind)
                }
            }""")
            page.focus('#q')
            page.keyboard.press('g')
            assert page.locator('#q').input_value() == 'g'
            page.wait_for_selector('#suggest .result')
            page.keyboard.press('Escape')
            page.click('#clock')
            page.wait_for_selector('#pages .launch')
            assert page.evaluate('state.full && groups.length === 200 && !!byId.arxiv.icon')
            assert page.evaluate('state.pages') == data['pages']
            assert page.locator('#q').input_value() == 'g'
            if scenario == 'thousand':
                assert 0 < page.locator('#pages .launch').count() < 1000
                page.evaluate('goPage(pages.childElementCount-1,false)')
                assert page.locator('#pages .sheet').last.locator('.launch').last.evaluate('b=>b.member.uid')=='site-999'
                page.evaluate('()=>{for(let i=0;i<pages.childElementCount;i++)goPage(i,false)}')
                assert page.locator('#pages .launch').count() == 1000
                assert page.evaluate("byId['local-search'].url") == data['custom'][0]['url']
            page.keyboard.press('Alt+m')
            page.wait_for_function('!state.full')
            page.reload()
            page.wait_for_function('ready')
            assert page.evaluate('state.pages') == data['pages']
            assert page.evaluate('groups.length') == 0
        # Imported non-basic logos still require the bundled asset.
        page.evaluate("""() => {
            const data = JSON.parse(localStorage.getItem(storeKey))
            data.engineOptions.push({id:'option-sample',name:'Sample',logoId:'arxiv',
                                     url:'https://example.test/search?q=%s'})
            data.engine = 'option-sample'
            localStorage.setItem(storeKey, JSON.stringify(data))
        }""")
        page.reload()
        page.wait_for_function("ready && document.querySelector('#engine img')?.naturalWidth > 0")
        assert not errors, errors
        print(target, 'startup, validation, first expansion and imported logo OK', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--before', type=Path, help='baseline dist/edge directory')
    parser.add_argument('--runs', type=int, default=30)
    parser.add_argument('--json', type=Path, help='optional sample output')
    parser.add_argument('--check', nargs='+', choices=['edge', 'chrome', 'firefox', 'extension'],
                        help='run functional checks instead of timing')
    args = parser.parse_args()
    if args.runs < 1:
        parser.error('--runs must be positive')
    configs = fixtures()
    builds = {}
    if args.before:
        builds['before'] = (args.before.resolve() / 'index.html').as_uri()
    builds['current'] = (ROOT / 'dist/edge/index.html').as_uri()
    with sync_playwright() as pw:
        if args.check:
            for target in args.check:
                check_restore(pw, target, configs)
        else:
            benchmark(pw, builds, configs, args.runs, args.json)
