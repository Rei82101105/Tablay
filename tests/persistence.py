"""Offline integration cases. Use a disposable extension profile, never personal data."""
import json
from playwright.sync_api import sync_playwright, expect
from integration import isolated, ROOT


def run(ctx, url):
    errors = []
    def loaded(p):
        # Large v2 restores can finish after navigation. Wait on the rendered
        # document without repeatedly evaluating strings under extension CSP.
        expect(p.locator('body.painted')).to_be_attached()
        assert p.evaluate('ready'), p.locator('#msg').text_content()

    def new():
        p = ctx.new_page()
        p.set_default_timeout(5000)
        p.on('pageerror', lambda error: errors.append(str(error)))
        p.goto(url)
        loaded(p)
        return p

    a = new()
    a.evaluate('view(true)')
    b = new()
    def edit(p, value):
        p.evaluate('editItem(current(),current().items[0])')
        p.fill('#title', value)

    edit(b, 'Edited')
    a.evaluate('state.shade=28;draw()')
    b.click('#ok')
    expect(b.locator('dialog[open] #ok')).to_have_count(0)
    b.reload()
    loaded(b)
    assert b.evaluate('[current().items[0].name,state.shade]') == ['Edited',28]
    a.wait_for_function("current().items[0].name==='Edited'")
    edit(b,'B')
    edit(a,'A')
    a.click('#ok')
    b.click('#ok')
    expect(b.locator('#title')).to_have_value('B')
    expect(b.locator('#error')).to_contain_text('其他')
    assert b.evaluate('JSON.parse(localStorage.getItem(storeKey)).pages[0].items[0].name')=='A'
    b.keyboard.press('Escape')
    b.wait_for_function("current().items[0].name==='A'")
    edit(b,'retry')
    b.evaluate("""() => {
      window.realSet=Storage.prototype.setItem
      Storage.prototype.setItem=function(k,v){
        if(k===storeKey)throw new DOMException('full','QuotaExceededError')
        return realSet.call(this,k,v)
      }
    }""")
    b.click('#ok')
    expect(b.locator('#title')).to_have_value('retry')
    expect(b.locator('#error')).to_contain_text('失败')
    assert b.evaluate("current().items[0].name==='A' && !document.querySelector('#msg:not([hidden]) button')")
    b.evaluate("() => { Storage.prototype.setItem=realSet }")
    b.click('#ok')
    a.wait_for_function("current().items[0].name==='retry'")
    a.evaluate('state.shade=31;draw()')
    b.wait_for_function('state.shade===31')
    assert not b.locator('#msg button').is_visible()
    a.close()

    b.evaluate("settings('data')")
    b.evaluate("""()=>{
      state.pages[0].items=Array.from({length:500},(_,i)=>({uid:Core.uid(),name:'例子'+i,url:'https://example.org/'+i+'/'+'x'.repeat(6000)}))
      state.pages[0].items.push({uid:Core.uid(),name:'文件夹',items:[{uid:Core.uid(),name:'A',url:'https://example.org/abc'}]})
      state.engine='bing'
      state.home={uid:state.pages[0].uid,part:1}
      state.onlineIcons=true
      state.bg='data:image/jpeg;base64,YQ=='
    }""")
    with b.expect_download() as download:
        b.click('#export')
    payload=download.value.path().read_bytes()
    assert len(payload)>3000000 and 'bg' not in json.loads(payload)
    b.evaluate("""() => {state=Core.initial(); state.onlineIcons=false; draw()}""")
    original=b.evaluate("localStorage.getItem(storeKey)")
    def select(data):
        b.set_input_files('#backup',dict(name='test.json',mimeType='application/json',buffer=data))
    select(payload)
    expect(b.locator('#apply')).to_be_visible()
    b.keyboard.press('Escape')
    assert b.evaluate("localStorage.getItem(storeKey)") == original
    select(b'{')
    expect(b.locator('#modal')).to_contain_text('未改变')
    b.keyboard.press('Escape')
    select(payload)
    b.evaluate("""() => {
        Storage.prototype.setItem=function(k,v){
            if(k===storeKey)throw new DOMException('full','QuotaExceededError')
            return realSet.call(this,k,v)
        }
    }""")
    b.click('#apply')
    expect(b.locator('#modal')).to_contain_text('保存失败')
    assert b.evaluate("localStorage.getItem(storeKey)") == original
    b.evaluate("() => { Storage.prototype.setItem=realSet }")
    b.click('#apply')
    # A click starts the async import. Reload only after the transaction
    # has committed, and check both live and persisted state.
    expect(b.locator('#modal')).to_be_hidden()
    expect(b.locator('#msg button')).to_have_text('撤销')
    assert b.evaluate('[current().items.length,current().items[499].name,state.home.part]')==[501,'例子499',1]
    b.reload()
    loaded(b)
    assert b.evaluate('[current().items.length,current().items[499].name,state.home.part]')==[501,'例子499',1]
    for key in ['pages','engine','home','uninstalled','full','omni']:
        assert b.evaluate('key=>state[key]',key)==json.loads(payload)[key],key
    assert not b.evaluate('state.onlineIcons')
    b.evaluate("""() => {
      const next=Core.initial()
      next.uninstalled=['future-plugin']
      localStorage.setItem(storeKey, JSON.stringify(next))
    }""")
    b.reload()
    expect(b.locator('#msg')).to_contain_text('请更新')
    assert b.evaluate("JSON.parse(localStorage.getItem(storeKey)).uninstalled")==['future-plugin']
    assert not errors,errors
    print('Concurrent edit, same-item conflict, quota retry, stale undo, large download and restore OK')


if __name__ == '__main__':
    with sync_playwright() as pw, isolated(pw,'extension',ROOT/'dist') as (ctx,url):
        run(ctx,url)
