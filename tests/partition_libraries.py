"""Open and import v1 desktops with many individually valid bookmark libraries."""
import argparse
import json
from pathlib import Path

from backup_safety import export
from directory import ROOT, expect, sync_playwright
from portable_compat import deny_permissions, profile
from restore_config import preview
from store_recovery import reload, seed


def fixture(p, legacy):
    # One independent layout per file source. At fewer than 200 KiB this is
    # well within both the old local storage budget and the backup size limit.
    raw = p.evaluate("""legacy=>{
      const config={...Core.initial(),onlineIcons:false,suggestSource:'local',
          fileSources:{},siteLibraries:{},desktopData:{}}
      for(let i=0;i<513;i++){
        const key='file-'+String(i).padStart(32,'0')
        config.desktopData['tiles-'+key]=JSON.stringify({columns:2+i%3,groups:[]})
        config.fileSources[key]={id:'book'+i,layout:'tiles',name:'Book '+i}
        config.siteLibraries[key]={layout:'tablet',initialized:true,page:0,pages:[
          {uid:'page'+i,name:'Lib '+i,items:[
            {uid:'site'+i,name:'Site '+i,url:'https://fixture.invalid/'+i,slot:0}]}]}
      }
      const candidate=Core.validate(config,TARGET_INDEX)
      if(!legacy)return JSON.stringify(Core.storageRecord(candidate))
      state=candidate
      if(!draw())throw Error('v1 fixture was not saved')
      return saved
    }""", legacy)
    if legacy:
        assert p.evaluate('chrome.runtime.getManifest().version') == '0.7.29.1'
    assert len(raw) < 256 * 1024 and json.loads(raw)['schemaVersion'] == 1
    return raw, export(p) if legacy else json.loads(raw)


def check(p, data):
    expected = p.evaluate('data=>Core.validate(data,TARGET_INDEX)', data)
    assert p.evaluate('ready && saved===readDesktop()')
    assert p.evaluate('Object.keys(state.fileSources).length') == 513
    assert p.evaluate('Object.keys(state.desktopData).length') == 513
    assert p.evaluate('()=>{state.minimal.searchWidth=723;return draw()}'), p.locator('#msg').inner_text()
    # Check the layout-only read used by picture cleanup, then edit one
    # board in the middle of the collection without touching its siblings.
    assert p.evaluate('configRepository.layouts(saved)') == expected['desktopData']
    target = 'tiles-file-' + str(300).zfill(32)
    board = json.loads(expected['desktopData'][target])
    board['columns'] = 3
    expected['desktopData'][target] = json.dumps(board, separators=(',', ':'))
    assert p.evaluate("""([key,raw])=>{
        const before=state.desktopData
        state.desktopData={...before,[key]:raw}
        return commitView(()=>{},before)
    }""", [target, expected['desktopData'][target]])
    p.evaluate('configRepository.flush()')
    reload(p)
    deny_permissions(p)
    assert p.evaluate('ready && saved===readDesktop() && state.minimal.searchWidth===723')
    recovered = p.evaluate('state')
    for key in ('fileSources', 'siteLibraries', 'desktopData'):
        assert recovered[key] == expected[key], key


def run(pw, dist, legacy, mode):
    with profile(pw, legacy or dist) as source:
        raw, data = fixture(source, legacy is not None)
    if mode in ('all', 'migrate'):
        with profile(pw, dist) as p:
            seed(p, raw, None)
            deny_permissions(p)
            check(p, data)
        print('OK v1 migration and editing')
    if mode in ('all', 'import'):
        with profile(pw, dist) as p:
            preview(p, data)
            p.click('#apply')
            result = p.locator('#msg button, #modal [data-write-error]')
            expect(result).to_be_visible()
            assert result.inner_text() == '撤销', result.inner_text()
            check(p, data)
        print('OK v1 backup import and editing')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('dist', nargs='?', type=Path, default=ROOT / 'dist')
    parser.add_argument('--legacy', type=Path)
    parser.add_argument('--mode', choices=['migrate', 'import', 'all'], default='all')
    args = parser.parse_args()
    with sync_playwright() as pw:
        run(pw, args.dist.resolve(), args.legacy and args.legacy.resolve(), args.mode)
