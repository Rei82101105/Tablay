"""Check every release archive, its permissions, and its browser-only contents."""
from pathlib import Path
import hashlib
import json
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
        for item in z.namelist():
            assert not item.lower().endswith(('.exe','.bat','.dll','tablay-wallpaper.cmd')), (name,item)
            assert 'tools/wallpaper-engine/' not in item and not item.endswith(('wallengine/channel.html','wallengine/engine.js')), (name,item)
            if item.endswith(('.js','.cjs','.css','.html','.json','.md','.txt','.py','.cmd')):
                data=z.read(item)
                for text in ('nativeMessaging','connectNative','sendNativeMessage','io.tablay.wallpaper',
                             'weConnect','weInstructions','weGuide','壁纸助手','重试连接','一键安装.exe','目录与连接'):
                    assert text.encode() not in data, (name,item,text)
        if name.startswith(('Tablay-Full-', 'Tablay-Lite-')):
            assert 'manifest.json' in z.namelist() and 'index.html' in z.namelist(), name
            assert not any(n.startswith('Tablay/') for n in z.namelist())
            manifest=json.loads(z.read('manifest.json'))
            assert manifest['version']==version
            assert 'nativeMessaging' not in manifest.get('permissions',[])+manifest.get('optional_permissions',[])
            assert 'file:///*' not in manifest.get('host_permissions',[])
            auto=name.startswith('Tablay-Full-') and not name.endswith('-firefox.zip')
            assert ('file:///*' in manifest.get('optional_host_permissions',[]))==auto
        if name.startswith('Tablay-Full-'):
            assert not any(n.lower().endswith(('.cmd','.ps1')) for n in z.namelist())
            guide=z.read('使用说明.txt').decode('utf-8-sig')
            assert '一键安装' not in guide and '壁纸助手' not in guide and '管理目录' in guide
            assert ('自动查找壁纸' in guide)==auto
print('Nine release archives, checksums and browser-only payloads OK')
