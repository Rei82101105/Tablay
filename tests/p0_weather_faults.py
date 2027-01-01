"""Weather fault injection. Browser permissions, forecasts and geocoding are synthetic."""
import sys
from directory import ROOT, expect, open_page, sync_playwright


SETUP = """()=>{
  const W=window.WX={
    scope:'tablay.weather.allowed.v1',place:{name:'北京',lat:39.904,lon:116.407},
    ok:true,grant:true,requests:[],reads:[],calls:[],commits:[],responses:[],errors:[],
    permit(){localStorage.setItem(W.scope,JSON.stringify(['39.904,116.407']))},
    good(t){return {current:{temperature_2m:t,weather_code:0,time:new Date().toISOString().slice(0,16)}}},
    mount(id,preview=false){
      const button=document.createElement('button')
      button.id=id
      button.style.cssText='position:fixed;top:80px;left:20px;width:230px;height:110px;z-index:10'
      document.body.append(button)
      return WeatherWidget.render(button,W.place,{preview})
    },
    edit(mode){
      WeatherWidget.edit(document.querySelector('#cornerSettings'),W.place,next=>{
        if(mode==='throw')throw Error('synthetic failed commit')
        if(mode==='reject')return false
        W.commits.push(next)
        return true
      })
    },
    wake(){document.dispatchEvent(new Event('visibilitychange'))},
    settle:()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(resolve,30))))
  }
  window.addEventListener('unhandledrejection',e=>W.errors.push(e.reason?.message))
  Platform.api={runtime:{id:'local-fixture'},extension:{inIncognitoContext:false},permissions:{
    onRemoved:{addListener(fn){W.removed=fn}},onAdded:{addListener(fn){W.added=fn}},
    async contains({origins}){
      W.reads.push(origins)
      if(W.holdCheck)await new Promise(done=>W.checked=done)
      return W.ok
    },
    async request({origins}){
      W.requests.push(origins)
      if(W.holdGrant)await new Promise(done=>W.granted=done)
      return W.grant
    }
  }}
  window.fetch=async (input,options={})=>{
    const u=new URL(input.url||input,location.href)
    W.calls.push({url:u.href,creds:options.credentials,redirect:options.redirect,ref:options.referrerPolicy})
    const data=W.responses.shift()
    if(data==='held')await new Promise(done=>W.release=done)
    if(data==='timeout')return new Promise((_,reject)=>options.signal.addEventListener('abort',()=>reject(options.signal.reason)))
    if(data==='offline')throw Error('synthetic offline')
    if(data==='broken')return new Response('not JSON')
    if(data==='status')return new Response('',{status:503})
    return Response.json(data&&data!=='held'?data:W.good(24))
  }
}"""


def exercise(browser, target, case):
    ctx = browser.new_context(offline=True, reduced_motion='reduce', timezone_id='Pacific/Auckland',
                              viewport={'width': 360, 'height': 700})
    p, errors = open_page(ctx, (ROOT / 'dist' / target / 'index.html').as_uri())
    p.evaluate(SETUP)
    result = case(p)
    assert not errors + p.evaluate('WX.errors'), errors + p.evaluate('WX.errors')
    for req in p.evaluate('WX.calls'):
        assert req['url'].startswith(('https://api.open-meteo.com/v1/forecast?', 'https://geocoding-api.open-meteo.com/v1/search?'))
        assert (req['creds'], req['redirect'], req['ref']) == ('omit', 'error', 'no-referrer')
    ctx.close()
    print(target, case.__name__, result or 'OK', flush=True)
    return result


def permission(p):
    p.evaluate("()=>{WX.mount('preview',true);WX.mount('restore')}")
    expect(p.locator('#restore .weatherNow')).to_contain_text('授权')
    assert not p.evaluate('WX.calls.length+WX.requests.length+WX.reads.length')
    p.evaluate("()=>{WX.permit();WX.ok=false;WX.wake()}")
    p.evaluate('WX.settle()')
    assert not p.evaluate('WX.calls.length')
    p.evaluate("()=>{WX.ok=true;Platform.api.extension.inIncognitoContext=true;WX.mount('private');WX.edit()}")
    expect(p.locator('.weatherDialog[open] .weatherSave')).to_be_disabled()
    expect(p.locator('#private .weatherNow')).to_contain_text('暂停')
    assert not p.evaluate('WX.calls.length+WX.requests.length')


def pending_and_cache(p):
    p.evaluate("()=>{WX.permit();WX.responses=['held'];WX.mount('first');WX.mount('second')}")
    p.wait_for_function('!!WX.release')
    p.evaluate('WX.settle()')
    assert p.evaluate('WX.calls.length') == 1
    p.evaluate('WX.release()')
    for card in ['first', 'second']:
        expect(p.locator('#' + card + ' .weatherNow')).to_contain_text('24°')
    p.evaluate("()=>{WX.wake();WX.mount('third')}")
    expect(p.locator('#third .weatherNow')).to_contain_text('24°')
    assert p.evaluate('WX.calls.length') == 1
    p.evaluate("""()=>{
      for(const el of document.querySelectorAll('.weatherContent'))el.remove()
      window.dispatchEvent(new Event('online'))
    }""")
    p.evaluate('WX.settle()')
    assert p.evaluate('WX.calls.length') == 1


def errors_and_recovery(p):
    p.evaluate("""()=>{
      WX.permit()
      WX.responses=['offline','status','broken',{},WX.good('24'),WX.good(999),{current:{temperature_2m:12,weather_code:100}},WX.good(16)]
      WX.mount('test')
    }""")
    for count in range(1, 9):
        if count > 1:
            p.evaluate("window.dispatchEvent(new Event('online'))")
        p.wait_for_function('count=>WX.calls.length>=count', arg=count)
        expect(p.locator('#test .weatherNow')).to_contain_text('16°' if count == 8 else '无法更新')


def revocation(p):
    p.evaluate("()=>{WX.permit();WX.responses=['held'];WX.mount('old')}")
    p.wait_for_function('!!WX.release')
    p.evaluate("()=>{WX.ok=false;WX.removed({origins:['https://api.open-meteo.com/*']})}")
    expect(p.locator('#old .weatherNow')).to_contain_text('授权')
    p.evaluate('WX.release()')
    p.evaluate('WX.settle()')
    if '授权' not in p.locator('#old .weatherNow').inner_text():
        return 'late forecast overwrote permission status'


def removed_while_checking(p):
    p.evaluate("()=>{WX.permit();WX.holdCheck=true;WX.mount('old')}")
    p.wait_for_function('!!WX.checked')
    p.evaluate("()=>{document.getElementById('old').remove();WX.checked()}")
    p.evaluate('WX.settle()')
    if p.evaluate('WX.calls.length'):
        return 'detached widget issued a forecast after delayed permission result'


def failed_commit(p):
    for mode in ['reject', 'throw']:
        p.evaluate('mode=>{WX.permit();WX.edit(mode)}', mode)
        dialog = p.locator('.weatherDialog[open]')
        dialog.get_by_role('button', name='上海', exact=True).click()
        dialog.locator('.weatherSave').click()
        expect(dialog).to_be_visible()
        assert not p.evaluate('WX.calls.length')
        if p.evaluate('JSON.parse(localStorage.getItem(WX.scope))') != ['39.904,116.407']:
            return mode + ' retained consent after a failed placement'
        dialog.get_by_role('button', name='取消', exact=True).click()
        expect(dialog).not_to_be_attached()


def stale_geo(p):
    p.evaluate("()=>{WX.responses=['held'];WX.edit()}")
    dialog = p.locator('.weatherDialog[open]')
    field = dialog.locator('input[type=search]')
    field.fill('示例市')
    dialog.get_by_role('button', name='联网查找', exact=True).click()
    p.wait_for_function('!!WX.release')
    field.fill('上海')
    p.evaluate('WX.release()')
    p.evaluate('WX.settle()')
    expect(dialog.locator('.weatherCities button')).to_have_text('上海')
    dialog.locator('.weatherSave').click()
    assert p.evaluate('WX.commits') == [dict(name='上海', lat=31.23, lon=121.474)]
    assert p.evaluate('WX.requests') == [['https://geocoding-api.open-meteo.com/*'], ['https://api.open-meteo.com/*']]


def cancelled_grant(p):
    p.evaluate("()=>{WX.holdGrant=true;WX.edit()}")
    dialog = p.locator('.weatherDialog[open]')
    dialog.locator('.weatherSave').click()
    p.wait_for_function('!!WX.granted')
    dialog.get_by_role('button', name='取消', exact=True).click()
    p.evaluate('WX.granted()')
    p.evaluate('WX.settle()')
    assert not p.evaluate('WX.calls.length+WX.commits.length')
    assert p.evaluate('localStorage.getItem(WX.scope)') is None
    p.evaluate("()=>{WX.holdGrant=false;WX.grant=false;WX.edit()}")
    dialog.locator('.weatherSave').click()
    expect(dialog).to_be_visible()
    assert not p.evaluate('WX.calls.length+WX.commits.length')
    assert p.evaluate('localStorage.getItem(WX.scope)') is None


def hidden(p):
    p.evaluate("""()=>{
      WX.permit()
      Object.defineProperty(document,'hidden',{value:true,configurable:true})
      WX.mount('hidden')
      WX.wake()
    }""")
    p.evaluate('WX.settle()')
    assert not p.evaluate('WX.calls.length')
    p.evaluate("()=>{delete document.hidden;WX.wake()}")
    expect(p.locator('#hidden .weatherNow')).to_contain_text('24°')
    assert p.evaluate('WX.calls.length') == 1


def geo_results(p):
    p.evaluate("""()=>{
      WX.responses=[{results:[
        {name:'invalid',latitude:999,longitude:42},
        {name:'<b>city</b>',latitude:47.98651,longitude:118.1478,admin1:'<img src="bad">',country:'country'}
      ]}]
      WX.edit()
     }""")
    dialog = p.locator('.weatherDialog[open]')
    field = dialog.locator('input[type=search]')
    field.fill('城市 & ?#')
    dialog.get_by_role('button', name='联网查找', exact=True).click()
    rows = dialog.locator('.weatherCities button')
    expect(rows).to_have_count(1)
    expect(rows.locator('img,b')).to_have_count(0)
    assert p.evaluate("new URL(WX.calls[0].url).searchParams.get('name')") == '城市 & ?#'
    rows.first.click()
    dialog.locator('.weatherSave').click()
    assert p.evaluate('WX.commits') == [dict(name='<b>city</b>', lat=47.987, lon=118.148)]


def bounded_geo(p):
    p.evaluate("""()=>{
      WX.responses=[{results:Array.from({length:500},(_,i)=>({
        name:'示例'+i,latitude:1,longitude:2,admin1:'X'.repeat(3000),country:'Q'.repeat(3000)
      }))}]
      WX.edit()
    }""")
    dialog = p.locator('.weatherDialog[open]')
    dialog.locator('input[type=search]').fill('示例')
    dialog.get_by_role('button', name='联网查找', exact=True).click()
    cities = dialog.locator('.weatherCities')
    expect(cities.locator('button').first).to_be_visible()
    assert 1 <= cities.locator('button').count() <= 10
    assert cities.evaluate("""el=>[...el.children].every(b=>
      b.textContent.length<=92&&!b.textContent.includes('X'.repeat(37))&&!b.textContent.includes('Q'.repeat(37)))""")
    assert cities.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
    assert dialog.evaluate('el=>el.scrollWidth<=el.clientWidth+1')


def clock_and_conditions(p):
    # Local time is intentionally far from UTC to expose implicit local parsing.
    p.evaluate("""()=>{
      const sample=(minute,code=0)=>{
        const item=WX.good(22)
        item.current.time=typeof minute==='string'?minute:new Date(Date.now()+minute*60000).toISOString().slice(0,16)
        item.current.weather_code=code
        return item
      }
      WX.responses=[sample(-175),sample(-185),sample(10),sample(20),sample('bad'),
        sample('2021-01-01T08:30'),sample('2050-01-01T08:30'),sample(0,42),sample(0,95)]
      WX.permit()
      WX.mount('forecast')
    }""")
    bad = '暂时无法更新'
    for i, expected in enumerate(['22°', bad, '22°', bad, bad, bad, bad, bad, '22°']):
        if i:
            p.evaluate("window.dispatchEvent(new Event('online'))")
        p.wait_for_function('i=>WX.calls.length>i', arg=i)
        p.evaluate('WX.settle()')
        expect(p.locator('#forecast .weatherNow')).to_contain_text(expected)


def expires(p):
    p.evaluate("""()=>{
      const now=Date.now
      WX.wait=0
      Date.now=()=>now()+WX.wait
      WX.permit()
      WX.mount('ttl')
    }""")
    expect(p.locator('#ttl .weatherNow')).to_contain_text('24°')
    for minutes, calls in [(19, 1), (21, 2)]:
        p.evaluate('minutes=>{WX.wait=minutes*60000;WX.wake()}', minutes)
        p.evaluate('WX.settle()')
        assert p.evaluate('WX.calls.length') == calls


def legacy_timeout(p):
    p.evaluate("""()=>{
      AbortSignal.timeout=undefined
      const start=window.setTimeout.bind(window)
      window.setTimeout=(fn,ms,...args)=>start(fn,ms===8000?30:ms,...args)
      WX.permit()
      WX.responses=['timeout',WX.good(17)]
      WX.mount('timeout')
    }""")
    expect(p.locator('#timeout .weatherNow')).to_contain_text('暂时无法更新')
    p.evaluate("window.dispatchEvent(new Event('online'))")
    expect(p.locator('#timeout .weatherNow')).to_contain_text('17°')
    assert p.evaluate('WX.calls.length') == 2


def invalid_day(p):
    p.evaluate("""()=>{
      Date.now=()=>Date.parse('2026-03-02T02:00:00Z')
      WX.responses=['2026-02-30T02:00','2026-03-02T02:00:00Z'].map(time=>(
        {current:{temperature_2m:33,weather_code:0,time}}
      ))
      WX.permit()
      WX.mount('calendar')
    }""")
    expect(p.locator('#calendar .weatherNow')).to_contain_text('暂时无法更新')
    p.evaluate("window.dispatchEvent(new Event('online'))")
    expect(p.locator('#calendar .weatherNow')).to_contain_text('33°')


if __name__ == '__main__':
    cases = [permission, pending_and_cache, errors_and_recovery, revocation, removed_while_checking,
             failed_commit, stale_geo, cancelled_grant, hidden, geo_results, bounded_geo, clock_and_conditions,
             expires, legacy_timeout, invalid_day]
    with sync_playwright() as pw:
        failures = []
        for target in sys.argv[1:] or ['edge', 'chrome']:
            browser = pw.chromium.launch(channel='msedge' if target == 'edge' else target)
            for case in cases:
                problem = exercise(browser, target, case)
                if problem:
                    failures.append((target, problem))
            browser.close()
        assert not failures, failures
