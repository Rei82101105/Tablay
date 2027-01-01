// Persist small decoded icons outside the configuration and its backups.
// Keys are digests, never raw bookmark URLs. Storage failure is non-fatal.
function createIconStore(name,capacity=1024){
 let opening
 function open(){
  if(opening)return opening
  const attempt=new Promise((resolve,reject)=>{
   const req=indexedDB.open(name,1)
   let blocked=false
   req.onupgradeneeded=()=>req.result.createObjectStore('icons').createIndex('expires','expires')
   req.onerror=req.onblocked=()=>{blocked=true;reject(Error('Icon cache unavailable'))}
   req.onsuccess=()=>{
    const db=req.result
    // A blocked request can still complete after the caller has retried.
    if(blocked)return db.close()
    db.onversionchange=db.onclose=()=>{
     if(opening===attempt)opening=undefined
     db.close()
    }
    resolve(db)
   }
  })
  opening=attempt
  attempt.catch(()=>{if(opening===attempt)opening=undefined})
  return attempt
 }
 // One read transaction per batch, even on desktops with many previews.
 async function lookupMany(urls){
  try{
   const db=await open()
   const encoder=new TextEncoder()
   const keys=await Promise.all(urls.map(url=>crypto.subtle.digest('SHA-256',encoder.encode(url))))
   const store=db.transaction('icons').objectStore('icons')
   return await Promise.all(keys.map(key=>new Promise(resolve=>{
    const req=store.get(key)
    req.onsuccess=()=>resolve({key,entry:req.result})
    req.onerror=()=>resolve({key})
   })))
  }catch{return []}
 }
 // Icons entering the viewport together share a transaction. Retain
 // requests only while they are in flight.
 let pending=new Map(),batch=[]
 function lookup(url){
  if(pending.has(url))return pending.get(url)
  const read=new Promise(resolve=>{
   batch.push({url,resolve,requests:pending})
   if(batch.length===1)setTimeout(flush,0)
  })
  pending.set(url,read)
  return read
 }
 async function flush(){
  const jobs=batch
  batch=[]
  const rows=await lookupMany(jobs.map(job=>job.url))
  jobs.forEach(({url,resolve,requests},i)=>{
   requests.delete(url)
   resolve(rows[i]||{})
  })
 }
 let writes=[],budget=0
 async function commit(){
  const jobs=writes
  writes=[]
  if(!jobs.length)return
  let saved=false
  try{
   const db=await open()
   const tx=db.transaction('icons','readwrite'),store=tx.objectStore('icons')
   for(const job of jobs)store.put(job.record,job.key)
   // Amortise counting and pruning over many imports. Misses expire first.
   budget-=jobs.length
   if(budget<=0){
    budget=64
    const count=store.count()
    count.onsuccess=()=>{
     if(count.result<=capacity)return
     let drop=count.result-Math.floor(capacity*.95)
     const oldest=store.index('expires').openKeyCursor()
     oldest.onsuccess=()=>{
      const cursor=oldest.result
      if(!cursor)return
      store.delete(cursor.primaryKey)
      if(--drop)cursor.continue()
     }
    }
   }
   saved=await new Promise(done=>{
    tx.oncomplete=()=>done(true)
    tx.onabort=()=>done(false)
   })
  }catch{} // Private browsing and quota limits must not break the desktop.
  finally{for(const job of jobs)job.done(saved)}
 }
 function put(key,src,n,ttl,online,details){
  if(!key)return false
  return new Promise(done=>{
   writes.push({key,record:{src,n,online,expires:Date.now()+ttl,...details},done})
   if(writes.length===1)setTimeout(commit,0)
  })
 }
 async function clear(){
  // A rapid off/on must not join a read that began before the clear.
  pending=new Map()
  for(const job of writes)job.done(false)
  writes=[]
  try{
   const db=await open()
   db.transaction('icons','readwrite').objectStore('icons').clear()
  }catch{} // Storage may be disabled.
 }
 return {lookup,lookupMany,put,clear}
}
const iconStore=createIconStore('tablay.icons',16384)
const enhancedStore=createIconStore('tablay.enhanced',4096)
;(()=>{
 const markup=siteIcon
 const standby=typeof PageStandby==='undefined'?null:PageStandby
 const catalog=typeof createCatalogRasters==='function'?createCatalogRasters():null
 const remoteCache=new Map(),misses=new Map()
 const chromium=location.protocol==='chrome-extension:'
 // A desktop edit can defer restoring another tab's changes. Pause requests
 // until this tab has actually loaded the current settings, even during a drag.
 let checkVersion=false
 window.addEventListener('storage',e=>{
  if(e.key===storeKey||e.key===null)checkVersion=true
 })
 function online(){
  if(privateHost||!Platform.extension||!Core.active(state,'bookmarks')||!navigator.onLine||!state.onlineIcons||!Platform.icons.allowed)return false
  if(checkVersion){
   try{if(localStorage.getItem(storeKey)!==saved)return false}catch{return false}
   checkVersion=false
  }
  return true
 }
 const size=image=>Math.min(image.naturalWidth,image.naturalHeight)
 function cached(url){
  const path=new URL(Platform.api.runtime.getURL('/_favicon/'))
  path.searchParams.set('pageUrl',url)
  path.searchParams.set('size','128')
  return path.href
 }
 function origin(url){
  const u=new URL(url)
  if(u.protocol!=='https:'||u.port||u.username||u.password||!u.hostname.includes('.')||u.hostname.endsWith('.')||
    /[^\da-z.-]|\.(?:local|lan|internal|localhost|localdomain|home|intranet|corp|private|onion|arpa|invalid|\d+)$/i.test(u.hostname))return ''
  return u.origin
 }
 // Do not let probes for a higher resolution icon delay the tab's load event.
 const loaded=document.readyState==='complete'?Promise.resolve():new Promise(resolve=>
  window.addEventListener('load',()=>setTimeout(resolve,0),{once:true}))
 function limit(max){
  const queue=[]
  let active=0
  function pump(){
   if(!queue.length||active>=max)return
   active++
   const {task,done}=queue.shift()
   task().then(done,()=>done(null)).finally(()=>{active--;pump()})
  }
  return task=>new Promise(done=>{queue.push({task,done});pump()})
 }
 const network=limit(6),local=limit(8)
 function load(src,cors=false){
  const image=new Image()
  image.referrerPolicy='no-referrer'
  if(cors)image.crossOrigin='anonymous'
  image.src=src
  return new Promise(resolve=>{
   const timer=setTimeout(()=>{image.removeAttribute('src');resolve(null)},2500)
   image.decode().then(()=>resolve(image),()=>{
    // A server can reject anonymous reads while still permitting display.
    // Only retry a genuine network source, never a timed-out or invalid image.
    if(cors==='displayFallback'&&image.src.startsWith('https:')&&online())resolve(load(src))
    else resolve(null)
   }).finally(()=>clearTimeout(timer))
  })
 }
 function draw(image,width,height=width){
  const canvas=document.createElement('canvas')
  canvas.width=width
  canvas.height=height
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  if(width<image.naturalWidth||height<image.naturalHeight)ctx.imageSmoothingQuality='high'
  ctx.drawImage(image,0,0,width,height)
  return ctx
 }
 // Chrome returns a generic icon on a cache miss, and may repeat each pixel
 // of a small cached bitmap to fill the requested 128px square.
 let placeholder
 function samplePixels(image){
  return new Uint32Array(draw(image,16).getImageData(0,0,16,16).data.buffer)
 }
 async function cacheSize(image){
  if(!image)return 0
  try{
   if(!placeholder)placeholder=load(cached('https://tablay-no-icon.invalid/'))
    .then(sample=>sample&&samplePixels(sample)).catch(()=>null)
   const generic=await placeholder
   const sample=samplePixels(image)
   if(!sample.some(Boolean)||generic&&sample.every((pixel,i)=>pixel===generic[i]))return 0
   const n=size(image)
   if(n!==128||image.naturalWidth!==image.naturalHeight)return n
   const pixels=new Uint32Array(draw(image,n).getImageData(0,0,n,n).data.buffer)
   let block=1
   outer:while(block<8){
    for(let y=0;y<n;y+=2*block)for(let x=0;x<n;x+=2*block){
     const i=y*n+x
     if(pixels[i]!==pixels[i+block]||pixels[i]!==pixels[i+block*n]||pixels[i]!==pixels[i+block*n+block])break outer
    }
    block*=2
   }
   return n/block
  }catch{return size(image)}
 }
 // A mild unsharp mask on the enlarged bitmap. Preserve alpha and skip
 // translucent neighbours so transparent padding cannot introduce dark fringes.
 function enhance(image,n){
  try{
   const source=n<size(image)?draw(image,n).canvas:image
   const ctx=draw(source,128)
   const frame=ctx.getImageData(0,0,128,128),out=frame.data,input=out.slice()
   for(let y=2;y<126;y++)for(let x=2;x<126;x++){
    const i=(128*y+x)*4
    const a=i+3,dx=2*4,dy=128*dx
    if(Math.min(input[a],input[a-dx],input[a+dx],input[a-dy],input[a+dy])<240)continue
    for(let j=i;j<i+3;j++){
     const mean=(input[j-dx]+input[j+dx]+input[j-dy]+input[j+dy])/4
     out[j]+=Math.max(-24,Math.min(24,(input[j]-mean)*.8))
    }
   }
   ctx.putImageData(frame,0,0)
   return ctx.canvas.toDataURL()
  }catch{return image.src} // Cross-origin images may be display-only.
 }
 // Keep derived PNGs separate. Equal bitmaps share one result even across
 // bookmarks, and a changed source automatically misses the old entry.
 const sharpening=new Map()
 const wantsSharp=()=>state.enhanceIcons&&Core.active(state,'bookmarks')
 const sourceId=(src,n)=>'v1/'+n+'/'+src
 let generation=0,wasEnhanced=false
 const idle=()=>new Promise(done=>{
  if(window.requestIdleCallback)window.requestIdleCallback(()=>done(),{timeout:120})
  else setTimeout(done,0)
 })
 const work=limit(1)
 function sharpen(image,n,src,preparedKey){
  const id=sourceId(src,n)
  if(sharpening.has(id))return sharpening.get(id)
  const start=generation
  const current=()=>{
   if(start!==generation||!wantsSharp())return false
   try{return !checkVersion||localStorage.getItem(storeKey)===saved}catch{return false}
  }
  const read=preparedKey?Promise.resolve({key:preparedKey}):enhancedStore.lookup(id)
  const task=read.then(({entry,key})=>{
   if(!current())return
   if(valid(entry))return entry.src
   return work(async()=>{
    if(!current())return
    // Enhancement can wait until the finger and the page have settled.
    do{
     if(drag||$('#pages.panning'))await new Promise(done=>setTimeout(done,80))
     await idle()
     if(!current())return
    }while(drag||$('#pages.panning'))
    const result=enhance(image,n)
    if(result!==image.src&&result.startsWith('data:image/png;base64,')){
     await enhancedStore.put(key,result,128,30*day,false)
     return result
    }
   })
  }).finally(()=>{if(sharpening.get(id)===task)sharpening.delete(id)})
  sharpening.set(id,task)
  return task
 }
 function remote(host){
  if(!remoteCache.has(host)){
   if(remoteCache.size>=128)remoteCache.delete(remoteCache.keys().next().value)
   remoteCache.set(host,network(async()=>{
    if(!online())return null
    // Prefer a readable touch icon. A conventional favicon can still be
    // displayed by the browser even when the server disallows canvas reads.
    const touch=await load(host+'/apple-touch-icon.png',true)
    if((touch&&size(touch)>=64)||!online())return touch
    const ico=await load(host+'/favicon.ico','displayFallback')
    return ico&&(!touch||size(ico)>size(touch))?ico:touch
   }))
  }
  return remoteCache.get(host)
 }
 // Never paint Chromium's default document icon, even for one frame.
 // Keep the initial in place until the cache result passes validation.
 function reveal(el,replacement){
  const pending=el.closest('.pendingIcon')
  if(el!==replacement&&keys.has(el))keys.set(replacement,keys.get(el))
  if(pending)pending.replaceWith(replacement)
  else if(replacement!==el)el.replaceWith(replacement)
 }
 const unresolved=new WeakMap(),alternates=new WeakMap(),largeIcons=new WeakMap()
 function markMissing(el,detail){
  el.setAttribute('data-missing-icon','')
  unresolved.set(el,detail)
 }
 function letter(el,detail){
  const icon=detail&&alternates.get(el)?.(detail.url)
  if(icon){
   markMissing(icon,detail)
   return reveal(el,icon)
  }
  const span=document.createElement('span')
  span.className='siteLetter mini'
  span.textContent=el.dataset.letter
  if(detail)markMissing(span,detail)
  reveal(el,span)
 }
 const day=86400000,probes=new Map()
 // A cache miss in Chromium still yields a real, fully decoded generic
 // document icon. Compare the encoded response first. A long scroll must
 // not leave thousands of anonymous image resources in the renderer.
 let defaultBytes
 async function faviconBytes(url){
  const response=await fetch(url,{cache:'no-store',credentials:'omit'})
  if(!response.ok)throw Error('favicon unavailable')
  return new Uint8Array(await response.arrayBuffer())
 }
 async function localIcon(url){
  try{
   defaultBytes??=faviconBytes(cached('https://tablay-no-icon.invalid/')).catch(()=>null)
   const [bytes,empty]=await Promise.all([faviconBytes(url),defaultBytes])
   if(empty&&bytes.length===empty.length&&bytes.every((b,i)=>b===empty[i]))return null
   const src=URL.createObjectURL(new Blob([bytes],{type:'image/png'}))
   try{return await load(src)}finally{URL.revokeObjectURL(src)}
  }catch{return load(url)}
 }
 function probe(url){
  if(!probes.has(url)){
   const task=local(async()=>{
    const image=await localIcon(url)
    const n=await cacheSize(image)
    return n>=8?{image,n}:null
   })
   probes.set(url,task)
   task.finally(()=>probes.delete(url))
  }
  return probes.get(url)
 }
 const bitmaps=new WeakMap()
 function bitmap(image,max=192){
  if(!bitmaps.has(image)){
   let data=''
   try{
    const scale=Math.min(1,max/Math.max(image.naturalWidth,image.naturalHeight))
    const ctx=draw(image,Math.max(1,Math.round(image.naturalWidth*scale)),
     Math.max(1,Math.round(image.naturalHeight*scale)))
    const {width,height}=ctx.canvas
    const rgba=ctx.getImageData(0,0,width,height).data
    // Some sites answer unknown paths with a fully transparent square.
    // Leave those misses eligible for the next candidate instead of caching
    // a successful but invisible image.
    for(let i=3;i<rgba.length;i+=4)if(rgba[i]>8){
     data=ctx.canvas.toDataURL()
     break
    }
   }catch{} // Display-only cross-origin image.
   bitmaps.set(image,data)
  }
  return bitmaps.get(image)
 }
 const library=typeof createBookArtwork==='function'&&createBookArtwork({
  store:iconStore,online,load,bitmap:image=>bitmap(image,128),size,origin,known:markup.known,limit,day,
  localIcon:chromium?async url=>{
   const hit=await probe(cached(url))
   if(!hit)return
   const src=bitmap(hit.image)
   if(src)return {src,n:hit.n}
  }:null
 })
 if(library)Object.assign(markup,{
  importImages:library.importImages,complete:library.complete,canFetch:online,
  artTargets:library.targets,artProviders:library.providers,artPlan:library.plan,
  refreshMissing(){
   // Patch only still-mounted fallbacks. Keep focus, open folders, scroll,
   // custom tile artwork and the rest of the board exactly where they are.
   for(const el of document.querySelectorAll('[data-missing-icon]')){
    const item=unresolved.get(el)
    if(!item)continue
    library.stored(item.url,item.book).then(async entry=>{
     if(!entry?.src||!el.isConnected)return
     const image=await load(entry.src)
     if(!el.isConnected||!image)return
     image.className='mini';image.draggable=false;image.alt=''
     if(keys.has(el))keys.set(image,keys.get(el))
     el.replaceWith(image)
     await refine(image,image,entry.n,entry.src,entry)
    }).catch(()=>{})
   }
  }
 })
 function sourceBook(){
  return state.fileSources?.[Core.siteSource(state)]?.id
 }
 // The tile editor reads only local data. A miss never contacts the website.
 markup.cachedBitmap=async (url,bookId=sourceBook())=>{
  if(privateHost||!Core.active(state,'bookmarks')||!Platform.extension||!Core.web(url))return ''
  if(library){
   const embedded=await library.stored(url,bookId)
   if(embedded?.src)return embedded.src
  }
  const key=chromium?cached(url):origin(url)
  if(!key)return ''
  const entry=warm.get(key)||(await iconStore.lookup(key))?.entry
  if(entry?.n>=8&&entry.src?.startsWith('data:image/png;base64,'))return entry.src
  if(!chromium)return ''
  const hit=await probe(key)
  return hit?.n>=8?bitmap(hit.image):''
 }
 // Source selection is finished at this point. A resolved local PNG can
 // move with its sharpening job, but must not be cloned or parked on idle.
 const localRefinements=new WeakSet()
 async function refine(el,image,n,src,original){
  if(!wantsSharp()||n>=64)return
  const derived=original&&(original.derived??={})
  const local=src?.startsWith(pngPrefix)&&el.src===src
  if(local)localRefinements.add(el)
  try{
   const result=derived?.src||await sharpen(image,n,src,derived?.key)
   if(!result||!wantsSharp())return
   if(derived)derived.src=result
   if(el.isConnected&&el.src===src)el.src=result
  }finally{if(local)localRefinements.delete(el)}
 }
 // Repeatedly putting thousands of distinct data URLs into <img> leaves a
 // growing decoded resource cache even after their DOM nodes are collected.
 // Hand the decoded pixels directly to the tile instead. Only our own local
 // raster thumbnails take this path. Keep originals in storage. A scrolling
 // viewport rarely needs all the pixels in a 192px touch icon.
 const pngPrefix='data:image/png;base64,'
 const originals=new WeakMap()
 function decodeOptions(bytes,edge){
  if(!edge||bytes.length<24)return
  const png=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  if(png.getUint32(0)!==0x89504e47||png.getUint32(12)!==0x49484452)return
  const width=png.getUint32(16),height=png.getUint32(20)
  const size=Math.max(width,height)
  if(!width||!height||size<=edge)return
  const fit=n=>Math.max(1,Math.round(n*edge/size))
  return {resizeWidth:fit(width),resizeHeight:fit(height),resizeQuality:'high'}
 }
 // Share only overlapping decodes of identical stored pixels at one display
 // size. Source selection stays with the caller, including per-book artwork.
 const decoding=new Map()
 function thumbnail(src,edge){
  const batch=decoding.get(edge)||new Map()
  const hit=batch.get(src)
  if(hit)return hit
  const data=src.slice(pngPrefix.length)
  const bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(data):Uint8Array.from(atob(data),c=>c.charCodeAt(0))
  const options=decodeOptions(bytes,edge)
  const decode=createImageBitmap(new Blob([bytes],{type:'image/png'}),options)
  const job={decode,resized:!!options,readers:0,batch}
  batch.set(src,job)
  decoding.set(edge,batch)
  return job
 }
 async function tileSurface(entry,edge){
  if(!entry?.src?.startsWith(pngPrefix)||entry.n<64&&wantsSharp()||
    typeof createImageBitmap!=='function'||typeof ImageBitmapRenderingContext==='undefined')return
  let pixels
  try{
   const job=thumbnail(entry.src,edge)
   job.readers++
   let source
   try{
    source=await job.decode
    // transferFromImageBitmap consumes its handle. The common single-reader
    // case can transfer directly, aliases need independent handles.
    pixels=job.readers===1?source:await createImageBitmap(source)
   }finally{
    job.readers--
    if(!job.readers){
     job.batch.delete(entry.src)
     if(!job.batch.size&&decoding.get(edge)===job.batch)decoding.delete(edge)
     if(source!==pixels)source?.close()
    }
   }
   const tile=document.createElement('canvas')
   tile.className='mini'
   tile.setAttribute('aria-hidden','true')
   tile.width=pixels.width
   tile.height=pixels.height
   const surface=tile.getContext('bitmaprenderer')
   if(!surface)return
   surface.transferFromImageBitmap(pixels)
   pixels=null
   if(job.resized)originals.set(tile,entry)
   return tile
  }catch{} // Keep the normal image fallback on unsupported platforms.
  finally{pixels?.close()}
 }
 async function decodeStored(el,entry,raster){
  // A resize can reverse while decoding. A larger bitmap is still usable,
  // a smaller one needs only the most recent (not every intermediate) size.
  let edge,tile
  do{
   edge=raster.edge
   tile=await tileSurface(entry,edge)
  }while(tile&&originals.has(tile)&&el.isConnected&&edge<raster.edge)
  return tile
 }
 async function paintStored(el,entry){
  const tile=await decodeStored(el,entry,largeIcons.get(el))
  if(!el.isConnected)return true
  if(!tile)return false
  reveal(el,tile)
  return true
 }
 // An already decoded catalog image may still be waiting for a better
 // bookmark icon. Its load marker is consumed before that lookup finishes.
 const resolving=new WeakSet()
 function trackResolution(el,task){
  if(!keys.has(el))return task
  resolving.add(el)
  return task.finally(()=>resolving.delete(el))
 }
 function resolve(event,stored){
  const el=event.target
  if(!el.matches?.('img[data-letter]')||!el.isConnected)return
  if(!el.dataset.refine&&!el.hasAttribute('data-resolve')){
   if(event.type==='error')letter(el)
   else reveal(el,el)
   return
  }
  return trackResolution(el,resolveSource(el,event.type,stored))
 }
 async function resolveSource(el,type,stored){
  const {cache,origin,localKey,bookmark}=el.dataset
  if(el.dataset.refine){
   const n=Number(el.dataset.refine)
   delete el.dataset.refine
   delete el.dataset.cache
   if(type==='error')return letter(el)
   const original=warm.get(cache)
   return refine(el,el,n,el.src,original?.src===el.src?original:null)
  }
  delete el.dataset.resolve
  delete el.dataset.cache
  delete el.dataset.origin
  delete el.dataset.localKey
  delete el.dataset.bookmark
  const {web,book}=el.dataset
  if(stored||library&&web){
   delete el.dataset.web
   delete el.dataset.book
   await loaded
   if(!el.isConnected)return
   const entry=stored||await (book?library.resolve(web,book,()=>el.isConnected):library.stored(web)).catch(()=>null)
   if(!el.isConnected)return
   if(entry?.src&&(entry.src.startsWith('data:')||online())){
    if(largeIcons.has(el)&&await paintStored(el,entry))return
    el.src=entry.src
    if(entry.n<64&&wantsSharp()&&entry.src.startsWith('data:')){
     try{await el.decode();await refine(el,el,entry.n,entry.src,entry)}catch{}
    }
    return
   }
   if(book||!cache)return letter(el,{url:web,book})
  }
  let best=type==='load'?el:null
  let n=best?size(best):0
  // A 64px source can still be undersized on a scaled or large desktop.
  // Read higher-resolution originals locally. The network cutoff stays at 64.
  if(n>=128||best?.src.startsWith('data:image/svg'))return reveal(el,el)
  if(n>=8&&!cache&&!localKey)return refine(el,el,n,el.src)
  await loaded
  if(!el.isConnected)return
  const url=cache||localKey
  const prior=warm.get(url)
  const {entry,key}=valid(prior)&&(prior.online||!origin||n>=64)?{entry:prior}:
   url?await iconStore.lookup(url):{}
  if(!el.isConnected)return
  let fresh=entry&&entry.expires>Date.now(),fromDisk=false
  if(entry?.src&&entry.n>n&&entry.src.startsWith('data:image/png;base64,')){
   if(fresh&&(entry.n>=64||!origin||entry.online)&&largeIcons.has(el)&&await paintStored(el,entry))return
   const stored=await load(entry.src)
   if(stored&&size(stored)>n){best=stored;n=Math.min(entry.n,size(stored));fromDisk=true}
   else fresh=false
  }
  // A miss while offline must never prevent a later opt-in upgrade.
  const upgrade=origin&&online()&&n<64
  const reuse=fresh&&(n>=64||!upgrade||entry.online)
  if(!reuse&&cache){
   const hit=await probe(cache)
   if(!el.isConnected)return
   if(hit?.n>n){best=hit.image;n=hit.n}
  }
  const localBest=best,localSize=n
  if(library&&bookmark&&n<64&&(!reuse||n<8)){
   if(n>=8&&best!==el)el.src=bitmap(best)||best.src
   const art=await library.resolve(bookmark,null,()=>el.isConnected,true).catch(()=>null)
   if(!el.isConnected)return
   if(art?.n>n&&art.src&&(art.src.startsWith('data:')||online())){
    if(key&&art.src.startsWith('data:')){
     remember(url,art)
     iconStore.put(key,art.src,art.n,30*day,true)
    }
    if(largeIcons.has(el)&&await paintStored(el,art))return
    el.src=art.src
    if(art.n<64&&wantsSharp()&&art.src.startsWith('data:')){
     try{await el.decode();await refine(el,el,art.n,art.src,art)}catch{}
    }
    return
   }
  }else if(!reuse&&n<64&&origin&&online()){
   if(n>=8&&best!==el)el.src=bitmap(best)||best.src
   const candidate=await remote(origin)
   if(candidate&&online()&&size(candidate)>n){best=candidate;n=size(candidate)}
  }
  if(!el.isConnected)return
  const downloaded=best!==localBest
  const png=!reuse&&n>=8&&best!==el?bitmap(best):''
  let original=reuse&&fromDisk?entry:null
  if(!reuse&&key&&(best!==el||n<8)){
   const fallback=!png&&downloaded&&localSize>=8&&localBest!==el?bitmap(localBest):''
   const pixels=png?n:fallback?localSize:0
   const ttl=pixels>=64?30*day:pixels?day:600000
   const fetched=!!origin&&online()&&(!downloaded||!!png)
   iconStore.put(key,png||fallback,pixels,ttl,fetched)
   if(png)original={src:png,n,expires:Date.now()+ttl,online:fetched}
  }
  if(n<8){
   if(cache&&!bookmark&&!web){
    if(misses.size>=512)misses.delete(misses.keys().next().value)
    misses.set(cache,performance.now()+60000)
   }
   return letter(el,bookmark||web?{url:bookmark||web}:null)
  }
  if(downloaded&&!png&&!best.isConnected){
   best.className='mini';best.alt='';best.draggable=false
   return reveal(el,best)
  }
  const src=png||best.src
  if(src!==el.src)el.src=src
  else reveal(el,el)
  if(original)remember(cache||localKey,original)
  return refine(el,best,n,src,original)
 }
 document.addEventListener('error',resolve,true)
 document.addEventListener('load',resolve,true)
 // Warm only a bounded set of local bitmaps while the catalog loads. Do
 // not wait for the load event, an offline host or a blocked database.
 const warm=new Map()
 const valid=entry=>entry?.expires>Date.now()&&typeof entry.src==='string'&&entry.src.startsWith('data:image/png;base64,')
 let release
 function remember(url,entry){
  if(!url||standby?.asleep)return
  if(warm.size>=96&&!warm.has(url))warm.delete(warm.keys().next().value)
  warm.set(url,entry)
  clearTimeout(release)
  release=setTimeout(()=>warm.clear(),30000)
 }
 markup.syncEnhancement=()=>{
  const enabled=!!state.enhanceIcons&&Core.installed(state,'bookmarks')
  if(wasEnhanced&&!enabled){
   generation++
   sharpening.clear()
   warm.clear()
   enhancedStore.clear()
  }
  wasEnhanced=enabled
 }
 markup.prime=async (data,activePage)=>{
  if(document.hidden||privateHost||!Platform.extension||!Array.isArray(data.pages))return
  const page=activePage||data.pages.find(p=>p?.uid===data.home?.uid)||data.pages[0]
  if(!Array.isArray(page?.items))return
  const keys=new Set()
  for(const item of page.items.slice(0,96)){
   if(Core.tileHidden(item,data.layout))continue
   for(const x of Array.isArray(item?.items)?item.items.slice(0,4):[item]){
    if(keys.size>=96)break
    if(!x?.bookmarkId||!Core.web(x.url))continue
    const url=chromium?cached(x.url):origin(x.url)
    if(url&&!valid(warm.get(url)))keys.add(url)
   }
  }
  if(!keys.size)return
  const urls=[...keys]
  const start=generation
  const read=iconStore.lookupMany(urls).then(async rows=>{
   const small=new Map()
   rows.forEach(({entry},i)=>{
    if(!valid(entry)||start!==generation)return
    remember(urls[i],entry)
    if(!data.enhanceIcons||!data.bookmarks||entry.n<8||entry.n>=64)return
    const id=sourceId(entry.src,entry.n)
    if(!small.has(id))small.set(id,[])
    small.get(id).push(entry)
   })
   if(!small.size)return
   const groups=[...small.values()]
   const hits=await enhancedStore.lookupMany([...small.keys()])
   if(start===generation)hits.forEach(({entry,key},i)=>{
    const derived=valid(entry)?{src:entry.src}:{key}
    for(const original of groups[i])original.derived=derived
   })
  })
  let timer
  await Promise.race([read,new Promise(done=>{timer=setTimeout(done,45)})])
  clearTimeout(timer)
 }
 const placeholderPixel='data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs='
 markup.decorate=(item,known,letter,text,defer)=>{
  if(known?.icon&&(known.icon.startsWith('data:image/svg')||!item.bookmarkId&&!wantsSharp()))return img(known)
  const book=sourceBook()
  if(library&&book&&!known?.icon){
   const image='<img class="mini" draggable="false" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-resolve data-letter="'+esc(letter)+'"'+
    ' data-web="'+esc(item.url)+'" data-book="'+esc(book)+'"'+(defer===true?'':' src="'+placeholderPixel+'"')+'>'
   return '<span class="mini pendingIcon" aria-hidden="true">'+esc(letter)+image+'</span>'
  }
  const site=item.bookmarkId&&Platform.extension?origin(item.url):''
  const host=site&&online()?site:''
  const cache=chromium?cached(item.url):''
  const hit=warm.get(cache||site)
  const sharpened=wantsSharp()&&hit?.n<64
  // Only unknown sites may skip comparing the actual catalog dimensions.
  // A derived 128px preview may have been made from a 16px source.
  if(!known?.icon&&valid(hit)&&Number.isFinite(hit.n)&&hit.n>=8&&(hit.n>=64||!host||hit.online)){
   // A first-time enhancement can take several frames. Paint the original
   // immediately and refine that same image, without a second read/decode.
   const attrs=sharpened&&!hit.derived?.src?' data-refine="'+hit.n+'" data-cache="'+esc(cache||site)+'" loading="lazy"':''
   return '<img class="mini" draggable="false" alt="" data-letter="'+esc(letter)+'"'+attrs+
    ' src="'+esc(sharpened&&hit.derived?.src||hit.src)+'">'
  }
  if(!known?.icon&&!host&&misses.get(cache)>performance.now())return text
  // Even without a browser cache, start locally. Lazy-loaded images can
  // become visible after access has been revoked or the plugin disabled.
  const localWeb=library&&!known?.icon&&!item.bookmarkId&&Platform.extension
  if(!known?.icon&&!cache&&!site&&!localWeb)return text
  const src=known?.icon||(defer===true?'':placeholderPixel)
  const image='<img class="mini" draggable="false" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-resolve data-letter="'+esc(letter)+'"'+
   (site&&library?' data-bookmark="'+esc(item.url)+'"':'')+
   (localWeb?' data-web="'+esc(item.url)+'"':'')+
   (cache?' data-cache="'+esc(cache)+'"':'')+
   (site&&!cache?' data-local-key="'+esc(site)+'"':'')+
   (host?' data-origin="'+esc(host)+'"':'')+(src?' src="'+esc(src)+'"':'')+'>'
  return known?.icon?image:'<span class="mini pendingIcon" aria-hidden="true">'+esc(letter)+image+'</span>'
 }
 // Reuse validated, decoded images for one synchronous redraw. Do not keep
 // detached desktops or failed placeholders alive across renders.
 // Only start browser or network probes for a visible tile.
 const pending=new Set(),deferred=new Set()
 let scrollTimer,jumping=false
 function showIcon(el,stored){
  visible.unobserve(el)
  pending.delete(el)
  deferred.delete(el)
  if(!el.isConnected||el.hasAttribute('src'))return
  // A file bookmark has no browser-provided bitmap to compare against.
  // Start the lookup directly, without decoding a dummy GIF on every row.
  if(stored||library&&el.dataset.book&&el.dataset.web)resolve({target:el},stored)
  else el.src=placeholderPixel
 }
 async function readPreview(url,book,cache,upgrade){
  let entry
  if(cache){
   const local=warm.get(cache)||(await iconStore.lookup(cache)).entry
   if(valid(local)&&local.n>=8)entry=local
  }
  if(!entry&&url&&library)entry=await library.stored(url,book)
  // A preview replaces the normal visible-row lookup. Leave a small
  // offline bookmark hit eligible for its authorized upgrade after settling.
  if(entry&&upgrade&&entry.n<64&&!entry.online&&origin(url))return
  return entry
 }
 // The next rows are already mounted during continuous scrolling. Let
 // local PNGs decode there, without triggering any website or favicon probe.
 // A scrollbar jump skips this speculative work for the discarded windows.
 const checked=new WeakSet()
 function previewStored(el){
  if(document.hidden||jumping||privateHost||!library||checked.has(el))return
  checked.add(el)
  const {web,bookmark,book,cache,localKey}=el.dataset
  readPreview(web||bookmark,book,cache||localKey,el.dataset.origin).then(entry=>{
   if(entry&&el.isConnected&&pending.has(el))showIcon(el,entry)
  }).catch(()=>{})
 }
 // During a fling or scrollbar jump the board can cross hundreds of
 // domains per frame. Don't queue network probes or decode a fresh set of
 // bitmaps just before the corresponding rows leave the viewport.
 const settleDelay=140,localDelay=80
 function finishScroll(){
  scrollTimer=null
  jumping=false
  if(!document.hidden)for(const el of deferred)showIcon(el)
 }
 document.addEventListener('visibilitychange',()=>{
  if(!document.hidden&&!scrollTimer&&deferred.size)finishScroll()
 })
 // Once a jump has settled, a local read can be delivered well before a
 // remote probe. Subsequent jumps cancel both phases with the same timer.
 function previewLanding(){
  jumping=false
  scrollTimer=setTimeout(finishScroll,settleDelay-localDelay)
  for(const el of deferred)previewStored(el)
 }
 function slowDown(){
  clearTimeout(scrollTimer)
  scrollTimer=jumping&&!privateHost&&library
   ?setTimeout(previewLanding,localDelay)
   :setTimeout(finishScroll,settleDelay)
 }
 const visible=new IntersectionObserver(entries=>{
  for(const {target:el,isIntersecting} of entries){
   if(!isIntersecting&&el.isConnected){deferred.delete(el);continue}
   if(el.isConnected&&(document.hidden||scrollTimer&&largeIcons.has(el))){
    deferred.add(el)
    previewStored(el)
   }else showIcon(el)
  }
 })
 markup.releaseDetached=()=>{
  for(const image of pending)if(!image.isConnected){
   visible.unobserve(image)
   pending.delete(image)
   deferred.delete(image)
  }
 }
 let cleanup=false
 function observe(el){
  visible.observe(el)
  pending.add(el)
  if(scrollTimer)previewStored(el)
  scheduleCleanup()
 }
 function scheduleCleanup(){
  if(cleanup)return
  cleanup=true
  queueMicrotask(()=>{
   cleanup=false
   markup.releaseDetached()
  })
 }
 const keys=new WeakMap()
 const handoff=createIconHandoff({
  keys,immediateOnly:image=>localRefinements.has(image),
  pending:image=>unresolved.has(image)||resolving.has(image)&&!localRefinements.has(image),
  copied:(from,to)=>{if(originals.has(from))originals.set(to,originals.get(from))},
  inactive:()=>privateHost||standby?.asleep
 })
 markup.retire=handoff.retire
 standby?.watch({sleep(){
  clearTimeout(release)
  handoff.sleep()
  warm.clear()
  remoteCache.clear()
  library?.trim?.()
  catalog?.clear()
  decoding.clear()
  // Boards disconnect their rows later in this same notification.
  queueMicrotask(markup.releaseDetached)
 }})
 markup.renderer=(root,lifetime)=>{
  // A redraw may replace lazy rows with an empty page or only bundled
  // artwork. In that case no new observer will queue the usual sweep.
  if(root&&pending.size)scheduleCleanup()
  // The list owner knows its scroll surface and virtualization threshold.
  // A folder, settings pane or small desktop must not starve icon resolution.
  let board=null,upgrade=0
  const artwork=handoff.open(root,!!lifetime),ahead=new Map()
  const raster={edge:0}
  // Rerasterize only if the viewport needs more pixels. During a resize,
  // leave the old bitmap visible until its replacement is ready.
  const upgrading=new WeakSet()
  async function upgradeSurface(old){
   const entry=originals.get(old)
   if(!entry||Math.max(old.width,old.height)>=raster.edge||upgrading.has(old))return
   upgrading.add(old)
   const tile=await decodeStored(old,entry,raster)
   upgrading.delete(old)
   if(!tile||lifetime.aborted||!root?.contains(old)||Math.max(old.width,old.height)>=raster.edge)return
   if(keys.has(old))keys.set(tile,keys.get(old))
   old.replaceWith(tile)
  }
  function refreshSurfaces(){
   upgrade=0
   // A grabbed icon can temporarily be outside the scrolling surface.
   for(const old of root?.querySelectorAll('canvas.mini')||[])upgradeSurface(old)
  }
  if(lifetime){
   let last=0,time=0
   function scroll(){
    // Some hosts suppress media-query events until a CSS resize. A first
    // scroll after changing screens must still pick up the new scale.
    if(logicalSize&&ratio!==globalThis.devicePixelRatio)updateDensity()
    const y=board.scrollTop,delta=Math.abs(y-last),now=performance.now()
    jumping=delta>innerHeight*.45
    if(scrollTimer||jumping||delta>Math.max(32,(now-time)*2.7))slowDown()
    last=y;time=now
   }
   let logicalSize=0,density,ratio
   function updateDensity(){
    const dpr=globalThis.devicePixelRatio||1
    if(density&&(!logicalSize||dpr!==ratio)){
     density.removeEventListener('change',updateDensity)
     density=null
    }
    ratio=dpr
    const edge=logicalSize>0?Math.max(48,Math.ceil(logicalSize*ratio/8)*8):0
    if(edge!==raster.edge){
     if(raster.edge&&edge>raster.edge&&!upgrade)upgrade=requestAnimationFrame(refreshSurfaces)
     raster.edge=edge
     ahead.clear()
    }
    // Two monitors can share a logical viewport and have different DPRs.
    // One listener per large board suffices for every thumbnail.
    if(edge&&!density&&globalThis.matchMedia){
     density=matchMedia('(resolution: '+ratio+'dppx)')
     density.addEventListener('change',updateDensity,{signal:lifetime})
    }
   }
   append.setLargeBoard=(enabled,list,cssSize=0)=>{
    if(lifetime.aborted)return
    const next=enabled?list:null
    logicalSize=next?cssSize:0
    updateDensity()
    if(board===next)return
    board?.removeEventListener('scroll',scroll,{capture:true})
    board=next
    if(!board)return
    last=board.scrollTop||0
    time=performance.now()
    // Detect large jumps before the viewport mounts speculative rows.
    board.addEventListener('scroll',scroll,{capture:true,passive:true,signal:lifetime})
   }
   lifetime.addEventListener('abort',()=>{
    if(upgrade)cancelAnimationFrame(upgrade)
    board=null
    artwork.clear();ahead.clear()
    handoff.closeBoard(root)
    clearTimeout(scrollTimer)
    scrollTimer=null
    jumping=false
    for(const image of root.querySelectorAll('img[data-resolve]')){
     deferred.delete(image)
     if(pending.delete(image))visible.unobserve(image)
    }
   },{once:true})
  }
  if(lifetime){append.reuse=artwork.reuse;append.share=artwork.share}
  const enhanced=state.enhanceIcons&&Core.active(state,'bookmarks')
  const allowed=online()
  const book=sourceBook(),source=typeof Core!=='undefined'&&Core.siteSource?.(state)
  if(lifetime)standby?.watch({sleep(){ahead.clear();artwork.clear()},signal:lifetime})
  function append(parent,item,fallback){
   // A title edit changes fallback text, never the identity of a resolved
   // bitmap. Keep source, URL, browser ID and permissions in its key.
   const key=item.uid&&item.url&&JSON.stringify([item.uid,item.url,item.id,item.bookmarkId,
    book,source,!!lifetime,allowed,enhanced])
   const image=key&&artwork.claim(key)
   if(image){
    // Cancel redundant speculative work for a mark already on screen.
    if(lifetime)ahead.delete(item.uid)
    if(image.dataset?.letter!==undefined&&markup.initial)image.dataset.letter=markup.initial(item)
    parent.append(image)
    if(board&&!upgrade)upgradeSurface(image)
    return
   }
   const prepared=ahead.get(item.uid)
   ahead.delete(item.uid)
   if(prepared?.tile){
    if(key)keys.set(prepared.tile,key)
    parent.append(prepared.tile)
    return
   }
   const entry=prepared?.entry
   if(entry){
    // A verified cache hit can go straight into the grid without creating,
    // observing, laying out and replacing a temporary letter first.
    const el=document.createElement('img')
    el.className='mini';el.draggable=false;el.alt='';el.decoding='async'
    el.dataset.letter=Array.from(item.name||'?')[0]
    el.src=entry.src
    if(key)keys.set(el,key)
    parent.append(el)
    if(enhanced&&entry.n<64)trackResolution(el,el.decode().then(()=>refine(el,el,entry.n,entry.src,entry))).catch(()=>{})
    return
   }
   const known=board&&!item.items?markup.known(item)||null:undefined
   // Only the exact, unrefined catalog path is interchangeable across
   // sites. Browser bookmarks can have a sharper, page-specific icon.
   if(known?.icon&&catalog&&!privateHost&&!item.bookmarkId&&!enhanced&&!standby?.asleep){
    const tile=document.createElement('canvas')
    tile.className='mini'+(known.id==='github'?' darkMark':'')
    tile.setAttribute('aria-hidden','true')
    // Explicit CSS reserves the slot. An unpainted canvas must not count
    // as a decoded logo in the viewport's coverage measurements.
    tile.width=tile.height=0
    if(catalog.draw(tile,known.icon,()=>{if(tile.isConnected)tile.outerHTML=img(known)})){
     if(key)keys.set(tile,key)
     parent.append(tile)
     return
    }
   }
   parent.innerHTML=markup(item,true,known)
   const fresh=parent.querySelector('img.mini')
   if(fallback&&fresh)alternates.set(fresh,fallback)
   else if(fallback&&parent.firstElementChild?.classList.contains('siteLetter')){
    const alternate=fallback(item.url)
    if(alternate)parent.replaceChildren(alternate)
   }
   if(board&&fresh)largeIcons.set(fresh,raster)
   if(fresh&&key)keys.set(fresh,key)
   if(fresh&&!fresh.hasAttribute('src')){
    // A completed look-ahead miss still needs the normal visible-row
    // probe, but does not benefit from a second speculative read.
    if(prepared===false)checked.add(fresh)
    observe(fresh)
   }
  }
  if(lifetime&&library&&!privateHost&&(book||Platform.extension))append.prime=item=>{
   if(!item?.url||document.hidden||jumping||lifetime.aborted||ahead.has(item.uid)||markup.known(item)?.icon)return
   if(ahead.size>=144)ahead.delete(ahead.keys().next().value)
   const request={}
   ahead.set(item.uid,request)
   const cache=book?'':chromium?cached(item.url):origin(item.url)
   readPreview(item.url,book,cache,!book&&item.bookmarkId&&allowed).then(async entry=>{
    if(lifetime.aborted||ahead.get(item.uid)!==request)return
    const edge=raster.edge,tile=entry&&await tileSurface(entry,edge)
    if(!lifetime.aborted&&edge===raster.edge&&ahead.get(item.uid)===request)ahead.set(item.uid,entry?{entry,tile}:false)
   }).catch(()=>{})
  }
  return append
 }
})()
