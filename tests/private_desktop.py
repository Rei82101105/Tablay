"""End-to-end private desktop, isolated from ordinary settings and backups."""
from playwright.sync_api import sync_playwright, expect
from integration import ROOT, isolated
import sys

def run(ctx,url,via):
 p=ctx.pages[0] if ctx.pages else ctx.new_page()
 if via:p.set_viewport_size({'width':390,'height':844})
 p.set_default_timeout(4500)
 errors=[]
 p.on('pageerror',lambda e:(print('error',str(e)[:230],e.stack[:330]),errors.append(str(e))))
 p.on('console',lambda m:print('console',m.text[:190]) if m.type=='error' else None)
 logs=[]
 p.on('request',lambda r:logs.append(r.url) if r.url.startswith('https:') else None)
 p.goto(url)
 p.wait_for_function('ready')
 p.evaluate("""async()=>{await view(true,'tablet');current().items=[site('Public','https://test.invalid/1')];draw()}""")
 p.wait_for_function("state.full&&q.offsetWidth")
 if p.evaluate("Platform.extension"):
  p.evaluate("""()=>{
   state.suggestSource='bing'
   state.basicSuggestions=true
   localStorage.setItem('tablay.suggestions.provider','bing')
   Platform.api.permissions.contains=async()=>true
   window.testFetch=[]
   window.fetch=async url=>{testFetch.push(String(url));return new Response('{"AS":{"Results":[]}}')}
  }""")
  q=p.locator('#q')
  q.fill('test')
  p.wait_for_timeout(480)
  assert p.evaluate("testFetch.some(url=>url==='https://api.bing.com/qsonhs.aspx?mkt=zh-CN&q=test')")
  p.evaluate("testFetch.length=0")
  for text in [':','::','::private']:
   q.fill(text)
   p.wait_for_timeout(310)
  assert p.evaluate("testFetch.length===0")
 def enter(password='1234abcd',command='::private',create=False):
  q=p.locator('#q')
  q.fill(command)
  expect(p.locator('#suggest')).to_be_hidden()
  q.press('Enter')
  panel=p.locator('#privatePrompt')
  expect(panel).to_be_visible()
  if create:
   panel.locator('[name=alias]').fill('::open')
   panel.locator('[name=confirm]').fill(password)
  panel.locator('[name=password]').fill(password)
  panel.locator('[type=submit]').click()
  return panel
 def loaded():
  el=p.locator('#privateView iframe')
  expect(el).to_be_visible()
  frame=el.element_handle().content_frame()
  frame.wait_for_function('typeof ready!=="undefined" && ready && !!document.querySelector("#privateExit")')
  assert frame.evaluate("!!privateHost&&state.full&&state.layout==='tablet'&&!state.bookmarks&&!state.omni&&!state.music")
  return frame
 enter(create=True)
 f=loaded()
 expect(f.locator('#pages .launch')).to_have_count(0)
 f.evaluate("()=>{insert(current(),site('HiddenWebsite','https://secret.invalid/'));draw()}")
 f.evaluate('()=>privateHost.flush()')
 def verify():
  assert p.evaluate("""()=>!JSON.stringify({...localStorage}).includes('HiddenWebsite')&&!JSON.stringify({...localStorage}).includes('secret.invalid')""")
  assert p.evaluate("!JSON.stringify(state).includes('HiddenWebsite')")
 verify()
 f.locator('#privateExit').click()
 expect(p.locator('#privateView')).to_have_count(0)
 expect(p.locator('#pages .launch').filter(has_text='Public')).to_be_visible()
 panel=enter('wrong123','::open')
 expect(panel.locator('[role=alert]')).not_to_be_empty()
 panel.locator('[name=password]').fill('1234abcd')
 panel.locator('[type=submit]').click()
 f=loaded()
 expect(f.locator('#pages .launch').filter(has_text='HiddenWebsite')).to_be_visible()
 f.locator('body').click(position={'x':6,'y':90},button='right')
 f.locator('#privateTransfer').click()
 f.locator('#transferList .line').filter(has_text='Public').get_by_text('移动',exact=True).click()
 expect(f.locator('#pages .launch').filter(has_text='Public')).to_be_visible()
 expect(f.locator('dialog').first).to_be_hidden()
 assert p.evaluate("!JSON.stringify(state).includes('Public')")
 verify()
 f.locator('body').click(position={'x':6,'y':90},button='right')
 f.locator('#privateTransfer').click()
 f.get_by_text('移至普通桌面',exact=True).click()
 f.locator('#transferList .line').filter(has_text='Public').get_by_text('复制',exact=True).click()
 expect(f.locator('dialog').first).to_be_hidden()
 assert p.evaluate("JSON.stringify(state).includes('Public')")
 f.evaluate("()=>privateHost.flush()")
 p.evaluate("window.dispatchEvent(new Event('pagehide'))")
 expect(p.locator('#privateView')).to_have_count(0)
 verify()
 p.reload()
 p.wait_for_function('ready')
 enter(command='::open')
 f=loaded()
 expect(f.locator('#pages .launch')).to_have_count(2)
 assert not any('::open' in x or 'secret.invalid' in x or '%3A%3A' in x for x in logs)
 if via:
  p.route('https://secret.invalid/**',lambda route:route.fulfill(content_type='text/html',body='<title>Mock</title>'))
  f.locator('#pages .launch').filter(has_text='HiddenWebsite').first.tap()
  p.wait_for_url('https://secret.invalid/**')
  p.go_back()
  p.wait_for_function('ready')
  expect(p.locator('#privateView')).to_have_count(0)
  verify()
 else:
  f.locator('#privateExit').click()
 assert not errors,errors
 print('private desktop OK',url)

with sync_playwright() as pw:
 for target in sys.argv[1:] or ['via','extension']:
  if target=='via' or target.startswith('via-'):
   channel=target[4:] or 'edge'
   print('HTML',channel,flush=True)
   if channel=='firefox':
    with isolated(pw,channel,ROOT/'dist') as (ctx,_):
     run(ctx,(ROOT/'dist/via/Tablay.html').as_uri(),False)
   else:
    b=pw.chromium.launch(channel='msedge' if channel=='edge' else channel)
    ctx=b.new_context(is_mobile=True,has_touch=True,offline=True,reduced_motion='reduce')
    run(ctx,(ROOT/'dist/via/Tablay.html').as_uri(),True)
    b.close()
  else:
   with isolated(pw,target,ROOT/'dist') as (ctx,url):run(ctx,url,False)
