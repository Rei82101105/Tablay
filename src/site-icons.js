// Persist small decoded icons outside the configuration and its backups.
// Keys are digests, never raw bookmark URLs. Storage failure is non-fatal.
function createIconStore(name){
 let opening
 function open(){
  return opening??=new Promise(resolve=>{
   const req=indexedDB.open(name,1)
   req.onupgradeneeded=()=>req.result.createObjectStore('icons').createIndex('expires','expires')
   req.onerror=req.onblocked=()=>resolve(null)
   req.onsuccess=()=>resolve(req.result)
  })
 }
 // One read transaction per batch, even on desktops with many previews.
 async function lookupMany(urls){
  try{
   const db=await open()
   if(!db)return []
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
 async function put(key,src,n,ttl,online){
  if(!key)return
  try{
   const db=await open()
   const store=db.transaction('icons','readwrite').objectStore('icons')
   store.put({src,n,online,expires:Date.now()+ttl},key)
   const count=store.count()
   count.onsuccess=()=>{
    if(count.result<=1024)return
    let drop=count.result-960
    const oldest=store.index('expires').openKeyCursor()
    oldest.onsuccess=()=>{
     const cursor=oldest.result
     if(!cursor)return
     store.delete(cursor.primaryKey)
     if(--drop)cursor.continue()
    }
   }
  }catch{} // Private browsing and quota limits must not break the desktop.
 }
 async function clear(){
  // A rapid off/on must not join a read that began before the clear.
  pending=new Map()
  try{
   const db=await open()
   db.transaction('icons','readwrite').objectStore('icons').clear()
  }catch{} // Storage may be disabled.
 }
 return {lookup,lookupMany,put,clear}
}
const iconStore=createIconStore('tablay.icons')
const enhancedStore=createIconStore('tablay.enhanced')
const siteIcon=(()=>{
 const bundled=new Map(),remoteCache=new Map(),misses=new Map()
 const hostOf=url=>new URL(url).hostname.replace(/^www\./,'')
 const chromium=location.protocol==='chrome-extension:'
 // A desktop edit can defer restoring another tab's changes. Pause requests
 // until this tab has actually loaded the current settings, even during a drag.
 let checkVersion=false
 window.addEventListener('storage',e=>{
  if(e.key===storeKey||e.key===null)checkVersion=true
 })
 function online(){
  if(!Platform.extension||!Core.active(state,'bookmarks')||!navigator.onLine||!state.onlineIcons||!Platform.icons.allowed)return false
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
  if(u.protocol!=='https:'||u.port||!u.hostname.includes('.')||u.hostname.endsWith('.')||/\.(?:local|lan|internal|localhost|\d+)$/i.test(u.hostname))return ''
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
 const network=limit(4),local=limit(8)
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
  const ctx=canvas.getContext('2d')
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
   if(generic&&samplePixels(image).every((pixel,i)=>pixel===generic[i]))return 0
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
  if(pending)pending.replaceWith(replacement)
  else if(replacement!==el)el.replaceWith(replacement)
 }
 function letter(el){
  const span=document.createElement('span')
  span.className='siteLetter mini'
  span.textContent=el.dataset.letter
  reveal(el,span)
 }
 const day=86400000,probes=new Map()
 function probe(url){
  if(!probes.has(url)){
   if(probes.size>=512)probes.delete(probes.keys().next().value)
   probes.set(url,local(async()=>{
    const image=await load(url)
    return {image,n:await cacheSize(image)}
   }))
  }
  return probes.get(url)
 }
 const bitmaps=new WeakMap()
 function bitmap(image){
  if(!bitmaps.has(image)){
   let data=''
   try{
    const scale=Math.min(1,192/Math.max(image.naturalWidth,image.naturalHeight))
    data=draw(image,Math.max(1,Math.round(image.naturalWidth*scale)),
     Math.max(1,Math.round(image.naturalHeight*scale))).canvas.toDataURL()
   }catch{} // Display-only cross-origin image.
   bitmaps.set(image,data)
  }
  return bitmaps.get(image)
 }
 async function refine(el,image,n,src,original){
  if(!wantsSharp()||n>=64)return
  const derived=original&&(original.derived??={})
  const result=derived?.src||await sharpen(image,n,src,derived?.key)
  if(!result||!wantsSharp())return
  if(derived)derived.src=result
  if(el.isConnected&&el.src===src)el.src=result
 }
 async function resolve(event){
  const el=event.target
  if(!el.matches?.('img[data-letter]')||!el.isConnected)return
  const {cache,origin,localKey}=el.dataset
  if(el.dataset.refine){
   const n=Number(el.dataset.refine)
   delete el.dataset.refine
   delete el.dataset.cache
   if(event.type==='error')return letter(el)
   const original=warm.get(cache)
   return refine(el,el,n,el.src,original?.src===el.src?original:null)
  }
  if(!el.hasAttribute('data-resolve')){
   if(event.type==='error')letter(el)
   else reveal(el,el)
   return
  }
  delete el.dataset.resolve
  delete el.dataset.cache
  delete el.dataset.origin
  delete el.dataset.localKey
  let best=event.type==='load'?el:null
  let n=best?size(best):0
  if(n>=64||best?.src.startsWith('data:image/svg'))return reveal(el,el)
  await loaded
  if(!el.isConnected)return
  const {entry,key}=cache||localKey?await iconStore.lookup(cache||localKey):{}
  if(!el.isConnected)return
  let fresh=entry&&entry.expires>Date.now(),fromDisk=false
  if(entry?.src&&entry.n>n&&entry.src.startsWith('data:image/png;base64,')){
   const stored=await load(entry.src)
   if(stored){best=stored;n=entry.n;fromDisk=true}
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
  if(!reuse&&n<64&&origin&&online()){
   if(n>=8&&best!==el)el.src=bitmap(best)||best.src
   const candidate=await remote(origin)
   if(candidate&&online()&&size(candidate)>n){best=candidate;n=size(candidate)}
  }
  if(!el.isConnected)return
  const downloaded=best!==localBest
  const png=!reuse&&n>=8&&best!==el?bitmap(best):''
  let original=reuse&&fromDisk?entry:null
  if(!reuse&&key){
   const fallback=!png&&downloaded&&localSize>=8&&localBest!==el?bitmap(localBest):''
   const pixels=png?n:fallback?localSize:0
   const ttl=pixels>=64?30*day:pixels?day:600000
   const fetched=!!origin&&online()&&(!downloaded||!!png)
   iconStore.put(key,png||fallback,pixels,ttl,fetched)
   if(png)original={src:png,n,expires:Date.now()+ttl,online:fetched}
  }
  if(n<8){
   if(cache){
    if(misses.size>=512)misses.delete(misses.keys().next().value)
    misses.set(cache,performance.now()+60000)
   }
   return letter(el)
  }
  if(downloaded&&!png&&!best.isConnected){
   best.className='mini';best.alt='';best.draggable=false
   if(keys.has(el))keys.set(best,keys.get(el))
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
  if(!url)return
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
  if(privateHost||!Platform.extension||!Array.isArray(data.pages))return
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
 function markup(item,defer=false){
  if(item.items)return icon('folder')
  const letter=Array.from(item.name||'?')[0]
  const text='<span class="siteLetter mini">'+esc(letter)+'</span>'
  if(!Core.web(item.url))return byId[item.id]?.icon?img(byId[item.id]):text
  if(!bundled.size&&groups.length){
   for(const entry of Object.values(builtin)){
    const host=hostOf(entry.url)
    if(entry.icon&&entry.id!=='bewlycat'&&!bundled.has(host))bundled.set(host,entry)
   }
  }
  const selected=builtin[item.id]
  const known=selected?.icon&&hostOf(selected.url)===hostOf(item.url)
   ?selected:byId[Core.identify(item.url)]||bundled.get(hostOf(item.url))
  if(privateHost)return known?.icon?img(known):text
  if(known?.icon&&(!item.bookmarkId||known.icon.startsWith('data:image/svg')))return img(known)
  const site=item.bookmarkId&&Platform.extension?origin(item.url):''
  const host=site&&online()?site:''
  const cache=chromium?cached(item.url):''
  const hit=warm.get(cache||site)
  const sharpened=wantsSharp()&&hit?.n<64
  if(valid(hit)&&Number.isFinite(hit.n)&&hit.n>=8&&(hit.n>=64||!host||hit.online)){
   // A first-time enhancement can take several frames. Paint the original
   // immediately and refine that same image, without a second read/decode.
   const attrs=sharpened&&!hit.derived?.src?' data-refine="'+hit.n+'" data-cache="'+esc(cache||site)+'" loading="lazy"':''
   return '<img class="mini" draggable="false" alt="" data-letter="'+esc(letter)+'"'+attrs+
    ' src="'+esc(sharpened&&hit.derived?.src||hit.src)+'">'
  }
  if(!known?.icon&&!host&&misses.get(cache)>performance.now())return text
  // Even without a browser cache, start locally. Lazy-loaded images can
  // become visible after access has been revoked or the plugin disabled.
  if(!known?.icon&&!cache&&!site)return text
  const src=known?.icon||(defer===true?'':placeholderPixel)
  const image='<img class="mini" draggable="false" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-resolve data-letter="'+esc(letter)+'"'+
   (cache?' data-cache="'+esc(cache)+'"':'')+
   (site&&!cache?' data-local-key="'+esc(site)+'"':'')+
   (host?' data-origin="'+esc(host)+'"':'')+(src?' src="'+esc(src)+'"':'')+'>'
  return known?.icon?image:'<span class="mini pendingIcon" aria-hidden="true">'+esc(letter)+image+'</span>'
 }
 // Reuse validated, decoded images for one synchronous redraw. Do not keep
 // detached desktops or failed placeholders alive across renders.
 // Only start a cache probe for a visible tile, not for nearby hidden pages.
 const pending=new Set()
 const visible=new IntersectionObserver(entries=>{
  for(const {target:el,isIntersecting} of entries){
   if(!isIntersecting&&el.isConnected)continue
   visible.unobserve(el)
   pending.delete(el)
   if(el.isConnected&&!el.hasAttribute('src'))el.src=placeholderPixel
  }
 })
 markup.releaseDetached=()=>{
  for(const image of pending)if(!image.isConnected){
   visible.unobserve(image)
   pending.delete(image)
  }
 }
 let cleanup=false
 function observe(el){
  visible.observe(el)
  pending.add(el)
  if(cleanup)return
  cleanup=true
  queueMicrotask(()=>{
   cleanup=false
   markup.releaseDetached()
  })
 }
 const keys=new WeakMap()
 markup.renderer=root=>{
  const pool=new Map()
  for(const image of root?.querySelectorAll('img.mini')||[]){
   const key=keys.get(image)
   if(!key||!image.complete||!image.naturalWidth||image.closest('.pendingIcon'))continue
   pool.set(key,image)
  }
  const enhanced=state.enhanceIcons&&Core.active(state,'bookmarks')
  const allowed=online()
  return (parent,item)=>{
   const key=item.uid&&item.url&&JSON.stringify([item.uid,item.url,item.id,item.bookmarkId,
    !!item.bookmarkId&&allowed,enhanced,Array.from(item.name||'?')[0]])
   const image=key&&pool.get(key)
   if(image){
    pool.delete(key)
    parent.append(image)
    return
   }
   parent.innerHTML=markup(item,true)
   const fresh=parent.querySelector('img.mini')
   if(fresh&&key)keys.set(fresh,key)
   if(fresh&&!fresh.hasAttribute('src'))observe(fresh)
  }
 }
 return markup
})()
