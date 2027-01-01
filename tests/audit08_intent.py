"""Offline search races on the built Full and Lite extensions. Run after npm run build."""
from datetime import datetime, timedelta, timezone

from directory import ROOT, isolated, open_page, sync_playwright


# Do not cooperate with abort: the consumer must reject even a parsed stale response.
STUB = """full=>{
  const origin='https://suggestqueries.google.com/*', consent='tablay.suggestions.provider'
  const listeners=new Set()
  const a=window.audit={
    version:0, requests:[], local:[], sent:[], granted:true, listeners,
    revoke(pattern=origin){
      a.granted=false
      for(const notify of [...listeners])notify({origins:[pattern]})
    },
    reset(){
      q.value=''
      hidePanel()
      q.focus()
      state.suggestSource='google'
      localStorage.setItem(consent,'google')
      a.granted=true
      a.requests=[];a.local=[];a.sent=[]
    }
  }
  q.addEventListener('input',()=>a.version++)
  Platform.search=async text=>a.sent.push(text)
  Platform.open=async url=>a.sent.push(url)
  Platform.api={...Platform.api,permissions:{
    onRemoved:{addListener:fn=>listeners.add(fn),removeListener:fn=>listeners.delete(fn)},
    contains:async spec=>{
      if(!spec.origins)return !!spec.permissions?.includes('bookmarks')
      if(spec.origins[0]!==origin)throw Error('wrong provider')
      const snapshot=a.granted
      if(a.hold){
        a.hold=false
        await new Promise(done=>a.release=done)
      }
      return snapshot
    }
  }}
  window.fetch=async url=>{
    const term=new URL(url).searchParams.get('q')
    const row={term,version:a.version}
    a.requests.push(row)
    return {ok:true,json:()=>new Promise(resolve=>{
      row.reply=label=>resolve([term,[term+' '+label]])
    })}
  }
  if(full){
    state.bookmarks=true
    Platform.api.bookmarks={search:term=>new Promise(resolve=>{
      const version=a.version
      a.local.push({term,version,reply:()=>resolve([
        {id:'x',title:term+' 书签',url:'https://local.test/'+version}
      ])})
    })}
  }
  a.reset()
}"""


def check(ctx, url, full):
    edition = 'Full' if full else 'Lite'
    failures = []
    ctx.route('https://**/*', lambda route: route.abort())
    p, errors = open_page(ctx, url)
    if full:
        p.wait_for_function('!!omniData')
    start = datetime(2026, 1, 1, tzinfo=timezone.utc)
    p.clock.install(time=start)
    p.clock.pause_at(start + timedelta(seconds=5))
    p.evaluate(STUB, full)
    q = p.locator('#q')
    first = p.locator('.wordLine .result').first
    press = p.keyboard.press

    def verify(case, condition):
        trace = p.evaluate("""()=>{
          const active=document.activeElement
          return {v:audit.version, input:q.value, source:state.suggestSource, engine:state.engine,
            ui:document.documentElement.dataset.ui, listeners:audit.listeners.size,
            focus:active.title||active.id, hover:sug.querySelector('.result:hover')?.title,
            top:sug.hidden?null:sug.querySelector('.result')?.title, sent:audit.sent,
            count:audit.requests.length, requests:audit.requests.map(r=>[r.version,r.term]),
            local:audit.local.map(r=>[r.version,r.term])}
        }""")
        ok = p.evaluate(condition)
        print(edition, case, 'OK' if ok else 'FAIL', trace, flush=True)
        if not ok:
            failures.append((edition, case))

    def type_term(term):
        p.mouse.move(2, 2)
        p.evaluate('audit.reset()')
        q.fill(term)
        p.clock.run_for(250)

    # Same text twice, different intent. Interleave real editing with composition.
    type_term('合成')
    session = ctx.new_cdp_session(p)
    session.send('Input.imeSetComposition', dict(text='ci', selectionStart=2, selectionEnd=2))
    p.evaluate("""()=>{
      q.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true}))
      q.form.requestSubmit()
    }""")
    p.clock.run_for(300)
    verify('IME', """Suggestions.composing && sug.hidden && !audit.sent.length
      && audit.requests.length===1 && !audit.listeners.size""")
    session.send('Input.insertText', dict(text='词'))
    session.detach()
    p.clock.run_for(250)
    press('Backspace')
    p.clock.run_for(250)
    p.evaluate("audit.requests[2].reply('新')")
    p.evaluate("audit.requests[1].reply('旧')")
    p.evaluate("audit.requests[0].reply('同词旧版本')")
    if full:
        p.evaluate("audit.local[2].reply(); audit.local[1].reply(); audit.local[0].reply()")
    verify('backspace', """q.value==='合成' && audit.requests.map(r=>r.term).join()==='合成,合成词,合成'
      && sug.querySelector('.wordLine .result').title==='合成 新' && !sug.textContent.includes('旧')""")
    if full:
        verify('insert', """sug.querySelector('.result').matches('.localHit')
          && sug.querySelectorAll('.localHit').length===1
          && sug.querySelector('.localHit').title==='https://local.test/'+audit.version""")
    press('ArrowDown')
    if full:
        press('ArrowDown')
    verify('selected', "document.activeElement.title==='合成 新'")
    press('Enter')
    verify('commit', "audit.sent.join()==='合成 新' && sug.hidden")

    for mode in ('keyboard', 'pointer'):
        type_term('候选')
        if mode == 'keyboard':
            for key in ('ArrowDown', 'ArrowDown', 'ArrowUp'):
                press(key)
        else:
            first.hover()
        p.evaluate("""()=>{
          audit.local[0]?.reply()
          audit.requests[0].reply('替换')
        }""")
        verify(mode, """sug.querySelector('.result').matches(':focus,:hover')
          && sug.querySelector('.result').title==='候选 是什么'""")
        if mode == 'keyboard':
            press('Enter')
        else:
            p.mouse.down()
            p.mouse.up()
        verify(mode + '-commit', "audit.sent.join()==='候选 是什么' && sug.hidden")

    type_term('收起')
    press('Escape')
    verify('Esc-cleanup', '!audit.listeners.size')
    p.evaluate("audit.requests[0].reply('晚'); audit.local[0]?.reply()")
    p.clock.run_for(350)
    verify('Esc', "sug.hidden && q.value==='收起' && document.activeElement===q && !audit.sent.length")

    type_term('切引擎')
    p.locator('#engine').press('ArrowDown')
    press('ArrowRight')
    press('Enter')
    p.evaluate("audit.requests[0].reply('旧')")
    verify('engine', """state.engine!=='browser' && q.value==='切引擎' && document.activeElement===q
      && sug.hidden && !audit.sent.length""")
    p.locator('#engine').press('ArrowDown')
    p.locator('#engineRow [data-engine=browser]').click()

    p.evaluate('state.windowsSettings=true; syncMaterial()')
    p.evaluate('audit.reset()')
    q.fill('防')
    p.clock.run_for(150)
    q.fill('防抖')
    p.clock.run_for(219)
    verify('debounce', '!audit.requests.length')
    p.clock.run_for(1)
    verify('one-request', "audit.requests.length===1 && audit.requests[0].term==='防抖'")
    p.clock.run_for(2201)
    verify('timeout', '!audit.listeners.size')
    p.evaluate("audit.requests[0].reply('超时')")
    verify('timeout-late', "!sug.textContent.includes('超时')")

    # Revocation while contains(), response.json(), or a hover-delayed paint is pending.
    p.evaluate('audit.hold=true')
    type_term('查权')
    p.evaluate('audit.revoke(); audit.release()')
    q.fill('撤权后')
    p.clock.run_for(300)
    verify('permission', '!audit.requests.length')
    for phase in ('response', 'hover', 'consent', 'wildcard'):
        type_term('权限')
        if phase == 'response':
            p.evaluate('audit.revoke()')
        else:
            first.hover()
        p.evaluate("audit.requests[0].reply('迟到')")
        if phase == 'hover':
            p.evaluate('audit.revoke()')
        if phase == 'consent':
            p.evaluate("localStorage.removeItem('tablay.suggestions.provider')")
        if phase == 'wildcard':
            p.evaluate("audit.revoke('https://*.google.com/*')")
        q.hover()
        verify(phase, """audit.requests.length===1 && !sug.textContent.includes('迟到')
          && !sug.hidden && !audit.listeners.size""")

    # The network timeout must not discard a reply that is only waiting for the pointer.
    type_term('保留')
    first.hover()
    p.evaluate("""()=>{
      for(const notify of audit.listeners)notify({origins:['https://unrelated.test/*']})
      audit.requests[0].reply('新')
    }""")
    p.clock.run_for(2300)
    verify('held', "!sug.textContent.includes('保留 新')")
    q.hover()
    verify('leave', "sug.textContent.includes('保留 新') && !audit.listeners.size")

    if full:
        for mode in ('keyboard', 'pointer'):
            type_term('引擎')
            p.evaluate("""()=>{
              omniData={...omniData,newTab:true,engines:['a','b'].map(id=>({
                id,name:id,url:'https://'+id+'.test/?q=%s'}))}
              sug.querySelector('[data-tab=engines]').click()
            }""")
            if mode == 'keyboard':
                press('ArrowDown')
                press('ArrowDown')
            else:
                p.locator('#suggest .result').nth(1).hover()
            p.evaluate('omniData.engines.reverse(); Suggestions.refreshOmni()')
            verify('refresh-' + mode, "sug.querySelector('.result:focus,.result:hover')?.title==='a'")
            if mode == 'keyboard':
                press('Enter')
            else:
                p.mouse.down()
                p.mouse.up()
            verify('target-' + mode, """!audit.listeners.size && audit.sent.length===1 && new URL(audit.sent[0]).host==='a.test'
              && new URL(audit.sent[0]).searchParams.get('q')===q.value""")
    else:
        type_term('ff')
        for key in ('ArrowDown', 'ArrowDown', 'ArrowRight', 'Enter'):
            press(key)
        verify('single-tab', "audit.sent.join()==='FF14'")
    assert not errors, errors
    return failures


if __name__ == '__main__':
    issues = []
    with sync_playwright() as pw:
        for full in (True, False):
            dist = ROOT / 'dist' if full else ROOT / 'dist/lite'
            with isolated(pw, 'extension', dist) as pair:
                issues.extend(check(*pair, full))
    assert not issues, issues
