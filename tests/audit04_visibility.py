"""Loopback WebDAV commit boundaries in disposable Chrome extension profiles."""
import contextlib
import io
import json
import tempfile

from playwright.sync_api import sync_playwright

from dav_auto import allow_auto, due, profile, wait_for_auto
from dav_browser import PROFILE, ROOT, account, data, device, done, event, review, seed, server


def trace(db, start, label, log):
    def kind(path):
        name = path.rsplit('/', 1)[-1]
        if name == 'head.json':
            return 'head'
        if name == 'write-check.txt':
            return 'probe'
        return next((key for key in ('revision', 'part') if name.startswith(key + '-')), 'other')
    calls = [method + ' ' + kind(path) for method, path, *_ in db.calls[start:]]
    log.append(label + '  ' + ' → '.join(calls))
    return calls


def observe(page):
    page.evaluate("""async()=>{
        closeStudio()
        document.activeElement?.blur()
        const perms=Platform.api.permissions
        const before=JSON.stringify(await perms.getAll())
        window.unchanged=async()=>JSON.stringify(await perms.getAll())===before
        window.visibility=hidden=>{
            Object.defineProperty(document,'hidden',{configurable:true,value:hidden})
            document.dispatchEvent(new Event('visibilitychange'))
        }
        visibility(false)
        const send=window.fetch
        window.fetch=async(url,init)=>{
            const res=await send(url,init)
            if(window.hold && init?.method==='GET' && url.endsWith('/head.json')){
                window.hold=false
                await new Promise(resolve=>window.releaseGet=resolve)
            }
            if(window.cut==='download' && init?.method==='GET' && url.includes('/revision-') && res.ok){
                window.cut=null
                visibility(true)
            }
            // The server has committed this object. Hide before the DAV
            // transport acknowledges the response to its caller.
            if(window.cut && init?.method==='PUT' && res.ok &&
               (cut==='revision'?url.includes('/revision-'):url.endsWith('/head.json'))){
                window.cut=null
                visibility(true)
            }
            return res
        }
    }""")


def interrupted(page):
    page.wait_for_function('()=>document.hidden', polling=50, timeout=15000)
    # A queued request only runs when the aborted job has released its lock.
    page.evaluate('key=>navigator.locks.request(key,{signal:AbortSignal.timeout(10000)},()=>{})', PROFILE)
    assert page.evaluate('unchanged()')
    assert not page.locator('.davSheet').count()


def retry(page):
    due(page)
    page.evaluate('visibility(false)')
    return wait_for_auto(page)


def push(page, db, cut, value, log):
    before = profile(page)['base']
    assert page.evaluate('x=>{state.wallBlur=x;return draw()}', value)
    page.evaluate('x=>window.cut=x', cut)
    start = len(db.calls)
    due(page)
    interrupted(page)
    calls = trace(db, start, cut + ' hidden', log)
    assert calls and calls[-1] == 'PUT ' + cut
    old = profile(page)
    assert not old['paused'] and not old['checked'] and old['base'] == before
    assert page.evaluate('x=>configRepository.value(saved).wallBlur===x', value)
    head = json.loads(db.files['/dav/Tablay/head.json'])['revision']
    assert (head == before['revision']) == (cut == 'revision')
    mark = len(db.calls)
    recovered = retry(page)
    again = trace(db, mark, cut + ' retry', log)
    assert not recovered['paused'] and recovered['base'] != before
    assert (calls + again).count('PUT head') == 1
    if cut == 'head':
        assert all(c.startswith('GET ') for c in again)
    assert json.loads(db.files['/dav/Tablay/head.json'])['revision'] == recovered['base']['revision']
    mark = len(db.calls)
    due(page)
    assert wait_for_auto(page)['base'] == recovered['base']
    assert trace(db, mark, cut + ' idle', log) == ['GET head']
    assert page.evaluate('unchanged()')


def contention(page, db, log):
    # Hold a real automatic sync inside fetch, then start a manual one
    # from the same extension in another tab. Do not simulate the lock.
    other = page.context.new_page()
    other.goto('chrome://newtab/')
    other.wait_for_selector('body.painted')
    data(other)
    other.evaluate("""key=>{
        const request=navigator.locks.request.bind(navigator.locks)
        navigator.locks.request=(name,...args)=>name!==key?request(name,...args):
            request(name,args[0],lock=>{window.denied=!lock;return args[1](lock)})
    }""", PROFILE)
    page.evaluate('window.hold=true')
    start = len(db.calls)
    due(page)
    page.wait_for_function('()=>!!window.releaseGet')
    other.locator('#davRun').click()
    other.wait_for_function('()=>window.denied===true')
    other.close()
    page.evaluate('releaseGet()')
    assert not wait_for_auto(page)['paused']
    assert trace(db, start, 'two tabs', log) == ['GET head']


def pull(a, b, db, log, merge):
    b.evaluate("settings('search')")
    b.uncheck('[data-toggle=basicSuggestions]')
    account(b, db, None, history=False, remember=False)
    event(b, 'remote')
    initial = review(b)
    assert initial['base']['revision'] == profile(a)['base']['revision']
    assert b.evaluate("state.suggestSource==='local' && state.wallBlur===7")
    allow_auto(b)
    observe(b)
    rows = 6 if merge else 8
    assert b.evaluate('x=>state.suggestRows!==x', rows)
    if merge:
        assert b.evaluate('()=>{state.wallBlur=9;return draw()}')
    assert a.evaluate('x=>{state.suggestRows=x;return draw()}', rows)
    due(a)
    remote = wait_for_auto(a)
    assert not remote['paused'] and remote['base']['revision'] != initial['base']['revision']
    b.evaluate("""()=>{
        const apply=ConfigBackup.apply
        window.writes=0
        ConfigBackup.apply=async opts=>{
            const result=await apply(opts)
            if(result && opts.tx.written && ++window.writes===1)visibility(true)
            return result
        }
    }""")
    if not merge:
        # Abort before the manifest is consumed. The next attempt reaches
        # the separate post-commit cut installed above.
        b.evaluate("window.cut='download'")
        start = len(db.calls)
        due(b)
        interrupted(b)
        assert trace(db, start, 'download hidden', log) == ['GET head', 'GET head', 'GET revision']
        assert profile(b)['base'] == initial['base']
        assert b.evaluate("writes===0 && configRepository.value(saved).suggestRows===6")
    start = len(db.calls)
    due(b)
    if not merge:
        b.evaluate('visibility(false)')
    interrupted(b)
    label = 'merge' if merge else 'pull'
    assert all(c.startswith('GET ') for c in trace(db, start, label + ' commit hidden', log))
    saved = profile(b)
    assert saved['base']['revision'] == remote['base']['revision']
    assert saved['last'] == initial['last'] and not saved['checked']
    assert b.evaluate("x=>state.suggestSource==='local' && configRepository.value(saved).suggestRows===x", rows)
    mark = len(db.calls)
    stable = retry(b)
    calls = trace(db, mark, label + ' retry', log)
    assert '两端都修改' not in stable['paused'], 'retry misidentified a local privacy choice as a conflict'
    assert not stable['paused'], 'retry paused after applying a remote edit'
    if merge:
        assert stable['base']['revision'] != remote['base']['revision']
        assert calls.count('PUT head') == 1
        due(a)
        assert wait_for_auto(a)['base']['revision'] == stable['base']['revision']
        assert a.evaluate("state.wallBlur===9 && state.suggestSource==='bing' && state.suggestRows===6")
    else:
        assert stable['base']['revision'] == remote['base']['revision']
        assert calls == ['GET head']
    mark = len(db.calls)
    due(b)
    assert wait_for_auto(b)['base'] == stable['base']
    assert trace(db, mark, label + ' idle', log) == ['GET head']
    assert b.evaluate("writes===1 && state.suggestSource==='local' && unchanged()")


def run(pw, log):
    with tempfile.TemporaryDirectory() as folder, server() as db, contextlib.ExitStack() as stack:
        a, errors_a = device(stack, pw, 'chrome', ROOT / 'dist', folder, db)
        seed(a)
        account(a, db, None, history=False, remember=False)
        event(a, 'local')
        assert done(a)['base']
        allow_auto(a)
        observe(a)
        push(a, db, 'revision', 4, log)
        push(a, db, 'head', 7, log)
        contention(a, db, log)
        for merge in (False, True):
            with contextlib.ExitStack() as peer:
                b, errors_b = device(peer, pw, 'chrome', ROOT / 'dist', folder, db)
                pull(a, b, db, log, merge)
                assert not errors_a and not errors_b


if __name__ == '__main__':
    log = []
    try:
        # The shared fixture normally prints connection diagnostics.
        with contextlib.redirect_stdout(io.StringIO()), sync_playwright() as pw:
            run(pw, log)
    finally:
        print(*log, sep='\n', flush=True)
    print('PASS hidden uploads, two tabs, hidden local restore and privacy-preserving retry')
