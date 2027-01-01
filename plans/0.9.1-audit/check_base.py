"""Verify an unedited Tablay handoff, without relying on a particular Git commit."""
import hashlib
import json
from pathlib import Path
import sys


def main():
    manifest = Path(__file__).with_name('base.json')
    expected = json.loads(manifest.read_text(encoding='utf-8'))
    root = Path(sys.argv[1] if len(sys.argv) > 1 else '.').resolve()
    if not (root / 'tools/kit-inputs.txt').is_file():
        sys.exit('请在 Tablay 项目根目录运行，或传入该目录的路径。')
    problems = []
    for name, digest in expected['files'].items():
        target = root / name
        if not target.is_file():
            problems.append('缺失  ' + name)
        else:
            raw = target.read_bytes()
            if name in expected['lf']:
                raw = raw.replace(b'\r\n', b'\n')
            if hashlib.sha256(raw).hexdigest() != digest:
                problems.append('差异  ' + name)
    print('Tablay', expected['version'], '核对', len(expected['files']), '项，差异', len(problems))
    if problems:
        print('\n'.join(problems[:15]))
        if len(problems) > 15:
            print('另有', len(problems) - 15, '项')
        sys.exit(1)


if __name__ == '__main__':
    main()
