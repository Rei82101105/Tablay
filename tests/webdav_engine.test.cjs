const {test}=require('node:test')
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const engine=require('../src/webdav-engine.js')
const records=require('../src/config-index.js')(require('../kernel/config-records.js'))
const server=require('./webdav_server.cjs')
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const error=code=>e=>e?.code===code
const part=r=>r.name.endsWith('.bin')
const change=r=>r.method==='PUT'
const video=value=>new Blob([value],{type:'video/mp4'})

async function packageOf(input){
 const {index,parts}=await records.snapshot(input)
 const assets=new Map()
 for(const [key,text] of parts)assets.set('record:'+key,new Blob([text],{type:'application/json;charset=utf-8'}))
 return {data:{index},assets}
}
const first=(dav,data={text:'a'},assets=new Map())=>dav.client().upload({expected:null,data,assets})

test('test connection writes only the guard, and refuses weak or silently ignored conditional writes',async()=>{
 const dav=server()
 assert.deepEqual(await dav.client().test(),{writable:true,head:null,reason:''})
 assert.equal(dav.files.size,1)
 assert.equal(await dav.client().inspect(),null)
 const entry=await first(dav)
 for(const flag of ['ignoreCreate','ignoreMatch','noTag','weak','forbid']){
  dav.quirks[flag]=true
  const c=dav.client(),{writable,reason,head}=await c.test()
  assert.equal(writable,false,flag)
  assert.ok(reason,flag)
  assert.equal(head.revision,entry.revision)
  await assert.rejects(c.upload({data:{text:'b'},expected:head}),error(flag==='forbid'?'FORBIDDEN':'UNSAFE'))
  assert.deepEqual((await c.download(head)).data,{text:'a'})
  assert.equal((await c.inspect()).revision,entry.revision)
  delete dav.quirks[flag]
 }
})

test('one small index publishes only after unique content, reads without exposing titles and restores every MIME type',async()=>{
 const dav=server(),events=[]
 const client=dav.client({onProgress:p=>events.push(p)})
 const data={sites:[{name:'私人网站',href:'https://private.example/?q=hello'}],enabled:true}
 const id='record:layout.'+'f'.repeat(100)
 const a=video('same'),b=new Blob(['{}'],{type:'application/json'})
 const assets=new Map([['tile:1',a],['tile:2',video('same')],[id,b],['paper:active',a]])
 const head=await client.upload({expected:null,data,assets,check:()=>true})
 assert.equal(head.previous,null)
 assert.equal(head.count,4)
 assert.equal(head.bytes,Buffer.byteLength(JSON.stringify(data))+6)
 assert.ok(head.updatedAt>0)
 const writes=dav.calls.filter(change)
 assert.equal(writes.filter(part).length,1) // the tiny JSON record is in the manifest
 assert.equal(writes.at(-1).name,'head.json')
 assert.ok(!dav.calls.some(r=>r.method==='HEAD'&&r.name.startsWith('revision-')))
 assert.equal(writes.at(-1).create,'*')
 assert.ok(writes.filter(part).every(r=>r.create==='*'))
 assert.ok(!dav.calls.some(x=>/私人|private\.example|record:|paper:|tile:/.test(x.name)))
 const body=dav.files.get('head.json').bytes.toString('utf8')
 assert.ok(body.length<1024)
 assert.doesNotMatch(body,/私人|private\.example|tile:/)
 assert.ok([...dav.files.values()].some(f=>hash(f.bytes)===head.revision))
 assert.ok(events.length>0&&events.every(e=>e.phase&&e.done>=0&&e.done<=e.total)&&events.at(-1).done===events.at(-1).total)
 dav.calls.length=0
 assert.deepEqual(await client.inspect(),head)
 assert.equal(dav.calls.length,1)
 const fresh=dav.client()
 const result=await fresh.download(head)
 assert.deepEqual(result.head,head)
 assert.deepEqual(result.data,data)
 assert.equal(result.assets.get('tile:1').type,'video/mp4')
 assert.equal(result.assets.get(id).type,'application/json')
 assert.equal(await result.assets.get(id).text(),'{}')
 assert.equal(await result.assets.get('tile:2').text(),'same')
 assert.equal(result.assets.get('tile:1'),result.assets.get('tile:2'))
 assert.equal(dav.calls.filter(r=>r.method==='GET'&&part(r)).length,1)
})

test('one edited configuration record moves without transferring an unchanged layout or a renamed video again',async()=>{
 const dav=server(),c=dav.client()
 const data={windowsSettings:true,desktopData:{tiles:'{"groups":[]}'},pages:[{uid:'x',items:[]}]}
 const before=await packageOf(data)
 before.assets.set('tile:old',video('same'))
 const first=await c.upload({...before,expected:null})
 dav.calls.length=0
 const after=await packageOf({...data,windowsSettings:false})
 after.assets.set('tile:new',video('same'))
 const second=await dav.client().upload({...after,expected:first})
 assert.equal(second.previous,first.revision)
 assert.notEqual(second.revision,first.revision)
 assert.equal(dav.calls.filter(r=>part(r)&&change(r)).length,0)
 assert.equal(dav.calls.filter(r=>part(r)&&r.method==='GET').length,0)
 assert.equal(dav.calls.filter(change).at(-1).tag,first.etag)
 dav.calls.length=0
 const result=await c.download(second,{local:before.assets})
 assert.equal(dav.calls.filter(r=>part(r)&&r.method==='GET').length,0)
 assert.equal(await result.assets.get('tile:new').text(),'same')
 const config=await records.assemble(result.data.index,k=>result.assets.get('record:'+k).text())
 assert.deepEqual(config,{...data,windowsSettings:false})
 assert.equal(result.assets.has('tile:old'),false)
 dav.calls.length=0
 const again=await c.upload({data:after.data,assets:new Map([...after.assets].reverse()),expected:second})
 assert.deepEqual(again,second)
 assert.equal(dav.calls.filter(r=>change(r)&&(part(r)||r.name.endsWith('.json'))).length,0)
 const old=await c.download(second,{previous:true})
 assert.equal(old.head.revision,first.revision)
 assert.equal(await old.assets.get('tile:old').text(),'same')
 assert.equal(old.assets.has('tile:new'),false)
})

test('a stale writer cannot race a second device or publish after a local change during an await',async()=>{
 for(const prior of [false,true]){
  const dav=server()
  const client=dav.client(),expected=prior?await first(dav):null
  await assert.rejects(client.upload({expected,data:{x:3},check:async()=>false}),error('STALE'))
  assert.deepEqual(await client.inspect(),expected)
  let winner
  await assert.rejects(client.upload({expected,data:{x:4},check:async()=>{
   winner=await dav.client().upload({expected,data:{x:8}})
   return true
  }}),error('CONFLICT'))
  assert.deepEqual(await client.inspect(),winner)
  await assert.rejects(client.upload({expected,data:{x:5}}),error('CONFLICT'))
  await assert.rejects(client.upload({data:{x:6}}),error('INVALID'))
  assert.equal((await client.download(winner)).data.x,8)
  if(prior)await assert.rejects(client.download(expected),error('CONFLICT'))
 }
})

test('an interrupted upload leaves a complete old revision, and retries reusing already uploaded parts on servers without HEAD',async()=>{
 const dav=server()
 const old=await first(dav)
 const bytes=new Uint8Array(24*1024*1024+5)
 for(let i=0;i<4;i++)bytes[i*8*1024*1024]=i+1
 const assets=new Map([['tile:clip',video(bytes)]])
 const allow={expected:old,data:{state:1},assets}
 dav.quirks.noHead=true
 dav.quirks.interrupt=r=>r.name==='head.json'&&change(r)?507:0
 await assert.rejects(dav.client().upload(allow),error('SPACE'))
 assert.equal(dav.calls.filter(r=>part(r)&&change(r)).length,2)
 assert.deepEqual(await dav.client().inspect(),old)
 assert.deepEqual((await dav.client().download(old)).data,{text:'a'})
 dav.calls.length=0
 delete dav.quirks.interrupt
 const next=await dav.client().upload(allow)
 assert.equal(dav.calls.filter(r=>part(r)&&change(r)).length,0)
 const restored=await dav.client().download(next)
 assert.deepEqual(new Uint8Array(await restored.assets.get('tile:clip').arrayBuffer()),bytes)
})

test('bad metadata never chooses a path and missing, truncated or altered cloud bytes never reach restore',async()=>{
 const dav=server(),c=dav.client()
 const head=await first(dav,{},new Map([['tile:abc',video('abc')]]))
 const name=dav.calls.find(r=>change(r)&&part(r)).name
 const rev=dav.calls.find(r=>change(r)&&r.name.endsWith('.json')&&r.name!=='head.json').name
 dav.store(name,Buffer.from('ab'))
 await assert.rejects(c.download(head),error('INTEGRITY'))
 dav.store(name,Buffer.from('xyz'))
 await assert.rejects(c.download(head),error('INTEGRITY'))
 dav.files.delete(name)
 await assert.rejects(c.download(head),error('MISSING'))
 dav.store(rev,Buffer.from('{}'))
 await assert.rejects(c.download(head),error('INTEGRITY'))
 await assert.rejects(c.download(head,{previous:true}),error('MISSING'))
 const bad=JSON.parse(dav.files.get('head.json').bytes)
 dav.store('head.json',Buffer.from(JSON.stringify({...bad,revision:'../../another-account'})))
 await assert.rejects(c.inspect(),error('INVALID'))
 assert.ok(!dav.calls.some(r=>r.name.includes('another-account')))
})

test('bytes, counts, identifiers and active MIME types are rejected before uploading user data',async()=>{
 const dav=server()
 for(const id of ['','../secret','tile:../x','name?x','x'.repeat(193),'__proto__','constructor','a#b'])
  await assert.rejects(first(dav,{},new Map([[id,video('x')]])),error('INVALID'))
 for(const type of ['application/javascript','text/html','image/svg+xml','image/png;foo=js'])
  await assert.rejects(first(dav,{},new Map([['x',new Blob(['x'],{type})]])),error('INVALID'))
 const tiny=video('a')
 await assert.rejects(first(dav,{},new Map(Array.from({length:2049},(_,i)=>['id:'+i,tiny]))),error('LIMIT'))
 const unit=new Blob([new Uint8Array(1024*1024)])
 const big=new Blob(Array(100).fill(unit))
 await assert.rejects(first(dav,{},new Map([['id',new Blob([big,tiny])]])),error('LIMIT'))
 await assert.rejects(first(dav,{},new Map(Array.from({length:6},(_,i)=>['id:'+i,big]))),error('LIMIT'))
 assert.equal(dav.calls.filter(change).length,0)
})
