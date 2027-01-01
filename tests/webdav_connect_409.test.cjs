const {test}=require('node:test')
const assert=require('node:assert/strict')
const engine=require('../src/webdav-engine.js')
const server=require('./webdav_server.cjs')
const url='https://dav.example/dav/'
const dir='/dav/Tablay/'
const ok=code=>new Response(null,{status:code})
function xml(path,prop='<d:collection/>',status=200){
 return '<d:multistatus xmlns:d="DAV:"><d:response><d:href>'+path+'</d:href>'+
  '<d:propstat><d:prop><d:resourcetype>'+prop+'</d:resourcetype></d:prop>'+
  '<d:status>HTTP/1.1 '+status+' Status</d:status></d:propstat></d:response></d:multistatus>'
}
const reply=s=>new Response(s,{status:207})
function fixture(history,respond){
 const calls=[]
 let scheduled=0
 const c=engine.connect({url,history,beforeRequest:async()=>{scheduled++},fetch:async(href,init)=>{
  const {method,headers}=init
  const name=href.slice((url+'Tablay/').length)
  const key=[method,headers.get('Depth'),name].filter(x=>x!=null).join(' ')
  calls.push(key)
  return respond(key,init,calls.length)
 }})
 return {c,calls,scheduled:()=>scheduled}
}
const list='PROPFIND 1 history/',rootCheck='PROPFIND 0 ',marker='history-check.txt'
const conflict=e=>e.status===409&&e.message.includes('409')&&!e.message.includes('dav.example')

test('existing parent with a 409 requires one scoped Depth 0 collection confirmation',async()=>{
 const {c,calls,scheduled}=fixture(true,(key,init,n)=>{
  if(key===list)return n===1?ok(404):reply(xml(dir+'history/'))
  if(key==='MKCOL ')return ok(409)
  if(key===rootCheck)return reply(xml(dir,'<d:collection />').replace('xmlns:d=', 'xmlns:s="urn:ext" xmlns:d='))
  if(key==='MKCOL history/'||key==='PUT '+marker)return ok(201)
  return ok(404)
 })
 assert.equal((await c.test()).writable,true)
 assert.deepEqual(calls,[list,'MKCOL ',rootCheck,'MKCOL history/',list,'GET '+marker,'PUT '+marker])
 assert.equal(scheduled(),calls.length)
})

test('only explicit connection setup can recover a missing parent on the first 409',async()=>{
 for(const history of [true,false]){
  const {c,calls}=fixture(history,(key,init,n)=>{
   if(n===1)return ok(409)
   if(key.startsWith('MKCOL'))return ok(201)
   if(key===list)return reply(xml(dir+'history/'))
   if(key==='GET head.json')return ok(404)
   if(key==='GET write-check.txt')return new Response('Tablay conditional write test v1\n',{headers:{ETag:'"a"'}})
   if(key==='PUT write-check.txt')return ok(412)
   return ok(key==='PUT '+marker?201:404)
  })
  assert.equal((await c.test()).writable,true)
  assert.equal(calls.filter(x=>x==='MKCOL ').length,1)
  const check=fixture(history,()=>ok(409))
  await assert.rejects(check.c.inspect(),conflict)
  assert.equal(check.calls.length,1)
 }
})

test('a file, wrong href, failed property or malformed directory response cannot authorize writes',async()=>{
 for(const check of [()=>ok(404),()=>ok(409),()=>reply(xml(dir,'')),()=>reply(xml(dir,'<d:collection/>',403)),
  ()=>reply(xml(dir+'other/')),()=>reply(xml('https://other.example'+dir)),()=>reply('invalid'),
  ()=>reply(xml(dir).replace('DAV:','OTHER:')),()=>reply(xml(dir).replace('xmlns:d=', 'xmlns:d="urn:ext" xmlns:d=')),
  ()=>reply(xml(dir).replace('<d:collection/>','<d:collection xmlns:d="OTHER:"/>'))]){
  const {c,calls}=fixture(true,key=>key===list?ok(404):key==='MKCOL '?ok(409):check())
  await assert.rejects(c.test(),conflict)
  assert.deepEqual(calls,[list,'MKCOL ',rootCheck])
 }
})

test('a conflicting history subfolder is rechecked, then a full listing is mandatory',async()=>{
 const {c,calls}=fixture(true,(key,init,n)=>{
  if(key===list)return ok(n===1?404:409)
  if(key==='MKCOL ')return ok(405)
  if(key==='MKCOL history/')return ok(409)
  return reply(xml(dir+'history/'))
 })
 await assert.rejects(c.test(),conflict)
 assert.deepEqual(calls,[list,'MKCOL ','MKCOL history/','PROPFIND 0 history/',list])
})

test('conditional mode verifies the parent but cannot substitute 409 for a failed precondition',async()=>{
 let exists=false
 const {c,calls}=fixture(false,(key,init)=>{
  if(key==='MKCOL ')return ok(409)
  if(key===rootCheck)return reply(xml(dir.slice(0,-1)))
  if(key==='GET write-check.txt'&&exists)return new Response('Tablay conditional write test v1\n',{headers:{ETag:'"b"'}})
  if(key==='PUT write-check.txt'){
   if(exists)return ok(409)
   exists=true
   return ok(201)
  }
  return ok(404)
 })
 await assert.rejects(c.test(),conflict)
 assert.equal(calls.filter(k=>k.startsWith('PUT ')).length,2)
 assert.equal(calls.filter(k=>k===rootCheck).length,1)
})

test('409 with Retry-After, a denied probe and a repeated 409 never cause a loop',async()=>{
 for(const history of [true,false]){
  const limited=fixture(history,()=>new Response(null,{status:409,headers:{'Retry-After':'60'}}))
  await assert.rejects(limited.c.test(),{code:'RATE_LIMIT'})
  assert.equal(limited.calls.length,1)
  const retry=fixture(history,key=>key.startsWith('MKCOL')?ok(201):ok(409))
  await assert.rejects(retry.c.test(),conflict)
  assert.equal(retry.calls.length,history?4:3)
 }
 const {c,calls}=fixture(true,key=>key===list?reply(xml(dir+'history/')):key.startsWith('GET')?ok(404):ok(409))
 await assert.rejects(c.test(),conflict)
 assert.deepEqual(calls,[list,'GET '+marker,'PUT '+marker])
})

test('an initial 409 cannot conceal an existing remote revision or trigger its replacement',async()=>{
 for(const history of [true,false]){
  const dav=server(),data={title:'cloud'}
  const head=await dav.client({history}).upload({data,expected:null})
  dav.calls.length=0
  dav.quirks.interrupt=()=>dav.calls.length===1?409:0
  const fresh=dav.client({history}),checked=await fresh.test()
  assert.equal(checked.writable,true)
  assert.deepEqual(checked.head,head)
  assert.deepEqual((await fresh.download(checked.head)).data,data)
  assert.ok(dav.calls.filter(r=>r.method==='PUT').every(r=>r.name.endsWith('-check.txt')))
 }
})
