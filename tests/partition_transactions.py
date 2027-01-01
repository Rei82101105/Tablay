"""Two temporary extension tabs use real Web Locks, IDB transactions and recovery journals."""
import argparse
from pathlib import Path

from config_database import flush, second
from directory import ROOT, open_page, sync_playwright
from store_recovery import fail_once, records


def prepare(page):
    # Capture the scheduled idle callback. Pause only at real transaction
    # boundaries, with a deadline so a failed handshake cannot hang the test.
    page.evaluate("""()=>{
      const db=createConfigDatabase(), maintenance=createConfigMaintenance()
      if(!maintenance)throw Error('Web Locks required')
      const tx=window.txProbe={db,orphan:'a'.repeat(32)+'-1'}
      tx.reader=(overrides={})=>createConfigRepository(configStore,{
        storage:()=>localStorage,model:ConfigBlocks,shape:workspaceSchema,uid:Core.uid,
        database:{...db,...overrides},maintenance:{...maintenance,idle:f=>tx.sweep=f}
      })
      tx.open=async overrides=>{
        const repo=tx.reader(overrides)
        repo.accept(await repo.open(configStore.read()))
        await repo.flush()
        return repo
      }
      tx.pause=run=>{
        const start=Promise.withResolvers(),gate=Promise.withResolvers()
        const timeout=AbortSignal.timeout(10000)
        timeout.onabort=()=>{start.reject(timeout.reason);gate.resolve()}
        const result=run(value=>{start.resolve(value);return gate.promise})
        tx.resume=()=>{timeout.onabort=null;gate.resolve();return result}
        return Promise.race([start.promise,result.then(()=>{throw Error('Expected a pause')})])
      }
    }""")


def generations(page):
    # A fresh reader cannot use either tab's in-memory block cache.
    return page.evaluate("""async()=>{
      const repo=txProbe.reader()
      const read=async raw=>(await repo.open(raw)).data.desktopData.active
      return [await read(configStore.read()),await read(configStore.previous())]
    }""")


def rejected_import(writer, cleaner):
    before = records(writer)
    cleaner.evaluate("async()=>{await txProbe.db.put(new Map([[txProbe.orphan,'abandoned']]));await txProbe.open()}")
    pending = writer.evaluate("""()=>txProbe.pause(async pause=>{
      const repo=await txProbe.open({async put(batch){
        await txProbe.db.put(batch)
        await pause([...batch.keys()])
      }})
      const doc=repo.value(saved)
      doc.desktopData.active='unpublished'
      try {
        return await repo.withStaged(saved,doc,stage=>{
          if(!stage)throw Error('Failed to prewrite')
          return repo.commit(saved,()=>doc,undefined,undefined,stage)
        })
      } catch(error) {
        if(error.name!=='QuotaExceededError')throw error
        await repo.flush()
        return false
      }
    })""")
    assert pending
    cleaner.evaluate("txProbe.sweep()")
    assert cleaner.evaluate("""async ids=>{
      const keys=await txProbe.db.keys()
      return [...ids,txProbe.orphan].every(key=>keys.includes(key))
    }""", pending), 'A sweep ran while the other tab held the staging lock'
    fail_once(writer, '')
    assert writer.evaluate("txProbe.resume()") is False
    assert writer.evaluate('window.deniedWrite')
    assert records(writer) == before
    assert not set(pending).intersection(writer.evaluate('txProbe.db.keys()'))
    assert generations(cleaner) == ['B', 'A']


def race_sweep(writer, cleaner):
    assert cleaner.evaluate("""()=>txProbe.pause(async pause=>{
      await txProbe.open({async keys(){
        const keys=await txProbe.db.keys()
        await pause(keys.includes(txProbe.orphan))
        return keys
      }})
      await txProbe.sweep()
    })""")
    write_pair(writer, ['C', 'D'])
    cleaner.evaluate("txProbe.resume()")
    assert generations(cleaner) == ['D', 'C']
    assert cleaner.evaluate("async()=>(await txProbe.db.keys()).includes(txProbe.orphan)")
    cleaner.evaluate("async()=>{await txProbe.open();await txProbe.sweep()}")
    assert not cleaner.evaluate("async()=>(await txProbe.db.keys()).includes(txProbe.orphan)")
    assert generations(writer) == ['D', 'C']


def write_pair(page, pair):
    assert page.evaluate("""pair=>{
      for(const active of pair){
        state.desktopData={proof:' '.repeat(18000),active}
        if(!save())return false
      }
      return true
    }""", pair)
    flush(page)


def abort_transfer(page, ctx, url, errors):
    # Abort the transaction after the put request succeeds. Only oncomplete
    # can acknowledge durability and permit removal of the synchronous journal.
    assert page.evaluate("""async()=>{
      const put=IDBObjectStore.prototype.put
      let aborted
      IDBObjectStore.prototype.put=function(value,key){
        const request=put.call(this,value,key),tx=this.transaction
        if(tx.db.name==='tablay.config.parts'&&this.name==='blocks')
          request.addEventListener('success',()=>{aborted=key;tx.abort()},{once:true})
        return request
      }
      try {
        state.desktopData={...state.desktopData,active:'E'}
        if(!save())return false
        await configRepository.flush()
      } finally { IDBObjectStore.prototype.put=put }
      return !!aborted && localStorage.getItem(storeKey+'.pending.'+aborted)==='E' &&
        !(await txProbe.db.keys()).includes(aborted)
    }""")
    page.close()
    fresh = second(ctx, url, errors)
    assert fresh.evaluate("ready&&state.desktopData.active==='E'")
    flush(fresh)
    prepare(fresh)
    assert generations(fresh) == ['E', 'D']


def check(pw, browser, dist):
    ext = dist / browser
    if browser not in ('edge', 'chrome') or not (ext / 'manifest.json').is_file():
        raise ValueError('Build the requested Full extension first')
    edge = browser == 'edge'
    with pw.chromium.launch_persistent_context(
        '', channel='msedge' if edge else 'chromium', headless=True, offline=True, reduced_motion='reduce',
        args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}']
    ) as ctx:
        url = 'edge://newtab/' if edge else 'chrome://newtab/'
        writer, errors = open_page(ctx, url)
        write_pair(writer, ['A', 'B'])
        cleaner = second(ctx, url, errors)
        prepare(writer)
        prepare(cleaner)
        rejected_import(writer, cleaner)
        race_sweep(writer, cleaner)
        cleaner.close()
        abort_transfer(writer, ctx, url, errors)
        assert not errors, errors
        print(browser, 'staging lock, rollback, concurrent sweep and transaction abort/replay OK', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('targets', nargs='*', default=['edge', 'chrome'])
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    options = parser.parse_args()
    with sync_playwright() as pw:
        for target in options.targets:
            check(pw, target, options.dist.resolve())
