"""Check the complete store ZIPs, and CRX3 proofs if optional developer copies exist."""
from pathlib import Path
import hashlib
import json
import sys
import zipfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'tools'))
from store import verify_crx

version = json.loads((ROOT/'package.json').read_bytes())['version']
folder = Path(sys.argv[1]) if len(sys.argv)>1 else ROOT/'dist'/('store-v'+version)
plugins = set(json.loads((ROOT/'plugins/builtins.json').read_bytes())) | {'tiles'}
sums = dict(line.split('  ')[::-1] for line in (folder/'SHA256SUMS.txt').read_text().splitlines())
signed = []
for browser in ('edge','chrome'):
    source=folder/f'Tablay-Store-Full-{version}-{browser}.zip'
    assert sums.pop(source.name)==hashlib.sha256(source.read_bytes()).hexdigest()
    with zipfile.ZipFile(source) as z:
        assert not z.testzip()
        manifest=json.loads(z.read('manifest.json'))
        assert manifest['version']==version and manifest['manifest_version']==3
        assert 'nativeMessaging' in manifest['optional_permissions'] and 'nativeMessaging' not in manifest['permissions']
        assert 'file:///*' in manifest['optional_host_permissions'] and 'file:///*' not in manifest.get('host_permissions', [])
        assert manifest['sandbox']['pages']==['plugins/wallengine/scene.html']
        csp=manifest['content_security_policy']['sandbox']
        assert 'allow-same-origin' not in csp and "'unsafe-eval'" not in csp and "default-src 'none'" in csp
        assert 'key' not in manifest and 'update_url' not in manifest
        assert not any(Path(name).suffix.lower() in ('.exe','.pem','.bat','.ps1','.cmd','.crx','.key','.dll') for name in z.namelist())
        assert {p['id'] for p in json.loads(z.read('plugin-catalog.json'))['plugins']}==plugins
        assert b'"fullEdition":true' in z.read('plugins.js') and b'"storeEdition":true' in z.read('plugins.js')
        assert 'wallpaper-worker.js' in z.namelist()
        assert 'index.html' in z.namelist()
        js=z.read('plugins/wallengine/vendor/webwallgl.global.min.js')
        assert hashlib.sha256(js).hexdigest()=='9b963ef6d0bc8e53d6335c9f651cd4194d415bc50ddc64a22b62b320851284bf'
        assert b'MIT License' in z.read('plugins/wallengine/vendor/webwallgl-license.txt')
    crx=source.with_suffix('.crx')
    if crx.name in sums:
        assert sums.pop(crx.name)==hashlib.sha256(crx.read_bytes()).hexdigest()
        signed.append(verify_crx(crx,source))
    print(browser,version,len(plugins),'plugins, isolated local renderer and permissions OK')
assert not sums
assert not signed or (len(signed)==2 and signed[0]==signed[1])
if signed:
    print('CRX3 signatures, identities and all ZIP payloads OK',signed[0])
