"""Visibility, pinning and damaged 0.9.0 profiles in disposable offline extensions."""
import argparse
from pathlib import Path

from backup_safety import choose, export
from config_database import edit, flush, second
from directory import ROOT, command, expect, open_page, sync_playwright
from store_recovery import fail_once, records, reload
from tile_drag_workflow import pin
from tile_history import start, unpin


def editor(p):
    p.evaluate("""async()=>{
      state.motion=false
      state.initialized=true
      state.pages=[{uid:'page',items:[site('示例','https://one.invalid/'),site('保留','https://two.invalid/')]}]
      delete state.otherDesktop
      delete state.tileDesktopPinned
      await view(false)
    }""")
    start(p)
    tile = pin(p, '示例')

    def edit_site():
        tile.click(button='right')
        p.locator('.t-menu [aria-label="编辑网站"]').click()
        expect(p.locator('#title')).to_have_value('示例')
        expect(p.locator('#modal #hide')).to_have_count(0)
        expect(p.locator('#delete')).to_be_visible()

    edit_site()
    p.click('#close')
    tile.click(button='right')
    unpin(p)
    expect(tile).to_have_count(0)
    assert p.evaluate('current().items[0].name==="示例"&&!current().items[0].hidden')
    p.keyboard.press('Control+z')
    expect(tile).to_be_visible()
    p.click('#tileStart')
    for layout, selector, hidden in [('tablet', '.launch', 'tablet'), ('directory', '.siteLink', 'both')]:
        assert p.evaluate('layout=>view(true,layout)', layout)
        link = p.locator(selector + '[href="https://one.invalid/"]:visible')
        command(p, '编辑网址', link)
        p.click('#hide')
        expect(link).to_have_count(0)
        assert p.evaluate('current().items[0].hidden') == hidden
    p.evaluate("async()=>{state.tileDesktopPinned=true;await view(true,'tiles')}")
    reload(p)
    edit_site()
    p.click('#delete')
    p.locator('#delete + .localAction').click()
    expect(tile).to_have_count(0)
    assert p.evaluate('current().items.map(x=>x.name)') == ['保留']
    p.click('#msg button')
    expect(tile).to_be_visible()
    assert p.evaluate('current().items[0].hidden') == 'both'


def recover(p, ctx, url, errors):
    # Two consecutive bad saves must open the newest revision. The second
    # fixture is partitioned and its next edit touches only the tile layout.
    for large in (False, True):
        version = p.evaluate("""async large=>{
          const data=Core.initial()
          data.initialized=true
          data.desktopData={tiles:'{"columns":4}'}
          const items=data.pages[0].items
          items.push({uid:'first',name:'旧名',url:'https://one.invalid/',hidden:'tiles'})
          if(large)for(let i=0;i<350;i++)items.push(site('保存项'+i,'https://two.invalid/'+i))
          const old=configRepository.commit(saved,()=>orderedConfig(data))
          data.windowsSettings=true
          items[0].name='新名称'
          const next=configRepository.commit(old,()=>orderedConfig(data))
          await configRepository.flush()
          if(!next||configStore.previous()!==old)throw Error('fixture not saved')
          return JSON.parse(next).schemaVersion
        }""", large)
        assert version == (2 if large else 1)
        original = records(p)
        reload(p)
        assert p.evaluate('ready&&state.windowsSettings&&current().items[0].name==="新名称"&&!current().items[0].hidden')
        other = second(ctx, url, errors)
        assert other.evaluate('ready&&saved===readDesktop()&&state.windowsSettings')
        assert records(p) == original, 'Opening the profile rotated the recovery copy'
        fail_once(p, '')
        assert not edit(p, 3)
        assert records(p) == original and p.evaluate('window.deniedWrite&&!current().items[0].hidden')
        assert edit(p, 3)
        other.wait_for_function('()=>saved===readDesktop()&&JSON.parse(state.desktopData.tiles).columns===3')
        assert other.evaluate('!("hidden" in configRepository.value(saved).pages[0].items[0])')
        if large:
            before = flush(p)['parts']
            assert edit(p, 4)
            after = flush(p)['parts']
            assert [k for k in before if before[k] != after[k]] == ['desktopData:tiles']
        other.close()
        reload(p)
        reload(p)
        assert p.evaluate('ready&&state.windowsSettings&&current().items.length') == (351 if large else 1)

    backup = export(p)
    site = backup['pages'][0]['items'][0]
    site.update(name='来自旧备份', hidden='tiles')
    choose(p, backup)
    p.click('#apply')
    expect(p.locator('#modal')).to_be_hidden()
    reload(p)
    result = export(p)['pages'][0]['items'][0]
    assert result['name'] == '来自旧备份' and 'hidden' not in result
    before = records(p)
    backup['pages'][0]['items'][1]['hidden'] = 'unknown'
    choose(p, backup)
    expect(p.locator('#modal')).to_be_visible()
    expect(p.locator('#apply')).to_have_count(0)
    assert records(p) == before


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('targets', nargs='*')
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets or ['edge', 'chrome']:
            ext = args.dist.resolve() / target
            if target not in ('edge', 'chrome') or not (ext / 'manifest.json').is_file():
                raise ValueError('Build Full first')
            edge = target == 'edge'
            url = 'edge://newtab/' if edge else 'chrome://newtab/'
            with pw.chromium.launch_persistent_context(
                '', channel='msedge' if edge else 'chromium', headless=True, offline=True, reduced_motion='reduce',
                args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}']
            ) as ctx:
                p, errors = open_page(ctx, url)
                editor(p)
                recover(p, ctx, url, errors)
                assert not errors, errors
                print(target, 'tile visibility, deletion, undo, cross-tab recovery and backup OK', flush=True)
