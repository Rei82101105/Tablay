"""Local-only two-device WebDAV test. No cloud accounts, personal data or persistent profiles."""
import argparse
import base64
import contextlib
import hashlib
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import shutil
import tempfile
import threading
import time

from playwright.sync_api import expect, sync_playwright
from directory import open_page
from integration import ROOT
from tile_drag_workflow import seed
from tile_media import editor, finish, fixtures, stills

USER = "tablay-fixture"
PASSWORD = "only_a_local_test"
PROFILE = "tablay.webdav.profile.v1"


class Dav(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def respond(self, code, data=b'', etag=None):
        self.send_response(code)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Content-Type','application/octet-stream')
        if etag:
            self.send_header('ETag', etag)
        if code == 429:
            self.send_header('Retry-After', '1800')
        self.end_headers()
        if self.command != 'HEAD':
            with contextlib.suppress(ConnectionResetError, ConnectionAbortedError, BrokenPipeError):
                self.wfile.write(data)

    def handle_dav(self):
        db = self.server
        length = int(self.headers.get('Content-Length', '0'))
        body = self.rfile.read(length)
        db.calls.append((self.command, self.path, length, time.monotonic()))
        if self.headers.get('Authorization') != 'Basic ' + base64.b64encode((USER+':'+PASSWORD).encode()).decode():
            return self.respond(401)
        if db.limit:
            return self.respond(429)
        if not self.path.startswith('/dav/Tablay/'):
            return self.respond(403)
        key = self.path
        if self.command == 'MKCOL':
            if key in db.folders:
                return self.respond(405)
            db.folders.add(key)
            return self.respond(201)
        if self.command == 'PROPFIND':
            if self.headers.get('Depth') != '1' or key not in db.folders:
                return self.respond(404)
            paths = [key] + [name for name in db.files if name.startswith(key)]
            content = '<?xml version="1.0"?><D:multistatus xmlns:D="DAV:">' + ''.join(
                '<D:response><D:href>'+name+'</D:href><D:propstat><D:prop><D:resourcetype/></D:prop>'
                '<D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>' for name in paths) + '</D:multistatus>'
            return self.respond(207, content.encode())
        old = db.files.get(key)
        tag = lambda data: '"'+hashlib.sha256(data).hexdigest()+'"'
        if self.command == 'PUT':
            match = self.headers.get('If-Match')
            if self.headers.get('If-None-Match') and old is not None or match and (not old or tag(old) != match):
                return self.respond(412)
            db.files[key] = body
            return self.respond(201 if old is None else 204, etag=tag(body))
        if old is None:
            return self.respond(404)
        return self.respond(200, old, tag(old))

    do_GET = do_PUT = do_PROPFIND = do_HEAD = do_MKCOL = handle_dav


@contextlib.contextmanager
def server():
    with ThreadingHTTPServer(('127.0.0.1', 0), Dav) as db:
        db.files, db.folders, db.calls, db.limit = {}, set(), [], False
        db.url = f'http://127.0.0.1:{db.server_port}/dav/'
        t = threading.Thread(target=db.serve_forever, daemon=True)
        t.start()
        try:
            yield db
        finally:
            db.shutdown()
            t.join()


def device(stack, pw, target, dist, folder, db, grant=True):
    path = Path(folder) / ('fixture-' + target)
    if not path.exists():
        shutil.copytree(dist / target, path)
        manifest = path / 'manifest.json'
        data = json.loads(manifest.read_text(encoding='utf-8'))
        assert 'http://*/*' in data['optional_host_permissions']
        if grant:
            data['host_permissions'].append('http://127.0.0.1/*')
            manifest.write_text(json.dumps(data), encoding='utf-8')
    ctx = stack.enter_context(pw.chromium.launch_persistent_context(
        '', headless=True, viewport={'width': 1180, 'height': 800},
        channel='msedge' if target == 'edge' else 'chromium',
        args=['--disable-background-networking', '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', f'--disable-extensions-except={path}', f'--load-extension={path}']))
    import re
    ctx.route(re.compile(r'^https?://(?!127\.0\.0\.1:)'), lambda route: route.abort())
    page, errors = open_page(ctx, target+'://newtab/')
    page.set_default_timeout(7500)
    page.on('response', lambda res: print('GET status', res.status, res.url[:60],flush=True) if res.request.method=='GET' and res.url.startswith(db.url) and res.status!=200 else None)
    page.on('pageerror', lambda e: print('Browser error', str(e), flush=True))
    # Speed up only the local fake server. The independent clock test asserts
    # the real default 1000 ms spacing, 120 per half-hour and cancellation.
    page.evaluate("""()=>{
      const rate = WebDavRate.rateGate
      WebDavRate.rateGate=o=>rate({...o,interval:0})
    }""")
    return page, errors


def data(page):
    page.evaluate("settings('data')")
    expect(page.locator('#davRun')).to_be_visible()


def event(page, key):
    page.locator(f'[data-dav="{key}"]').click()


def diagnostics(p):
    print(p.evaluate("""()=>[document.querySelector('h2')?.innerText,
          ...['#davInfo','#savedLabel','#davError','#msg'].map(k=>document.querySelector(k)?.innerText),
          document.querySelector('.davSheet')?.innerText?.slice(0,250)]"""), flush=True)


def step(page, condition, timeout=13000):
    try:
        page.wait_for_function(condition, timeout=timeout)
    except Exception:
        diagnostics(page)
        raise


def account(p, db, root, *, history=True, remember=True):
    data(p)
    p.locator('#davRun').click()
    expect(p.locator('#davURL')).to_have_value('')
    assert '120' in p.locator('#davLimits').text_content()
    if root:
        p.screenshot(path=root / 'login.png')
    p.locator('#davURL').fill(db.url)
    p.locator('#davUser').fill(USER)
    if not history:
        p.locator('.davMore summary').click()
        p.locator('#davHistory').select_option('no')
    if remember:
        p.locator('#davRemember').check()
    p.locator('#davPassword').fill(PASSWORD)
    event(p, 'connect')
    step(p, """()=>!!document.querySelector('[data-dav=local]')""")


def done(p):
    step(p, """()=>document.querySelector('#davRun')?.textContent==='立即同步'&&
                  !document.querySelector('.davSheet')""")
    diagnostics(p)
    return p.evaluate("key=>JSON.parse(localStorage.getItem(key))", PROFILE)


def first(p, db, temp, shots, history):
    seed(p, True)
    movie, gif = fixtures(temp)
    dialog = editor(p, movie)
    finish(dialog)
    finish(editor(p, gif))
    finish(editor(p, stills(p)))
    p.evaluate("""async()=>{
      await BookStore.ingest(new File(['<DL><p><DT><A HREF="https://example.com/fixture">Sync test</A></DL>'],'qa.html'))
      const layout=JSON.parse(state.desktopData.tiles)
      const card=layout.groups.flatMap(g=>g.pins).find(pin=>pin.kind==='video')
      if(!card)throw Error('no movie')
      layout.groups.at(-1).live={source:'media',media:card,effect:'cube',order:'wave',idle:15,hold:8,loop:false}
      state.desktopData.tiles=JSON.stringify(layout)
      state.pages[0].items[0].name='site A'
      state.wallBlur=7
      if(!draw())throw Error('save')
    }""")
    p.evaluate("settings('home')")
    p.set_input_files('#wallFile', ROOT/'assets/48.png')
    expect(p.locator('#photo')).to_be_visible()
    p.evaluate('closeStudio()')
    assert not db.calls
    account(p, db, shots, history=history)
    p.screenshot(path=shots / 'first.png')
    event(p, 'local')
    profile = done(p)
    assert profile.get('base') and not profile['auto'] and not profile['paused'], profile
    assert PASSWORD not in p.evaluate("JSON.stringify(localStorage)")
    assert all(PASSWORD.encode() not in b for b in db.files.values())
    assert not any(b'127.0.0.1' in b for b in db.files.values())
    print('initial', len(db.calls), 'requests', len(db.files), 'files', sum(map(len, db.files.values())), 'bytes', flush=True)
    p.screenshot(path=shots / 'saved.png')
    return profile


def review(page):
    step(page,"()=>!!document.querySelector('[data-dav=apply]')")
    event(page,'apply')
    return done(page)


def run(pw, dist, target, history):
    shots = dist / ('dav-shots-'+target+('-history' if history else '-standard'))
    shots.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as folder, server() as db, contextlib.ExitStack() as stack:
        a, err_a = device(stack,pw,target,dist,folder,db)
        b, err_b = device(stack,pw,target,dist,folder,db)
        try:
            p1 = first(a,db,Path(folder),shots,history)
            account(b,db,None,history=history,remember=False)
            event(b,'remote')
            p2 = review(b)
            assert p2['base']['revision']==p1['base']['revision']
            assert b.evaluate("state.pages[0].items[0].name") == 'site A'
            assert b.evaluate("state.wallBlur")==7
            assert b.evaluate("!!state.wall")
            assert b.evaluate("state.wall") != a.evaluate("state.wall")
            expect(b.locator('#photo')).to_be_visible()
            assert b.evaluate("(async()=> (await BookStore.list()).length)()")==1
            assert b.evaluate("JSON.parse(state.desktopData.tiles).groups.at(-1).live.effect")== 'cube'
            b.evaluate("closeStudio()")
            expect(b.locator('.t-photo[data-media=video] canvas').first).to_be_visible()
            data(b)
            n=len(db.calls)
            b.locator('#davRun').click()
            assert done(b)['base']==p2['base']
            assert not any(row[0]=='PUT' for row in db.calls[n:])
            print('unchanged',len(db.calls)-n,'requests', flush=True)
            n=len(db.calls)
            a.evaluate("state.pages[0].items[0].name='site B';draw()")
            a.locator('#davRun').click()
            p3=done(a)
            assert p3['base']['revision']!=p1['base']['revision']
            assert max(row[2] for row in db.calls[n:] if row[0]=='PUT') < 20000
            print('rename',len(db.calls)-n,'requests, movie not re-uploaded',flush=True)
            b.evaluate('state.motion=false;draw()')
            b.locator('#davRun').click()
            p4=review(b)
            assert b.evaluate("state.pages[0].items[0].name==='site B'&&!state.motion")
            assert p4['base']['revision']!=p3['base']['revision']
            a.locator('#davRun').click()
            review(a)
            assert not a.evaluate('state.motion')
            for p,name in [(a,'ours'),(b,'theirs')]:
                p.evaluate("name=>{state.pages[0].items[0].name=name;draw()}",name)
            a.locator('#davRun').click()
            done(a)
            b.locator('#davRun').click()
            step(b,"()=>!!document.querySelector('[data-dav=remote]')")
            b.screenshot(path=shots / 'conflict.png')
            event(b,'remote')
            review(b)
            assert b.evaluate("state.pages[0].items[0].name")== 'ours'
            # Damage a local attachment without editing the layout. Explicit
            # cloud recovery must never depend on the missing blob.
            b.evaluate("""async()=>{
              const id=JSON.parse(state.desktopData.tiles).groups.at(-1).live.media.media
              await new Promise((resolve,reject)=>{
                const open=indexedDB.open('tablay.tile-pictures.v1')
                open.onsuccess=()=>{
                  const db=open.result,tx=db.transaction('images','readwrite')
                  tx.objectStore('images').delete(id)
                  tx.oncomplete=()=>{db.close();resolve()};tx.onabort=reject
                }
              })
            }""")
            b.locator('#davPrefs').click()
            event(b,'previous')
            prev=review(b)
            assert not prev['auto'] and not prev['base'] and prev['paused']
            assert b.evaluate("state.pages[0].items[0].name")== 'site B'
            assert b.evaluate("""async()=>{
               const id=JSON.parse(state.desktopData.tiles).groups.at(-1).live.media.media
               return !!(await Core.adapters.find(a=>a.tileMediaSync).tileMediaSync().read(id)).size
            }""")
            db.limit=True
            n=len(db.calls)
            a.locator('#davRun').click()
            assert done(a)['retryAt']>0
            a.locator('#davRun').click()
            done(a)
            assert len(db.calls)==n+1
            a.locator('#davPrefs').click()
            event(a,'disconnect')
            event(a,'disconnect')
            step(a, "()=>document.querySelector('#davRun')?.textContent==='连接网盘'")
            assert a.evaluate("key=>localStorage.getItem(key)",PROFILE) is None
            assert not err_a and not err_b,(err_a,err_b)
            print(target,'history' if history else 'conditional','2 devices: PASS',flush=True)
        except Exception:
            for which,page in [('a',a),('b',b)]:
                diagnostics(page)
                page.screenshot(path=shots / (which+'-failure.png'))
            print('last calls', [x[:3] for x in db.calls[-4:]],flush=True)
            raise


if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('--dist', type=Path,default=ROOT/'dist')
    ap.add_argument('--target',choices=['edge','chrome'],default='edge')
    ap.add_argument('--standard',action='store_true')
    args=ap.parse_args()
    with sync_playwright() as pw:
        run(pw,args.dist.resolve(),args.target,not args.standard)
