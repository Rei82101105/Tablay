const {test}=require('node:test')
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const server=require('./webdav_server.cjs')
const dat=value=>new Blob([JSON.stringify({value})],{type:'application/json'})
const file=value=>new Blob([value],{type:'image/png'})
const part=r=>r.name.endsWith('.bin')
const write=r=>r.method==='PUT'
const records=count=>new Map(Array.from({length:count},(_,i)=>['record:'+i,dat(i)]))
const packedRecords=count=>new Map(Array.from({length:count},(_,i)=>['record:'+i,dat('x'.repeat(1100)+i)]))

test('tiny JSON settings share their manifest and never inline user media',async()=>{
 for(const history of [true,false]){
  const dav=server(),c=dav.client({history}),assets=records(4)
  const first=await c.upload({expected:null,data:{},assets})
  assert.ok(!dav.calls.some(part))
  dav.calls.length=0
  assets.set('record:0',dat('主题色'))
  const second=await c.upload({expected:first,data:{},assets})
  assert.ok(!dav.calls.some(part))
  if(history)assert.equal(dav.calls.filter(write).length,1)
  assert.equal(await (await c.download(second)).assets.get('record:0').text(),await dat('主题色').text())
  const alias=assets.get('record:0')
  assets.set('tile:test',file(await alias.text()))
  const third=await c.upload({expected:second,data:{},assets})
  assert.equal(dav.calls.filter(r=>write(r)&&part(r)).length,1)
  const cold=await dav.client({history}).download(third)
  assert.equal(cold.assets.get('tile:test').type,'image/png')
  assert.equal(await cold.assets.get('record:0').text(),await alias.text())
 }
})

test('inline validation rejects altered content and crossing the 8 KiB boundary does not lose data',async()=>{
 const dav=server(),c=dav.client({history:true})
 const whole=new Blob([' '.repeat(8190)+'{}'],{type:'application/json'})
 const assets=new Map([['record:workspace',whole]])
 const small=await c.upload({expected:null,data:{},assets})
 assert.ok(!dav.calls.some(part))
 assets.set('record:new',dat(1))
 const big=await c.upload({expected:small,data:{},assets})
 assert.equal(dav.calls.filter(r=>write(r)&&part(r)).length,1)
 assert.equal(await (await c.download(big)).assets.get('record:workspace').text(),await whole.text())
 assets.delete('record:new')
 const again=await c.upload({expected:big,data:{},assets})
 assert.equal(again.revision,small.revision)
 const last=dav.calls.filter(write).at(-1).name
 const {inline}=JSON.parse(dav.files.get(last).bytes)
 assert.equal(inline.length,1)
 const pack=require('../src/webdav-pack.js')
 const hash=async blob=>createHash('sha256').update(new Uint8Array(await blob.arrayBuffer())).digest('hex')
 const files=pack.create({partBytes:8*1024*1024,maxBytes:512*1024*1024,hash,error:require('../src/webdav-transport.js').error})
 const key=inline[0][0],record={id:'record:workspace',parts:[key],size:whole.size,type:whole.type}
 const bad=[[key,Buffer.alloc(whole.size).toString('base64')]]
 await assert.rejects(files.extract([record],bad,new Map([[key,whole.size]])),e=>e.code==='INTEGRITY')
 await assert.rejects(files.extract([record],inline.concat(inline),new Map([[key,whole.size]])),e=>e.code==='INVALID')
})

test('2048 records are packed into one request per direction with one tiny upload on the next edit',async()=>{
 const dav=server(),c=dav.client({history:true}),assets=records(2048)
 const expected=await c.upload({data:{},assets,expected:null})
 assert.equal(dav.calls.filter(r=>write(r)&&part(r)).length,1)
 assert.ok(dav.calls.length<16)
 dav.calls.length=0
 const out=await dav.client({history:true}).download(expected)
 assert.equal(out.assets.size,2048)
 assert.equal(await out.assets.get('record:993').text(),await dat(993).text())
 assert.equal(dav.calls.filter(r=>r.method==='GET'&&part(r)).length,1)
 const changed=new Map(assets)
 changed.set('record:0',dat('edit'))
 changed.delete('record:2')
 changed.set('record:x',dat(3))
 dav.calls.length=0
 const next=await c.upload({data:{},expected,assets:changed})
 const delta=dav.calls.filter(part)
 assert.equal(delta.filter(write).length,1)
 assert.equal(new Set(delta.map(r=>r.name)).size,1)
 assert.equal(dav.files.get(delta.find(write).name).bytes.length,dat('edit').size)
 dav.calls.length=0
 const updated=await c.download(next,{local:assets})
 assert.equal(dav.calls.filter(r=>r.method==='GET'&&part(r)).length,1)
 assert.equal(await updated.assets.get('record:0').text(),await dat('edit').text())
 assert.ok(!updated.assets.has('record:2'))
 assert.equal(updated.assets.get('record:x'),updated.assets.get('record:3'))
 const restored=await dav.client({history:true}).download(next)
 assert.equal(await restored.assets.get('record:1436').text(),await dat(1436).text())
 assert.deepEqual(await c.upload({data:{},assets:changed,expected:next}),next)
})

test('a cold restore coalesces small binary media independently of records and keeps their exact MIME',async()=>{
 const dav=server(),c=dav.client(),assets=packedRecords(80)
 for(let i=0;i<10;i++)assets.set('tile:'+i,file('tiny'+i))
 assets.set('paper:active',assets.get('tile:0'))
 const head=await c.upload({expected:null,data:{},assets})
 assert.equal(dav.calls.filter(r=>write(r)&&part(r)).length,2)
 const restored=await dav.client().download(head,{local:packedRecords(80)})
 assert.equal(dav.calls.filter(r=>r.method==='GET'&&part(r)).length,1)
 assert.equal(await restored.assets.get('tile:2').text(),'tiny2')
 assert.equal(restored.assets.get('tile:2').type,'image/png')
 assert.equal(restored.assets.get('paper:active'),restored.assets.get('tile:0'))
})

test('corrupt bundle mappings cannot alias unrelated bytes, expand sizes or redirect a request',async()=>{
 const dav=server(),c=dav.client()
 const head=await c.upload({expected:null,data:{},assets:packedRecords(8)})
 const original=dav.files.get('revision-'+head.revision+'.json').bytes
 const index=JSON.parse(dav.files.get('head.json').bytes)
 for(const mutate of [
  b=>{b.key='../another'},
  b=>{b.members[1][1]=0},
  b=>{b.members[1][0]=b.members[0][0]},
  b=>{b.size=20*1024*1024},
  b=>{const id=b.members[0][0];b.members[0][0]=b.members[1][0];b.members[1][0]=id}
 ]){
  const manifest=JSON.parse(original)
  mutate(manifest.bundles[0])
  const bytes=Buffer.from(JSON.stringify(manifest))
  const revision=createHash('sha256').update(bytes).digest('hex')
  dav.store('revision-'+revision+'.json',bytes)
  dav.store('head.json',Buffer.from(JSON.stringify({...index,revision})))
  await assert.rejects(c.download(await c.inspect()),e=>['INTEGRITY','LIMIT','INVALID'].includes(e.code))
  assert.ok(!dav.calls.some(r=>r.name.includes('another')))
 }
})

test('many incremental edits stay within a low-frequency provider budget on a fresh device',async()=>{
 const dav=server(),c=dav.client({history:true}),assets=packedRecords(64)
 let head=await c.upload({expected:null,data:{},assets})
 for(let i=0;i<55;i++){
  assets.set('record:'+i,dat('y'.repeat(1100)+i))
  head=await c.upload({expected:head,data:{},assets})
 }
 dav.calls.length=0
 const restored=await dav.client({history:true}).download(head)
 assert.ok(dav.calls.length<=46,'fragmented data required '+dav.calls.length+' requests')
 assert.equal(await restored.assets.get('record:0').text(),await assets.get('record:0').text())
 assert.equal(await restored.assets.get('record:54').text(),await assets.get('record:54').text())
 assert.deepEqual(await c.upload({expected:head,data:{},assets}),head)
})

test('a full 512-unit mixed snapshot fits in fewer than 90 upload probes and writes combined',async()=>{
 const pack=require('../src/webdav-pack.js')
 const hash=async blob=>createHash('sha256').update(new Uint8Array(await blob.arrayBuffer())).digest('hex')
 // One byte models 1 MiB. Verify the actual packing algorithm at its capacity
 // without allocating hundreds of MiB in every CI test run.
 const files=pack.create({partBytes:8,maxBytes:512,hash,error:require('../src/webdav-transport.js').error})
 const parts=new Map(),records=new Set()
 for(let i=0;i<64;i++){
  const body=new Blob([new Uint8Array(8).fill(i)])
  const id=await hash(body)
  parts.set(id,body)
  if(i%7===0)records.add(id)
 }
 const info={bytes:512,sizes:new Map([...parts.keys()].map(id=>[id,8]))}
 const {uploads,bundles}=await files.prepare(parts,records,info,null)
 assert.ok(uploads.size*2<90,'upload count '+uploads.size)
 assert.ok([...uploads.values()].every(body=>body.size<=24))
 const restored=new Map()
 await files.restore(bundles,info.sizes,restored,key=>uploads.get(key),()=>{})
 assert.equal(restored.size,64)
 for(const [id,blob] of restored)assert.equal(await hash(blob),id)
})

test('byte concatenation identical to another resource does not conflate distinct assets',async()=>{
 const dav=server(),c=dav.client()
 const assets=new Map([['tile:a',file('x')],['tile:b',file('y')],['record:j',file('xy')]])
 const head=await c.upload({expected:null,data:{},assets})
 const out=await c.download(head)
 for(const [id,blob] of assets)assert.equal(await out.assets.get(id).text(),await blob.text())
})
