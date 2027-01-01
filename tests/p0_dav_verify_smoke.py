"""Loopback-only exercise of the built backup check with a fresh Edge profile."""
from contextlib import ExitStack
from tempfile import TemporaryDirectory
from pathlib import Path
import argparse

from playwright.sync_api import expect, sync_playwright
from dav_browser import account, device, done, event, seed, server, ROOT
from audit04_attachments import extend


def run(build, target, history):
    with TemporaryDirectory() as tmp, server() as db, sync_playwright() as pw, ExitStack() as stack:
        p, errors = device(stack, pw, target, build, tmp, db)
        seed(p)
        extend(p, 'fixture', ['#123456'])
        p.evaluate("settings('home')")
        p.set_input_files('#wallFile', ROOT / 'assets' / '48.png')
        expect(p.locator('#photo')).to_be_visible()
        p.evaluate('closeStudio()')
        account(p, db, None, history=history, remember=False)
        event(p, 'local')
        original = done(p)
        assert original['base'] and not original['paused']
        p.evaluate('window.beforeDavDesktop = readDesktop()')
        parts = [path for path in db.files if path.endswith('.bin')]
        assert parts
        p.evaluate("""()=>{
          const send=window.fetch
          window.reads=[]
          window.fetch=(url,init)=>{if(url.includes('/Tablay/'))reads.push([init.method,url.endsWith('.bin')]);return send(url,init)}
        }""")
        for state in ('cancel', 'good', 'corrupt'):
            if state == 'corrupt':
                name = parts[0]
                db.files[name] = bytes([db.files[name][0] ^ 1]) + db.files[name][1:]
            db.calls.clear()
            p.evaluate('reads.length=0')
            p.locator('#davPrefs').click()
            event(p, 'verify')
            expect(p.locator('[data-dav=verify]')).to_have_text('开始检查')
            event(p, 'cancel' if state == 'cancel' else 'verify')
            assert done(p) == original
            assert p.evaluate('readDesktop() === window.beforeDavDesktop')
            label = p.locator('#savedLabel').inner_text()
            print(state, label, [(m,n[:23]) for m,n,*_ in db.calls], 'part count',len(parts),p.evaluate('reads'),flush=True)
            assert all(row[0] in ('GET', 'PROPFIND') for row in db.calls)
            if state == 'cancel':
                assert not db.calls
            elif state == 'good':
                assert '全部通过校验' in label
                assert {row[1] for row in db.calls if row[1].endswith('.bin')} == set(parts)
            else:
                assert '校验失败' in label
            assert not errors, errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--dist', type=Path, required=True)
    parser.add_argument('--target', default='edge', choices=['chrome', 'edge'])
    parser.add_argument('--standard', action='store_true')
    args = parser.parse_args()
    run(args.dist.resolve(), args.target, not args.standard)
