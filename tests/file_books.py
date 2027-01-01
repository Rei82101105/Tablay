"""Offline, disposable full-extension tests. Optional fixtures stay outside the package."""
import sys
from bookmarks import ROOT, expect, seed, sync_playwright, test_extension, tree
from backup_safety import choose, export
from directory import open_page
from integration import isolated

SAMPLE = '''<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p>
<DT><H3>前端 &amp; 排版</H3></DT><DL>
<DT><A HREF="https://sample.invalid/?x=1&amp;y=2" ICON="https://bad.invalid/">图标站</A>
<DT><H3>资料</H3><DL>
<DT><A HREF="https://abc.invalid">Docs</A>
<DD>项目文档 &amp; &lt;参考&gt;
<DT><A HREF="javascript:void(0)">ignored</A>
<DT><A HREF="https://abc.invalid">Duplicate</A>
<DT><A HREF="https://user:password@no.invalid">ignored</A>
</DL></DL>
<DT><A HREF="https://solo.invalid">&lt;img onerror=bad()&gt;</A></DL>
<script>window.fileRan = true</script><img src="https://bad.invalid/">
'''


def store(page, public=False):
    page.set_default_timeout(12000)
    assert page.evaluate("typeof BookStore !== 'undefined'")
    original = tree(page)
    before = page.evaluate('saved')
    traffic = []
    page.on('request', lambda r: traffic.append(r.url) if '.invalid/' in r.url else None)
    result = page.evaluate("""async text=>{
      const first=await BookStore.ingest(new File([text],'分享测试.html'))
      const next=await BookStore.ingest(new File([text],'重名.html'))
      const book=await BookStore.open(first.id)
      const index=book.index
      const second=Core.parseBook('copy.html',Core.exportBook(book.nodes))
      if(index.find('Docs')[0].node.description!=='项目文档 & <参考>')throw Error('description lost')
      return {skipped:first.skipped,same:first.id===next.id,count:(await BookStore.list()).length,
        folders:index.folders,links:index.links,repeats:index.repeats,roundtrip:JSON.stringify(second.nodes)===JSON.stringify(book.nodes),
        path:index.find('Docs')[0].path,ran:!!window.fileRan,url:index.find('图标站')[0].node.url}
    }""", SAMPLE)
    assert result == dict(skipped=2, same=True, count=1, folders=2, links=4, repeats=1,
                          roundtrip=True, path='前端 & 排版 / 资料', ran=False,
                          url='https://sample.invalid/?x=1&y=2'), result
    assert not traffic, traffic
    page.reload()
    expect(page.locator('body.painted')).to_be_attached()
    assert page.evaluate('async()=>(await BookStore.list()).length') == 1
    assert page.evaluate("""async()=>{
        const files=await Promise.all([1,2].map(i=>BookStore.ingest(new File(['https://books.invalid/'+i],'分享测试.txt'))))
        const names=files.map(b=>b.name).sort()
        for(const file of files)await BookStore.remove(file.id)
        return names
    }""")==['分享测试 (2)','分享测试 (3)']
    if public:
        for num, count, folders in ((0,42947,6738),(1,5419,270),(2,4757,422),(4,2403,132),(5,1922,167)):
            fixture = ROOT/'dist'/'fixtures'/f'public{num}.html'
            page.evaluate("""()=>{const x=document.createElement('input');x.type='file';x.id='fixture';document.body.append(x)}""")
            page.locator('#fixture').set_input_files(fixture)
            stats = page.evaluate("""async()=>{
                const t=performance.now(),file=document.querySelector('#fixture')
                const meta=await BookStore.ingest(file.files[0])
                file.remove()
                const elapsed=performance.now()-t
                const {index}=await BookStore.open(meta.id)
                const start=performance.now()
                const hits=index.find("github").length
                return [index.links,index.folders,meta.skipped,meta.repeats,hits,Math.round(elapsed),Math.round(performance.now()-start)]
            }""")
            print(fixture.name, 'links/folders/skips/repeats/github/import-ms/find-ms', stats, flush=True)
            assert stats[:2] == [count, folders], stats
    assert tree(page) == original
    assert page.evaluate('saved') == before


def workflow(p):
    p.evaluate("async()=>{await view(true,'tablet');settings('bookmarks')}")
    original, before = tree(p), p.evaluate('state.pages')
    panel = p.locator('#bookmarkPanel')
    with p.expect_file_chooser() as pick:
        p.click('#htmlCopy')
    pick.value.set_files(dict(name='分享测试.html', mimeType='text/html', buffer=SAMPLE.encode()))
    expect(panel.locator('.bookmark')).to_have_count(2)
    assert p.evaluate('state.pages') == before
    assert not panel.locator('img').count()
    panel.locator('#lookup').fill('Docs')
    expect(panel.locator('.bookmark')).to_have_count(1)
    panel.locator('.bookmark input').check()
    panel.locator('#bookSend').click()
    expect(panel.locator('[data-book-layout]')).to_have_count(3)
    panel.locator('[data-book-layout=tablet]').uncheck()
    panel.locator('[data-book-layout=directory]').check()
    panel.locator('[data-book-layout=tiles]').check()
    panel.locator('#bookApply').click()
    expect(panel.locator('#note')).to_contain_text('网页导航')
    assert tree(p) == original and p.evaluate('state.pages') == before
    assert p.evaluate("Core.siteSource(state,'tablet')") == 'local'
    for layout in ['directory','tiles']:
        key = p.evaluate('layout=>Core.siteSource(state,layout)', layout)
        assert key.startswith('file-')
        assert p.evaluate('key=>Core.siteLibrary(state,key).pages[0].items.map(x=>x.name)', key) == ['Docs']
        expect(p.locator(f'[data-site-source={layout}]')).to_have_value(key)
    panel.locator('#bookMount').click()
    panel.locator('[data-book-layout=tablet]').check()
    panel.locator('#bookApply').click()
    expect(panel.locator('#note')).to_contain_text('入口')
    p.locator('#studioClose').click()
    expect(p.locator('#fileBookLauncher')).to_be_visible()
    p.reload()
    p.locator('#fileBookLauncher').click()
    expect(p.locator('#modal .bookmark')).to_have_count(2)
    p.keyboard.press('Escape')
    p.fill('#q', '图标站')
    expect(p.locator('#suggest .localHit').filter(has_text='书签库')).to_have_count(1)
    p.fill('#q', '')
    p.evaluate("async()=>{await view(true,'directory')}")
    expect(p.locator('#fileBookLauncher')).to_be_hidden()
    p.fill('#q', '图标站')
    expect(p.locator('#suggest .localHit').filter(has_text='书签库')).to_have_count(0)
    p.fill('#q', '')
    expect(p.locator('#directory .siteLink').filter(has_text='Docs')).to_be_visible()
    p.evaluate("async()=>{state.tileDesktopPinned=true;await view(true,'tiles')}")
    expect(p.locator('.t-board .t-pin').filter(has_text='Docs')).to_be_visible()
    p.evaluate("async()=>{await view(true,'tablet');settings('bookmarks')}")
    p.locator('#bookFiles').click()
    panel.locator('[data-open-book]').filter(has_text='分享测试').click()
    panel.locator('#bookMount').click()
    panel.locator('[data-book-layout=tablet]').uncheck()
    panel.locator('#bookGlobal').check()
    panel.locator('#bookApply').click()
    expect(panel.locator('#note')).to_contain_text('搜索')
    p.click('#studioClose')
    p.evaluate('async()=>{await view(false)}')
    p.fill('#q','图标站')
    expect(p.locator('#suggest .localHit').filter(has_text='书签库')).to_have_count(1)
    p.fill('#q','')
    p.evaluate("async()=>{await view(true,'tablet');settings('bookmarks')}")
    p.locator('#bookFiles').click()
    panel.locator('[data-open-book]').filter(has_text='分享测试').click()
    panel.locator('#bookManage').click()
    p.once('dialog',lambda d:d.accept())
    panel.locator('#bookRemove').click()
    expect(panel.locator('[data-open-book]').filter(has_text='分享测试')).to_have_count(0)
    expect(p.locator('#fileBookLauncher')).to_be_hidden()
    assert p.evaluate("Core.siteSource(state,'directory').startsWith('file-')")
    assert tree(p) == original and p.evaluate('state.pages') == before


def browse_history(p):
    """Review a later result, return to that result, and keep it when cancelling a copy."""
    p.evaluate("""async()=>{
        closeStudio()
        const items=Array.from({length:132},(_,i)=>({title:'Reference '+i,
          children:[{title:'Topics',children:[{title:'Guide',url:'https://library.invalid/'+i}]}]}))
        const {id}=await BookStore.ingest(new File([JSON.stringify(items)],'browse.json'))
        BookmarkFiles.show(null,{id})
    }""")
    panel=p.locator('#modal .bookScreen')
    query=panel.locator('#lookup')
    query.fill('Reference')
    panel.locator('.more').click()
    row=panel.locator('.bookmark').nth(109)
    row.locator('input').check()
    pos=panel.locator('.shelf').evaluate('n=>n.scrollTop')
    assert pos>0
    row.locator('.name').click()
    panel.locator('.bookmark .name').click()
    expect(panel.locator('.bookmark')).to_contain_text('Guide')
    panel.locator('#back').click()
    expect(panel.locator('.bookmark')).to_contain_text('Topics')
    panel.locator('#back').click()
    expect(query).to_have_value('Reference',timeout=1500)
    expect(panel.locator('.bookmark')).to_have_count(120)
    expect(row.locator('input')).to_be_checked()
    expect(row).to_be_in_viewport()
    panel.locator('#bookSend').click()
    panel.locator('#bookCancel').click()
    expect(panel.locator('.bookmark')).to_have_count(120)
    expect(row).to_be_in_viewport()
    expect(row.locator('input')).to_be_checked()
    p.keyboard.press('Escape')


def search_collections(p):
    """The search box can consult several local collections without rereading every tree."""
    p.evaluate("async()=>{closeStudio();await view(false)}")
    assert p.evaluate("""async()=>{
        const docs=[]
        for(const name of ['Alpha','Beta','Gamma','Delta']){
            const f=new File(['# Collection '+name+'\\n[Material '+name+'](https://book.invalid/'+name+')'],name+'.md')
            const {id}=await BookStore.ingest(f)
            await BookStore.update(id,{globalSearch:true})
            docs.push(id)
        }
        window.testBooks=docs
        const indexes=await Promise.all(docs.map(async id=>(await BookStore.open(id)).index))
        for(const [i,id] of docs.entries()){
            if((await BookStore.open(id)).index!==indexes[i])return false
        }
        return true
    }""")
    p.fill('#q','Material Alpha')
    row=p.locator('#suggest .localHit').filter(has_text='书签库')
    expect(row).to_have_count(1)
    expect(row).to_contain_text('Material Alpha')
    p.fill('#q','Collection Gamma')
    expect(row.first).to_contain_text('Collection Gamma')
    row.first.click()
    expect(p.locator('#modal .bookmark')).to_contain_text('Material Gamma')
    p.keyboard.press('Escape')
    p.fill('#q','')
    p.evaluate('async()=>{for(const id of testBooks)await BookStore.remove(id)}')


def large_files(p):
    """Open the entire collection on one desktop, and place editable copies on three."""
    p.evaluate("async()=>{state.tileDesktopPinned=true;await view(true,'tablet');settings('bookmarks')}")
    original, before = tree(p), p.evaluate('saved')
    panel = p.locator('#bookmarkPanel')
    p.click('#bookFiles')
    panel.locator('[data-open-book]').filter(has_text='public0').click()
    panel.locator('#bookSend').click()
    expect(panel.locator('#bookGlobal')).to_be_visible()
    expect(panel.locator('#bookApply')).to_have_text('保存入口')
    panel.locator('[data-book-layout=tablet]').uncheck()
    panel.locator('[data-book-layout=directory]').check()
    panel.locator('#bookApply').click()
    expect(panel.locator('#note')).to_contain_text('网页导航')
    assert p.evaluate('saved') == before
    p.click('#studioClose')
    expect(p.locator('#fileBookLauncher')).to_be_hidden()
    p.evaluate("async()=>{await view(true,'directory')}")
    p.click('#fileBookLauncher')
    expect(p.locator('#modal .bookTitle')).to_contain_text('42,947')
    p.locator('#modal #lookup').fill('github')
    expect(p.locator('#modal .bookmark')).to_have_count(60)
    p.click('#modal .more')
    expect(p.locator('#modal .bookmark')).to_have_count(120)
    p.keyboard.press('Escape')
    p.evaluate("async()=>{await view(true,'tablet');settings('bookmarks')}")
    p.click('#bookFiles')
    panel.locator('[data-open-book]').filter(has_text='public2').click()
    panel.locator('#bookSend').click()
    for layout in ['tablet','directory','tiles']:
        panel.locator(f'[data-book-layout={layout}]').check()
    panel.locator('#bookDuplicates').check()
    panel.locator('#bookApply').click()
    expect(panel.locator('#note')).to_contain_text('每个桌面 4,757')
    p.click('#studioClose')
    for layout in ['directory','tiles','tablet']:
        p.evaluate("async l=>{await view(true,l)}",layout)
        assert p.evaluate('state.layout') == layout
    p.reload()
    expect(p.locator('body.painted')).to_be_attached()
    assert p.evaluate("""()=>{
        const data=Core.validate(JSON.parse(saved),TARGET_INDEX)
        const sizes=Core.desktops.map(d=>{
            const lib=Core.siteLibrary(data,Core.siteSource(data,d.layout))
            function count(n){return n.items?n.items.reduce((n,x)=>n+count(x),0):1}
            return lib.pages.reduce((n,x)=>n+count(x),0)
        })
        return saved===readDesktop()&&sizes
    }""") == [4757]*3
    assert tree(p) == original
    print('large collection and three independent editable copies OK')


def independent(pw, target):
    with isolated(pw, target, ROOT/'dist') as (ctx, url):
        p, errors = open_page(ctx, url)
        p.set_default_timeout(12000)
        p.evaluate("async()=>{await view(true,'tablet');settings('bookmarks')}")
        if target == 'extension':
            expect(p.locator('#grant')).to_be_visible()
            p.evaluate("""()=>{
              window.bookReads = 0
              if(chrome.bookmarks)chrome.bookmarks.getTree = ()=>{window.bookReads++;throw Error('browser access')}
              chrome.permissions.request = ()=>{window.bookReads++;throw Error('permission request')}
            }""")
        panel = p.locator('#modal' if target=='via' else '#bookmarkPanel')
        def send(files):
            if target=='via' and not p.locator('#modal').is_visible():
                p.click('#viaBookFiles')
            with p.expect_file_chooser() as pick:
                p.click('#modal #import' if target=='via' else '#htmlCopy')
            pick.value.set_files(files)
        raw = "[localStorage.getItem(storeKey),localStorage.getItem(storeKey+'.previous')]"
        before = p.evaluate(raw)
        send([dict(name='资料.html',mimeType='text/html',buffer=SAMPLE.encode()),
              dict(name='研究'+'资料合订本'*20+'.csv',mimeType='text/csv',buffer=b'title,url\nPhD,https://p.invalid/\n')])
        expect(panel.locator('[data-open-book]')).to_have_count(2)
        assert p.evaluate(raw) == before
        panel.locator('[data-open-book]').filter(has_text='研究').click()
        panel.locator('#bookSend').click()
        panel.locator('#bookApply').click()
        expect(panel.locator('#note')).to_contain_text('已复制')
        assert p.evaluate("state.pages[0].items[0].name") == 'PhD'
        if target=='extension':
            for width in (1440,950,390,320):
                p.set_viewport_size({'width':width,'height':850})
                assert p.evaluate("""()=>[...document.querySelectorAll('.sourcePanel,.sourcePanel .prefRow')].every(row=>
                    row.scrollWidth<=row.clientWidth+1)"""),width
            p.set_viewport_size({'width':1440,'height':900})
        panel.locator('#note button').click()
        assert p.evaluate("Core.siteSource(state)") == 'local'
        if target=='extension':
            assert p.evaluate("window.bookReads") == 0
            before=p.evaluate(raw)
            text=''.join('https://file.invalid/%s/%s\n' % (i,'x'*3200) for i in range(950))
            send(dict(name='huge.txt',mimeType='text/plain',buffer=text.encode()))
            panel.locator('#bookSend').click()
            panel.locator('#bookApply').click()
            expect(panel.locator('#note')).to_contain_text('原桌面已保留')
            assert p.evaluate(raw)==before
            assert p.evaluate("window.bookReads") == 0
            p.click('#bookBack')
            p.click('#bookBack')
            panel.locator('[data-open-book]').filter(has_text='研究').click()
            panel.locator('#bookSend').click()
            panel.locator('#bookApply').click()
            expect(panel.locator('#note')).to_contain_text('已复制')
            data=export(p)
            assert data['useBrowserBookmarks'] is False and len(data['fileSources'])==1
            assert 'file.invalid' not in str(data)
            p.evaluate("()=>{Core.setSiteSource(state,'tablet','local');draw()}")
            choose(p,data)
            expect(p.locator('#apply')).to_be_visible()
            expect(p.locator('[data-restore=bookmarks]')).to_have_count(0)
            for el in p.locator('[data-restore]').all():
                if el.is_enabled():el.uncheck()
            p.click('#apply')
            expect(p.locator('#modal')).to_be_hidden()
            assert p.evaluate('state.pages[0].items[0].name')=='PhD'
            assert p.evaluate("window.bookReads")==0
        assert not errors,errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        with test_extension(pw, ROOT/'dist'/'chrome') as ctx:
            p, errors = open_page(ctx, 'chrome://newtab/')
            seed(p)
            store(p, '--public' in sys.argv)
            workflow(p)
            browse_history(p)
            search_collections(p)
            if '--public' in sys.argv:
                large_files(p)
            assert not errors, errors
            print('file book persistence and parser OK')
        for target in ['extension','via']:
            independent(pw,target)
            print(target,'local files without browser grants OK')
