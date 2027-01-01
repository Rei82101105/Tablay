"""Offline cross-tab recovery, modal conflicts and stale layout undo."""
import argparse
from pathlib import Path

from config_database import flush, second
from directory import ROOT, expect, isolated, open_page, sync_playwright
from partition_startup_race import PAUSE_FIRST_OPEN
from store_recovery import records, reload


DENY_FIRST_READ = """(()=>{
  const open=IDBFactory.prototype.open
  IDBFactory.prototype.open=function(name,...args){
    if(name==='tablay.config.parts'){
      IDBFactory.prototype.open=open
      throw new DOMException('Interrupted first read','InvalidStateError')
    }
    return open.call(this,name,...args)
  }
})()"""


def fixture(ctx, url):
    writer, errors = open_page(ctx, url)
    # Exercise the same durable v2 head in Full and in a standalone kernel
    # preserving a larger installation's opaque desktop data.
    writer.evaluate("""async()=>{
      const data={...configRepository.value(saved),motion:false,shade:21,
        desktopData:{tiles:JSON.stringify({name:'test'.repeat(6200)})}}
      const shape={fields:['pages'],groups:['desktopData'],text:'desktopData'}
      const {next,writes}=ConfigBlocks.plan(ConfigBlocks.split(data,shape),null,Core.uid)
      await createConfigDatabase().put(writes)
      localStorage.setItem(storeKey,next.raw)
    }""")
    reload(writer)
    flush(writer)
    assert writer.evaluate("ready&&state.shade===21&&!state.motion")
    return writer, errors


def check(ctx, url):
    writer, errors = fixture(ctx, url)
    original = records(writer)
    blocked = second(ctx, url, errors, DENY_FIRST_READ)
    assert not blocked.evaluate('ready')
    expect(blocked.locator('#msg')).to_contain_text('原数据已保留')
    blocked.evaluate("settings('home')")
    toggle = blocked.locator('#studio [data-toggle=motion]')
    initial = toggle.is_checked()
    toggle.click()
    expect(blocked.locator('#savedLabel')).to_contain_text('无法保存')
    assert toggle.is_checked() == initial
    assert records(writer) == original

    # Leave the failed tab open. Only a valid, newly published revision
    # should make the page writable and remove its prior failure notice.
    assert writer.evaluate("()=>{state.shade=31;return draw()}")
    blocked.wait_for_function("()=>ready&&saved===configStore.read()&&state.shade===31")
    expect(toggle).not_to_be_checked()
    expect(blocked.locator('.settingNotice')).to_be_hidden()
    toggle.click()
    expect(toggle).to_be_checked()
    expect(blocked.locator('#savedHint')).to_have_text('已保存')
    writer.wait_for_function("()=>state.motion&&saved===configStore.read()")
    flush(blocked)
    reopened = second(ctx, url, errors)
    assert reopened.evaluate("""()=>ready&&state.motion&&state.shade===31&&
      configRepository.value(saved).desktopData.tiles===JSON.stringify({name:'test'.repeat(6200)})""")
    assert not errors, errors


def modal_race(ctx, url):
    writer, errors = fixture(ctx, url)
    reader = second(ctx, url, errors)
    reader.set_default_timeout(5500)
    assert reader.evaluate("""()=>{
      const before=LayoutHistory.capture()
      state.minimal.searchWidth=590
      if(!draw())return false
      LayoutHistory.record(before)
      return !$('#layoutUndo').disabled
    }""")
    writer.wait_for_function("()=>state.minimal.searchWidth===590&&saved===configStore.read()")
    # The editor opens *after* the storage event, while the database (Lite)
    # or the first local site catalogue (Full) is still loading.
    if reader.evaluate('!!Core.lite'):
        reader.evaluate("""()=>{
          const start=IDBDatabase.prototype.transaction
          IDBDatabase.prototype.transaction=function(table,mode,...args){
            const tx=start.call(this,table,mode,...args)
            if(this.name==='tablay.config.parts'&&mode==='readonly'){
              IDBDatabase.prototype.transaction=start
              Object.defineProperty(tx,'oncomplete',{set(done){
                tx.addEventListener('complete',e=>window.finishRead=()=>done.call(tx,e),{once:true})
              }})
            }
            return tx
          }
        }""")
        assert writer.evaluate("""async()=>{
          const data=Core.serialize(state)
          data.engineOptions.push({id:'option-'+Core.uid(),name:'SYNC',url:'https://sync.invalid/?q=%s'})
          data.desktopData={tiles:JSON.stringify({name:'next'.repeat(6200)})}
          const next=Core.validate(data)
          return configRepository.withStaged(saved,Core.serialize(next),token=>{
            state=next
            return commitView(paint,undefined,token)
          })
        }""")
    else:
        reader.evaluate("""()=>{
          const append=HTMLHeadElement.prototype.append
          HTMLHeadElement.prototype.append=function(...args){
            const script=args.find(el=>el?.tagName==='SCRIPT'&&el.src.endsWith('/catalog.js'))
            if(!script)return append.apply(this,args)
            HTMLHeadElement.prototype.append=append
            window.finishRead=()=>new Promise(done=>{
              script.addEventListener('load',()=>done(),{once:true})
              append.apply(this,args)
            })
          }
        }""")
        writer.evaluate("""async()=>{
          state.engineOptions.push({id:'option-'+Core.uid(),name:'SYNC',url:'https://sync.invalid/?q=%s'})
          await view(true,'directory')
        }""")
    reader.wait_for_function("()=>typeof window.finishRead==='function'")
    reader.click('#engine')
    reader.click('#manageEngines')
    reader.evaluate("async()=>{await finishRead();await new Promise(done=>setTimeout(done))}")
    latest = records(writer)
    assert reader.evaluate("dlg.open&&saved!==configStore.read()&&!state.engineOptions.some(e=>e.name==='SYNC')")
    reader.locator('#quickEngines button[aria-label^="下移"]').first.click()
    expect(reader.locator('#modal [data-write-error]')).to_contain_text('其他页面已修改')
    assert not reader.evaluate("LayoutHistory.step()")
    assert records(reader) == latest
    assert writer.evaluate("()=>{state.shade=37;return draw()}")
    reader.click('#close')
    reader.wait_for_function("""()=>saved===configStore.read()&&state.shade===37&&
        state.engineOptions.some(e=>e.name==='SYNC')""")
    assert not reader.evaluate("LayoutHistory.step()")
    reopened = second(ctx, url, errors)
    assert reopened.evaluate("""()=>ready&&state.shade===37&&state.minimal.searchWidth===590&&
        state.engineOptions.some(e=>e.name==='SYNC')""")
    assert not errors, errors


def cleared_during_startup(ctx, url):
    writer, errors = fixture(ctx, url)
    reader = ctx.new_page()
    reader.set_default_timeout(6000)
    reader.on('pageerror', lambda error: errors.append(str(error)))
    reader.add_init_script(PAUSE_FIRST_OPEN)
    reader.goto(url)
    reader.wait_for_function("()=>typeof window.resumeDesktopRead==='function'")
    # Remove only this synthetic extension fixture's two heads. The slow
    # reader can still finish reading all the old blocks from its database.
    writer.evaluate("""()=>{
      localStorage.removeItem(storeKey+'.previous')
      localStorage.removeItem(storeKey)
    }""")
    writer.evaluate("settings('home')")
    writer.locator('#studio [data-toggle=motion]').click()
    expect(writer.locator('#savedLabel')).to_contain_text('其他页面已修改')
    assert records(writer) == [None, None]
    reader.evaluate('resumeDesktopRead()')
    expect(reader.locator('body.painted')).to_be_attached()
    for page in (reader, second(ctx, url, errors)):
        assert page.evaluate("""()=>ready&&saved===configStore.read()&&
            state.shade===Core.initial().shade&&
            !configRepository.value(saved).desktopData?.tiles?.includes('test'.repeat(100))""")
    assert not errors, errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    parser.add_argument('targets', nargs='*', default=['extension', 'lite-extension'])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            dist = args.dist.resolve()
            if target.startswith('lite-'):
                dist /= 'lite'
            for case in (check, modal_race, cleared_during_startup):
                with isolated(pw, target.removeprefix('lite-'), dist) as (ctx, url):
                    case(ctx, url)
            print(target, 'write recovery, modal conflicts, stale undo and cleared startup OK', flush=True)
