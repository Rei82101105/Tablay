"""Two isolated Chromium devices, 5000 synthetic bookmarks and loopback WebDAV.

Run with python -B -X utf8 tests/dav_large.py. A throwaway Full build and
both browser profiles are created for this run. No external server is used.
"""
from contextlib import ExitStack
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright

from dav_browser import ROOT, account, device, diagnostics, done, event, review, server


def build(dist):
    target = dist / 'chrome'
    target.mkdir()
    subprocess.run(['node', '-e', """
        const {buildProfile,listPlugins}=require('./build.cjs')
        buildProfile({dir:process.argv[1],browser:'chrome',plugins:listPlugins().map(m=>m.id)})
    """, str(target)], cwd=ROOT, check=True)


def seed(page):
    # Ingest a real independent library and copy it to a distinct editable
    # tile source through the same adapters used by the bookmark panel.
    counts = page.evaluate("""async () => {
        await view(false)
        await ensureCatalog()
        Core.setEnabled(state,'tiles',true)
        state.tileDesktopPinned=true
        state.motion=false
        const nodes=Array.from({length:125},(_,g)=>({
            title:'Group '+g,
            children:Array.from({length:40},(_,n)=>{
                const i=g*40+n
                return {title:'Site '+i,url:'https://fixture.invalid/item/'+i}
            })
        }))
        const file=new File([JSON.stringify(nodes)],'Synthetic 5000.json',{type:'application/json'})
        const meta=await BookStore.ingest(file),book=await BookStore.open(meta.id)
        const copy=Core.copyBook(state,book,book.nodes,['tiles'],TARGET_INDEX)
        state=copy.state
        await view(true,'tiles')
        return [meta.links,copy.added,copy.duplicates]
    }""")
    assert counts == [5000, 5000, 0], counts
    expect(page.locator('.t-board .t-pin').first).to_be_visible()
    # Stage an actual local image as a shared group background. Keep it off
    # screen to isolate synchronization reads from normal viewport painting.
    page.evaluate("""async () => {
        const canvas=document.createElement('canvas')
        canvas.width=240; canvas.height=160
        const ctx=canvas.getContext('2d')
        ctx.fillStyle='#176ebe'; ctx.fillRect(0,0,240,160)
        const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
        const media=Core.adapters.find(a=>a.tileMediaSync).tileMediaSync()
        const {id}=await media.stage(Core.uid().replaceAll('-',''),blob)
        const key='tiles-'+Core.siteSource(state,'tiles'),layout=JSON.parse(state.desktopData[key])
        for(const group of layout.groups.slice(-2)){
            group.live={source:'media',effect:'cube',order:'wave',idle:90,hold:10,loop:false,
                media:{card:'imageCard',size:'w',media:id,fit:'cover',fx:50,fy:50}}
        }
        state.desktopData[key]=JSON.stringify(layout)
        if(!draw())throw Error('Cannot save synthetic layout')
    }""")


def contents(page):
    # Compare the actual restored trees and pin identities, not just counts
    # or the visible subset of a virtualized view. Return only small digests.
    summary = page.evaluate("""async () => {
        const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
            n=>n.toString(16).padStart(2,'0')).join('')
        const stamp=object=>digest(new TextEncoder().encode(JSON.stringify(object)))
        const headers=await BookStore.originals()
        if(headers.length!==1)throw Error('Wrong original library count '+headers.length)
        const book=await BookStore.open(headers[0].id)
        const key=Core.siteSource(state,'tiles')
        if(!key.startsWith('file-'))throw Error('Wrong tile source '+key)
        const roots=Core.siteLibrary(state,key).pages.flatMap(page=>page.items)
        const flatten=items=>items.flatMap(item=>item.items?flatten(item.items):[item])
        const sites=flatten(roots).map(item=>[item.uid,item.name,item.url])
        const layout=JSON.parse(state.desktopData['tiles-'+key])
        const ids=layout.groups.flatMap(g=>g.pins.filter(pin=>pin.uid).map(pin=>pin.uid))
        const map=new Set(sites.map(site=>site[0]))
        if(!ids.every(id=>map.has(id)))throw Error('Pin lost its website')
        const media=Core.adapters.find(a=>a.tileMediaSync).tileMediaSync()
        const refs=[...media.records(state.desktopData)]
        if(refs.length!==1)throw Error('Unexpected media count '+refs.length)
        const blob=await media.read(refs[0])
        return {
            independent:book.index.links,book:await stamp(book.nodes),
            sites:sites.length,tree:await stamp(sites),
            groups:layout.groups.length,pins:ids.length,unique:new Set(ids).size,
            order:await stamp(ids),first:layout.groups[0].name,
            shared:layout.groups.filter(g=>g.live?.media?.media===refs[0]).length,
            image:await digest(await blob.arrayBuffer())
        }
    }""")
    for key in ['independent', 'sites', 'pins', 'unique']:
        assert summary[key] == 5000, summary
    assert summary['shared'] == 2, summary
    return summary


def monitor(page):
    # Count both API calls and IndexedDB reads. A cached book can be opened
    # without an IDB get, so checking only transactions would miss a regression.
    page.evaluate("""() => {
        const counts=window.davReads={open:0,tree:0,read:0,image:0}
        function wrap(target,key,field){
            const original=target[key]
            target[key]=function(...args){counts[field]++;return original.apply(this,args)}
        }
        wrap(BookStore,'open','open')
        wrap(Core.adapters.find(a=>a.tileMediaSync).tileMediaSync(),'read','read')
        for(const key of ['get','getAll','getKey','getAllKeys','openCursor','openKeyCursor']){
            const original=IDBObjectStore.prototype[key]
            IDBObjectStore.prototype[key]=function(...args){
                const name=this.transaction.db.name
                if(name==='tablay.book-files.v1'&&this.name==='trees')counts.tree++
                if(name==='tablay.tile-pictures.v1'&&this.name==='images')counts.image++
                return original.apply(this,args)
            }
        }
    }""")


def unchanged(page, db, profile):
    start = len(db.calls)
    before = page.evaluate('window.davReads')
    page.locator('#davRun').click()
    result = done(page)
    after = page.evaluate('window.davReads')
    assert result['base'] == profile['base'] and not result.get('paused'), result
    assert before == after, (before, after)
    methods = [row[0] for row in db.calls[start:]]
    assert methods == ['PROPFIND'], methods


def recover_book(page, db, expected):
    # Simulate an interrupted device restore. The catalog and cached search
    # index survived, but the IndexedDB tree must be fetched from the cloud.
    local = page.evaluate("""async () => {
        const [header]=await BookStore.originals()
        const edited=await BookStore.update(header.id,{name:'Local name',globalSearch:true,layouts:['tiles']})
        window.bookTree=(action)=>new Promise((resolve,reject)=>{
            const request=indexedDB.open('tablay.book-files.v1')
            request.onerror=()=>reject(request.error)
            request.onsuccess=()=>{
                const db=request.result,tx=db.transaction('trees',action?'readwrite':'readonly')
                const trees=tx.objectStore('trees'),row=trees.get(header.id)
                row.onsuccess=()=>{if(action)action(trees,row.result,header.id)}
                tx.oncomplete=()=>{db.close();resolve(row.result?.length||0)}
                tx.onabort=()=>{db.close();reject(tx.error)}
            }
        })
        await bookTree((store,_,id)=>store.delete(id))
        return edited
    }""")
    assert not page.evaluate('bookTree()')

    def pull():
        start = len(db.calls)
        page.locator('#davPrefs').click()
        event(page, 'pull')
        profile = review(page)
        assert not profile.get('paused'), profile
        assert not any(row[0] == 'PUT' for row in db.calls[start:])
        assert page.evaluate('BookStore.originals()') == [local]
        assert page.evaluate('bookTree()') == expected['groups']
        assert contents(page) == expected
        return profile

    pull()
    marker = page.evaluate('localStorage.getItem(BookStore.signal)')
    page.locator('#msg button').evaluate('el=>el.click()')
    page.wait_for_function('old=>localStorage.getItem(BookStore.signal)!==old', arg=marker)
    assert page.evaluate('BookStore.originals()') == [local]
    assert not page.evaluate('bookTree()')
    assert await_missing_book(page)
    pull()
    marker = page.evaluate('localStorage.getItem(BookStore.signal)')
    restored = pull()
    assert marker == page.evaluate('localStorage.getItem(BookStore.signal)')
    unchanged(page, db, restored)

    # A modified tree can have the right counts under the old immutable id.
    # Any such content must fail locally, before publishing an unusable head.
    page.evaluate("""async () => {
        await bookTree((store,nodes,id)=>{
            nodes[0].children[0].title='Changed without updating digest'
            store.put(nodes,id)
        })
        window.dispatchEvent(new StorageEvent('storage',{key:BookStore.signal}))
        await BookStore.update((await BookStore.originals())[0].id,{name:'Trigger transfer'})
    }""")
    start = len(db.calls)
    page.locator('#davRun').click()
    blocked = done(page)
    assert '书签库' in blocked['paused'] and blocked['base'] == restored['base'], blocked
    assert not any(row[0] == 'PUT' for row in db.calls[start:])
    print('PASS missing original repaired, undo preserved local metadata, duplicate skipped, damaged upload blocked.', flush=True)


def await_missing_book(page):
    return page.evaluate("""async () => {
        try{await BookStore.open((await BookStore.originals())[0].id);return false}
        catch(error){return error.message.includes('缺失')}
    }""")


def run(pw, dist):
    with TemporaryDirectory() as folder, server() as db, ExitStack() as stack:
        print('Opening two isolated Chromium devices for loopback WebDAV', flush=True)
        a, errors_a = device(stack, pw, 'chrome', dist, folder, db)
        b, errors_b = device(stack, pw, 'chrome', dist, folder, db)
        try:
            seed(a)
            original = contents(a)
            print('Imported', original['independent'], 'bookmarks and', original['pins'], 'site tiles', flush=True)
            assert not db.calls
            for page in [a,b]:
                monitor(page)
            account(a, db, None, remember=False)
            event(a, 'local')
            first = done(a)
            reads = a.evaluate('window.davReads')
            assert min(reads['open'], reads['read'], reads['image']) > 0, reads
            unchanged(a, db, first)
            account(b, db, None, remember=False)
            event(b, 'remote')
            restored = review(b)
            assert restored['base']['revision'] == first['base']['revision']
            assert contents(b) == original
            unchanged(b, db, restored)

            start = len(db.calls)
            a.evaluate("""() => {
                const key='tiles-'+Core.siteSource(state,'tiles')
                const layout=JSON.parse(state.desktopData[key])
                layout.groups[0].name='Synced group'
                state.desktopData[key]=JSON.stringify(layout)
                if(!draw())throw Error('Cannot save new name')
            }""")
            a.locator('#davRun').click()
            updated = done(a)
            assert updated['base']['revision'] != first['base']['revision']
            files = [path for method,path,_,_ in db.calls[start:] if method=='PUT' and path.endswith('.bin')]
            assert len(files)==1, files
            b.locator('#davRun').click()
            synced = review(b)
            assert synced['base']['revision'] == updated['base']['revision']
            renamed = {**original,'first':'Synced group'}
            assert contents(a) == renamed and contents(b) == renamed
            unchanged(a, db, updated)
            unchanged(b, db, synced)
            recover_book(b, db, renamed)
            assert not errors_a and not errors_b, (errors_a,errors_b)
            print('PASS 2 Chromium devices,',original['pins'],'pins,',original['groups'],
                  'groups, independent library and shared image. One updated layout.',
                  'Each unchanged check used one PROPFIND and no open, image read or PUT.', flush=True)
        except Exception:
            for page in [a,b]:
                diagnostics(page)
            print('DAV methods', [row[0] for row in db.calls[-12:]], flush=True)
            raise


if __name__ == '__main__':
    qa = ROOT / 'dist' / 'qa'
    qa.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix='dav-large-', dir=qa) as output:
        build(Path(output))
        print('Built temporary Full fixture', Path(output).name, flush=True)
        with sync_playwright() as playwright:
            run(playwright, Path(output))
