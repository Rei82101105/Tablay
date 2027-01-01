const {test}=require('node:test')
const assert=require('node:assert/strict')
const engine=require('../src/webdav-engine.js')
const server=require('./webdav_server.cjs')
const error=code=>e=>e?.code===code
const history=(dav,options)=>dav.client({history:true,...options})
const commit=name=>name.startsWith('history/commit-')
const change=r=>r.method==='PUT'

test('append-only sync works without conditional writes or ETags, and requires no mutable files',async()=>{
 const dav=server(),c=history(dav)
 Object.assign(dav.quirks,{noTag:true,ignoreCreate:true,ignoreMatch:true})
 assert.deepEqual(await c.test(),{writable:true,head:null,reason:''})
 const assets=new Map([['tile:1',new Blob(['clip'],{type:'video/mp4'})]])
 const head=await c.upload({data:{version:1},assets,expected:null})
 assert.equal(head.history,true)
 assert.equal(head.entries,1)
 assert.equal(head.previous,null)
 assert.equal(head.branches,undefined)
 dav.calls.length=0
 assert.deepEqual(await c.inspect(),head)
 assert.deepEqual(dav.calls.map(r=>r.method),['PROPFIND'])
 dav.calls.length=0
 const fresh=history(dav)
 assert.deepEqual(await fresh.inspect(),head)
 assert.deepEqual(dav.calls.map(r=>r.method),['PROPFIND'])
 assert.ok([...dav.files.keys()].every(name=>!name.startsWith('revision-')))
 assert.ok([...dav.files.keys()].filter(commit).every(name=>name.length<138))
 const next=await fresh.upload({data:{version:2},assets,expected:head})
 assert.equal(next.entries,2)
 assert.equal(next.previous,head.revision)
 // Without a usable validator the retained object must be rehashed.
 assert.deepEqual(dav.calls.filter(r=>r.name.endsWith('.bin')).map(r=>r.method),['GET'])
 const old=await c.download(next,{previous:true})
 assert.deepEqual(old.data,{version:1})
 assert.equal(await old.assets.get('tile:1').text(),'clip')
 assert.deepEqual((await c.download(next)).data,{version:2})
 assert.deepEqual(await c.upload({data:{version:2},assets,expected:next}),next)
 assert.ok(!dav.calls.some(r=>r.tag||r.name==='head.json'||r.name==='write-check.txt'))
 assert.equal([...dav.files.keys()].filter(commit).length,2)
})

test('concurrent writers retain both branches, picking a branch never silently resolves a fork',async()=>{
 const dav=server(),client=history(dav)
 const expected=await client.upload({data:{value:0},expected:null})
 let winner
 await assert.rejects(client.upload({expected,data:{value:1},check:async()=>{
  winner=await history(dav).upload({expected,data:{value:2}})
  return true
 }}),error('CONFLICT'))
 const head=await history(dav).inspect()
 assert.equal(head.entries,3)
 assert.equal(head.branches.length,2)
 assert.ok(head.branches.some(x=>x.revision===winner.revision))
 assert.equal(engine.plan({remote:head,dirty:false,base:null}),'conflict')
 assert.equal(engine.plan({remote:head,dirty:false,base:head.revision}),'conflict')
 await assert.rejects(client.upload({expected:head,data:{value:4}}),error('CONFLICT'))
 await assert.rejects(client.download(head),error('CONFLICT'))
 await assert.rejects(client.download(head,{revision:expected.revision}),error('CONFLICT'))
 const values=[]
 for(const {revision} of head.branches){
  const branch=await client.download(head,{revision})
  assert.equal(branch.head.revision,revision)
  values.push(branch.data.value)
  assert.equal((await client.download(head,{revision,previous:true})).data.value,0)
 }
 assert.deepEqual(values.sort(),[1,2])
 const chosen=await client.download(head,{revision:head.revision})
 const result=await client.upload({expected:head,data:chosen.data,resolve:true})
 assert.equal(result.revision,chosen.head.revision)
 assert.equal(result.entries,4)
 assert.equal(result.branches,undefined)
 assert.deepEqual((await history(dav).download(result)).data,chosen.data)
 assert.notEqual((await client.download(result,{previous:true})).data.value,chosen.data.value)
 assert.equal([...dav.files.keys()].filter(commit).length,4)
})

test('invalid, incomplete or redirected directory data cannot select a remote path or conceal an ancestor',async()=>{
 const dav=server(),c=history(dav)
 const head=await c.upload({data:{a:1},expected:null})
 await c.upload({data:{a:2},expected:head})
 const names=[...dav.files.keys()].filter(commit)
 dav.calls.length=0
 for(const tweak of [
  s=>s.replace(/<\/D:multistatus>/,''),
  s=>s.replace('<D:multistatus','<!DOCTYPE x [<!ENTITY ex SYSTEM "file:///abc">]><D:multistatus'),
  s=>s.replace('/dav/root/Tablay/history/commit-','https://tracker.example/commit-'),
  s=>s.replace('/dav/root/Tablay/history/commit-','/dav/root/Tablay/history/../commit-'),
  s=>s.replace('commit-','commit-.'),
  s=>s.replace('<D:response>','<D:response><D:status>HTTP/1.1 403 Forbidden</D:status>')
 ]){
  dav.quirks.xml=tweak
  await assert.rejects(history(dav).inspect())
 }
 delete dav.quirks.xml
 dav.quirks.headers={Link:'<https://other.example/page>; rel="next"'}
 await assert.rejects(history(dav).inspect())
 delete dav.quirks.headers
 assert.ok(!dav.calls.some(change))
 dav.files.delete(names[0])
 await assert.rejects(c.inspect(),error('INTEGRITY'))
})

test('testing a history collection checks write rights without touching backups, and keeps read-only restore available',async()=>{
 const dav=server(),c=history(dav)
 const head=await c.upload({expected:null,data:{value:'remote'}})
 dav.calls.length=0
 dav.quirks.forbid=true
 const result=await history(dav).test()
 assert.equal(result.writable,false)
 assert.ok(result.reason)
 assert.deepEqual(result.head,head)
 assert.ok(dav.calls.filter(change).every(r=>r.name==='history-check.txt'))
 assert.equal((await history(dav).download(result.head)).data.value,'remote')
 delete dav.quirks.forbid
 dav.store('history-check.txt',Buffer.from('unrelated'))
 assert.equal((await c.test()).writable,false)
 assert.equal(dav.files.get('history-check.txt').bytes.toString(),'unrelated')
})

test('a provider listing near its limit becomes read-only before it can truncate the active version',async()=>{
 const dav=server(),c=history(dav)
 const head=await c.upload({expected:null,data:{value:'version'}})
 const filler=Array.from({length:649},(_,i)=>'<D:response><D:href>/dav/root/Tablay/history/other-'+i+'</D:href></D:response>').join('')
 dav.quirks.xml=xml=>xml.replace('</D:multistatus>',filler+'</D:multistatus>')
 dav.calls.length=0
 const status=await c.test()
 assert.equal(status.head.entries,650)
 assert.equal(status.writable,false)
 assert.equal(status.head.revision,head.revision)
 await assert.rejects(c.upload({data:{value:'new'},expected:status.head}),error('HISTORY_FULL'))
 assert.equal((await c.download(status.head)).data.value,'version')
 assert.ok(!dav.calls.some(change))
})

test('absolute percent-encoded and prefix-free DAV hrefs are validated as names, never fetched',async()=>{
 const dav=server(),c=history(dav)
 const head=await c.upload({expected:null,data:{a:1}})
 dav.quirks.xml=xml=>xml.replaceAll('D:','').replaceAll('/dav/root/Tablay/','https://store.example/dav/root/Tablay/').replaceAll('commit-', '%63ommit-')
 dav.calls.length=0
 assert.deepEqual(await history(dav).inspect(),head)
 assert.ok(!dav.calls.some(r=>r.name.includes('%')||r.name.includes('https:')))
})

test('a Nutstore-style 207 response for an encoded Unicode directory resolves in one serial request',async()=>{
 const dav=server(),expected=await history(dav).upload({expected:null,data:{a:1}})
 const [name]=[...dav.files.keys()].filter(commit)
 const path='/dav/%E4%B9%A6%E7%AD%BE%20A/Tablay/history/'
 const replies=['',name.slice('history/'.length)].map((item,i)=>'<d:response><d:href>'+path+item+
  '</d:href><d:propstat><d:prop><d:resourcetype>'+(i?'':'<d:collection/>')+
  '</d:resourcetype><d:getlastmodified>Sun, 06 Nov 1994 08:49:37 GMT</d:getlastmodified></d:prop>'+
  '<d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>').join('\n')
 let calls=0
 const client=engine.connect({history:true,url:'https://dav.jianguoyun.com/dav/书签 A/',fetch:async(url,init)=>{
  calls++
  assert.equal(url,'https://dav.jianguoyun.com'+path)
  assert.equal(init.method,'PROPFIND')
  assert.equal(init.headers.get('depth'),'1')
  return new Response('<?xml version="1.0" encoding="utf-8"?>\n<d:multistatus xmlns:d="DAV:">\n'+replies+'\n</d:multistatus>',{status:207})
 }})
 assert.deepEqual(await client.inspect(),expected)
 assert.equal(calls,1)
})

test('a damaged commit, a directory failure or a rate limit aborts before more requests',async()=>{
 const dav=server(),c=history(dav)
 await c.upload({data:{a:1},expected:null})
 const name=[...dav.files.keys()].find(commit)
 dav.store(name,Buffer.from('{}'))
 const fresh=history(dav)
 await assert.rejects(fresh.download(await fresh.inspect()),error('INTEGRITY'))
 dav.quirks.interrupt=r=>r.method==='PROPFIND'?405:0
 await assert.rejects(history(dav).test(),error('HISTORY_UNAVAILABLE'))
 dav.quirks.interrupt=r=>r.method==='PROPFIND'?429:0
 dav.calls.length=0
 await assert.rejects(c.inspect(),error('RATE_LIMIT'))
 await assert.rejects(c.inspect(),error('RATE_LIMIT'))
 assert.equal(dav.calls.length,1)
})
