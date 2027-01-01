// Deterministic local decode batches. No wall-clock threshold or browser required.
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const source=['icon-handoff','icon-cache'].map(name=>
 readFileSync(require.resolve('../plugins/bookmarks/'+name+'.js'),'utf8')).join('\n')
const flush=()=>new Promise(done=>setImmediate(done))

function fixture(t,{failCopy=false}={}){
 const siteIcon=Object.assign(()=>'<img>',{known:()=>null})
 const reads=[],observed=new Set(),handles=new Set(),clients=[]
 const errors=[]
 // The renderer catches bitmap errors to allow an image fallback. Check
 // ownership outside that catch, even when the fallback itself is expected.
 t.after(()=>{
  assert.deepEqual(errors,[])
  assert.equal(handles.size,0)
 })
 function consume(handle){
  if(!handles.delete(handle))errors.push('consumed twice')
 }
 // A PNG header is enough for the real resize path. Mock the decoder below.
 function entry(value){
  const bytes=Buffer.alloc(25)
  bytes.writeUInt32BE(0x89504e47)
  bytes.write('IHDR',12)
  bytes.writeUInt32BE(192,16)
  bytes.writeUInt32BE(96,20)
  bytes[24]=value
  return {src:'data:image/png;base64,'+bytes.toString('base64'),n:96}
 }
 function bitmap(width){
  const handle={width,height:width/2,close(){consume(handle)}}
  handles.add(handle)
  return handle
 }
 runInNewContext(source,{
  siteIcon,window:new EventTarget(),location:{protocol:'file:'},privateHost:false,Platform:{extension:false},
  Core:{siteSource:()=>'local',active:()=>false},state:{fileSources:{local:{id:'book'}}},
  PageStandby:{watch:client=>clients.push(client)},queueMicrotask,clearTimeout,performance,
  Blob,Uint8Array,atob,ImageBitmapRenderingContext:class{},
  createImageBitmap(src,options){
   if(src instanceof Blob)return new Promise((resolve,reject)=>reads.push({
    finish:()=>resolve(bitmap(options.resizeWidth)),fail:()=>reject(Error('bad image'))
   }))
   if(!handles.has(src))errors.push('copied a consumed bitmap')
   if(failCopy){failCopy=false;return Promise.reject(Error('copy failed'))}
   return Promise.resolve(bitmap(src.width))
  },
  createBookArtwork:()=>({stored:async url=>entry(url.endsWith('/other')?2:1)}),
  IntersectionObserver:class{
   observe(el){observed.add(el)}
   unobserve(el){observed.delete(el)}
  },
  document:Object.assign(new EventTarget(),{readyState:'complete',createElement(localName){
   return {localName,dataset:{},setAttribute(){},getContext:()=>({
    transferFromImageBitmap:consume
   })}
  }})
 })
 const root={querySelectorAll:()=>[]}
 function board(edge){
  const controller=new AbortController(),draw=siteIcon.renderer(root,controller.signal)
  draw.setLargeBoard(true,new EventTarget(),edge)
  const item=uid=>({uid,name:uid,url:'https://one.example/'+uid})
  return {
   prime:uid=>draw.prime(item(uid)),
   take(uid){
    let image
    draw({append:el=>{image=el},querySelector:()=>null},item(uid))
    return image
   },
   stop:()=>controller.abort()
  }
 }
 return {board,siteIcon,observed,root,reads,sleep:()=>clients.forEach(client=>client.sleep())}
}

test('share only concurrent stored PNG decodes at the same size, never a consumed handle',async t=>{
 const {board,reads}=fixture(t)
 const small=board(48),large=board(96)
 const ids=Array.from({length:8},(_,i)=>String(i))
 ids.forEach(small.prime)
 small.prime('other')
 large.prime('wide')
 await flush()
 assert.equal(reads.length,3,'eight identical PNGs, one different PNG and a second display size')
 for(const job of reads)job.finish()
 await flush()
 const tiles=ids.map(small.take)
 assert.equal(new Set(tiles).size,ids.length)
 for(const el of [...tiles,small.take('other')])assert.deepEqual([el.width,el.height],[48,24])
 assert.equal(large.take('wide').width,96)
 small.prime('later')
 await flush()
 assert.equal(reads.length,4,'no persistent bitmap cache')
 small.stop()
 reads.at(-1).finish()
 await flush()
})

test('failed reads fall back to images, and standby separates late work from a fresh batch',async t=>{
 const {board,reads,sleep}=fixture(t)
 const first=board(48)
 first.prime('a')
 first.prime('b')
 await flush()
 assert.equal(reads.length,1)
 reads[0].fail()
 await flush()
 for(const id of ['a','b'])assert.equal(first.take(id).localName,'img')
 first.prime('retry')
 await flush()
 sleep()
 const next=board(48)
 next.prime('new')
 await flush()
 assert.equal(reads.length,3)
 reads[1].finish()
 await flush()
 next.prime('alias')
 await flush()
 assert.equal(reads.length,3,'late completion must not retire the new batch')
 reads[2].finish()
 await flush()
 assert.equal(next.take('alias').width,48)
 assert.equal(next.take('new').width,48)
})

test('one failed bitmap copy leaves the other aliases intact',async t=>{
 const {board,reads}=fixture(t,{failCopy:true})
 const list=board(48),ids=['one','two','three']
 ids.forEach(list.prime)
 await flush()
 assert.equal(reads.length,1)
 reads[0].finish()
 await flush()
 assert.deepEqual(ids.map(id=>list.take(id).localName).sort(),['canvas','canvas','img'])
})

test('a redraw without any new lazy icons releases only disconnected observers',async t=>{
 const {siteIcon,observed,root}=fixture(t)
 const append=siteIcon.renderer(root)
 const old={isConnected:true,hasAttribute:()=>false},kept={...old}
 for(const image of [old,kept])append({querySelector:()=>image},{name:'unseen'})
 await flush()
 assert.equal(observed.size,2)
 siteIcon.renderer(root)
 old.isConnected=false
 await flush()
 assert.deepEqual([...observed],[kept])
})

test('same-host file links share local lookups, offline misses and simulated website requests',async()=>{
 const library=readFileSync(require.resolve('../plugins/bookmarks/icon-library.js'),'utf8')
 for(const online of [false,true]){
  const requests=[],reads=[]
  const create=runInNewContext(library+';createBookArtwork',{
   Core:{web:()=>true},URL,AbortController,setTimeout,clearTimeout,
   fetch:async url=>{
    requests.push(url)
    return new Response(new Uint8Array([1]),{headers:{'Content-Type':'image/png'}})
   }
  })
  const art=create({
   online:()=>online,origin:url=>new URL(url).origin,limit:()=>work=>work(),day:86400000,
   store:{lookup:async key=>{reads.push(key);return {key}},put:async()=>true},
   load:async()=>({naturalWidth:64,naturalHeight:64}),size:()=>64,bitmap:()=>'data:image/png;base64,AQ=='
  })
  const resolve=i=>art.resolve('https://same.example/'+i,'file',()=>true)
  const results=await Promise.all(Array.from({length:8},(_,i)=>resolve(i)))
  results.push(await resolve(9))
  assert.ok(results.every(entry=>online?entry?.n===64:!entry))
  assert.deepEqual(reads,['book-icon/2/file','book-icon/2/host/https://same.example'])
  assert.deepEqual(requests,online?['https://same.example/apple-touch-icon.png']:[])
 }
})
