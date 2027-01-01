"""Offline D/13 replay of the 04/11 one-link fixture in a disposable extension."""
import sys

from bookmarks import ROOT, expect, sync_playwright, test_extension, tree
from book_store import INSTALL
from directory import open_page

# Same document, order of fields and content ID as control/dav-handoff.cjs.
BOOK_ID = 'book-a4a5b639a49ec030ad92d29d2eaead352eb5f4b63137c3a8ff06ea8999cb05c4'
SAMPLE = dict(info=dict(id=BOOK_ID, name='Sample', skipped=0, time=1, layouts=['tiles'],
                        globalSearch=False, links=1, folders=0, repeats=0, depth=1),
              nodes=[dict(title='synthetic', url='https://fixture.invalid/')])


def transaction(page):
    page.evaluate(INSTALL)
    old = page.evaluate("""async () => (await BookStore.ingest(sample('untouched', 'Sample'))).id""")
    result = page.evaluate("""async entry => {
        const marker = localStorage.getItem(BookStore.signal)
        const add = IDBObjectStore.prototype.add
        let failure
        try {
            IDBObjectStore.prototype.add = function(...args) {
                if(this.name==='trees')throw new DOMException('test only','QuotaExceededError')
                return add.apply(this,args)
            }
            await BookStore.appendOriginals([entry])
        } catch(e) { failure=e.name }
        finally { IDBObjectStore.prototype.add=add }
        return [failure,marker===localStorage.getItem(BookStore.signal)]
    }""", SAMPLE)
    assert result == ['QuotaExceededError', True], result
    page.reload()
    expect(page.locator('body.painted')).to_be_attached()
    page.evaluate(INSTALL)
    result = page.evaluate("""async entry => {
        const keys = []
        await editLibrary((books,trees)=>{
            for(const store of [books,trees]){
                const req=store.getAllKeys()
                req.onsuccess=()=>keys.push(req.result)
            }
        })
        const id=entry.info.id
        const effect=await BookStore.appendOriginals([entry,entry])
        const marker=localStorage.getItem(BookStore.signal)
        const repeat=await BookStore.appendOriginals([entry])
        const added=await BookStore.open(id)
        const stable=marker===localStorage.getItem(BookStore.signal)
        await effect.undo()
        return [keys,!repeat,stable,added.name,added.nodes,(await BookStore.list()).map(b=>b.id)]
    }""", SAMPLE)
    assert result == [[[old], [old]], True, True, 'Sample (2)', SAMPLE['nodes'], [old]], result
    print('PASS quota rollback, reopen, retry twice, undo and unrelated library', flush=True)
    return old


def files(page, old):
    result = page.evaluate("""async ({info,nodes}) => {
        const html='<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><DT><A HREF="https://fixture.invalid/">synthetic</A></DL>'
        const saved=await BookStore.ingest(new File([html],'Sample.html'))
        const targets=['tablet','directory','tiles']
        const first=Core.copyBook(state,saved,nodes,targets,TARGET_INDEX)
        const next=Core.copyBook(first.state,saved,nodes,targets,TARGET_INDEX)
        const keys=next.results.map(r=>r.key)
        const keep=Core.removeFileSource(next.state,keys[1],TARGET_INDEX)
        await BookStore.remove(info.id)
        return [saved.id,first.added,next.added,next.duplicates,new Set(keys).size,
            targets.map(k=>Core.siteSource(keep,k)==='local'),
            [keys[0],keys[2]].map(k=>Core.siteLibrary(keep,k).pages[0].items[0].name),
            (await BookStore.list()).map(b=>b.id)]
    }""", SAMPLE)
    assert result == [BOOK_ID, 3, 0, 3, 3, [False, True, False], ['synthetic'] * 2, [old]], result
    print('PASS independent HTML library, three editable copies, repeated import and removal', flush=True)


def stale_undo(page, old):
    result = page.evaluate("""async entry => {
        const effect=await BookStore.appendOriginals([entry])
        const id=entry.info.id
        // A cross-tab notification may fail even though IndexedDB committed.
        const set=Storage.prototype.setItem
        try {
            Storage.prototype.setItem=function(key,...args){
                if(key===BookStore.signal)throw new DOMException('test only','QuotaExceededError')
                return set.call(this,key,...args)
            }
            await BookStore.update(id,{name:'edited',layouts:['directory']})
        } finally { Storage.prototype.setItem=set }
        const blocked=await effect.undo().then(()=>false,()=>true)
        changed()
        const header=await BookStore.open(id).catch(()=>null)
        return [blocked,header?.name,header?.layouts,header?.nodes,(await BookStore.list()).length]
    }""", SAMPLE)
    assert result == [True, 'edited', ['directory'], SAMPLE['nodes'], 2], result
    assert page.evaluate("async id=>(await BookStore.open(id)).nodes[0].title", old) == 'untouched'
    print('PASS stale undo preserves the local edit even if catalog notification failed', flush=True)


def sources(page):
    results = page.evaluate("""async () => {
        const folder=(id,title,...children)=>({id,title,children})
        const link=(id,title,path='')=>({id,title,url:'https://fixture.invalid/'+path})
        const library=(...links)=>folder('0','',folder('1','bar',...links,
            folder('5','left',link('6','A'),folder('7','nested',link('8','A','n'))),
            folder('9','right',link('10','A'))))
        const original=library(link('3','A'),link('4','B'))
        const swapped=library(link('3','B'),link('4','A'))
        const rows=[]
        for(const layout of ['tablet','directory','tiles'])for(const mode of ['manual','auto']){
            const sync=(s,t,profile='new')=>Core.syncToolbar(s,t,TARGET_INDEX,profile,mode,[layout])
            const first=sync(state,original,'old')
            const desk=first.state
            Core.switchLayout(desk,layout)
            const [a,b]=desk.pages[0].items
            a.slot=23
            b.description='for B'
            const next=sync(Core.prepareBookmarkRestore(desk),swapped)
            const saved=Core.validate(JSON.parse(JSON.stringify(next.state)),TARGET_INDEX)
            const repeat=sync(saved,swapped)
            const removed=sync(saved,library(link('3','B')))
            const [one,two]=saved.pages[0].items
            const left=removed.state.pages[0].items[0]
            rows.push([layout,mode,first.total,next.matched,next.preview.length,repeat.preview.length,
                repeat.metadataChanged,one.uid===a.uid,one.name,one.slot,two.uid===b.uid,two.name,
                removed.counts.removed,left.uid===b.uid,left.description])
        }
        return rows
    }""")
    for layout, mode, *values in results:
        assert values == [8, 8, 0, 0, False, True, 'A', 23, True, 'B', 1, True, 'for B'], (layout, mode, values)
    print('PASS 3 layouts × 2 modes, 8 entries, preserved slots and identities, no repeat preview', flush=True)


def run(pw, target):
    with test_extension(pw, ROOT/'dist'/target, 'msedge' if target=='edge' else 'chromium') as ctx:
        page, errors = open_page(ctx, target+'://newtab/')
        original = tree(page)
        old = transaction(page)
        files(page, old)
        stale_undo(page, old)
        sources(page)
        assert tree(page) == original
        assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        run(pw, sys.argv[1] if len(sys.argv)>1 else 'edge')
