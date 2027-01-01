"""A first paint must not republish an unverified migration or overwrite a newer profile."""
import argparse
import json
from pathlib import Path

from directory import ROOT, expect, open_page, sync_playwright
from store_recovery import records, reload, seed


def interrupted_upgrade(p):
    # A real, valid v1 fixture that fits alongside its previous generation.
    # Reject the IDB write or the read-back once, then retry on the next launch.
    legacy, previous = p.evaluate("""()=>{
      const base=configRepository.value(saved)
      const desktopData={tiles:JSON.stringify({name:'layout'.repeat(6000)})}
      return [encodeConfig({...base,shade:28,desktopData}),encodeConfig({...base,shade:22})]
    }""")
    p.add_init_script("""(()=>{
      const mode=sessionStorage.getItem('test-migration')
      if(!mode)return
      sessionStorage.removeItem('test-migration')
      const deny=()=>{window.rejectedMigration=true;throw new DOMException('Test interruption','InvalidStateError')}
      const open=IDBFactory.prototype.open, start=IDBDatabase.prototype.transaction
      IDBFactory.prototype.open=function(name,...args){
        if(name==='tablay.config.parts'&&mode==='open')deny()
        return open.call(this,name,...args)
      }
      IDBDatabase.prototype.transaction=function(name,access,...args){
        if(this.name==='tablay.config.parts'&&access===mode)deny()
        return start.call(this,name,access,...args)
      }
    })()""")
    for mode in ('open', 'readwrite', 'readonly'):
        p.evaluate("mode=>sessionStorage.setItem('test-migration',mode)", mode)
        seed(p, legacy, previous)
        assert p.evaluate("""async()=>{
          await configRepository.flush()
          return ready && window.rejectedMigration && state.shade===28 &&
            state.desktopData.tiles===JSON.stringify({name:'layout'.repeat(6000)}) &&
            saved===configStore.read()
        }"""), mode
        assert records(p) == [legacy, previous], f'{mode} failure still rotated the recovery point on first paint'
        assert p.evaluate("!Object.keys(localStorage).some(k=>k.startsWith(storeKey+'.pending.'))")
    reload(p)
    head, retained = records(p)
    assert json.loads(head)['schemaVersion'] == 2 and retained == previous
    assert p.evaluate("""legacy=>ready && saved===configStore.read() &&
        configRepository.value(saved).desktopData.tiles===JSON.parse(legacy).desktopData.tiles""", legacy)


def newer_formats(p):
    # A future format may replace today's array with a different shape. Reject
    # the version before any current-format catalog probing or block reads.
    previous = records(p)[0]
    for version in ({'schemaVersion': 3}, {'kernelVersion': 2}):
        newer = {**json.loads(previous), **version, 'engineOptions': {'providers': []}}
        raw = json.dumps(newer)
        seed(p, raw, previous)
        assert not p.evaluate('ready'), version
        assert records(p) == [raw, previous], version
        expect(p.locator('#msg')).to_contain_text('更新')
    # Same storage protocol, newer kernel. There is deliberately no matching
    # database row. Unreadable content does not authorize a downgrade.
    raw = p.evaluate("""previous=>{
      const doc={...JSON.parse(previous),kernelVersion:2,pages:[]}
      const shape={fields:['pages'],groups:['desktopData'],text:'desktopData'}
      return ConfigBlocks.plan(ConfigBlocks.split(doc,shape),null,Core.uid).next.raw
    }""", previous)
    seed(p, raw, previous)
    assert not p.evaluate('ready'), 'Newer kernel rolled back on an unknown partition'
    assert records(p) == [raw, previous]
    expect(p.locator('#msg')).to_contain_text('更新')


def check(pw, target, dist):
    lite = target.startswith('lite-')
    browser = target.removeprefix('lite-')
    ext = (dist / 'lite' if lite else dist) / browser
    if not (ext / 'manifest.json').is_file():
        raise ValueError('Build the requested extension first')
    edge = browser == 'edge'
    with pw.chromium.launch_persistent_context(
        '', channel='msedge' if edge else 'chromium', headless=True, offline=True, reduced_motion='reduce',
        args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}']
    ) as ctx:
        p, errors = open_page(ctx, 'edge://newtab/' if edge else 'chrome://newtab/')
        p.set_default_timeout(10000)
        if not lite:
            interrupted_upgrade(p)
        newer_formats(p)
        assert not errors, errors
        print(target, 'first paint and newer-format guards OK', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('targets', nargs='*')
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    options = parser.parse_args()
    with sync_playwright() as pw:
        for target in options.targets or ['edge', 'chrome', 'lite-edge', 'lite-chrome']:
            check(pw, target, options.dist.resolve())
