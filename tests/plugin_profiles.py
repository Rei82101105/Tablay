"""Offline Edge smoke tests for real, independently built desktop packages.

python -B -X utf8 tests/plugin_profiles.py              # core, singles, common sets
python -B -X utf8 tests/plugin_profiles.py --all        # all subsets of the current catalog
python -B -X utf8 tests/plugin_profiles.py full+clock   # reproduce one selection
"""
import argparse
import itertools
import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import unquote, urlsplit

from integration import ROOT, VIEW, desktop_menu, expect, isolated, leave_studio, studio, sync_playwright

# These checks describe user-visible features independently of the builder's
# script/style lists. Checking the lists alone cannot catch an omitted asset.
PAGES = {
    'full': 'select[name=snapGrid]',
    'directory': '#navWidth',
    'tiles': 'select[aria-label=磁贴大小]',
    'clock': '#timeFont',
    'bookmarks': '[data-toggle=enhanceIcons]',
    'omni': '#tablay-omnisearch #workspace[open]',
    'wallpaper': '#wallLib',
    'wallengine': '#wallProject',
}
DESKTOPS = {'tablet': '#pages .launch', 'directory': '#directory .siteLink',
            'tiles': '.communityDesktop button'}
ELEMENTS = {
    'full': ['pages', 'pager', 'tidyDesktop', 'gridMode'],
    'directory': ['directory'], 'folders': ['folderLayer'],
    'bookmarks': ['bookmarks', 'importToolbar'], 'bar': ['connectToolbar'],
    'clock': ['clock', 'date'], 'omni': ['multi', 'review'],
}
SHARED_SCRIPTS = {
    'workspace': ['desktop.js', 'desktop-actions.js', 'desk-context.js', 'site-icons.js'],
    'desktops': ['desktop-shortcut.js'], 'bar': ['live-bar.js'],
    'community': ['desktop-host.js'], 'full': ['batch.js'], 'omni': ['omni/bridge.js'],
}
COMMON = [
    ('full', 'clock'), ('full', 'directory'), ('directory', 'bookmarks'),
    ('full', 'bookmarks'), ('full', 'omni'), ('directory', 'omni'), ('tiles', 'clock'),
    ('tiles', 'directory', 'full'), ('omni', 'bookmarks', 'directory'), ('clock', 'wallpaper'),
    ('wallpaper', 'wallengine'), ('full', 'wallengine'),
]
BUILD = """
const {buildProfile}=require('./build.cjs')
buildProfile({browser:'edge',dir:process.argv[1],plugins:JSON.parse(process.argv[2])})
"""


def catalog():
    js = "console.log(JSON.stringify(require('./build.cjs').listPlugins()))"
    return {m['id']: m for m in json.loads(subprocess.check_output(['node', '-e', js], cwd=ROOT))}


def selections(specs, args):
    ids = tuple(specs)
    if args.profiles:
        sets = [() if s == 'core' else tuple(s.split('+')) for s in args.profiles]
    else:
        sets = [(), *((k,) for k in ids), *COMMON, ids]
        if args.all:
            for n in range(2, len(ids)):
                sets.extend(itertools.combinations(ids, n))
    unique = {}
    for selected in sets:
        if len(set(selected)) != len(selected) or set(selected) - specs.keys():
            raise ValueError('Unknown or repeated plugin in ' + '+'.join(selected))
        unique[tuple(k for k in ids if k in selected)] = None
    if args.all:
        assert len(unique) == 2 ** len(ids)
    return list(unique)


def features(specs, selected):
    active = set(selected)
    pending = list(active)
    while pending:
        for dependency in specs[pending.pop()]['requires']:
            if dependency not in active:
                active.add(dependency)
                pending.append(dependency)
    layouts = {specs[k]['layout'] for k in active if specs[k].get('layout')}
    flags = set(active)
    if layouts:
        flags.add('desktops')
    if layouts or 'bookmarks' in active:
        flags.add('workspace')
    if {'directory', 'full'} & active:
        flags.add('folders')
    if {'bookmarks', 'directory'} <= active:
        flags.add('bar')
    if any(specs[k].get('community') for k in active):
        flags.add('community')
    return active, flags, layouts


def check_disk(folder, active, flags):
    """Missing modules must be absent even if an asset is normally lazy-loaded."""
    def check(name, present):
        assert (folder / name).exists() == bool(present), ('packaged file', name, present)

    check('plugin-catalog.json', active)
    check('catalog.js', 'workspace' in flags or 'omni' in active)
    check('omni', 'omni' in active)
    check('plugins', active)
    if active:
        metadata = json.loads((folder / 'plugin-catalog.json').read_bytes())
        assert {p['id'] for p in metadata['plugins']} == active, 'plugin catalog on disk'
        assert {d.name for d in (folder / 'plugins').iterdir()} == active, 'plugin folders on disk'
    for condition, files in SHARED_SCRIPTS.items():
        for name in files:
            check(name, condition in flags)
    for asset in (folder / 'styles').glob('*.css'):
        assert any(asset.name.startswith(f + '-') for f in flags), ('foreign style on disk', asset.name)
    manifest = json.loads((folder / 'manifest.json').read_bytes())
    expected = {'search'}
    if 'omni' in active:
        expected.update(['storage', 'scripting'])
    if 'bookmarks' in active:
        expected.add('favicon')
    assert set(manifest['permissions']) == expected, ('permissions', manifest['permissions'])
    assert manifest.get('optional_permissions', []) == (['bookmarks'] if 'bookmarks' in active else [])
    assert manifest.get('background') == {'service_worker': 'wallpaper-worker.js' if 'wallengine' in active else 'omni/worker.js' if 'omni' in active else 'return-tab.js'}
    check('wallpaper-worker.js', 'wallengine' in active)
    assert ('https://*/*' in manifest['optional_host_permissions']) == ('omni' in active)
    assert ('file:///*' in manifest['optional_host_permissions']) == ('wallengine' in active and 'browser_specific_settings' not in manifest)
    assert not manifest.get('content_scripts'), 'unexpected static scripts'


def check_assets(p, requested, active, flags):
    loaded = p.evaluate("""() => {
        const local=url=>decodeURIComponent(new URL(url,document.baseURI).pathname
            .slice(new URL('.',document.baseURI).pathname.length))
        const bundle=typeof TablayBundle==='undefined'?null:TablayBundle
        return {
            scripts:[...document.scripts].filter(e=>e.src).map(e=>local(e.src)),
            styles:[...document.styleSheets].filter(s=>s.href).map(s=>local(s.href)),
            compiled:bundle?.plugins.map(m=>m.id)||[],
            modules:typeof moduleHandlers==='undefined'?[]:Object.keys(moduleHandlers),
            manifest:bundle?[...bundle.scripts,...bundle.styles]:[],
            launch:bundle?.launch,
            core:!('plugins' in Core)&&!('installed' in Core)&&typeof RuntimeProfile==='undefined',
            globals:{full:typeof PrivacySpace!=='undefined'&&typeof DesktopWidgets!=='undefined',
                directory:typeof Directory!=='undefined',omni:typeof TablayOmni!=='undefined',
                bar:typeof LiveBar!=='undefined',wallpaper:typeof Wallpaper!=='undefined',
                wallengine:typeof ProjectPlayer!=='undefined'&&typeof ProjectLibrary!=='undefined'&&typeof SteamWallpapers!=='undefined'},
            ids:[...document.querySelectorAll('[id]')].map(el=>el.id)
        }
    }""")
    assert set(loaded['compiled']) == active, loaded['compiled']
    assert set(loaded['modules']) == active, loaded['modules']
    assert loaded['core'] == (not active), 'standalone runtime'
    scripts, styles = set(loaded['scripts']), set(loaded['styles'])
    assert len(scripts) == len(loaded['scripts']), 'duplicate script'
    assert len(styles) == len(loaded['styles']), 'duplicate stylesheet'
    # Verify the physical requests before expanding them to check logical
    # coverage. The launch files must replace rather than duplicate the inputs.
    requested = set(requested)
    if loaded.get('launch'):
        for kind, actual in [('scripts', scripts), ('styles', styles)]:
            for entry in loaded['launch'][kind]:
                file = entry['file']
                assert file in actual and file in requested, ('missing launch file', file)
                parts = entry.get('sources', [])
                assert not set(parts) & (requested | actual), ('duplicate launch inputs', file)
                actual.update(parts)
                requested.update(parts)
    for key, ids in ELEMENTS.items():
        for element in ids:
            assert (element in loaded['ids']) == (key in flags), ('DOM', element)
    for key, present in loaded['globals'].items():
        assert present == (key in flags), ('global', key, present)
    for key, names in SHARED_SCRIPTS.items():
        for name in names:
            assert (name in scripts) == (key in flags), ('script', name)
    expected = {'app.js', 'core.js', 'land.js', 'basic.js', 'engines.js', 'completion.js',
                'suggestions.js', 'style.css', 'studio.css', 'minimal.css', 'paper-media.css',
                'paper-media.js', 'suggestions.css'}
    if active:
        expected.update({'plugins.js', 'boot.js', 'startup.js'})
    for entry in loaded['manifest']:
        assert not entry.get('when') or entry['when'] in flags, ('condition', entry)
        expected.add(entry['file'])
    actual = scripts | styles
    assert expected <= actual, ('not executed/applied', sorted(expected - actual))
    assert expected <= requested, ('not requested', sorted(expected - requested))
    for file in actual | requested:
        if file.startswith('plugins/'):
            assert file.split('/')[1] in active, ('foreign asset', file)
        if file.startswith('omni/'):
            assert 'omni' in active, ('foreign asset', file)
        if file.startswith('styles/'):
            assert any(file.startswith('styles/' + key + '-') for key in flags), ('foreign style', file)
    if not active:
        assert not actual & {'plugins.js', 'boot.js', 'startup.js', 'catalog.js', 'widgets.js'}
        assert 'studioPower' not in loaded['ids'] and 'extras' not in loaded['ids']


def search(p, word):
    p.fill('#q', word)
    expect(p.locator('#suggest .wordLine .result').first).to_be_visible()
    p.press('#q', 'Enter')
    assert p.evaluate('window.sent.at(-1)') == word, 'basic search failed'
    p.fill('#q', '')


def settings_pages(p, active, layouts):
    studio(p)
    nav = p.locator('#studioNav')
    for page, control in [('search', '#engineSettings'), ('menu', '[data-menu=editMode]'),
                          ('data', '#export')]:
        nav.locator(f'[data-section={page}]').click()
        expect(p.locator(control)).to_be_visible()
    plugins = nav.locator('[data-section=plugins]')
    if not active:
        expect(plugins).to_have_count(0)
    else:
        plugins.click()
        cards = p.locator('.pluginGrid [data-module]')
        assert set(cards.evaluate_all('nodes=>nodes.map(el=>el.dataset.module)')) == active
        for key in sorted(active):
            power = cards.locator(f'[data-toggle={key}]')
            if not power.is_checked():
                power.check()
        assert p.evaluate('Core.plugins.every(m=>Core.active(state,m.id))'), 'activation failed'
        for key in sorted(active):
            nav.locator(f'#pluginNav [data-section={key}]').click()
            expect(p.locator('#studioPower input')).to_be_checked()
            expect(p.locator('#moduleBody ' + PAGES[key]).first).to_be_visible()
            if key == 'full':
                mode = p.locator('#moduleBody select[name=snapGrid]')
                expect(mode.locator('option:checked')).to_have_text('Windows 桌面')
                expect(p.locator('#gridControls')).to_have_count(0)
                mode.select_option(label='手机桌面')
                expect(p.locator('#gridControls summary')).to_be_visible()
                mode.select_option(label='Windows 桌面')
                expect(p.locator('#gridControls')).to_have_count(0)
            if key == 'omni':
                expect(p.locator('#suggestTabs > div')).to_have_count(3)
    nav.locator('[data-section=home]').click()
    modes = p.locator('#layoutStyles [data-style]')
    if 'tiles' in layouts:
        # Full starts with an on-demand Start menu. Pin it before exercising
        # it as a persistent desktop alongside the other installed layouts.
        expect(p.locator('#layoutStyles [data-style=tiles]')).to_have_attribute('aria-pressed','false')
        assert p.evaluate('tileMenuOnly()')
        nav.locator('#pluginNav [data-section=tiles]').click()
        menu = p.locator('#moduleBody input[aria-label="仅作为开始菜单"]')
        expect(menu).to_be_checked()
        menu.uncheck()
        nav.locator('[data-section=home]').click()
    choices = set(modes.evaluate_all('buttons=>buttons.map(el=>el.dataset.style)'))
    assert choices == (layouts | {'minimal'} if layouts else set()), ('layouts', choices)
    if layouts:
        offered = p.locator('#desktopShortcut option').evaluate_all('nodes=>nodes.map(el=>el.value)')
        targets = choices | ({'_previous'} if 'tiles' in layouts else set())
        assert set(offered) == targets, ('shortcuts', offered, targets)
        assert offered.count('_previous') == int('tiles' in layouts)
        assert p.locator('#clearShortcut').is_disabled() == ('tiles' not in layouts)
        for layout in [*sorted(layouts), 'minimal']:
            mode = p.locator(f'#layoutStyles [data-style={layout}]')
            mode.click()
            expect(mode).to_have_attribute('aria-pressed', 'true')
            assert p.evaluate('currentStyleId()') == layout
            expect(p.locator(DESKTOPS.get(layout, '#q')).first).to_be_visible()
    leave_studio(p)
    desktop_menu(p)
    p.click('#editMode')
    expect(p.locator('form .sizeEdge.e').first).to_be_visible()
    p.click('#doneEditing')


def exercise(p, folder, specs, selected):
    active, flags, layouts = features(specs, selected)
    check_disk(folder, active, flags)
    errors, requests = [], set()
    prefix = folder.as_uri() + '/'

    def request(r):
        if r.url.startswith(prefix) and r.resource_type in ('script', 'stylesheet'):
            requests.add(unquote(urlsplit(r.url[len(prefix):]).path))
        elif r.url.startswith(('https://', 'http://')):
            errors.append('external request ' + r.url[:120])

    def page_error(error):
        stack = (error.stack or str(error)).replace(prefix, '')
        errors.append(' '.join(stack.splitlines()[:3]))

    p.on('request', request)
    p.on('pageerror', page_error)
    p.on('requestfailed', lambda r: errors.append('failed to load ' + r.url.replace(prefix, '')[:120]))
    p.on('console', lambda m: errors.append(m.text[:220]) if m.type == 'error' else None)
    p.set_default_timeout(4000)
    step = 'startup'
    try:
        p.goto((folder / 'index.html').as_uri())
        expect(p.locator('body.painted')).to_have_count(1)
        assert p.evaluate('ready && !state.full'), 'not ready or did not start in minimal mode'
        check_assets(p, requests, active, flags)
        step = 'basic search'
        p.evaluate('() => {window.sent=[];Platform.search=async text=>sent.push(text)}')
        search(p, 'ff')
        step = 'settings and desktops'
        settings_pages(p, active, layouts)
        step = 'search with enabled plugins'
        search(p, '中文检索')
        check_assets(p, requests, active, flags)
        step = 'reload'
        requests.clear()
        p.reload()
        expect(p.locator('body.painted')).to_have_count(1)
        assert p.evaluate('ready && !state.full'), 'failed to restore saved preferences'
        if active:
            assert p.evaluate('Core.plugins.every(m=>Core.active(state,m.id))'), 'activation not saved'
        check_assets(p, requests, active, flags)
    except Exception as error:
        errors.append(' '.join(str(error).replace(prefix, '').split())[:400] or type(error).__name__)
    if errors:
        raise AssertionError(step + ' | ' + ' | '.join(dict.fromkeys(errors))[:1000])


def worker(specs, work, slot):
    failures = []
    # One Edge process per worker. Each package gets a new storage context.
    # Only one build per worker is ever on disk.
    with TemporaryDirectory(prefix='tablay-edge-') as temp, sync_playwright() as pw:
        with isolated(pw, 'edge', Path(temp)) as (source, _):
            for index, selected in enumerate(work, 1):
                label = '+'.join(selected) or 'core'
                try:
                    with TemporaryDirectory(dir=temp) as build:
                        folder = Path(build).resolve()
                        subprocess.run(['node', '-e', BUILD, str(folder), json.dumps(selected)],
                                       cwd=ROOT, check=True, timeout=60)
                        with source.browser.new_context(offline=True, viewport=VIEW,
                                                        reduced_motion='reduce') as ctx:
                            exercise(ctx.new_page(), folder, specs, selected)
                except Exception as error:
                    print('FAIL', label, str(error), flush=True)
                    failures.append(label)
                if index % 8 == 0 or index == len(work):
                    print(f'Edge {slot}: {index}/{len(work)} checked, {len(failures)} failed', flush=True)
    return failures


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--all', action='store_true', help='test the entire power set')
    parser.add_argument('--jobs', default=1, type=int, choices=range(1, 5),
                        help='number of concurrent offline Edge processes')
    parser.add_argument('profiles', nargs='*', help='core, a plugin ID, or IDs joined with +')
    args = parser.parse_args()
    if args.all and args.profiles:
        parser.error('pick --all or explicit profiles')
    specs = catalog()
    profiles = selections(specs, args)
    count = min(args.jobs, len(profiles))
    print('Edge offline desktop packages:', len(profiles), flush=True)
    with ThreadPoolExecutor(max_workers=count) as pool:
        jobs = [pool.submit(worker, specs, profiles[n::count], n + 1) for n in range(count)]
        failures = [label for job in jobs for label in job.result()]
    if failures:
        print('Reproduce:', 'python -B -X utf8 tests/plugin_profiles.py', *failures)
        return 1
    print('PASS', len(profiles), 'Edge plugin profiles')
    return 0


if __name__ == '__main__':
    sys.exit(main())
