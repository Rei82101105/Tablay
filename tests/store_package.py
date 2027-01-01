"""Check the store ZIPs and optional CRX3 proofs. --compare-build also requires npm run build."""
import argparse
import hashlib
import json
from pathlib import Path
import sys
import zipfile

from audit12_outputs import DIST, ROOT, VERSION, check_extension, check_files, inventory, version

sys.path.insert(0, str(ROOT / 'tools'))
from store import verify_crx

BROWSERS = ('edge', 'chrome')


def preflight(folder):
    # Older dist/store directories contain unpacked builds but no checksums.
    for parent in (folder, *(folder / browser for browser in BROWSERS)):
        path = parent / 'manifest.json'
        if path.is_file():
            version(json.loads(path.read_bytes()).get('version'), path)
    for path in sorted(folder.glob('Tablay-Store-Full-*.zip')):
        with zipfile.ZipFile(path) as archive:
            version(json.loads(archive.read('manifest.json')).get('version'), path)
    sheet = folder / 'SHA256SUMS.txt'
    if not sheet.is_file():
        raise ValueError(f'{folder}: expected store ZIPs for {VERSION} and SHA256SUMS.txt')
    sums = {}
    for line in sheet.read_text(encoding='utf-8-sig').splitlines():
        digest, _, name = line.partition('  ')
        if not name or name in sums:
            raise ValueError(f'{sheet}: invalid or duplicate entry {name!r}')
        sums[name] = digest
    archives = {p.name for p in folder.iterdir() if p.suffix.lower() in ('.crx', '.zip')}
    expected = {f'Tablay-Store-Full-{VERSION}-{browser}.zip' for browser in BROWSERS}
    if not expected <= archives:
        raise ValueError(f'{folder}: missing expected store ZIPs {sorted(expected - archives)}')
    if archives != sums.keys():
        raise ValueError(f'{sheet}: unlisted or missing packages {sorted(archives ^ sums.keys())}')
    return sums


def check_renderer(files):
    renderer = 'plugins/wallengine/vendor/webwallgl.global.min.js'
    notice = 'plugins/wallengine/vendor/webwallgl-license.txt'
    assert hashlib.sha256((ROOT / renderer).read_bytes()).hexdigest() == '9b963ef6d0bc8e53d6335c9f651cd4194d415bc50ddc64a22b62b320851284bf'
    assert sorted(name for name in files if 'webwallgl' in name) == sorted([renderer, notice])
    assert hashlib.sha256(files[renderer]).hexdigest() == '1ee10d815c6047fe3dd6bddeaddac0f5561c9db0a9cbff90e6ebe834dadfb9ef'
    assert hashlib.sha256(files[notice]).hexdigest() == '69fe465d24f00f32757595b64d64292868daeee2768ceb7229ecf5aa0718a7a2'
    for module in ('clock', 'images', 'motion', 'signal'):
        assert files[f'plugins/wallengine/{module}.js']
    assert b'MIT License' in files[notice] and b'Mozilla Public License' in files[notice]


def compare_full(files, browser):
    full = inventory(DIST / browser)
    check_files(files, full.keys(), f'{browser} Store vs Full')
    # tools/compose.cjs adds just this flag to the first-line bundle descriptor.
    for name, data in files.items():
        if name == 'plugins.js':
            first, newline, body = data.partition(b'\n')
            data = first.replace(b',"storeEdition":true', b'', 1) + newline + body
        if data != full[name]:
            raise ValueError(f'{browser} Store differs from local Full: {name}')


def check_store(folder, compare=False):
    if not __debug__:
        sys.exit('Run without -O so assertions are enabled')
    sums = preflight(folder)
    signed = []
    packages = {}

    def checksum(path):
        if sums.pop(path.name, None) != hashlib.sha256(path.read_bytes()).hexdigest():
            raise ValueError(f'{path}: SHA256SUMS.txt mismatch')

    for browser in BROWSERS:
        source = folder / f'Tablay-Store-Full-{VERSION}-{browser}.zip'
        checksum(source)
        with zipfile.ZipFile(source) as z:
            if len(z.namelist()) != len(set(z.namelist())):
                raise ValueError(f'{source}: duplicate ZIP entries')
            # Reading every member verifies its CRC, without extracting the ZIP.
            files = {name: z.read(name) for name in z.namelist()}
        check_extension(files, browser, 'Store')
        manifest = json.loads(files['manifest.json'])
        assert 'key' not in manifest and 'update_url' not in manifest
        assert 'plugins/wallengine/channel.html' not in files and 'plugins/wallengine/engine.js' not in files
        csp = manifest['content_security_policy']['sandbox']
        assert 'allow-same-origin' not in csp and "'unsafe-eval'" not in csp and "default-src 'none'" in csp
        check_renderer(files)
        if compare:
            compare_full(files, browser)
        packages[browser] = files
        crx = source.with_suffix('.crx')
        if crx.name in sums:
            checksum(crx)
            signed.append(verify_crx(crx, source))
    assert not sums, sums.keys()
    assert not signed or (len(signed) == 2 and signed[0] == signed[1])
    if signed:
        print('CRX3 signatures, identities and all ZIP payloads OK', signed[0])
    return packages


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', nargs='?', type=Path, default=DIST / ('store-v' + VERSION))
    parser.add_argument('--compare-build', action='store_true', help='compare each ZIP to the fresh local Full build')
    args = parser.parse_args()
    try:
        check_store(args.folder, args.compare_build)
    except (ValueError, KeyError, OSError, zipfile.BadZipFile) as error:
        sys.exit(f'Store check failed: {error}')
    print('Store ZIPs, permissions and renderer OK' + (', local Full matched' if args.compare_build else ''))
