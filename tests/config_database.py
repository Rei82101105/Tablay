"""Durable local configuration in disposable, offline browser extensions."""
import argparse
import json
from pathlib import Path
from directory import ROOT, expect, open_page, sync_playwright
from store_recovery import records, reload
from tile_four_cards import seed


def flush(page):
    return page.evaluate("""async()=>{
      await configRepository.flush()
      const head=JSON.parse(saved), parts=head.tablayStorage.parts
      const disk=await createConfigDatabase().get(parts.map(([,id])=>id))
      if(!parts.every(([name,id,size,check])=>disk.get(id)?.length===size&&
             ConfigBlocks.checksum(name,disk.get(id))===check))throw Error('missing after flush')
      if(Object.keys(localStorage).some(k=>k.startsWith(storeKey+'.pending.')))throw Error('pending after flush')
      return {head:saved.length,parts:Object.fromEntries(parts.map(([name,id])=>[name,id]))}
    }""")


def second(ctx, url, errors, script=None):
    p = ctx.new_page()
    p.set_default_timeout(12000)
    p.on('pageerror', lambda e: errors.append(str(e)))
    if script:
        p.add_init_script(script)
    p.goto(url)
    expect(p.locator('body.painted')).to_be_attached()
    return p


def edit(p, columns):
    return p.evaluate("""n=>{
      const before=state.desktopData
      const doc=JSON.parse(before.tiles)
      doc.columns=n
      state.desktopData={...before,tiles:JSON.stringify(doc)}
      return commitView(()=>{},before)
    }""", columns)


def matches(p, columns):
    p.wait_for_function("""n=>ready&&saved===readDesktop()&&state.pages[0].items.length===5000&&
        JSON.parse(state.desktopData.tiles).columns===n""", arg=columns)


def migration(p):
    seed(p, size='m', rows=625)
    flush(p)
    # Put an actual old-format document back in place before the next startup.
    size = p.evaluate("""()=>{
      const legacy=encodeConfig(configRepository.value(saved))
      localStorage.setItem(storeKey,legacy)
      localStorage.removeItem(storeKey+'.previous')
      return legacy.length
    }""")
    reload(p)
    matches(p, 4)
    props = flush(p)
    assert size > 200000 and props['head'] < size * .03, (size, props['head'])
    assert p.evaluate("""()=>configRepository.value(saved).pages[0].items.length===5000 &&
        JSON.parse(saved).schemaVersion===2&&!saved.includes('.invalid/')""")
    return size, props['head']


def concurrent(p, ctx, url, errors):
    tab = second(ctx, url, errors)
    matches(tab, 4)
    first = flush(p)
    assert edit(p, 3)
    matches(tab, 3)
    after = flush(p)
    changed = [k for k,v in first['parts'].items() if after['parts'][k] != v]
    assert changed == ['desktopData:tiles'], changed
    assert edit(tab, 4)
    matches(p, 4)
    flush(tab)
    tab.close()
    reload(p)
    matches(p, 4)


def quota(p):
    for reject in ('pending', 'primary'):
        before = records(p)
        p.evaluate("""reject=>{
           const assign=Storage.prototype.setItem
           Storage.prototype.setItem=function(k,v){
             if(reject==='pending'?k.startsWith(storeKey+'.pending.'):k===storeKey){
               Storage.prototype.setItem=assign
               throw new DOMException('test write denied','QuotaExceededError')
             }
             return assign.call(this,k,v)
           }
        }""", reject)
        assert not edit(p, 3)
        matches(p, 4)
        assert records(p) == before
        flush(p)


def shutdown(p, ctx, url, errors):
    # Simulate termination with the asynchronous write still in flight.
    p.evaluate("""()=>{
      const open=IDBDatabase.prototype.transaction
      IDBDatabase.prototype.transaction=function(table,mode,...args){
        if(this.name==='tablay.config.parts'&&mode==='readwrite')
          throw new DOMException('test transaction interrupted','InvalidStateError')
        return open.call(this,table,mode,...args)
      }
    }""")
    assert edit(p, 3)
    assert p.evaluate("""async()=>{
      await configRepository.flush()
      return Object.keys(localStorage).some(k=>k.startsWith(storeKey+'.pending.'))
    }""")
    p.close()
    p = second(ctx, url, errors)
    matches(p, 3)
    flush(p)
    reload(p)
    matches(p, 3)
    return p


def unavailable(p, ctx, url, errors):
    before = records(p)
    blocked = second(ctx, url, errors, """(()=>{
      const open=IDBFactory.prototype.open
      IDBFactory.prototype.open=function(name,...args){
        if(name==='tablay.config.parts')throw new DOMException('test blocked','InvalidStateError')
        return open.call(this,name,...args)
      }
    })()""")
    assert not blocked.evaluate('ready')
    expect(blocked.locator('#msg')).to_contain_text('原数据已保留')
    assert records(blocked) == before
    blocked.close()


def catalog_unavailable(p, ctx, url, errors):
    # Missing extension assets must not misclassify a valid head as corrupt.
    before = records(p)
    assert before[1] and before[1] != before[0]
    blocked = second(ctx, url, errors, """(()=>{
      const append=HTMLHeadElement.prototype.append
      HTMLHeadElement.prototype.append=function(...args){
        const script=args.find(el=>el?.tagName==='SCRIPT'&&el.src.endsWith('/catalog.js'))
        if(script){
          queueMicrotask(()=>script.onerror?.(new Event('error')))
          return
        }
        return append.apply(this,args)
      }
    })()""")
    assert not blocked.evaluate('ready')
    expect(blocked.locator('#msg')).to_contain_text('暂时无法加载网站资源')
    assert records(blocked) == before
    blocked.close()


def corrupt(p):
    assert edit(p, 4)
    current = flush(p)
    backup = records(p)[1]
    key = current['parts']['desktopData:tiles']
    p.evaluate("""async key=>{
       const db=createConfigDatabase()
       const text=(await db.get([key])).get(key)
       const other=text.replace('"columns":4','"columns":2')
       if(text===other)throw Error('bad fixture')
       await db.put(new Map([[key,other]]))
    }""", key)
    reload(p)
    expect(p.locator('#msg')).to_contain_text('已恢复上一次可用的配置')
    matches(p, 3)
    assert json.loads(records(p)[0]) == json.loads(backup)
    flush(p)


def check(pw, name, dist):
    ext = dist / name
    if not (ext / 'manifest.json').is_file():
        raise ValueError('Build the extension first')
    edge = name == 'edge'
    url = 'edge://newtab/' if edge else 'chrome://newtab/'
    with pw.chromium.launch_persistent_context(
        '', channel='msedge' if edge else 'chromium', headless=True, offline=True, reduced_motion='reduce',
        args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}']
    ) as ctx:
        p, errors = open_page(ctx, url)
        p.set_default_timeout(12000)
        size, head = migration(p)
        concurrent(p, ctx, url, errors)
        quota(p)
        p = shutdown(p, ctx, url, errors)
        unavailable(p, ctx, url, errors)
        catalog_unavailable(p, ctx, url, errors)
        corrupt(p)
        assert not errors, errors
        print(name, '5000 links, v1 units', size, 'v2 head units', head,
              'tabs, quota, journal replay, I/O denial, integrity, recovery OK', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('targets', nargs='*')
    parser.add_argument('--dist', type=Path, default=ROOT / 'dist')
    options = parser.parse_args()
    with sync_playwright() as pw:
        for target in options.targets or ['edge','chrome']:
            check(pw, target, options.dist.resolve())
