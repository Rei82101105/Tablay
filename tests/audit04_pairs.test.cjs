const test=require('node:test')
const assert=require('node:assert/strict')
const index=require('../src/config-index.js')(require('../kernel/config-records.js'))
const snap=require('../src/webdav-snapshot.js')(index)

// A workspace includes the site tree, every layout.* or layouts.* page and
// the pictures those layouts reference. Preferences merge by section, not
// field. Imported originals (libraries) are independent of those layouts.
const seed=9104
async function pair(count,pick,sample){
 const media=sample.toString(16).padStart(32,'0'),key='tile:'+media
 const tiles=name=>JSON.stringify({groups:[{name,pins:[{card:'imageCard',media}]}]})
 const rest=Object.fromEntries(Array.from({length:count-1},(_,i)=>['source-'+i,'{}']))
 const doc={schemaVersion:1,layout:'tiles',pages:[],davBooks:[],motion:true,engine:'bing',
  paperBackup:{version:1,kind:'preset'},desktopData:{tiles:tiles('old'),...rest}}
 const pack=(desktopData,patch={})=>snap.pack({...doc,desktopData,...patch},
  new Map(desktopData.tiles?[[key,new Blob(['synthetic'])]]:[]))
 const before=await pack(doc.desktopData)
 const basis=snap.basis('r1',before,before)
 const edited={tiles:tiles('改动 '+pick),...rest}
 const reordered={...rest,tiles:edited.tiles}
 const other={...doc.desktopData,['source-'+pick]:'{"changed":true}'}
 const a=await pack(edited),b=await pack(reordered),deleted=await pack(rest)
 const both=(x,y)=>[snap.resolve(basis,x,y),snap.resolve(basis,y,x)]
 if(count===250){
  assert.ok(before.assets.has('record:layouts.0'))
  assert.ok(deleted.assets.has('record:layout.source-0'))
 }

 for(const plan of both(a,b)){
  assert.deepEqual(plan.conflicts,[])
  assert.equal(plan.ours.size+plan.theirs.size,0)
  assert.deepEqual(await snap.unpack(plan.merged),{...doc,desktopData:edited})
 }
 // Converged workspace edits must not mask two outstanding preferences.
 const left=await pack(edited,{motion:false}),right=await pack(reordered,{engine:'google'})
 for(const [i,plan] of both(left,right).entries()){
  assert.deepEqual(plan.conflicts,[])
  assert.deepEqual([...plan.ours],[i?'search':'appearance'])
  assert.deepEqual([...plan.theirs],[i?'appearance':'search'])
  assert.deepEqual(await snap.unpack(plan.merged),{...doc,desktopData:edited,motion:false,engine:'google'})
  assert.equal(await plan.merged.assets.get(key).text(),'synthetic')
 }
 for(const plan of both(deleted,await pack(doc.desktopData,{motion:false}))){
  assert.deepEqual(plan.conflicts,[])
  assert.deepEqual(await snap.unpack(plan.merged),{...doc,desktopData:rest,motion:false})
  assert.ok(!plan.merged.assets.has(key))
 }
 for(const [x,y,family] of [
  [a,await pack(other),'workspace'],
  [deleted,a,'workspace'],
  [left,await pack(reordered,{pinSettings:true}),'appearance']
 ])for(const plan of both(x,y)){
  assert.deepEqual(plan.conflicts,[family])
  assert.equal(plan.merged,undefined)
 }
}

test('two devices, both directions, including deletion across the paging boundary / seed '+seed,async()=>{
 let state=seed
 const next=()=>state=(Math.imul(state,1664525)+1013904223)>>>0
 for(let i=0;i<100;i++){
  // 250 layouts use paged records. Deleting one switches back to layout.*.
  const count=i===0?250:2+next()%9
  const pick=next()%(count-1)
  await pair(count,pick,next()).catch(error=>{
   error.message+=' (seed '+seed+', case '+i+', layouts '+count+', source '+pick+')'
   throw error
  })
 }
})

test('an interrupted merge must not persist an oversized retry baseline',async()=>{
 const limited=require('../src/config-index.js')(require('../kernel/config-records.js'),512)
 const dav=require('../src/webdav-snapshot.js')(limited)
 const pack=(name,custom=[])=>dav.pack({schemaVersion:1,pages:[{name}],davBooks:[],custom,
  paperBackup:{version:1,kind:'preset'}},new Map())
 // Both old sides fit separately. Only the old local layout combined with
 // the incoming search settings exceeds the index budget.
 const prior=dav.basis('r1',await pack('a'.repeat(240)),await pack('peer'))
 const search=[{name:'b'.repeat(240)}]
 const local=await pack('edited'),remote=await pack('peer',search)
 const {ours,merged}=dav.resolve(prior,local,remote)
 const restored=await pack('edited',search)
 assert.ok(dav.same(merged.data.index,restored.data.index))
 const checkpoint=dav.checkpoint('r2',restored,remote,prior,ours)
 assert.equal(checkpoint,undefined)
 const retry=dav.resolve(checkpoint??prior,restored,remote)
 assert.deepEqual([...retry.ours],['workspace'])
 assert.equal(retry.theirs.size,0)
 assert.ok(dav.same(retry.merged.data.index,restored.data.index))
})
