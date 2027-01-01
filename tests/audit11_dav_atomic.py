"""Offline WebDAV application faults in a disposable Edge extension profile."""
from contextlib import contextmanager
from tempfile import TemporaryDirectory

from config_database import second
from directory import ROOT, open_page, sync_playwright
from portable_compat import deny_permissions


@contextmanager
def browser(pw, profile):
    ext = ROOT / 'dist/edge'
    ctx = pw.chromium.launch_persistent_context(
        profile, channel='msedge', offline=True, headless=True, reduced_motion='reduce',
        args=['--disable-background-networking', f'--disable-extensions-except={ext}',
              f'--load-extension={ext}'])
    try:
        page, errors = open_page(ctx, 'edge://newtab/')
        install(page)
        yield page
        if not page.is_closed():
            assert page.evaluate('[audit.requests,audit.reads,audit.writes]') == [[], 0, 0]
        assert not errors, errors
    finally:
        ctx.close()


def install(page):
    deny_permissions(page)
    source = (ROOT / 'dist/edge/webdav.js').read_text(encoding='utf-8')
    hook = 'document.currentScript?.connectDav?.(createWebDavService)'
    assert source.count(hook) == 1
    page.evaluate(source.replace(hook, """
      window.snap=createDavSnapshot(ConfigIndex)
      window.local=createDavLocal(snap)
      window.runSync=createDavSync({engine:WebDavEngine,snap,local,ui:{
        review:async ({preview})=>{window.preview=preview;return grants}
      }})
    """))
    page.evaluate("""()=>{
      window.grants={allowed:new Set(),selected:new Set()}
      window.text=JSON.stringify([{title:'synthetic',url:'https://fixture.invalid/'}])
      window.sample='book-a4a5b639a49ec030ad92d29d2eaead352eb5f4b63137c3a8ff06ea8999cb05c4'
      window.keys=async (dbName,store)=>{
        if(!(await indexedDB.databases()).some(row=>row.name===dbName))return []
        return new Promise((resolve,reject)=>{
          const req=indexedDB.open(dbName)
          req.onerror=()=>reject(req.error)
          req.onsuccess=()=>{
            const db=req.result,tx=db.transaction(store),ids=tx.objectStore(store).getAllKeys()
            tx.oncomplete=()=>{db.close();resolve(ids.result)}
            tx.onabort=()=>{db.close();reject(tx.error)}
          }
        })
      }
      window.raw=async ()=>Promise.all([
        keys('tablay.book-files.v1','books'),keys('tablay.book-files.v1','trees'),
        keys('tablay.tile-pictures.v1','images'),keys('tablay.wallpapers.v1','media'),
        localStorage.getItem(BookStore.signal+'.append')])
      window.snapshot=async ()=>{
        const catalog=await BookStore.originals({requireTree:true})
        const data=(await configRepository.open(readDesktop())).data
        return [state.pages[0].name,data.pages[0].name,data.shade,
          await Promise.all(catalog.map(async b=>[b.name,(await BookStore.open(b.id)).nodes[0].title]))]
      }
      window.seed=async (large=false)=>{
        const nodes=[{title:'original',url:'https://fixture.invalid/old'}]
        await BookStore.ingest(new File([JSON.stringify(nodes)],'existing.json'))
        state.pages[0].name='old'
        if(large)state.pages[0].items=Array.from({length:250},(_,i)=>
          ({uid:'x'+i,name:'Synthetic '+i,url:'https://fixture.invalid/archive/'+i}))
        Object.assign(state,{shade:23,suggestSource:'local',onlineIcons:false})
        if(!save())throw Error('seed')
        await configRepository.flush()
      }
      window.prepare=async (media=false)=>{
        const here=await local.capture()
        const doc=await snap.unpack(here)
        doc.pages[0].name='incoming'
        doc.davBooks=[{id:sample,name:'Sample',skipped:0,time:1,layouts:['tiles'],globalSearch:false}]
        const book=new Blob([text],{type:'application/json'})
        const files=new Map([['book:'+sample,book]])
        if(media){
          const canvas=document.createElement('canvas')
          canvas.width=canvas.height=32
          canvas.getContext('2d').fillRect(0,0,32,32)
          const png=await new Promise(resolve=>canvas.toBlob(resolve)),id='a'.repeat(32)
          const pins=[{card:'imageCard',media:id,size:'m'}]
          doc.desktopData={tiles:JSON.stringify({groups:[{name:'test',pins}]})}
          doc.paperBackup={kind:'local',version:1,digest:await ConfigBackup.fingerprint(png)}
          files.set('tile:'+id,png)
          files.set('paper:active',png)
        }
        window.remote=await snap.pack(doc,files)
        window.profile={writable:true,base:snap.basis('original',here,here)}
        window.applied=0
        window.sync=async (mode='pull')=>{
          const client={inspect:()=>({revision:'remote',etag:'v2'}),download:()=>remote,
            upload:async value=>{window.upload=await snap.unpack(value);return {revision:'merged'}}}
          try {
            const change=await runSync({profile,client,mode,active:()=>true,progress(){},
              applied(result){applied++;window.result=result}})
            Object.assign(profile,change)
            return 'ok'
          }catch(e){return e.code==='STALE'?e.code:e.name+':'+e.message}
        }
      }
      window.fault=async (which='trees')=>{
        const add=IDBObjectStore.prototype.add
        const set=Storage.prototype.setItem
        try {
          IDBObjectStore.prototype.add=function(...args){
            if(this.name===which)throw new DOMException('sample','QuotaExceededError')
            return add.apply(this,args)
          }
          Storage.prototype.setItem=function(key,...args){
            if(which==='desktop'&&key===storeKey)throw new DOMException('sample','QuotaExceededError')
            if(which==='guard'&&key.startsWith(BookStore.signal+'.append.')&&key.endsWith('.pending'))
              throw new DOMException('sample','QuotaExceededError')
            if(which==='track'&&key.startsWith(BookStore.signal+'.append.')&&key.includes('.tile.'))
              throw new DOMException('sample','QuotaExceededError')
            if(which==='after-write'&&key===storeKey){
              set.call(this,key,...args)
              throw new DOMException('post-write','QuotaExceededError')
            }
            return set.call(this,key,...args)
          }
          return await sync()
        }finally{IDBObjectStore.prototype.add=add;Storage.prototype.setItem=set}
      }
      // Pause at a real boundary. Closing the whole browser below drops the
      // promise, the JavaScript heap and its Web Lock without running finally.
      window.pause=async point=>{
        const entry=ConfigBackup.apply,gate=Promise.withResolvers(),started=Promise.withResolvers()
        const block=()=>{started.resolve();return gate.promise}
        ConfigBackup.apply=async args=>{
          if(point==='before')await block()
          if(point==='prepared'){
            const prepare=args.options.prepare
            args.options.prepare=async (...values)=>{await block();return prepare(...values)}
          }
          if(point==='armed'){
            const prepare=args.options.prepare
            args.options.prepare=(expected,next)=>prepare(expected,next,block)
          }
          const set=Storage.prototype.setItem
          if(point==='prewrite')Storage.prototype.setItem=function(k,v){
            if(k===storeKey)throw new DOMException('sample','QuotaExceededError')
            return set.call(this,k,v)
          }
          if(point==='unconfirmed')Storage.prototype.setItem=function(k,v){
            if(k===BookStore.signal+'.append'&&!v.includes('.'))
              throw new DOMException('notification failed','QuotaExceededError')
            return set.call(this,k,v)
          }
          try{
            const ok=await entry(args)
            if(['after','unconfirmed','prewrite'].includes(point))await block()
            return ok
          }finally{Storage.prototype.setItem=set}
        }
        const result=sync().finally(()=>{ConfigBackup.apply=entry})
        window.resume=()=>{gate.resolve();return result}
        return Promise.race([started.promise,result.then(error=>{throw Error(error)}),
          new Promise((_,reject)=>setTimeout(()=>reject(Error('missing pause')),8000))])
      }
    }""")


OLD = ['old', 'old', 23, [['existing', 'original']]]
NEW = ['incoming', 'incoming', 23, [['existing', 'original'], ['Sample', 'synthetic']]]


def quota(pw):
    with TemporaryDirectory(prefix='tablay-x5-') as profile:
        with browser(pw, profile) as page:
            page.evaluate('seed()')
            assert page.evaluate('snapshot()') == OLD
            page.evaluate('prepare()')
            failure = page.evaluate('fault()')
            assert failure == 'QuotaExceededError:sample', failure
            assert page.evaluate('[profile.base.revision,applied]') == ['original', 0]
            before = page.evaluate('snapshot()')
        with browser(pw, profile) as page:
            after = page.evaluate('snapshot()')
            print('quota', failure, 'before close', before, 'after restart', after, flush=True)
            assert before == after == OLD, (before, after)
            page.evaluate('prepare()')
            assert page.evaluate('fault()') == 'QuotaExceededError:sample'
            assert page.evaluate('()=>{state.shade=41;return save()}')
            assert page.evaluate('preview.apply(grants,()=>true).then(()=>"ok",e=>e.code)') == 'STALE'
            assert page.evaluate('sync("sync")') == 'ok'
            assert page.evaluate('[profile.base.revision,applied,upload.shade]') == ['merged', 1, 41]
            updated = [*NEW[:2], 41, NEW[-1]]
            assert page.evaluate('snapshot()') == updated
            assert page.evaluate("""async()=>{
              const here=await local.capture(),changes=new Set(['workspace','libraries'])
              await here.hydrate()
              const again=await local.preview(snap.combine(remote,here,changes),here,changes)
              return !!await again.apply(grants,here.current)
            }""")
            assert page.evaluate('snapshot()') == updated
            print('PASS stale preview, fresh merge with shade 41 and repeated input', flush=True)


def desktop(pw):
    with TemporaryDirectory(prefix='tablay-x5-') as profile:
        with browser(pw, profile) as page:
            page.evaluate('seed(true)')
            assert page.evaluate('JSON.parse(saved).schemaVersion') == 2
            old = page.evaluate('raw()')
            page.evaluate('prepare(true)')
            assert page.evaluate("fault('track')") == 'QuotaExceededError:sample'
            assert page.evaluate('raw()') == old
            assert page.evaluate("fault('guard')") == 'STALE'
            assert page.evaluate('raw()') == old
            error = page.evaluate("fault('desktop')")
            assert error == 'STALE', error
            assert page.evaluate('snapshot()') == OLD
            page.wait_for_function('async()=>!(await raw())[3].length')
            assert page.evaluate('raw()') == old
            assert page.evaluate('[applied,profile.base.revision]') == [0, 'original']
            assert page.evaluate('sync()') == 'ok'
            assert page.evaluate('snapshot()') == NEW
            books, trees, images, walls, marker = page.evaluate('raw()')
            assert len(books) == 2 and books == trees and images == ['a' * 32]
            assert walls == [page.evaluate('state.wall')] and marker is None
            assert page.evaluate('sync()') == 'ok'
            assert page.evaluate('raw()') == [books, books, images, walls, None]
            print('PASS desktop failure cancels media, healthy retry keeps one original of each', flush=True)


def postwrite(pw):
    with TemporaryDirectory(prefix='tablay-x5-') as profile:
        with browser(pw, profile) as page:
            page.evaluate('seed()')
            page.evaluate('prepare(true)')
            assert page.evaluate("fault('after-write')") != 'ok'
            assert page.evaluate('[applied,profile.base.revision]') == [0, 'original']
        with browser(pw, profile) as page:
            restored = page.evaluate('snapshot()')
            books, trees, images, walls, marker = page.evaluate('raw()')
            assert restored == NEW and books == trees and marker is None, restored
            assert images == ['a' * 32] and walls == [page.evaluate('state.wall')]
            print('PASS post-write exception keeps both stores complete without advancing the base', flush=True)


@contextmanager
def peer(page):
    errors = []
    other = second(page.context, 'edge://newtab/', errors)
    try:
        install(other)
        yield other
        assert other.evaluate('[audit.requests,audit.reads,audit.writes]') == [[], 0, 0]
        assert not errors, errors
    finally:
        other.close()


def interruption(pw, point):
    with TemporaryDirectory(prefix='tablay-x5-') as profile:
        with browser(pw, profile) as page:
            page.evaluate('large=>seed(large)', point == 'unconfirmed')
            old = page.evaluate('raw()')
            page.evaluate('prepare(true)')
            page.evaluate('point=>pause(point)', point)
            books, trees, images, walls, marker = page.evaluate('raw()')
            assert len(books) == 2 and 0 in trees
            assert page.evaluate('[applied,profile.base.revision]') == [0, 'original']
            assert bool(marker) == (point in ('after', 'armed', 'unconfirmed'))
            if point == 'armed':
                with peer(page) as other:
                    assert other.evaluate('()=>{state.shade=41;return save()}')
        with browser(pw, profile) as page:
            restored = page.evaluate('snapshot()')
            disk = page.evaluate('raw()')
            print('restart at', point, restored, 'media', list(map(len, disk[2:4])), flush=True)
            assert not page.evaluate("Object.keys(localStorage).filter(k=>k.startsWith(BookStore.signal+'.append'))")
            if point in ('after', 'unconfirmed'):
                assert restored == NEW and disk == [books, books, images, walls, None]
            else:
                expected = [*OLD[:2], 41, OLD[-1]] if point == 'armed' else OLD
                assert restored == expected and disk == old, disk


def two_saves(pw, point, large, reopen):
    """Rotate both heads before the first catalog read, with and without publication."""
    committed = point == 'unconfirmed'
    with TemporaryDirectory(prefix='tablay-x16-') as profile:
        def edit(page):
            for shade in (41, 42):
                assert page.evaluate("""async n=>{
                  state.shade=n
                  if(!save())return false
                  await configRepository.flush()
                  return saved===readDesktop() && JSON.parse(saved).shade===n
                }""", shade)
            assert page.evaluate('JSON.parse(configStore.previous()).shade') == 41

        with browser(pw, profile) as page:
            page.evaluate('large=>seed(large)', large)
            page.evaluate('prepare(true)')
            page.evaluate('point=>pause(point)', point)
            assert page.evaluate('JSON.parse(saved).schemaVersion') == (2 if large else 1)
            assert page.evaluate("""()=>Object.keys(localStorage).some(k=>
                k.startsWith(BookStore.signal+'.append.')&&k.endsWith('.pending'))""") == (point != 'armed')
            if not reopen:
                with peer(page) as other:
                    edit(other)
        if reopen:
            with browser(pw, profile) as other:
                edit(other)
        with browser(pw, profile) as page:
            expected = NEW if committed else OLD
            assert page.evaluate('snapshot()') == [*expected[:2], 42, expected[-1]]
            books, trees, images, walls, marker = page.evaluate('raw()')
            assert books == trees and len(books) == (2 if committed else 1) and marker is None
            assert len(images) == len(walls) == int(committed)
            assert not page.evaluate("Object.keys(localStorage).filter(k=>k.startsWith(BookStore.signal+'.append'))")
        print('PASS two saves', point, 'partitioned' if large else 'inline',
              'after reopen' if reopen else 'peer', flush=True)


def ownership(pw):
    with TemporaryDirectory(prefix='tablay-x5-') as profile, browser(pw, profile) as page:
        page.evaluate('seed()')
        page.evaluate('prepare(true)')
        # A reused image belongs to its original owner even when not currently
        # visible. A collision must remove the new alias, never the old bytes.
        for same in (True, False):
            page.evaluate("""async same=>{
              const tiles=Core.adapters.find(a=>a.tileMediaSync).tileMediaSync()
              const id='a'.repeat(32),canvas=document.createElement('canvas')
              const file=same?remote.assets.get('tile:'+id):await new Promise(r=>canvas.toBlob(r))
              window.owned=await tiles.stage(id,file)
            }""", same)
            old = page.evaluate('raw()')
            assert page.evaluate("fault('desktop')") == 'STALE'
            assert page.evaluate('snapshot()') == OLD
            assert page.evaluate('raw()') == old
            page.evaluate('owned.cancel()')
        with peer(page) as other:
            page.evaluate("pause('prepared')")
            _, _, images, walls, _ = page.evaluate('raw()')
            assert len(images) == len(walls) == 1
            # A different saved desktop now owns those bytes in its recovery
            # generation. Neither the failed operation nor its cleanup owns it.
            assert other.evaluate("""([id,wall])=>{
              const pins=[{card:'imageCard',media:id,size:'m'}]
              state.desktopData={tiles:JSON.stringify({groups:[{name:'peer',pins}]})}
              state.wall=wall
              if(!save())return false
              delete state.wall
              state.desktopData={}
              state.shade=41
              return save()&&JSON.parse(configStore.previous()).wall===wall
            }""", [images[0], walls[0]])
            assert page.evaluate('resume()') != 'ok'
            assert page.evaluate('[applied,profile.base.revision]') == [0, 'original']
            assert page.evaluate('raw()') == [old[0], old[1], images, walls, None]
            assert other.evaluate('snapshot()') == [*OLD[:2], 41, OLD[-1]]
        print('PASS existing image, same-key collision and another tab’s recovery generation', flush=True)


def concurrent(pw):
    with TemporaryDirectory(prefix='tablay-x5-') as profile, browser(pw, profile) as page:
        page.evaluate('seed()')
        page.evaluate('prepare()')
        with peer(page) as other:
            other.evaluate('prepare()')
            page.evaluate("pause('before')")
            other.evaluate('()=>{window.duplicate=sync()}')
            other.wait_for_function("""async()=>(await navigator.locks.query()).pending.some(
                row=>row.name===BookStore.signal+'.append')""")
            assert page.evaluate('resume()') == 'ok'
            assert other.evaluate('duplicate') == 'STALE'
            assert page.evaluate('snapshot()') == NEW
            assert other.evaluate('[profile.base.revision,applied]') == ['original', 0]
            page.evaluate('()=>{result.show();window.undo=document.querySelector("#msg button")}')
            other.evaluate("""async()=>{
              const set=Storage.prototype.setItem
              try{
                Storage.prototype.setItem=function(k,v){
                  if(k===BookStore.signal)throw new DOMException('signal','QuotaExceededError')
                  return set.call(this,k,v)
                }
                await BookStore.update(sample,{name:'edited',globalSearch:true,layouts:['directory']})
              }finally{Storage.prototype.setItem=set}
            }""")
            page.evaluate('undo.onclick()')
            assert page.evaluate('state.pages[0].name') == 'incoming'
            assert other.evaluate("""async()=>{
              const book=await BookStore.open(sample)
              return [book.name,book.globalSearch,book.layouts,JSON.stringify(book.nodes)===text]
            }""") == ['edited', True, ['directory'], True]
            print('PASS locked concurrent retry and stale undo despite a lost notification', flush=True)


def controls(pw):
    with TemporaryDirectory(prefix='tablay-x5-') as profile, browser(pw, profile) as page:
        page.evaluate('seed()')
        page.evaluate('prepare()')
        assert page.evaluate("""async()=>{
          Object.defineProperty(navigator,'locks',{value:undefined,configurable:true})
          try{return await sync()!=='ok'&&profile.base.revision==='original'}
          finally{delete navigator.locks}
        }""")
        assert page.evaluate('snapshot()') == OLD
        assert page.evaluate('sync()') == 'ok'
        assert page.evaluate("""async()=>{
          const methods=['get','getAll','getKey'],counts=[0,0,0],store=IDBObjectStore.prototype
          const originals=methods.map(method=>store[method])
          try{
            methods.forEach((method,i)=>store[method]=function(...args){
              if(this.name==='trees')counts[i]++
              return originals[i].apply(this,args)
            })
            dispatchEvent(new StorageEvent('storage',{key:BookStore.signal}))
            await BookStore.list()
            return counts
          }finally{methods.forEach((method,i)=>store[method]=originals[i])}
        }""") == [0, 0, 1]
        page.evaluate('async()=>{result.show();await document.querySelector("#msg button").onclick()}')
        assert page.evaluate('snapshot()') == OLD
        print('PASS no-lock refusal, cold catalog probes one key and reads no tree, healthy undo', flush=True)


if __name__ == '__main__':
    with sync_playwright() as playwright:
        quota(playwright)
        desktop(playwright)
        postwrite(playwright)
        ownership(playwright)
        controls(playwright)
        concurrent(playwright)
        for stage in ('before', 'after', 'prepared', 'armed', 'unconfirmed'):
            interruption(playwright, stage)
        for stage in ('armed', 'prewrite', 'unconfirmed'):
            for large in (False, True):
                for reopen in (False, True):
                    two_saves(playwright, stage, large, reopen)
