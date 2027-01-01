const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')

const source=readFileSync(require.resolve('../plugins/bookmarks/icon-library.js'),'utf8')
const url='https://example.invalid/one',png='data:image/png;base64,iVBORw0KGgo='
const hit={src:png,n:96,expires:Date.now()+86400000}

function fixture(entry,localIcon,online=false){
 const PageStandby={asleep:false},counts={reads:0,writes:0}
 const store={
  async lookup(key){counts.reads++;return {entry,key}},
  async put(){counts.writes++;return false}
 }
 const create=runInNewContext(source+';createBookArtwork',{PageStandby,URL,Core:{web:()=>true}})
 const art=create({store,online:()=>online,localIcon,origin:value=>new URL(value).origin,
  limit:()=>work=>work(),day:86400000})
 const sleep=()=>{PageStandby.asleep=true;art.trim()}
 const wake=()=>{PageStandby.asleep=false}
 return {art,store,counts,sleep,wake,read:()=>art.resolve(url,null,()=>true)}
}

test('standby discards reconstructible artwork and leaves the foreground cache usable',async()=>{
 const {art,read,counts,sleep,wake}=fixture(hit)
 assert.equal((await read()).src,png)
 assert.equal((await art.stored(url)).src,png)
 assert.equal(counts.reads,1)
 sleep()
 assert.equal((await art.stored(url)).src,png)
 assert.equal(counts.reads,2)
 wake()
 assert.equal((await read()).src,png)
 assert.equal((await read()).src,png)
 assert.deepEqual(counts,{reads:3,writes:0})
})

test('standby keeps negative hits and artwork that could not be saved',async()=>{
 for(const value of [null,hit]){
  const {read,sleep,wake,counts}=fixture(undefined,async()=>value)
  assert.equal((await read())?.src,value?.src)
  sleep()
  wake()
  assert.equal((await read())?.src,value?.src)
  assert.deepEqual(counts,{reads:1,writes:1})
 }
 const {read,sleep,wake,counts}=fixture({path:1,online:true,expires:hit.expires},null,true)
 const first=await read()
 sleep()
 wake()
 assert.equal(first.src,'https://example.invalid/favicon.ico')
 assert.equal((await read()).src,first.src)
 assert.deepEqual(counts,{reads:1,writes:0})
})

test('a shared lookup completing during standby is delivered without refilling the cache',async()=>{
 const {store,read,counts,sleep,wake}=fixture(hit)
 const lookup=store.lookup
 let release,ready
 const waiting=new Promise(done=>{ready=done})
 store.lookup=async key=>{
  store.lookup=lookup
  await new Promise(done=>{release=done;ready()})
  return lookup(key)
 }
 const first=read(),second=read()
 await waiting
 sleep()
 release()
 assert.equal((await first).src,png)
 assert.equal((await second).src,png)
 assert.equal(counts.reads,1)
 wake()
 assert.equal((await read()).src,png)
 assert.equal(counts.reads,2)
})

test('an unfinished write is retained until its durability is known',async()=>{
 for(const saved of [true,false]){
  const {store,read,counts,sleep,wake}=fixture(undefined,async()=>hit)
  let finish,ready
  const writing=new Promise(done=>{ready=done})
  store.put=()=>new Promise(done=>{finish=done;ready()})
  const pending=read()
  await writing
  sleep()
  assert.equal((await read()).src,png)
  assert.equal(counts.reads,1)
  finish(saved)
  assert.equal((await pending).persisted,saved)
  wake()
  if(saved)store.lookup=async key=>{counts.reads++;return {key,entry:hit}}
  assert.equal((await read()).src,png)
  assert.equal(counts.reads,saved?2:1)
 }
})

test('a slower automatic lookup cannot overwrite the manual result during standby',async()=>{
 let release,ready,calls=0
 const waiting=new Promise(done=>{ready=done})
 const {art,store,read,sleep}=fixture(undefined,async()=>{
  if(++calls>1)return hit
  await new Promise(done=>{release=done;ready()})
  return {...hit,n:64}
 },true)
 const writes=[]
 store.put=async(key,src,n)=>{writes.push(n);return true}
 const first=read()
 await waiting
 const result=await art.complete([],{hosts:new Map([[new URL(url).origin,url]]),retry:true})
 assert.equal(result.saved,1)
 sleep()
 release()
 assert.equal((await first).n,96)
 assert.deepEqual(writes,[96])
})
