"""Use real IndexedDB in disposable offline profiles. No bookmark permissions."""
import argparse
from pathlib import Path

from directory import ROOT, expect, isolated, open_page, sync_playwright


# Mutations here simulate a partial restore or a second writer. Only the two
# object stores inside the test profile are touched.
INSTALL = """() => {
    window.sample = (title = 'Marker good', name = 'source') =>
        new File([JSON.stringify([{title, url:'https://fixture.invalid/'+encodeURIComponent(title)}])], name+'.json')
    window.editLibrary = run => new Promise((resolve, reject) => {
        const req = indexedDB.open('tablay.book-files.v1')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
            const db = req.result
            const tx = db.transaction(['books', 'trees'], 'readwrite')
            tx.oncomplete = () => {db.close(); resolve()}
            tx.onabort = () => {db.close(); reject(tx.error)}
            run(tx.objectStore('books'), tx.objectStore('trees'))
        }
    })
    window.changed = () => dispatchEvent(new StorageEvent('storage', {key:BookStore.signal}))
}"""


def reuse(page):
    result = page.evaluate("""async () => {
        const counts = {reads:0,writes:0}
        const store = IDBObjectStore.prototype
        const methods = ['get','getAll','add','put']
        const originals = methods.map(method=>store[method])
        try {
            methods.forEach((method,i)=>{
                store[method] = function(...args){
                    if(this.name==='trees')counts[method.startsWith('get')?'reads':'writes']++
                    return originals[i].apply(this,args)
                }
            })
            const first = await BookStore.ingest(sample())
            const second = await BookStore.ingest(sample('Marker good', 'another'))
            await BookStore.list()
            const initial = {...counts}
            const a = await BookStore.open(first.id)
            await BookStore.update(first.id,{globalSearch:true,layouts:['tablet'],name:'Renamed'})
            const b = await BookStore.open(second.id)
            const cat = await BookStore.list()
            try {cat[0].name='changed'} catch {}
            try {b.layouts.push('directory')} catch {}
            try {b.nodes[0].url='https://edited.invalid/'} catch {}
            const c = await BookStore.open(first.id)
            return {initial,counts,same:first.id===second.id && second.existing && a.index===b.index,
                name:c.name,layouts:c.layouts,original:c.nodes[0].url.startsWith('https://fixture.invalid/')}
        } finally {
            methods.forEach((method,i)=>store[method]=originals[i])
        }
    }""")
    assert result == dict(initial=dict(reads=0, writes=1), counts=dict(reads=1, writes=1),
                          same=True, name='Renamed', layouts=['tablet'], original=True), result


def repair(page):
    """A missing body must not suppress good results or require deleting the entry."""
    page.evaluate("""async () => {
        await view(false)
        const old = await BookStore.ingest(sample())
        await BookStore.update(old.id,{globalSearch:true})
        const item = await BookStore.ingest(sample('Marker missing'))
        window.broken = await BookStore.update(item.id,{name:'Keep me',layouts:['tablet'],globalSearch:true})
        await editLibrary((books,trees)=>trees.delete(broken.id))
        changed()
    }""")
    page.fill('#q', 'Marker')
    expect(page.locator('#suggest .localHit').filter(has_text='Marker good')).to_have_count(1)
    expect(page.locator('#msg')).to_contain_text('书签库')
    result = page.evaluate("""async () => {
        const missing = await BookStore.open(broken.id).then(()=>false,e=>e.message)
        await BookStore.ingest(sample('Marker missing','replacement'))
        const b = await BookStore.open(broken.id)
        return {missing,name:b.name,layouts:b.layouts,search:b.globalSearch,
            time:b.time===broken.time,count:(await BookStore.list()).length,title:b.nodes[0].title}
    }""")
    assert '重新导入' in result.pop('missing'), result
    assert result == dict(name='Keep me', layouts=['tablet'], search=True,
                          time=True, count=2, title='Marker missing'), result
    page.fill('#q', '')


def damaged(page):
    result = page.evaluate("""async () => {
        const a = await BookStore.ingest(sample())
        const b = await BookStore.ingest(sample('Marker missing'))
        await editLibrary((books,trees)=>{
            books.put({...a,name:'Shadow title'},'0000')
            books.put(null,'bad')
            trees.put([],b.id)
        })
        changed()
        const names = (await BookStore.list()).map(item=>item.name).sort()
        const body = await BookStore.open(b.id).then(()=>true,()=>false)
        const other = await BookStore.open(a.id)
        await editLibrary((books,trees)=>{
            books.delete('bad')
            books.delete('0000')
            books.put({...a,id:b.id},a.id)
        })
        changed()
        const blocked = await BookStore.ingest(sample()).then(()=>false,()=>true)
        let preserved
        await editLibrary((books,trees)=>{
            const row = books.get(a.id)
            row.onsuccess=()=>{preserved=row.result.id===b.id}
        })
        return {names,body,good:other.nodes[0].title,blocked,preserved}
    }""")
    assert result == dict(names=['Keep me','Renamed'], body=False, good='Marker good',
                          blocked=True, preserved=True), result


def rollback(page):
    """A failed tree write never exposes a catalog entry, even after reopening."""
    result = page.evaluate("""async () => {
        const add=IDBObjectStore.prototype.add
        const previous=localStorage.getItem(BookStore.signal)
        let failed
        try{
            IDBObjectStore.prototype.add=function(...args){
                if(this.name==='trees')throw new DOMException('full','QuotaExceededError')
                return add.apply(this,args)
            }
            failed=await BookStore.ingest(sample('Rollback')).then(()=>false,()=>true)
        }finally{IDBObjectStore.prototype.add=add}
        changed()
        return [failed,previous===localStorage.getItem(BookStore.signal),(await BookStore.list()).length]
    }""")
    assert result == [True,True,0], result


def reset(page):
    """Clearing storage must also invalidate the in-memory catalog and index."""
    result = page.evaluate("""async () => {
        const b = await BookStore.ingest(sample('Reset'))
        await BookStore.open(b.id)
        await new Promise((resolve,reject)=>{
            const req=indexedDB.deleteDatabase('tablay.book-files.v1')
            req.onsuccess=resolve
            req.onerror=req.onblocked=()=>reject(Error('test database still locked'))
        })
        return [(await BookStore.list()).length,await BookStore.open(b.id).then(()=>false,()=>true)]
    }""")
    assert result == [0,True], result


def multiple_tabs(ctx, url, page):
    second = ctx.new_page()
    second.goto(url)
    expect(second.locator('body.painted')).to_be_attached()
    second.evaluate(INSTALL)
    assert second.evaluate("async()=>(await BookStore.list()).length") == 0
    key = page.evaluate("async()=>(await BookStore.ingest(sample())).id")
    second.wait_for_function('async()=>(await BookStore.list()).length===1')
    page.evaluate("id=>BookStore.update(id,{globalSearch:true,layouts:['directory']})",key)
    second.wait_for_function('async()=>(await BookStore.list())[0]?.globalSearch')
    second.evaluate("id=>BookStore.update(id,{name:'Changed'})",key)
    page.wait_for_function("async()=>(await BookStore.list())[0]?.name==='Changed'")
    result = page.evaluate("""async id => {
        const before = await BookStore.open(id)
        const {nodes,index,...metadata} = before
        await editLibrary(books=>books.put({...metadata,globalSearch:false},id))
        // Deliver a cross-tab invalidation between the catalog and tree awaits.
        const reading = BookStore.open(id)
        queueMicrotask(changed)
        const after = await reading
        return [before.globalSearch,before.layouts,after.globalSearch]
    }""",key)
    assert result == [True,['directory'],False], result
    second.evaluate("id=>BookStore.remove(id)",key)
    page.wait_for_function('async()=>(await BookStore.list()).length===0')
    assert page.evaluate("id=>BookStore.open(id).then(()=>false,e=>e.message.includes('已移除'))",key)
    second.close()


def run(pw, target, root):
    with isolated(pw,target,root) as (ctx,url):
        page,errors = open_page(ctx,url)
        page.evaluate(INSTALL)
        multiple_tabs(ctx,url,page)
        rollback(page)
        reuse(page)
        repair(page)
        damaged(page)
        reset(page)
        assert not errors, errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    parser.add_argument('targets', nargs='*', default=['extension','via'])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            run(pw,target,args.dist.resolve())
            print(target,'book catalog, recovery, search and two-tab consistency OK')
