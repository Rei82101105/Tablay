"""Check WebDAV dialogs in an isolated extension, using only the loopback fixture."""
import argparse
import contextlib
from pathlib import Path
import tempfile

from dav_browser import ROOT, PROFILE, account, data, device, done, event, server, sync_playwright, expect


def in_view(button):
    expect(button).to_be_in_viewport(ratio=.99, timeout=1200)
    assert button.evaluate("""el=>{
        const r=el.getBoundingClientRect()
        return document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.closest('button')===el
    }""")


def connection(p, db):
    data(p)
    p.set_viewport_size(dict(width=960, height=540))
    p.click('#davRun')
    submit = p.locator('[data-dav=connect]')
    cancel = p.locator('[data-dav=cancel]')
    in_view(submit)
    in_view(cancel)
    summary = p.locator('.davMore summary')
    expect(p.locator('#davRemember')).not_to_be_checked()
    expect(p.locator('.davMore')).not_to_have_attribute('open', '')
    sheet = p.locator('.davSheet')
    initial = sheet.inner_text()
    assert all(s in initial for s in ('1 秒', '120', '追加历史', '网盘可读取', '浏览器原件'))
    for width, height in [(1440, 850), (1366, 768), (1280, 720), (1100, 640),
                          (960, 540), (390, 844), (320, 488), (640, 320), (320, 280)]:
        p.set_viewport_size(dict(width=width, height=height))
        for _ in range(2):
            in_view(submit)
            in_view(cancel)
            assert sheet.evaluate("el=>el.scrollWidth<=el.clientWidth+1")
            summary.click()
            if height >= 488 and p.locator('.davMore').evaluate('el=>el.open'):
                expect(p.locator('#davHistory')).to_be_in_viewport(ratio=.99, timeout=1200)
        summary.focus()
        p.keyboard.press('Enter')
        for selector in ('#davGap', '#davHistory', '[data-dav=cancel]', '[data-dav=connect]'):
            p.keyboard.press('Tab')
            item = p.locator(selector)
            expect(item).to_be_focused()
            expect(item).to_be_in_viewport(ratio=.99, timeout=1200)
        summary.click()
    p.set_viewport_size(dict(width=390, height=500))
    summary.click()
    assert p.locator('#davHistory').evaluate("""el=>{
        const context=document.createElement('canvas').getContext('2d')
        context.font=getComputedStyle(el).font
        return context.measureText(el.selectedOptions[0].label).width+36<=el.clientWidth
    }""")
    p.select_option('#davGap', '3')
    p.select_option('#davHistory', 'no')
    summary.click()
    assert '3 秒' in sheet.inner_text() and '校验版本' in sheet.inner_text()
    submit.click()
    expect(p.locator('#davError')).to_be_in_viewport(ratio=.99)
    expect(p.locator('#davURL')).to_be_focused()
    in_view(cancel)
    p.fill('#davPassword', 'not-sent')
    p.evaluate("window.oldField=document.querySelector('#davPassword')")
    cancel.click()
    expect(sheet).not_to_be_attached()
    assert p.evaluate("oldField.value") == ''
    assert not p.evaluate('key=>localStorage.getItem(key)', PROFILE)
    assert not db.calls


def direction(p, other, db):
    # No live account or external host. The in-memory fake starts empty.
    account(p, db, None, remember=False)
    first = p.locator('.davSheet')
    in_view(p.locator('[data-dav=local]'))
    assert not p.locator('[data-dav=remote]').count()
    assert all(s in first.inner_text() for s in ('独立书签库', '桌面副本', '磁贴素材', '本地壁纸', '浏览器原件'))
    event(p, 'local')
    profile = done(p)
    assert profile['interval'] == 1 and profile['history'] and not profile['auto']
    other.set_viewport_size(dict(width=320, height=320))
    account(other, db, None, remember=False)
    before = other.evaluate('readDesktop()')
    uploads = [item for item in db.calls if item[0] == 'PUT']
    for name in ('local', 'remote', 'cancel'):
        in_view(other.locator(f'[data-dav={name}]'))
    event(other, 'remote')
    in_view(other.locator('[data-dav=apply]'))
    in_view(other.locator('[data-dav=cancel]'))
    event(other, 'cancel')
    expect(other.locator('.davSheet')).not_to_be_attached()
    assert other.evaluate('readDesktop()') == before
    # A saved read-only connection can recover, but cannot upload or enable automatic sync.
    expect(other.locator('#davRun')).to_have_text('立即同步')
    other.evaluate("""key=>{
        const profile=JSON.parse(localStorage.getItem(key))
        localStorage.setItem(key, JSON.stringify({...profile,writable:false}))
    }""", PROFILE)
    other.click('#davRun')
    in_view(other.locator('[data-dav=remote]'))
    assert not other.locator('[data-dav=local]').count()
    readonly = other.locator('.davSheet').inner_text()
    assert '只读' in readonly and '开启自动同步' not in readonly, readonly
    event(other, 'cancel')
    assert [item for item in db.calls if item[0] == 'PUT'] == uploads


def dependencies(p, db):
    calls = len(db.calls)
    p.evaluate("settings('plugins')")
    p.click('[data-uninstall=bookmarks]')
    p.click('[data-confirm-remove=bookmarks]')
    expect(p.locator('[data-install=bookmarks]')).to_be_visible()
    data(p)
    expect(p.locator('#davInfo')).to_contain_text('书签管理')
    p.click('#davRun')
    restore = p.locator('[data-install=bookmarks]')
    expect(restore).to_be_focused()
    expect(restore).to_be_in_viewport(ratio=.98)
    assert len(db.calls) == calls and not p.locator('.davSheet').count()
    restore.click()
    expect(p.locator('[data-module=bookmarks] input')).to_be_attached()
    data(p)
    # A restored but disabled module is sufficient. No forced activation.
    assert p.evaluate("installed('bookmarks') && !enabled('bookmarks')")
    expect(p.locator('#davRun')).to_have_text('立即同步')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    parser.add_argument('--target', choices=['edge', 'chrome'], default='edge')
    args = parser.parse_args()
    with sync_playwright() as pw, tempfile.TemporaryDirectory() as folder, server() as db, contextlib.ExitStack() as stack:
        page, errors = device(stack, pw, args.target, args.dist.resolve(), folder, db)
        second, other_errors = device(stack, pw, args.target, args.dist.resolve(), folder, db)
        connection(page, db)
        direction(page, second, db)
        dependencies(page, db)
        assert not errors and not other_errors, (errors, other_errors)
        print(args.target, 'WebDAV responsive actions, direction, cancel and dependency recovery OK')
