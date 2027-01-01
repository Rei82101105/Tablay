"""Exercise both v1 generations in disposable, offline Edge extension profiles."""
import argparse
import json
from pathlib import Path

from directory import ROOT, expect, open_page, sync_playwright
from wallpaper_local import wait


# A legacy desktop fixture, independent of today's default config/serializer.
# Lite has to retain the desktop data even though its editor does not use it.
V1 = json.dumps({
    'schemaVersion': 1, 'mode': 'sky', 'engine': 'google', 'clock': True, 'date': False,
    'omni': False, 'bookmarks': True, 'full': False, 'layout': 'tablet', 'custom': [],
    'page': 0, 'initialized': True, 'motion': False, 'shade': 24, 'minimal': {'searchWidth': 575},
    'home': {'uid': 'v1-page', 'part': {'0': '2'}},
    'pages': [{'uid': 'v1-page', 'name': '旧版', 'items': [
        {'uid': 'v1-site', 'name': '示例', 'url': 'https://example.invalid/one'}
    ]}]
}, ensure_ascii=False)


def records(page):
    return page.evaluate("""()=>['tablay.config.v1','tablay.config.v1.previous']
      .map(key=>localStorage.getItem(key))""")


def reload(page):
    page.reload()
    expect(page.locator('body.painted')).to_be_attached()


def seed(page, primary, previous):
    page.evaluate("""([head,backup])=>{
      const key='tablay.config.v1'
      if(backup===null)localStorage.removeItem(key+'.previous')
      else localStorage.setItem(key+'.previous',backup)
      localStorage.setItem(key,head)
    }""", [primary, previous])
    reload(page)


def engine(page, name):
    page.click('#engine')
    page.click(f'#engineRow [data-engine="{name}"]')


def check_desktop(page, engine='google'):
    data = json.loads(records(page)[0])
    assert data['mode'] == 'ice' and data['minimal']['searchWidth'] == 575
    assert data['pages'] == json.loads(V1)['pages']
    assert data['engine'] == engine
    assert page.evaluate('ready&&saved===configStore.read()&&state.engine') == engine


def legacy(page):
    seed(page, V1, None)
    check_desktop(page)
    assert records(page)[1] == V1
    first = records(page)[0]
    engine(page, 'bing')
    assert records(page)[1] == first
    check_desktop(page, 'bing')
    reload(page)
    check_desktop(page, 'bing')
    return records(page)[0], first


def fail_once(page, suffix):
    # Reject a single write, allowing the real rollback and subsequent retry.
    page.evaluate("""suffix=>{
      const original=Storage.prototype.setItem
      window.deniedWrite=false
      Storage.prototype.setItem=function(key,value){
        const match=suffix==='.size-'?key.startsWith(storeKey+suffix):key===storeKey+suffix
        if(match){
          Storage.prototype.setItem=original
          window.deniedWrite=true
          throw new DOMException('Test capacity','QuotaExceededError')
        }
        return original.call(this,key,value)
      }
    }""", suffix)


def write_failures(page, current, previous):
    seed(page, current, previous)
    before = records(page)
    assert before[0] != before[1]
    for suffix in ['.previous', '']:
        fail_once(page, suffix)
        engine(page, 'github')
        expect(page.locator('#msg')).to_contain_text('保存失败')
        assert page.evaluate('deniedWrite')
        assert records(page) == before
        check_desktop(page, 'bing')
    engine(page, 'github')
    check_desktop(page, 'github')
    assert records(page)[1] == before[0]


def stale_noop(page, ctx, url):
    # Reproduce the narrow window after the other tab commits but before
    # its storage event is handled. Even reselecting the old engine must
    # detect the stale revision. Reopen the outdated tab before trying again.
    other = ctx.new_page()
    errors = []
    other.on('pageerror', lambda e: errors.append(str(e)))
    try:
        other.add_init_script("""{
          window.addEventListener('storage',e=>{
            if(!window.deferStorage||e.key!=='tablay.config.v1')return
            e.stopImmediatePropagation()
            window.storageDeferred=true
          },true)
        }""")
        other.goto(url)
        expect(other.locator('body.painted')).to_be_attached()
        check_desktop(other, 'github')
        other.evaluate("window.deferStorage=true")
        engine(page, 'google')
        wait(other, "window.storageDeferred&&configStore.read()!==saved")
        committed = records(page)
        engine(other, 'github')
        expect(other.locator('#msg')).to_contain_text('其他页面')
        assert records(other) == committed
        reload(other)
        check_desktop(other)
        refreshed = records(other)[0]
        engine(other, 'bing')
        wait(page, "state.engine==='bing'&&saved===configStore.read()")
        assert records(page)[1] == refreshed
        check_desktop(page, 'bing')
        # A malformed update must leave the open page usable and retain the
        # last good generation for recovery in a fresh document.
        other.evaluate("localStorage.setItem(storeKey,'')")
        expect(page.locator('#msg')).to_contain_text('其他标签页')
        assert page.evaluate("state.engine==='bing'")
        engine(page, 'google')
        assert records(page) == ['', refreshed]
        assert not errors, errors
    finally:
        other.close()
    reload(page)
    check_desktop(page)


def copy_capacity(page):
    # The desktop copy must reserve enough space for its *next* automatic
    # backup before replacing either record. Keep the source for a retry.
    page.evaluate("async()=>{await view(true,'tablet');settings('bookmarks')}")
    page.click('#bookFiles')
    with page.expect_file_chooser() as picker:
        page.click('#bookPick')
    picker.value.set_files(dict(name='fixture.csv', mimeType='text/csv',
                                buffer=b'title,url\nProbe,https://example.invalid/two\n'))
    page.locator('#bookmarkPanel .bookmark input').check()
    page.click('#bookSend')
    page.locator('[data-book-layout=tablet]').check()
    before = records(page)
    fail_once(page, '.size-')
    page.click('#bookApply')
    note = page.locator('#bookmarkPanel #note')
    expect(note).to_contain_text('空间不足以保存副本和备份')
    assert page.evaluate("deniedWrite&&Core.siteSource(state,'tablet')==='local'")
    assert records(page) == before
    assert page.evaluate("!Object.keys(localStorage).some(k=>k.startsWith(storeKey+'.size-'))")
    page.click('#bookApply')
    expect(note).to_contain_text('已复制到')
    assert page.evaluate("Core.siteSource(state,'tablet').startsWith('file-')")
    assert records(page)[1] == before[0]
    assert page.evaluate("!Object.keys(localStorage).some(k=>k.startsWith(storeKey+'.size-'))")
    reload(page)
    assert page.evaluate("ready&&Core.siteSource(state,'tablet').startsWith('file-')")
    assert page.evaluate("state.pages[0].items.some(item=>item.name==='Probe')")


def recover(page, previous):
    for broken in ['{"incomplete":', '{"schemaVersion":1,"mode":"bad"}', '']:
        seed(page, broken, previous)
        # Migrating a legacy record can reorder its fields. Preserve recovery
        # bytes exactly and compare the active document as JSON.
        current, retained = records(page)
        assert retained == previous, 'Recovery lost the backup for '+repr(broken)
        assert json.loads(current) == json.loads(previous)
        expect(page.locator('#msg')).to_contain_text('已恢复上一次可用的配置')
        check_desktop(page)
    # A newer format must never be replaced by a readable older snapshot.
    for head, backup in [('{', '['), ('{"schemaVersion":2}', previous), ('{"kernelVersion":2}', previous)]:
        seed(page, head, backup)
        assert not page.evaluate('ready')
        assert records(page) == [head, backup]
        engine(page, 'bing')
        assert records(page) == [head, backup]


def interrupted_recovery(page, current, previous):
    # A one-shot fault in the *next document* allows testing startup itself,
    # including a competing write between reading and validating recovery.
    page.add_init_script("""{
      const key='tablay.config.v1',plan=sessionStorage.getItem('recovery-test')
      if(plan){
        sessionStorage.removeItem('recovery-test')
        const {race,next}=JSON.parse(plan),storage=Storage.prototype
        const read=storage.getItem,write=storage.setItem
        if(race){
          storage.getItem=function(k){
            const value=read.call(this,k)
            if(k===key+'.previous'){
              storage.getItem=read
              write.call(this,key,next)
              window.interrupted=true
            }
            return value
          }
        }else{
          storage.setItem=function(k,v){
            if(k!==key)return write.call(this,k,v)
            storage.setItem=write
            window.interrupted=true
            throw new DOMException('Test capacity','QuotaExceededError')
          }
        }
      }
    }""")
    for race in [False, True]:
        page.evaluate("plan=>sessionStorage.setItem('recovery-test',JSON.stringify(plan))",
                      {'race': race, 'next': current})
        seed(page, '{', previous)
        assert page.evaluate('window.interrupted')
        assert records(page) == [current if race else '{', previous]
        reload(page)
        check_desktop(page, 'bing' if race else 'google')


def check(pw, name, dist):
    lite = name.startswith('lite-')
    browser = name.removeprefix('lite-')
    ext = (dist/'lite' if lite else dist)/browser
    if not (ext/'manifest.json').is_file():
        raise ValueError('Build the requested extension first')
    edge = browser == 'edge'
    url = 'edge://newtab/' if edge else 'chrome://newtab/'
    with pw.chromium.launch_persistent_context(
        '', channel='msedge' if edge else 'chromium', headless=True, offline=True, reduced_motion='reduce',
        args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}']
    ) as ctx:
        page, errors = open_page(ctx, url)
        page.set_default_timeout(7500)
        current, previous = legacy(page)
        write_failures(page, current, previous)
        stale_noop(page, ctx, url)
        if not lite:
            copy_capacity(page)
        interrupted_recovery(page, current, previous)
        recover(page, previous)
        assert not errors, errors
    print(name, 'v1 store recovery OK', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('targets', nargs='*')
    parser.add_argument('--dist', type=Path, default=ROOT/'dist')
    options = parser.parse_args()
    with sync_playwright() as pw:
        for target in options.targets or ['edge', 'lite-edge']:
            check(pw, target, options.dist.resolve())
