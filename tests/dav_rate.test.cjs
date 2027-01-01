const test=require('node:test')
const assert=require('node:assert/strict')
const {rateGate,schedule,allows}=require('../src/webdav-rate.js')
const url='https://dav.jianguoyun.com/dav/'
function fixture(){
 const memory=new Map(),starts=[]
 let now=10000000,concurrent=0
 const opts={url,interval:1,now:()=>now,storage:{getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v)},
  wait:async(ms)=>{now+=ms},send:async()=>{
   assert.equal(++concurrent,1);starts.push(now)
   await Promise.resolve()
   --concurrent;return new Response()
  }}
 return {opts,starts,advance:ms=>{now+=ms}}
}
test('Nutstore shares pacing and a single rolling window across clients and paths',async()=>{
 const {opts,starts,advance}=fixture()
 const a=rateGate(opts),b=rateGate({...opts,url:url+'other/',interval:0})
 await Promise.all([a.fetch(url),a.fetch(url),a.fetch(url)])
 for(let i=3;i<120;i++)assert.equal((await b.fetch(url)).status,200)
 assert.equal(starts.length,120)
 assert.ok(starts.slice(1).every((n,i)=>n-starts[i]>=1000))
 const blocked=await a.fetch(url)
 assert.equal(blocked.status,429)
 assert.ok(Number(blocked.headers.get('Retry-After'))>=1600)
 assert.equal(starts.length,120)
 advance(1800001)
 assert.equal((await b.fetch(url)).status,200)
})
test('a deliberate pause follows a server limit even when a tab is reopened; cancelled work does not consume budget',async()=>{
 const {opts,starts,advance}=fixture()
 const a=rateGate(opts)
 a.pause(opts.now()+120000)
 const b=rateGate(opts)
 assert.equal((await b.fetch(url)).status,429)
 assert.equal(starts.length,0)
 advance(130000)
 await b.fetch(url)
 await assert.rejects(b.fetch(url,{signal:AbortSignal.abort()}))
 assert.equal(starts.length,1)
 assert.equal((await a.fetch(url)).status,200)
})
test('startup is quiet, edits are coalesced and unconfigured, hidden and paused clients stay idle',()=>{
 const now=10_000_000,p={auto:true,base:{revision:'sync'},checked:now-1000}
 assert.equal(allows(p),true)
 for(const patch of [{auto:false},{base:null},{paused:'冲突'}])assert.equal(allows({...p,...patch}),false)
 assert.equal(schedule(p,now,false),1199000)
 assert.equal(schedule(p,now,true),239000)
 assert.equal(schedule({...p,checked:0},now,true),45000)
 assert.equal(schedule({...p,retryAt:now+600000},now,true),600000)
})
