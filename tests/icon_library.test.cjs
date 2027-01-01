const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const source=readFileSync(require.resolve('../plugins/bookmarks/icon-library.js'),'utf8')

const book='test-book',url='https://local.example/entry',png='data:image/png;base64,iVBORw0KGgo='

function fixtures(){
 let now=0
 const entries=new Map(),markerReads=[]
 const store={
  async lookup(key){
   if(key==='book-icon/2/'+book)markerReads.push(now)
   return {key,entry:entries.get(key)}
  },
  async put(key,src,n,ttl,online,details){
   entries.set(key,{src,n,expires:now+ttl,online,...details})
   return true
  }
 }
 // The clock advances only when asked. No timers or network APIs are installed.
 const create=runInNewContext(source+';createBookArtwork',{URL,Core:{web:()=>true},Date:{now:()=>now}})
 const tab=()=>create({
  store,online:()=>false,load:async()=>({naturalWidth:16,naturalHeight:16}),size:()=>16,
  bitmap:()=>png,origin:url=>new URL(url).origin,limit:()=>fn=>fn(),day:86400000
 })
 async function importArtwork(writer){
  const images=writer.importImages()
  images.add(url,png)
  await images.save(book)
 }
 return {tab,store,importArtwork,markerReads,advance:ms=>{now+=ms}}
}

test('an open tab discovers embedded icons added by another tab on the next access after a short miss',async()=>{
 const {tab,importArtwork,markerReads,advance}=fixtures()
 const reader=tab(),writer=tab()
 const read=()=>reader.stored(url,book)
 await Promise.all(Array.from({length:256},read))
 assert.equal(markerReads.length,1)
 await importArtwork(writer)
 assert.equal((await writer.stored(url,book)).src,png)
 advance(29999)
 assert.equal(await read(),undefined)
 assert.equal(markerReads.length,2) // Initial read plus the writer's lookup for the marker key.
 advance(1)
 assert.equal(markerReads.length,2)
 const refreshed=await Promise.all(Array.from({length:256},read))
 assert.ok(refreshed.every(entry=>entry?.src===png))
 assert.equal(markerReads.length,3)
 advance(86400000)
 assert.equal((await read()).src,png)
 assert.equal(markerReads.length,3)
})

test('a slow marker read stays shared and cannot undo a newer local import',async()=>{
 const {tab,store,importArtwork,advance,markerReads}=fixtures()
 const reader=tab(),lookup=store.lookup
 let release
 store.lookup=key=>{
  store.lookup=lookup
  return new Promise(resolve=>{release=()=>resolve({key})})
 }
 const first=reader.stored(url,book)
 advance(60000)
 const second=reader.stored(url,book)
 assert.equal(markerReads.length,0)
 await importArtwork(reader)
 release()
 await Promise.all([first,second])
 assert.equal((await reader.stored(url,book)).src,png)
})
