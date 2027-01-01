const test=require('node:test')
const assert=require('node:assert/strict')
const engine=require('../src/webdav-engine.js')
const createSync=require('../src/webdav-sync.js')
const index=require('../src/config-index.js')(require('../kernel/config-records.js'))
const snap=require('../src/webdav-snapshot.js')(index)
const server=require('./webdav_server.cjs')
const doc=()=>({schemaVersion:1,layout:'tiles',pages:[{name:'first'}],motion:true,
  engine:'bing',desktopData:{tiles:'{"groups":[]}'},davBooks:[],paperBackup:{version:1,kind:'preset'}})
function device(cloud,history){
 const client=cloud.client({history}),profile={writable:true}
 let data=doc(),active=true,apply=0,choices=0,decision='remote',allow=true,onReview,bad=false
 function guard(){const raw=JSON.stringify(data);return {current:()=>JSON.stringify(data)===raw,assets:new Map()}}
 const local={
  guard,async capture(){
   if(bad)throw Error('missing attachment')
   return {...guard(),...await snap.pack(data,new Map())}
  },
  async preview(input){
   const next=await snap.unpack(input)
   return {access:{async silent(){return allow?{}:null}},
    async apply(grants,valid){assert.ok(valid());apply++;data=next;bad=false;return {}}}
  }}
 const ui={
  names:keys=>[...keys].join(' '),
  async direction({head}){choices++;return head?decision:'local'},
  async review(){await onReview?.();return {}},
  async conflict(){choices++;return decision}
 }
 const run=createSync({local,snap,ui,engine})
 return {profile,get data(){return data},get applied(){return apply},get choices(){return choices},
  select:value=>decision=value,grants:value=>allow=value,missing:()=>bad=true,
  active:value=>active=value,review:fn=>onReview=fn,
  async sync(mode='sync'){
   const change=await run({profile,client,mode,active:()=>active,progress(){},applied(){}})
   Object.assign(profile,change)
   return change.message
  }}
}
for(const history of [false,true])test('two-way, non-overlap and explicit conflict, then one-device recovery / '+history,async()=>{
 const cloud=server(),a=device(cloud,history),b=device(cloud,history)
 await a.sync()
 await b.sync()
 assert.equal(a.profile.base.revision,b.profile.base.revision)
 const calls=cloud.calls.length
 await a.sync('auto')
 assert.equal(cloud.calls.length,calls+1)
 a.data.motion=false
 b.data.pages[0].name='beta'
 await a.sync('auto');await b.sync('auto');await a.sync('auto')
 assert.equal(b.data.motion,false)
 assert.equal(a.data.pages[0].name,'beta')
 assert.equal(b.choices,1)
 a.data.pages[0].name='ours';b.data.pages[0].name='theirs';b.data.engine='google'
 await a.sync()
 const before=cloud.calls.length
 await assert.rejects(b.sync('auto'),{code:'ACTION'})
 assert.ok(!cloud.calls.slice(before).some(x=>x.method==='PUT'))
 assert.equal(b.data.pages[0].name,'theirs')
 await b.sync()
 assert.equal(b.data.pages[0].name,'ours')
 assert.equal(b.data.engine,'google')
 await a.sync()
 assert.equal(a.data.engine,'google')
 const rev=a.profile.base.revision
 b.missing()
 await b.sync('pull')
 assert.equal(b.data.engine,'google')
 b.missing()
 await b.sync('previous')
 assert.equal(b.data.engine,'bing')
 assert.equal(b.profile.auto,false)
 assert.equal(b.profile.base,null)
 await a.sync()
 assert.equal(rev,a.profile.base.revision)
})
test('identical edits advance the baseline without prompts, writes or re-applying settings',async()=>{
 const cloud=server(),a=device(cloud),b=device(cloud)
 await a.sync();await b.sync()
 a.data.pages[0].name=b.data.pages[0].name='same edit'
 await a.sync()
 const calls=cloud.calls.length,count=b.applied
 b.grants(false)
 await b.sync('auto')
 assert.equal(b.applied,count)
 assert.equal(b.profile.base.revision,a.profile.base.revision)
 assert.ok(!cloud.calls.slice(calls).some(x=>x.method==='PUT'))
})
test('never overwrite either side after an intervening local edit, a grant denial or a second remote writer',async()=>{
 const cloud=server(),a=device(cloud),b=device(cloud)
 await a.sync();await b.sync()
 const initial=b.applied
 a.data.motion=false;await a.sync()
 b.grants(false)
 await assert.rejects(b.sync('auto'),{code:'ACTION'})
 b.review(()=>b.data.pages[0].name='still editing')
 await assert.rejects(b.sync(),{code:'STALE'})
 b.review(async()=>{a.data.engine='other';await a.sync()})
 await assert.rejects(b.sync(),{code:'CONFLICT'})
 assert.equal(b.applied,initial)
 assert.equal(b.data.pages[0].name,'still editing')
 assert.equal(b.data.motion,true)
 b.active(false)
 await assert.rejects(b.sync(),{code:'STALE'})
})
test('read-only device cannot push and an empty server cannot trigger an unattended first upload',async()=>{
 const cloud=server(),p=device(cloud)
 await assert.rejects(p.sync('auto'),{code:'ACTION'})
 p.profile.writable=false
 p.missing()
 await assert.rejects(p.sync(),{code:'ACTION',message:/只读/})
 assert.equal(p.choices,0)
 assert.equal(cloud.files.size,0)
})
