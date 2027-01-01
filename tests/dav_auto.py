"""Exercise the actual scheduler in temporary extensions, on loopback only."""
import argparse
import contextlib
import json
from pathlib import Path
import tempfile

from playwright.sync_api import expect, sync_playwright

from backup_safety import export
from dav_browser import (PROFILE, PASSWORD, USER, ROOT, account, data, device, diagnostics, done,
                         event, review, seed, server, step)


def profile(page):
    return page.evaluate('key=>JSON.parse(localStorage.getItem(key))', PROFILE)


def allow_auto(page):
    page.locator('#davPrefs').click()
    page.locator('#davAuto').check()
    event(page, 'save')
    assert done(page)['auto']


def due(page):
    # Force a due timestamp, leaving the real idle, login, server checks,
    # tracking, cross-tab lock and restore code intact.
    page.evaluate("""key=>{
        WebDavRate.schedule=(p,now)=>p.checked ? 1200000 : 70
        const p=JSON.parse(localStorage.getItem(key))
        p.checked=0
        const newValue=JSON.stringify(p)
        localStorage.setItem(key,newValue)
        window.dispatchEvent(new StorageEvent('storage',{key,newValue}))
    }""", PROFILE)


def wait_for_auto(page):
    step(page, f"()=>JSON.parse(localStorage.getItem('{PROFILE}')).checked>0", 25000)
    assert page.locator('.davSheet').count() == 0
    return profile(page)


def run(pw, dist, target):
    with tempfile.TemporaryDirectory() as folder, server() as db, contextlib.ExitStack() as stack:
        a, errors_a = device(stack, pw, target, dist, folder, db)
        b, errors_b = device(stack, pw, target, dist, folder, db)
        try:
            seed(a)
            account(a, db, None, remember=True)
            event(a, 'local')
            initial = done(a)
            assert initial['base'] and not initial['auto']
            b.evaluate("settings('search')")
            b.uncheck('[data-toggle=basicSuggestions]')
            account(b, db, None, remember=False)
            event(b, 'remote')
            choice = b.locator('[data-restore=suggestions]')
            expect(choice).to_be_visible()
            expect(choice).not_to_be_checked()
            restored = review(b)
            assert restored['base']['revision'] == initial['base']['revision']
            assert b.evaluate("state.suggestSource==='local'")
            backup = json.dumps(export(a))
            for hidden in (USER, PASSWORD, db.url, initial['id'], initial['base']['revision']):
                assert hidden not in backup
            allow_auto(a)
            allow_auto(b)
            a.evaluate("""()=>{
                state.pages[0].items[0].name='Edited in the foreground'
                state.suggestRows=8
                state.fitSuggestions=false
                if(!draw())throw Error('cannot save')
            }""")
            n = len(db.calls)
            due(a)
            a.wait_for_timeout(280)
            assert n == len(db.calls), 'ran while settings were open'
            a.evaluate("""()=>{
                document.activeElement?.blur()
                closeStudio()
                q.value='do not interrupt search'
            }""")
            a.wait_for_timeout(300)
            assert n == len(db.calls), 'ran while searching'
            a.evaluate("""()=>{
                q.value=''
                Object.defineProperty(document,'hidden',{configurable:true,value:true})
                document.dispatchEvent(new Event('visibilitychange'))
            }""")
            a.wait_for_timeout(250)
            assert n == len(db.calls), 'ran while hidden'
            a.evaluate("""key=>new Promise(locked=>{
                navigator.locks.request(key,()=>new Promise(release=>{
                    window.releaseSyncLock=release
                    delete document.hidden
                    document.activeElement?.blur()
                    document.dispatchEvent(new Event('visibilitychange'))
                    locked(true)
                }))
            })""", PROFILE)
            a.wait_for_timeout(350)
            assert n == len(db.calls), 'ran while another job held the lock'
            a.evaluate('releaseSyncLock()')
            updated = wait_for_auto(a)
            assert not updated['paused'] and updated['base']['revision'] != initial['base']['revision'], updated
            assert any(item[0] == 'PUT' for item in db.calls[n:])
            due(b)
            b.evaluate('closeStudio();document.activeElement?.blur()')
            downloaded = wait_for_auto(b)
            assert not downloaded['paused'], downloaded['paused']
            assert downloaded['base']['revision'] == updated['base']['revision']
            assert b.evaluate("state.pages[0].items[0].name") == 'Edited in the foreground'
            assert b.evaluate("state.suggestRows===8 && state.suggestSource==='local'")
            # A local privacy choice is an adaptation. An unrelated edit must
            # travel back without overwriting the sender's chosen provider.
            b.evaluate("()=>{state.motion=true;draw()}")
            due(b)
            pushed = wait_for_auto(b)
            assert not pushed['paused'] and pushed['base']['revision'] != updated['base']['revision']
            due(a)
            pulled = wait_for_auto(a)
            assert not pulled['paused'] and pulled['base']['revision'] == pushed['base']['revision']
            assert a.evaluate("state.motion && state.suggestSource==='bing'")
            n = len(db.calls)
            for page in (a, b):
                due(page)
                stable = wait_for_auto(page)
                assert not stable['paused'] and stable['base']['revision'] == pulled['base']['revision']
            assert not any(item[0] == 'PUT' for item in db.calls[n:]), 're-published a device preference'
            # A session-only login cannot survive expiry. Do not send any
            # requests, reopen prompts or silently retry when this happens.
            n = len(db.calls)
            b.evaluate("Platform.api.storage.session.clear()")
            due(b)
            expired = wait_for_auto(b)
            assert expired['paused'] and '应用密码' in expired['paused'], expired
            b.wait_for_timeout(270)
            assert n == len(db.calls)
            data(b)
            b.locator('#davPrefs').click()
            event(b, 'save')
            assert done(b) == expired
            expect(b.locator('#savedLabel')).to_contain_text('暂停')
            b.locator('#davPrefs').click()
            event(b, 'connect')
            b.locator('#davPassword').fill('not-sent')
            b.keyboard.press('Escape')
            assert done(b) == expired
            assert n == len(db.calls)
            assert not b.evaluate("document.querySelector('#davPassword')?.value")
            # A competing action can take over the shared dialog without closing it.
            b.locator('#davPrefs').click()
            event(b, 'connect')
            b.locator('#davPassword').fill('not-sent')
            b.evaluate("""()=>{
                window.retiredPassword=document.querySelector('#davPassword')
                pop('Another action','<div id="replacement">replacement</div>')
            }""")
            step(b, """()=>document.querySelector('#davRun').textContent==='立即同步'""")
            expect(b.locator('#replacement')).to_be_visible()
            assert b.evaluate("retiredPassword.value") == ''
            assert n == len(db.calls)
            assert not errors_a and not errors_b, (errors_a,errors_b)
            print(target,'PASS manual opt-in, no exported credentials, busy/hidden/locked, auto push/pull, expiry, cancel')
        except Exception:
            for page in (a,b):
                diagnostics(page)
                print('profile state', page.evaluate("""key=>{
                    const p=JSON.parse(localStorage.getItem(key))
                    return [p?.auto,p?.paused,p?.checked,document.hidden,q.value,document.activeElement?.tagName]
                }""", PROFILE))
            raise


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    parser.add_argument('--target', choices=['edge','chrome'], default='chrome')
    args = parser.parse_args()
    with sync_playwright() as pw:
        run(pw,args.dist.resolve(),args.target)
