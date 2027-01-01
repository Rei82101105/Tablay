"""A slow startup can outlive both committed configuration generations."""
import argparse
from pathlib import Path

from config_database import edit, flush
from directory import ROOT, expect, isolated, open_page, sync_playwright
from store_recovery import records
from tile_four_cards import seed


# Defer only the application's first open callback. Database reads, writes,
# cleanup and cross-document events all use real browser storage.
PAUSE_FIRST_OPEN = """(()=>{
  const open=IDBFactory.prototype.open
  let pending=true
  IDBFactory.prototype.open=function(name,...args){
    const request=open.call(this,name,...args)
    if(pending&&name==='tablay.config.parts'){
      pending=false
      Object.defineProperty(request,'onsuccess',{set(handler){
        request.addEventListener('success',e=>{
          window.resumeDesktopRead=()=>handler.call(request,e)
        },{once:true})
      }})
    }
    return request
  }
})()"""


def check(ctx, url):
    writer, errors = open_page(ctx, url)
    seed(writer, size='m', rows=64)
    first = flush(writer)['parts']['desktopData:tiles']
    reader = ctx.new_page()
    reader.on('pageerror', lambda error: errors.append(str(error)))
    reader.set_default_timeout(6500)
    reader.add_init_script(PAUSE_FIRST_OPEN)
    reader.goto(url)
    reader.wait_for_function("typeof window.resumeDesktopRead==='function'")
    assert not reader.evaluate('ready')
    for columns in (3, 2):
        assert edit(writer, columns)
        flush(writer)
    assert writer.evaluate('async id=>!(await createConfigDatabase().get([id])).get(id)', first)
    expected = records(writer)
    reader.evaluate('resumeDesktopRead()')
    expect(reader.locator('body.painted')).to_be_attached()
    assert reader.evaluate('ready'), reader.locator('#msg').text_content()
    reader.wait_for_function("""()=>saved===readDesktop()&&state.pages[0].items.length===512&&
         JSON.parse(state.desktopData.tiles).columns===2""")
    assert records(reader) == expected
    assert not errors, errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('dist', nargs='?', type=Path, default=ROOT / 'dist')
    parser.add_argument('--targets', nargs='+', default=['extension'])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in args.targets:
            with isolated(pw, target, args.dist.resolve()) as (ctx, url):
                check(ctx, url)
                print(target, 'caught up after two commits during startup')
