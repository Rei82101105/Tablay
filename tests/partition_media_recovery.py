"""An undone import may still be the sole recoverable desktop on next launch."""
import sys
from pathlib import Path

from backup_safety import export
from config_database import flush
from directory import ROOT, expect, sync_playwright
from portable_compat import deny_permissions, old_backup, profile
from restore_config import apply, preview
from store_recovery import records, reload


def recover_undo(p, data):
    original = p.evaluate('configRepository.value(saved)')
    preview(p, data)
    p.uncheck('[data-restore=bookmarks]')
    apply(p)
    flush(p)
    imported = p.evaluate('saved')
    picture = p.evaluate("""()=>JSON.parse(state.desktopData.tiles).groups
       .flatMap(group=>group.pins).find(pin=>pin.card==='imageCard').media""")
    assert picture not in data['tilePictures']
    p.click('#msg button')
    expect(p.locator('#msg')).to_be_hidden()
    p.evaluate('configRepository.flush()')
    assert p.evaluate('configRepository.value(saved)') == original
    assert records(p)[1] == imported

    # Simulate a torn primary record in this disposable profile. The browser
    # must reopen the previous generation including its separate image store.
    p.evaluate("localStorage.setItem(storeKey,'{broken')")
    reload(p)
    deny_permissions(p)
    expect(p.locator('#msg')).to_contain_text('已恢复上一次可用的配置')
    flush(p)
    recovered = export(p)
    assert recovered['fileSources'] == data['fileSources']
    for key in ('auto', 'manual', *data['fileSources']):
        assert recovered['siteLibraries'][key]['pages'] == data['siteLibraries'][key]['pages']
    assert picture in recovered['desktopData']['tiles']
    assert recovered.get('tilePictures') == {picture: next(iter(data['tilePictures'].values()))}, \
        'Recovery restored the picture position but lost its image bytes after undo'


def main(dist):
    with sync_playwright() as pw:
        with profile(pw, dist) as source:
            data = old_backup(source, None)
        with profile(pw, dist) as target:
            recover_undo(target, data)
    print('OK recovered imported desktop, three bookmark sources and tile picture after undo')


if __name__ == '__main__':
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'dist')
