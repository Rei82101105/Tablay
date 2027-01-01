"""Read-only inventory of npm run build, build:via and build:via-core outputs."""
import argparse
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'dist'
VERSION = json.loads((ROOT / 'package.json').read_bytes())['version']
PLUGINS = json.loads((ROOT / 'plugins/builtins.json').read_bytes()) + ['tiles']
BUNDLE = 'const TablayBundle='
SUGGEST = ['https://suggestqueries.google.com/*', 'https://suggestion.baidu.com/*']
SITES = ['http://*/*', 'https://*/*']
SCENE = 'plugins/wallengine/scene.html'
WORKER = 'wallpaper-worker.js'


def version(actual, source):
    if actual != VERSION:
        raise ValueError(f'{source} version mismatch: expected {VERSION}, found {actual}')


def inventory(folder):
    files = {}
    for file in folder.rglob('*'):
        if file.is_symlink():
            raise ValueError(f'Unexpected link: {file}')
        if file.is_file():
            files[file.relative_to(folder).as_posix()] = file.read_bytes()
    if not files:
        raise ValueError(f'Missing or empty build: {folder}')
    return files


def check_files(files, expected, label):
    for name in files:
        parts = name.lower().split('/')
        if (any(not part or part.startswith('.') or part in {'tests', 'tools', 'skills', 'node_modules',
                                                            'plans', 'fixtures', 'debug'} for part in parts)
                or re.search(r'(^|[._-])(debug|test|tests|fixture|fixtures)([._-]|$)', parts[-1])
                or '\\' in name or ':' in name or parts[-1] in {'agents.md', 'skill.md'}
                or Path(name).suffix.lower() in {'.exe', '.pem', '.bat', '.ps1', '.cmd', '.crx', '.key',
                                                 '.dll', '.pfx', '.zip', '.py', '.cjs', '.map'}):
            raise ValueError(f'{label} unexpected development file or path: {name}')
    missing = sorted(expected - files.keys())
    extra = sorted(files.keys() - expected)
    empty = [name for name, content in files.items() if not content]
    if missing or extra or empty:
        raise ValueError(f'{label} missing={missing[:8]} unexpected={extra[:8]} empty={empty[:8]}')


def page_assets(files, page):
    refs = re.findall(r'\b(?:src|href)="([^"]+)"', files[page].decode())
    return {(Path(page).parent / ref).as_posix() for ref in refs}


def full_assets(files, store):
    catalog = json.loads(files['plugin-catalog.json'])
    version(catalog['version'], 'plugin-catalog.json')
    assert catalog['apiVersion'] == 1 and [p['id'] for p in catalog['plugins']] == PLUGINS
    first = files['plugins.js'].partition(b'\n')[0].decode()
    assert first.startswith(BUNDLE)
    bundle = json.loads(first[len(BUNDLE):])
    assert bundle['plugins'] == catalog['plugins'] and bundle['fullEdition'] is True
    assert bundle.get('storeEdition', False) is store

    # The lazy entry points are not all referenced by index.html or the launch bundle.
    assets = {'plugin-catalog.json', 'plugins.js', 'catalog.js', 'webdav.js', 'webdav.css',
              'omni/manager.js', SCENE, 'plugins/wallengine/vendor/webwallgl-license.txt',
              'plugins/tiles/descriptions.js', 'plugins/tiles/editors.js',
              'plugins/tiles/workshop.js', 'plugins/tiles/tile-licenses.txt'}
    assets.update(page_assets(files, SCENE))
    for kind in ('scripts', 'styles'):
        launch = bundle['launch'][kind]
        sources = [name for entry in launch for name in entry.get('sources', [entry['file']])]
        assert sources == [item['file'] for item in bundle[kind]], kind
        assets.update(sources)
        assets.update(item['file'] for item in launch)
    sites = json.loads((ROOT / 'plugins/omni/metadata.json').read_bytes())
    assets.update('omni/sites/' + item['logoFile'] for item in sites.values() if item.get('logoFile'))
    return assets


def check_extension(files, browser, edition):
    label = f'{browser} {edition}'
    manifest = json.loads(files['manifest.json'])
    version(manifest.get('version'), label + '/manifest.json')
    lite = edition == 'Lite'
    firefox = browser == 'firefox'
    sidebar = not lite and not firefox
    assert manifest['manifest_version'] == 3 and manifest['name'] == ('Tablay Lite' if lite else 'Tablay')
    assert manifest['chrome_url_overrides'] == {'newtab': 'index.html'}
    assert 'content_scripts' not in manifest
    required = ['search'] if lite else (['search', 'storage'] if firefox else ['search', 'favicon', 'storage', 'scripting'])
    hosts = SITES + ['file:///*'] if sidebar else SUGGEST.copy()
    assert ('browser_specific_settings' in manifest) == firefox, label
    if firefox:
        if not lite:
            hosts += json.loads((ROOT / 'plugins/wallpaper/origins.json').read_bytes())
            hosts += ['https://*/*', 'http://localhost/*', 'http://127.0.0.1/*', 'http://[::1]/*']
        gecko = manifest['browser_specific_settings']['gecko']
        assert gecko['strict_min_version'] == '140.0'
        assert gecko['id'] == ('tablay-lite' if lite else 'tablay') + '@rei82101105.github.io'
        assert gecko['data_collection_permissions'] == {
            'required': ['searchTerms'],
            'optional': [] if lite else ['bookmarksInfo', 'authenticationInfo', 'websiteContent']}
    for key, expected in {
        'permissions': required, 'optional_permissions': [] if lite else ['bookmarks'],
        'host_permissions': ['https://api.bing.com/*'], 'optional_host_permissions': hosts,
    }.items():
        actual = manifest.get(key, [])
        assert sorted(actual) == sorted(expected), (label, key, actual, expected)

    icons = {str(size): f'{size}.png' for size in (16, 32, 48, 128)}
    assert manifest['icons'] == icons
    assets = {'manifest.json', 'index.html', 'icon-license.txt', *icons.values()}
    assets.update('wordmark-' + p.name for p in (ROOT / 'assets/wordmarks').iterdir()
                  if re.fullmatch(r'[a-z0-9]+\.(svg|png|txt)', p.name))
    assert f'<span>{VERSION}</span>'.encode() in files['index.html'], label
    assets.update(page_assets(files, 'index.html'))
    if not lite:
        assets.update(full_assets(files, edition == 'Store'))
    if sidebar:
        assert manifest['background'] == {'service_worker': WORKER}
        assert manifest['sandbox'] == {'pages': [SCENE]}
        assert files[WORKER].splitlines()[0] == b'importScripts("omni/worker.js")'
        assert manifest['web_accessible_resources'] == [{
            'resources': ['omni/sites/*.png', 'omni/sites/*.jpg', 'omni/sites/*.ico'],
            'matches': SITES, 'use_dynamic_url': True}]
        assets.update({WORKER, 'omni/worker.js', 'omni/gate.js', 'omni/content.js', 'omni/options.js'})
    else:
        assert not {'sandbox', 'web_accessible_resources'} & manifest.keys()
        assert manifest['background'] == ({'scripts': ['return-tab.js']} if firefox else {'service_worker': 'return-tab.js'})
        assets.add('return-tab.js')
    assert list(manifest['commands']) == ['return-to-tablay']
    assert manifest['commands']['return-to-tablay']['suggested_key'] == {'default': 'Alt+S'}
    assert files[WORKER if sidebar else 'return-tab.js'].endswith((ROOT / 'kernel/return-tab.js').read_bytes())
    check_files(files, assets, label)
    print('static', label, VERSION, len(files), 'files,', 0 if lite else len(PLUGINS), 'plugins,',
          WORKER if sidebar else 'return-tab.js')


def check_via(dist, core):
    folder = dist / ('via-core' if core else 'via')
    files = inventory(folder)
    expected = {'Tablay.html', 'Tablay.user.js', 'README.md', 'icon-license.txt', 'wordmark-sources.txt'}
    if not core:
        expected.add('tile-licenses.txt')
    check_files(files, expected, folder.name)
    script = files['Tablay.user.js'].decode()
    version(re.search(r'^// @version\s+(\S+)', script, re.M)[1], folder)
    assert re.findall(r'^// @grant\s+(\S+)', script, re.M) == ['GM_getValue', 'GM_setValue', 'GM_deleteValue']
    ids = [] if core else [key for key in PLUGINS if key != 'omni']
    for source in (files['Tablay.html'].decode(), script):
        assert f'<span>{VERSION}</span>' in source
        assert not re.search(r'<script[^>]+src=|<link rel="stylesheet"', source)
        if core:
            assert BUNDLE not in source
        else:
            bundle, _ = json.JSONDecoder().raw_decode(source.split(BUNDLE, 1)[1])
            assert [p['id'] for p in bundle['plugins']] == ids
    print('static', folder.name, VERSION, len(files), 'files,', len(ids), 'plugins, standalone HTML + user script')


def check_outputs(dist):
    single = dist / 'manifest.json'
    if single.is_file():
        version(json.loads(single.read_bytes()).get('version'), single)
        raise ValueError(f'{dist}: expected the distribution root with Full, Lite and Via builds')
    for target in ('edge', 'chrome', 'firefox'):
        check_extension(inventory(dist / target), target, 'Full')
        check_extension(inventory(dist / 'lite' / target), target, 'Lite')
    for minimal in (False, True):
        check_via(dist, minimal)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('dist', type=Path, nargs='?', default=DIST, help='distribution root (default: dist)')
    args = parser.parse_args()
    if not __debug__:
        parser.error('Run without -O so assertions are enabled')
    try:
        check_outputs(args.dist)
    except (ValueError, OSError, KeyError) as error:
        parser.error(str(error))
