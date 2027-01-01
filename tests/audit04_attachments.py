"""Missing/corrupt DAV media and a failed second stage, with disposable profiles."""
import contextlib
import io
import json
import tempfile

from playwright.sync_api import sync_playwright

from dav_browser import ROOT, account, device, done, event, review, seed, server


def extend(page, label, colors):
    page.evaluate("""async ([label,colors])=>{
        const media=Core.adapters.find(a=>a.tileMediaSync).tileMediaSync()
        const layout=JSON.parse(state.desktopData.tiles)
        for(const [i,color] of colors.entries()){
            const canvas=document.createElement('canvas')
            canvas.width=canvas.height=48
            const ctx=canvas.getContext('2d')
            ctx.fillStyle=color
            ctx.fillRect(0,0,48,48)
            const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
            const {id}=await media.stage(Core.uid().replaceAll('-',''),blob)
            layout.groups.at(-1-i).live={source:'media',effect:'cube',order:'wave',idle:90,hold:10,loop:false,
              media:{card:'imageCard',size:'w',media:id,fit:'cover',fx:50,fy:50}}
        }
        const nodes=[{title:label,url:'https://fixture.invalid/'+label}]
        await BookStore.ingest(new File([JSON.stringify(nodes)],label+'.json',{type:'application/json'}))
        state.desktopData.tiles=JSON.stringify(layout)
        state.pages[0].items[0].name=label
        if(!draw())throw Error('seed save')
    }""", [label, colors])


def contents(page):
    # Read the saved desktop and actual bytes, including the previous media.
    # Counts include staged but unreferenced objects to catch a failed cancel.
    return page.evaluate("""async()=>{
        const model=configRepository.value(saved)
        const media=Core.adapters.find(a=>a.tileMediaSync).tileMediaSync()
        const images=[]
        for(const id of media.records(model.desktopData)){
            const blob=await media.read(id)
            const bitmap=await createImageBitmap(blob)
            const canvas=document.createElement('canvas')
            const ctx=canvas.getContext('2d')
            ctx.drawImage(bitmap,0,0)
            bitmap.close()
            images.push([...ctx.getImageData(0,0,1,1).data].slice(0,3).join(','))
        }
        const count=await new Promise((resolve,reject)=>{
            const req=indexedDB.open('tablay.tile-pictures.v1')
            req.onsuccess=()=>{
                const db=req.result,tx=db.transaction('images'),n=tx.objectStore('images').count()
                tx.oncomplete=()=>{db.close();resolve(n.result)}
                tx.onabort=reject
            }
            req.onerror=reject
        })
        const books=[]
        for(const item of await BookStore.originals({requireTree:true})){
            const book=await BookStore.open(item.id)
            books.push([book.nodes[0].title,!!book.globalSearch])
        }
        return [model.pages[0].items[0].name,images.sort(),count,books.sort()]
    }""")


def trace(db, start, label, log):
    calls = [method + ' ' + path.split('/')[-1].split('-')[0].split('.')[0]
             for method, path, *_ in db.calls[start:]]
    log.append(label + '  ' + ' → '.join(calls))
    assert all(c.startswith('GET ') for c in calls)
    return calls


def run(pw, log):
    with tempfile.TemporaryDirectory() as folder, server() as db, contextlib.ExitStack() as stack:
        a, err_a = device(stack, pw, 'chrome', ROOT / 'dist', folder, db)
        b, err_b = device(stack, pw, 'chrome', ROOT / 'dist', folder, db)
        seed(a)
        extend(a, 'old', ['#ff0000'])
        account(a, db, None, history=False, remember=False)
        event(a, 'local')
        first = done(a)
        account(b, db, None, history=False, remember=False)
        event(b, 'remote')
        old = review(b)
        assert first['base']['revision'] == old['base']['revision']
        before = contents(b)
        assert before == ['old', ['255,0,0'], 1, [['old', False]]]
        b.evaluate("""async()=>{
            const perms=Platform.api.permissions,initial=JSON.stringify(await perms.getAll())
            window.intact=async()=>saved===readDesktop() && JSON.stringify(await perms.getAll())===initial
            const apply=ConfigBackup.apply
            window.writes=0
            ConfigBackup.apply=async opts=>{
                const ok=await apply(opts)
                if(opts.tx.written)window.writes++
                return ok
            }
        }""")
        # Replace the original picture and add another one. Both must stage.
        extend(a, 'new', ['#00ff00', '#0000ff'])
        a.locator('#davRun').click()
        peer = done(a)
        assert peer['base']['revision'] != old['base']['revision']
        head = db.files['/dav/Tablay/head.json']
        manifest = json.loads(db.files['/dav/Tablay/revision-' + json.loads(head)['revision'] + '.json'])
        part = next(asset['parts'][0] for asset in manifest['assets'] if asset['id'].startswith('tile:'))
        key = next((bundle['key'] for bundle in manifest['bundles']
                    if any(member[0] == part for member in bundle['members'])), part)
        path = '/dav/Tablay/part-' + key + '.bin'
        original = db.files[path]

        def failed(label, stage=False):
            start = len(db.calls)
            b.locator('#davRun').click()
            if stage:
                event(b, 'apply')
            p = done(b)
            calls = trace(db, start, label, log)
            assert 'GET part' in calls and p['paused'] and p['base'] == old['base']
            assert db.files['/dav/Tablay/head.json'] == head
            assert contents(b) == before and b.evaluate('writes===0 && intact()')

        del db.files[path]
        failed('missing')
        db.files[path] = bytes([original[0] ^ 1]) + original[1:]
        failed('corrupt')
        db.files[path] = original
        b.evaluate("""()=>{
            const add=IDBObjectStore.prototype.add
            window.stages=0
            IDBObjectStore.prototype.add=function(...args){
                if(this.name==='images' && ++window.stages===2){
                    IDBObjectStore.prototype.add=add
                    throw new DOMException('synthetic failure','QuotaExceededError')
                }
                return add.apply(this,args)
            }
        }""")
        failed('second stage rollback', stage=True)
        assert b.evaluate('stages===2')
        start = len(db.calls)
        b.locator('#davRun').click()
        recovered = review(b)
        trace(db, start, 'retry', log)
        assert not recovered['paused'] and recovered['base']['revision'] == peer['base']['revision']
        after = contents(b)
        assert after == ['new', ['0,0,255', '0,255,0'], 3, [['new', False], ['old', False]]]
        start = len(db.calls)
        b.locator('#davRun').click()
        assert done(b)['base'] == recovered['base']
        assert trace(db, start, 'idle', log) == ['GET head']
        assert contents(b) == after and b.evaluate('writes===1 && intact()')
        assert not err_a and not err_b


if __name__ == '__main__':
    log = []
    try:
        with contextlib.redirect_stdout(io.StringIO()), sync_playwright() as pw:
            run(pw, log)
    finally:
        print(*log, sep='\n')
    print('PASS missing, corrupt, stage rollback, single commit, unchanged permissions')
