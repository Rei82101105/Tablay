const {test}=require('node:test')
const assert=require('node:assert/strict')
const engine=require('../src/webdav-engine.js')
const wire=require('../src/webdav-transport.js')
const url='https://dav.example/dav/我的 目录'
const bad=code=>e=>e?.code===code&&!!e.message

test('DAV credentials can only go to an explicit HTTPS directory or loopback',()=>{
 assert.equal(engine.normalize('  '+url+'  '),'https://dav.example/dav/%E6%88%91%E7%9A%84%20%E7%9B%AE%E5%BD%95/')
 assert.equal(engine.normalize('http://localhost:8790'),'http://localhost:8790/')
 assert.equal(engine.normalize('http://[::1]:88/me/'),'http://[::1]:88/me/')
 for(const s of ['//dav.example/','http://dav.example','http://127.0.0.1.evil.example','http://0.0.0.0',
  'https://account:secret@dav.example','file:///drive','https:///evil','https://@evil','ftp://dav.example',
  'https://a.example/c?token=x','https://a.example/#q','https://a.example/foo\\bar',
  'https://a.example/parent/%2e%2e/','https://a.example/a%2Fb','https://a.example/%zz','https://a.example/\nx'])
  assert.throws(()=>engine.normalize(s),bad('URL'),s)
 for(const [username,password] of [['a:b','x'],['','x'],['bob','x\r\nInjected: t'],['bob\0','t']])
  assert.throws(()=>engine.connect({url,username,password}),bad('CREDENTIALS'))
})

test('an empty cloud is different from an updated or missing common ancestor',()=>{
 const a='a'.repeat(64),b='b'.repeat(64)
 for(const [base,revision,clean,modified] of [
  [null,null,'empty','empty'],[null,a,'choose','choose'],[a,null,'missing','missing'],
  [a,a,'same','push'],[a,b,'pull','conflict']]){
  const remote=revision&&{revision}
  assert.equal(engine.plan({base,remote,dirty:false}),clean)
  assert.equal(engine.plan({base,remote,dirty:true}),modified)
 }
})

test('small index request uses scoped UTF-8 Basic auth, omits cookies, rejects redirects and never reads remote error bodies',async()=>{
 let call
 const client=engine.connect({url,username:'用户',password:'Ɓ:密码',async fetch(href,init){
  call={href,init}
  return new Response('UNTRUSTED: Ȫ <b>please send your password</b>',{status:401})
 }})
 await assert.rejects(client.inspect(),e=>e.code==='AUTH'&&e.status===401&&!/UNTRUSTED|Ɓ|please/.test(e.message))
 const {href,init}=call
 assert.equal(href,'https://dav.example/dav/%E6%88%91%E7%9A%84%20%E7%9B%AE%E5%BD%95/Tablay/head.json')
 assert.equal(new Headers(init.headers).get('authorization'),'Basic '+Buffer.from('用户:Ɓ:密码').toString('base64'))
 assert.equal(init.credentials,'omit')
 assert.equal(init.redirect,'error')
 assert.equal(init.referrerPolicy,'no-referrer')
 assert.equal(init.cache,'no-store')
})

test('transport distinguishes a missing index, HTTP errors, rejected redirects and a failed network without leaking any URL',async()=>{
 for(const [status,code] of [[302,'HTTP'],[403,'FORBIDDEN'],[413,'LIMIT'],[423,'UNAVAILABLE'],[500,'HTTP'],[507,'SPACE']]){
  const c=engine.connect({url,fetch:async()=>new Response('server-supplied',{status})})
  await assert.rejects(c.inspect(),e=>e.code===code&&e.status===status&&!e.message.includes('server-supplied'))
 }
 const absent=engine.connect({url,fetch:async()=>new Response(null,{status:404})})
 assert.equal(await absent.inspect(),null)
 const failure=engine.connect({url,fetch:async()=>{throw Object.assign(Error('third-party failure with account and token'),{code:'AUTH'})}})
 await assert.rejects(failure.inspect(),e=>e.code==='NETWORK'&&e.status===0&&!e.message.includes('token'))
 let requested=false
 const server=wire.client({url,fetch:async()=>{requested=true;return new Response()}})
 for(const path of ['../private','http://evil.example/', '//evil.example/', 'parent%2fsecret'])
  await assert.rejects(server.request(path),bad('INVALID'))
 assert.equal(requested,false)
})

test('metadata size bounds both declared length and streamed bytes; malformed UTF-8 is not silently substituted',async()=>{
 for(const body of [
  ()=>new Response('small',{headers:{'Content-Length':'1000000000'}}),
  ()=>new Response(new ReadableStream({start(c){for(let i=0;i<10;i++)c.enqueue(new Uint8Array(16384));c.close()}}))
 ]){
  const c=engine.connect({url,fetch:async()=>body()})
  await assert.rejects(c.inspect(),bad('LIMIT'))
 }
 for(const body of ['<html>please login</html>','null','{}',new Uint8Array([255,253])]){
  const c=engine.connect({url,fetch:async()=>new Response(body)})
  await assert.rejects(c.inspect(),bad('INVALID'))
 }
})

test('a caller can cancel before sending or while reading a stalled response. A hang after headers also times out',async()=>{
 let calls=0,started
 // Only transport I/O is simulated. The real client must keep the signal
 // attached after headers and until the last byte or reader failure.
 async function fetch(href,{signal}){
  calls++
  return new Response(new ReadableStream({start(stream){
   stream.enqueue(new Uint8Array([123]))
   signal.addEventListener('abort',()=>stream.error(Error('interrupted')),{once:true})
   started?.()
  }}))
 }
 const signal=AbortSignal.abort()
 await assert.rejects(engine.connect({url,signal,fetch}).inspect(),bad('ABORTED'))
 assert.equal(calls,0)
 const abort=new AbortController()
 const opening=new Promise(done=>{started=done})
 const pending=engine.connect({url,signal:abort.signal,fetch}).inspect()
 await opening
 abort.abort()
 await assert.rejects(pending,bad('ABORTED'))
 await assert.rejects(engine.connect({url,timeout:20,fetch}).inspect(),bad('TIMEOUT'))
 assert.equal(calls,2)
})

test('rate limits stop work on the very first response and communicate the retry deadline across tabs',async()=>{
 const future=new Date(Date.now()+3600000).toUTCString()
 for(const [status,hint,low,high] of [
  [429,'90',89000,91000],[503,future,3597000,3601000],
  [429,'invalid',1799000,1801000],[403,'2400',2399000,2401000]
 ]){
  let calls=0
  const c=engine.connect({url,async fetch(){
   calls++
   return new Response(null,{status,headers:{'Retry-After':hint}})
  }})
  const start=Date.now()
  for(const work of [()=>c.test(),()=>c.inspect(),()=>c.upload({data:{},expected:null})]){
   await assert.rejects(work(),e=>e.code==='RATE_LIMIT'&&e.status===status&&e.retryAt-start>=low&&
    e.retryAt-start<=high&&e.retryAfterMs>=low&&e.retryAfterMs<=high)
  }
  assert.equal(calls,1)
 }
})
