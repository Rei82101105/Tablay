"""Real backup UI in disposable browser contexts, with deterministic out-of-order reads."""
import json
import sys
from directory import ROOT, expect, isolated, open_page, sync_playwright


def export(p):
    p.evaluate("settings('data')")
    with p.expect_download() as download:
        p.click('#export')
    return json.loads(download.value.path().read_text(encoding='utf-8'))


def choose(p, data, name='backup.json'):
    p.set_input_files('#backup', dict(name=name, mimeType='application/json',
                                     buffer=json.dumps(data, ensure_ascii=False).encode()))


def delayed_file(p):
    data = export(p)
    p.evaluate("""()=>{
      const original=File.prototype.text
      File.prototype.text=function(){
        if(this.name!=='slow.json')return original.call(this)
        return new Promise(resolve=>window.finishReading=()=>resolve(original.call(this)))
      }
    }""")
    data['minimal']['searchWidth'] = 550
    choose(p, data, 'slow.json')
    p.wait_for_function("typeof finishReading==='function'")
    expect(p.locator('#import')).to_have_attribute('aria-busy','true')
    data['minimal']['searchWidth'] = 725
    choose(p, data)
    expect(p.locator('#apply')).to_be_visible()
    p.evaluate("async()=>{await finishReading();await new Promise(requestAnimationFrame)}")
    expect(p.locator('.restoreFile')).to_have_text('backup.json')
    expect(p.locator('#import')).not_to_have_attribute('aria-busy','true')
    p.click('#apply')
    expect(p.locator('#modal')).to_be_hidden()
    assert p.evaluate('state.minimal.searchWidth') == 725

    # Closing or replacing the data page invalidates a pending file.
    p.evaluate("settings('data');window.finishReading=null")
    choose(p, data, 'slow.json')
    p.wait_for_function("typeof finishReading==='function'")
    p.evaluate("settings('search')")
    p.evaluate("async()=>{await finishReading();await new Promise(requestAnimationFrame)}")
    expect(p.locator('#modal')).to_be_hidden()
    expect(p.locator('#studioTitle')).to_have_text('基础搜索')


def feedback(p,full):
    data=export(p)
    expect(p.locator('#savedLabel')).to_contain_text('Tablay.json')
    old=p.evaluate('saved')
    if full:
        choose(p,{'format':'tablay-plugin-selection','version':1,'plugins':['full']},'Tablay-plugins.json')
        expect(p.locator('#modal')).to_contain_text('安装清单')
        expect(p.locator('#modal')).to_contain_text('Tablay.json')
        p.click('#close')
    p.set_input_files('#backup',dict(name='broken.json',mimeType='application/json',
                      buffer=b'{"private-data": missing}'))
    expect(p.locator('#modal')).to_contain_text('JSON')
    expect(p.locator('#modal')).not_to_contain_text('private-data')
    assert p.evaluate('saved')==old
    with p.expect_file_chooser() as event:
        p.get_by_role('button',name='重新选择文件').click()
    event.value.set_files(dict(name='second.json',mimeType='application/json',buffer=json.dumps(data).encode()))
    expect(p.locator('.restoreFile')).to_have_text('second.json')
    expect(p.locator('#apply')).to_be_enabled()
    p.keyboard.press('Escape')
    expect(p.locator('#modal')).to_be_hidden()
    assert p.evaluate('saved')==old


def delayed_restore(p):
    """A slow add-on must not attach the import's undo to a newer edit."""
    data=export(p)
    assert data.get('omniBackup')
    old=p.evaluate('saved')
    width=677
    data['minimal']['searchWidth']=width
    p.evaluate("""()=>{
      const original=TablayOmni
      window.TablayOmni={...original,async restoreBackup(...args){
        const result=await original.restoreBackup(...args)
        await new Promise(resolve=>window.finishRestore=resolve)
        return result
      }}
      window.resetRestore=()=>{window.TablayOmni=original;delete window.finishRestore}
    }""")
    try:
        for edit in (False,True):
            p.evaluate("settings('data')")
            choose(p,data)
            p.click('#apply')
            p.wait_for_function("typeof window.finishRestore==='function'")
            assert p.evaluate('state.minimal.searchWidth')==width
            if edit:
                p.keyboard.press('Escape')
                expect(p.locator('#modal')).to_be_hidden()
                p.locator('#studioContent [data-toggle=allowRepeats]').click()
                p.click('#studioClose')
                newer=p.evaluate('saved')
                assert json.loads(newer)['allowRepeats']!=data['allowRepeats']
            p.evaluate("""async()=>{
              window.finishRestore()
              delete window.finishRestore
              await new Promise(requestAnimationFrame)
            }""")
            undo=p.locator('#msg button')
            if not edit:
                expect(undo).to_have_text('撤销')
                undo.click()
                p.wait_for_function("raw=>saved===raw",arg=old)
            else:
                if undo.is_visible():
                    undo.click()
                assert p.evaluate("""version=>saved===version&&readDesktop()===version&&
                  state.allowRepeats===JSON.parse(version).allowRepeats""",newer)
                expect(undo).not_to_be_visible()
    finally:
        p.evaluate("window.resetRestore();delete window.resetRestore")


def restore_clock(p):
    p.evaluate("settings('clock')")
    p.uncheck('#studioContent [data-toggle=date]')
    p.check('#studioContent [data-toggle=seconds]')
    data = export(p)
    p.evaluate("settings('plugins')")
    p.click('[data-uninstall=clock]')
    p.click('[data-confirm-remove=clock]')
    expect(p.locator('[data-install=clock]')).to_be_visible()
    p.evaluate("settings('data')")
    choose(p, data)
    p.click('#apply')
    expect(p.locator('#modal')).to_be_hidden()
    assert p.evaluate("state.uninstalled.includes('clock') && !state.clock && !state.date")
    p.evaluate("settings('plugins')")
    p.click('[data-install=clock]')
    toggle = p.locator('#studioContent [data-toggle=clock]')
    expect(toggle).to_be_visible()
    expect(toggle).not_to_be_checked()
    toggle.click()
    p.wait_for_function('state.clock')
    p.reload()
    p.wait_for_selector('body.painted')
    assert p.evaluate('[state.clock,state.date,state.seconds]') == [True,False,True]


def failed_read(p):
    # File pages store the config in this temporary context only.
    raw = p.evaluate("""()=>{
      const clone=JSON.parse(localStorage.getItem(storeKey))
      clone.schemaVersion=2
      const raw=JSON.stringify(clone)
      localStorage.setItem(storeKey,raw)
      return raw
    }""")
    p.reload()
    p.wait_for_selector('body.painted')
    assert not p.evaluate('ready')
    downloads = []
    p.on('download', lambda d: downloads.append(d.suggested_filename))
    p.evaluate("settings('data')")
    p.click('#export')
    expect(p.locator('#savedLabel')).to_contain_text('无法导出')
    assert p.evaluate('localStorage.getItem(storeKey)') == raw
    assert not downloads


if __name__ == '__main__':
    with sync_playwright() as pw:
        for target in sys.argv[1:] or ['edge','lite-edge','via']:
            lite=target.startswith('lite-')
            root=ROOT/'dist'
            with isolated(pw,target.removeprefix('lite-'),root/'lite' if lite else root) as (ctx,url):
                p, errors = open_page(ctx, url)
                p.set_default_timeout(8000)
                feedback(p,not lite)
                delayed_file(p)
                if not lite and target!='via':
                    delayed_restore(p)
                if not lite:
                    restore_clock(p)
                if 'extension' not in target:
                    failed_read(p)
                assert not errors, errors
                print(target,'backup safety OK')
