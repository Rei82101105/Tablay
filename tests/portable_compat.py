"""Round-trip an offline Full desktop via Lite and optionally the real 0.7.29.1 build.

python -B -X utf8 tests/portable_compat.py [dist] [--legacy path-to-old-dist]
Both dist folders contain chrome/ and the current one also contains lite/chrome/.
"""
import argparse
from contextlib import contextmanager
from copy import deepcopy
from pathlib import Path
import json

from backup_safety import export
from directory import ROOT, expect, isolated, open_page, sync_playwright
from restore_config import apply, preview
from tile_drag_workflow import section, seed
from tile_mixed import drop_graphic


def deny_permissions(p):
    # Only this disposable context sees the stubs. No browser permissions,
    # bookmarks, files or external sites are needed to carry their settings.
    p.evaluate("""()=>{
      const api=Platform.api, f=window.audit={requests:[],reads:0,writes:0}
      api.permissions.contains=async()=>false
      api.permissions.request=async scope=>{
        f.requests.push({scope,active:navigator.userActivation.isActive})
        return false
      }
      api.bookmarks??={}
      api.bookmarks.getTree=async()=>{f.reads++;throw Error('Unexpected tree read')}
      for(const key of ['create','update','remove','removeTree','move'])
        api.bookmarks[key]=()=>{f.writes++;throw Error('Unexpected bookmark write')}
      if(typeof SteamWallpapers!=='undefined')SteamWallpapers.access=async()=>'unsupported'
      if(typeof WallpaperProjects!=='undefined')WallpaperProjects.handles=async()=>[]
    }""")


@contextmanager
def profile(pw, dist):
    assert (dist / 'chrome/manifest.json').is_file(), dist
    with isolated(pw, 'extension', dist) as (ctx, url):
        p, errors = open_page(ctx, url)
        p.set_default_timeout(8000)
        deny_permissions(p)
        yield p
        assert p.evaluate('[audit.reads,audit.writes]') == [0, 0]
        assert not errors, errors


def old_backup(p, legacy):
    seed(p)
    drop_graphic(section(p, '工具').locator('.t-header'))
    p.locator('dialog.t-picture-editor .t-photo-save').click()
    expect(p.locator('.t-photo')).to_have_count(1)
    p.evaluate("""()=>{
      state.bookmarks=true
      state.onlineIcons=false
      state.suggestSource='local'
      const root={id:'0',title:'',children:[{id:'1',title:'bar',children:[
        {id:'999',title:'mirror-content',url:'https://example.invalid/mirror'}]}]}
      const file=[{title:'file-content',url:'https://example.invalid/file'}]
      // Force a real site-library block past the inline storage threshold.
      for(let i=0;i<200;i++)file.push({title:'Archive '+i,url:'https://example.invalid/archive/'+i})
      state=Core.copyBook(state,{id:'fixture',name:'file-library'},file,['directory'],TARGET_INDEX).state
      state=Core.syncToolbar(state,root,TARGET_INDEX,'fixture','auto',['tablet']).state
      state=Core.syncToolbar(state,root,TARGET_INDEX,'fixture','manual',['directory']).state
      draw()
    }""")
    data = export(p)
    if legacy:
        assert p.evaluate('chrome.runtime.getManifest().version') == '0.7.29.1'
        assert 'tablayRecords' not in data
    else:
        data.pop('tablayRecords')
    assert len(data['tilePictures']) == len(data['fileSources']) == 1
    assert data['siteSources'] == {'tablet': 'auto', 'directory': 'manual'}
    file_key = next(iter(data['fileSources']))
    assert len(data['siteLibraries'][file_key]['pages'][0]['items']) == 201
    # Simulate additional provider/edition fields a recipient may not implement.
    omni = data['omniBackup']['config']
    omni['engines'].append(dict(id='user_portable', name='Portable', url='https://example.invalid/?q=%s'))
    omni['groups'].append(dict(id='g_portable', name='Transfer', ids=['user_portable']))
    data['engineOptions'].append(dict(id='option-extra', name='Extra', url='https://example.invalid/find?q=%s',
                                      providerOption=['future']))
    data['futureField'] = {'extra': [None, False, '原样']}
    data['minimal']['futureOption'] = 17
    data['brand']['futureMode'] = 'variant'
    data['installTokens'] = {'tiles': 'not-a-credential'}
    data['bg'] = 'data:image/png;base64,dGVzdA=='
    return data


def check_index(p, data, lite=False):
    assert data['schemaVersion'] == 1 and 'tablayStorage' not in data
    assert p.evaluate('data=>ConfigEnvelope.inspect(data)', data) == 'verified'
    index = data['tablayRecords']
    assert index['version'] == 1
    entries = index['records']
    assert len(index['hash']) == 64
    if lite:
        assert entries == []
    else:
        assert {'layout.tiles', 'workspace', 'pictures', 'search'} <= {row['key'] for row in entries}
    assert all(set(row) == {'key', 'bytes', 'hash'} and len(row['hash']) == 64 for row in entries)
    assert 'example.invalid' not in json.dumps(index)
    assert 'not-a-credential' not in json.dumps(data)
    assert 'bg' not in data


def carry_lite(p, data):
    preview(p, data)
    expect(p.locator('.restoreIndexNote,[data-restore]')).to_have_count(0)
    apply(p)
    assert p.evaluate("""()=>!('futureField' in state || 'omniBackup' in state || 'futureOption' in state.minimal
          || 'futureMode' in state.brand || 'providerOption' in state.engineOptions.at(-1))""")
    saved = p.evaluate('configRepository.value(saved)')
    assert not {'bg', 'installTokens', 'tablayRecords'} & saved.keys()
    assert saved['futureField'] == data['futureField']
    p.reload()
    expect(p.locator('body.painted')).to_be_attached()
    deny_permissions(p)
    p.evaluate("()=>{state.minimal.searchWidth=777;draw()}")
    carried = export(p)
    check_index(p, carried, lite=True)
    assert carried['kernelVersion'] == 1 and carried['minimal']['searchWidth'] == 777
    for key in ('pages', 'desktopData', 'tilePictures', 'siteLibraries', 'fileSources', 'siteSources',
                'futureField', 'engineOptions', 'omniBackup', 'brand'):
        assert carried[key] == data[key], key
    assert carried['minimal']['futureOption'] == 17

    # A basic-only backup keeps local Full data. A second desktop carried by
    # another Lite profile replaces it, even when optional fields are absent.
    basic = p.evaluate("({...Core.initial(),suggestSource:'local'})")
    preview(p, basic)
    apply(p)
    assert export(p)['tilePictures'] == data['tilePictures']
    preview(p, dict(basic, pages=[{'uid': 'other', 'name': 'Other', 'items': []}]))
    apply(p)
    second = export(p)
    assert second['pages'][0]['uid'] == 'other'
    assert not {'omniBackup', 'tilePictures', 'siteLibraries', 'fileSources', 'futureField'} & second.keys()
    assert p.evaluate('audit.requests') == []
    return carried


def reopen_partitioned(p, data):
    file_key = next(iter(data['fileSources']))
    head = p.evaluate("""async()=>{
        await configRepository.flush()
        return JSON.parse(readDesktop())
    }""")
    assert head['schemaVersion'] == 2
    parts = {name: (token, size) for name, token, size, *_ in head['tablayStorage']['parts']}
    assert {'pages', 'desktopData:tiles', 'siteLibraries:auto', 'siteLibraries:manual'} <= parts.keys()
    assert parts['siteLibraries:' + file_key][1] > 16 * 1024
    assert p.evaluate("""ids=>ids.every(id=>localStorage.getItem(storeKey+'.pending.'+id)===null)""",
                      [token for token, _ in parts.values()])
    p.reload()
    expect(p.locator('body.painted')).to_be_attached()
    deny_permissions(p)
    assert p.evaluate('saved===readDesktop() && JSON.parse(saved).schemaVersion===2')
    stored = p.evaluate('configRepository.value(saved)')
    assert not {'tablayRecords', 'tablayStorage'} & stored.keys()
    assert stored['siteLibraries'][file_key]['pages'] == data['siteLibraries'][file_key]['pages']


def restore_full(p, data, legacy=False):
    preview(p, data)
    expect(p.locator('.restoreIndexNote')).to_have_count(0)
    if data['bookmarks']:
        expect(p.locator('[data-restore=bookmarks]')).to_be_checked()
        p.uncheck('[data-restore=bookmarks]')
    else:
        expect(p.locator('[data-restore]')).to_have_count(0)
    apply(p)
    assert p.evaluate('audit.requests') == []
    assert p.evaluate('!state.bookmarks && !state.onlineIcons && state.minimal.searchWidth===777')
    if legacy:
        assert 'tablayRecords' not in p.evaluate('JSON.parse(saved)')
    else:
        reopen_partitioned(p, data)
    restored = export(p)
    assert restored['schemaVersion'] == 1 and 'tablayStorage' not in restored
    if legacy:
        assert 'tablayRecords' not in restored
    else:
        check_index(p, restored)
    assert restored['siteSources'] == data['siteSources']
    assert restored['fileSources'] == data['fileSources']
    for source in ('auto', 'manual', *data['fileSources']):
        item = restored['siteLibraries'][source]['pages'][0]['items'][0]
        assert item['name'] == ('file-content' if source.startswith('file-') else 'mirror-content')
        assert restored['siteLibraries'][source]['pages'] == data['siteLibraries'][source]['pages']
    pictures = restored['tilePictures']
    assert list(pictures.values()) == list(data['tilePictures'].values())
    assert not pictures.keys() & data['tilePictures'].keys()
    assert next(iter(pictures)) in restored['desktopData']['tiles']
    omni = restored['omniBackup']['config']
    assert any(e['id'] == 'user_portable' for e in omni['engines'])
    assert any(g['id'] == 'g_portable' and g['ids'] == ['user_portable'] for g in omni['groups'])
    return restored


def permissions(p, data):
    old = p.evaluate('saved')
    original = p.evaluate('configRepository.value(saved)')

    def undo():
        # Restoring immutable blocks can allocate a new revision. Compare the
        # entire reconstructed document and require its head to be published.
        p.click('#msg button')
        expect(p.locator('#msg')).to_be_hidden()
        assert p.evaluate('saved===readDesktop()')
        assert p.evaluate('configRepository.value(saved)') == original

    # A new index version can be previewed and dismissed. Never interpret
    # its content as a source of browser access or persist its metadata.
    preview(p, dict(data, tablayRecords={'version': 99, 'permissions': ['history']}))
    expect(p.locator('.restoreIndexNote')).to_be_visible()
    expect(p.locator('[data-restore]')).to_have_count(0)
    p.keyboard.press('Escape')
    assert p.evaluate('[saved,audit.requests]') == [old, []]

    edited = deepcopy(data)
    edited.update(bookmarks=True, onlineIcons=True, suggestSource='google', omni=True,
                  permissions=['history'], origins=['https://untrusted.invalid/*'], useBrowserBookmarks=True)
    edited['minimal']['searchWidth'] = 811
    edited['omniBackup']['sidebar'] = True
    edited['tablayRecords']['permissions'] = ['tabs']
    preview(p, edited)
    expect(p.locator('.restoreIndexNote')).to_contain_text('不一致')
    expect(p.locator('[data-restore=bookmarks]')).to_be_checked()
    expect(p.locator('[data-restore=suggestions]')).not_to_be_checked()
    p.check('[data-restore=suggestions]')
    for key in ('icons', 'sidebar'):
        expect(p.locator('[data-restore='+key+']')).not_to_be_checked()
    p.check('[data-restore=icons]')
    p.check('[data-restore=sidebar]')
    assert p.evaluate('audit.requests') == []
    apply(p)
    requests = p.evaluate('audit.requests')
    assert len(requests) == 1 and requests[0]['active'], requests
    scope = requests[0]['scope']
    assert set(scope) == {'permissions', 'origins'} and scope['permissions'] == ['bookmarks'], scope
    assert set(scope['origins']) == {'https://suggestqueries.google.com/*', 'http://*/*', 'https://*/*'}, scope
    assert p.evaluate('''async()=>state.minimal.searchWidth===811 && state.suggestSource==='local' &&
        !state.onlineIcons && !await TablayOmni.sidebar()''')
    undo()

    # A permission existing during preview can be revoked before confirmation.
    p.evaluate("()=>{Platform.api.permissions.contains=async()=>true}")
    preview(p, edited)
    expect(p.locator('[data-restore=bookmarks]')).to_be_checked()
    expect(p.locator('#modal')).to_contain_text('已授权')
    p.check('[data-restore=suggestions]')
    p.check('[data-restore=icons]')
    p.check('[data-restore=sidebar]')
    p.evaluate("()=>{Platform.api.permissions.contains=async()=>false}")
    apply(p)
    assert p.evaluate('audit.requests') == requests
    assert p.evaluate("async()=>state.suggestSource==='local' && !state.onlineIcons && !await TablayOmni.sidebar()")
    undo()

    # The dependency only applies when restoring access to browser bookmarks.
    # Explicit icon consent for local sites remains valid without such access.
    for already_granted in (False, True):
        p.evaluate('value=>{Platform.api.permissions.contains=async()=>value}', already_granted)
        local = dict(data, bookmarks=True, onlineIcons=True, linkedBar=False, siteSources={},
                     useBrowserBookmarks=already_granted)
        preview(p, local)
        expect(p.locator('[data-restore=bookmarks]')).to_have_count(int(already_granted))
        p.check('[data-restore=icons]')
        apply(p)
        assert p.evaluate('state.onlineIcons && state.bookmarks')
        assert p.evaluate('audit.requests') == requests
        undo()


def run(pw, dist, legacy):
    with profile(pw, legacy or dist) as p:
        original = old_backup(p, legacy)
    with profile(pw, dist / 'lite') as p:
        carried = carry_lite(p, original)
    with profile(pw, dist) as p:
        restored = restore_full(p, carried)
        permissions(p, restored)
    with profile(pw, dist / 'lite') as p:
        check_index(p, restored)
        preview(p, restored)
        expect(p.locator('.restoreIndexNote,[data-restore]')).to_have_count(0)
        apply(p)
        assert 'tablayRecords' not in p.evaluate('configRepository.value(saved)')
        check_index(p, export(p), lite=True)
    if legacy:
        with profile(pw, legacy) as p:
            restore_full(p, restored, legacy=True)
    print('Offline portable restore passed', '(including 0.7.29.1)' if legacy else '(current builds only)')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('dist', nargs='?', type=Path, default=ROOT / 'dist')
    parser.add_argument('--legacy', type=Path)
    args = parser.parse_args()
    with sync_playwright() as pw:
        run(pw, args.dist.resolve(), args.legacy and args.legacy.resolve())
