"""Inspect all published payloads. Never touches the current user's native host or Steam."""
from pathlib import Path
from tempfile import TemporaryDirectory
import hashlib
import json
import subprocess
import sys
import zipfile

root = Path(__file__).resolve().parents[1]
version = json.loads((root / 'package.json').read_text(encoding='utf8'))['version']
folder = Path(sys.argv[1]) if len(sys.argv) > 1 else root / 'dist' / ('release-v' + version)
sums = {name: value for value, name in [s.split('  ') for s in (folder/'SHA256SUMS.txt').read_text().splitlines()]}
assert len(sums)==9
for name, digest in sums.items():
    path=folder/name
    assert hashlib.sha256(path.read_bytes()).hexdigest()==digest
    with zipfile.ZipFile(path) as z:
        assert not z.testzip()
        if name.startswith(('Tablay-Full-', 'Tablay-Lite-')):
            assert 'manifest.json' in z.namelist() and 'index.html' in z.namelist(), name
            assert not any(n.startswith('Tablay/') for n in z.namelist())
            manifest=json.loads(z.read('manifest.json'))
            assert manifest['version']==version
            assert 'file:///*' not in manifest.get('host_permissions',[])
            auto=name.startswith('Tablay-Full-') and not name.endswith('-firefox.zip')
            assert ('file:///*' in manifest.get('optional_host_permissions',[]))==auto
        if not name.startswith('Tablay-Full-'):
            assert not any(item.endswith('.exe') for item in z.namelist())
            continue
        assert [n for n in z.namelist() if n.lower().endswith(('.cmd','.ps1','.bat','.exe'))]==['一键安装.exe']
        assert 'plugins/wallengine/channel.html' in z.namelist()
        assert z.read('一键安装.exe')[:2]==b'MZ'
        guide=z.read('使用说明.txt').decode('utf-8-sig')
        assert '一键安装.exe' in guide and '目录与连接' in guide
        assert ('自动查找壁纸' in guide)==auto
        browser=path.stem.split('-')[-1]
        with TemporaryDirectory(prefix='Tablay 测试 ') as scratch:
            z.extractall(scratch)
            subprocess.run(['powershell.exe','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass',
                            '-File',str(root/'tests/full_installer.ps1'),'-Folder',scratch,'-Browser',browser],check=True)
print('Nine release archives, all checksums and isolated installers OK')
