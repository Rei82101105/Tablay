// Persist small decoded icons outside the configuration and its backups.
// Keys are digests, never raw bookmark URLs. Storage failure is non-fatal.
const iconStore=(()=>{
 let opening
 function open(){
  return opening??=new Promise(resolve=>{
   const req=indexedDB.open('tablay.icons',1)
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
 async function lookup(url){
  return (await lookupMany([url]))[0]||{}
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
 return {lookup,lookupMany,put}
})()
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
 async function cacheSize(image){
  if(!image)return 0
  try{
   if(!placeholder)placeholder=load(cached('https://tablay-no-icon.invalid/'))
    .then(sample=>sample&&draw(sample,16).canvas.toDataURL()).catch(()=>null)
   if(await placeholder===draw(image,16).canvas.toDataURL())return 0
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
 async function resolve(event){
  const el=event.target
  if(!el.matches?.('img[data-letter]')||!el.isConnected)return
  const {cache,origin,localKey}=el.dataset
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
  let fresh=entry&&entry.expires>Date.now()
  if(entry?.src&&entry.n>n&&entry.src.startsWith('data:image/png;base64,')){
   const stored=await load(entry.src)
   if(stored){best=stored;n=entry.n}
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
  if(!reuse&&key){
   const fallback=!png&&downloaded&&localSize>=8&&localBest!==el?bitmap(localBest):''
   const pixels=png?n:fallback?localSize:0
   const ttl=pixels>=64?30*day:pixels?day:600000
   iconStore.put(key,png||fallback,pixels,ttl,!!origin&&online()&&(!downloaded||!!png))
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
  const src=state.enhanceIcons&&Core.active(state,'bookmarks')&&n<64?enhance(best,n):png||best.src
  if(src!==el.src)el.src=src
  else reveal(el,el)
 }
 document.addEventListener('error',resolve,true)
 document.addEventListener('load',resolve,true)
 // Warm only a bounded set of local bitmaps while the catalog loads. Do
 // not wait for the load event, an offline host or a blocked database.
 const warm=new Map()
 markup.prime=async data=>{
  if(!Platform.extension||!Array.isArray(data.pages))return
  const page=data.pages.find(p=>p?.uid===data.home?.uid)||data.pages[0]
  if(!Array.isArray(page?.items))return
  const keys=new Set()
  for(const item of page.items.slice(0,96)){
   if(Core.tileHidden(item,data.layout))continue
   for(const x of Array.isArray(item?.items)?item.items.slice(0,4):[item]){
    if(keys.size>=96)break
    if(!x?.bookmarkId||!Core.web(x.url))continue
    const url=chromium?cached(x.url):origin(x.url)
    if(url)keys.add(url)
   }
  }
  if(!keys.size)return
  const urls=[...keys]
  const read=iconStore.lookupMany(urls).then(rows=>rows.forEach(({entry},i)=>{
   if(entry?.expires>Date.now()&&typeof entry.src==='string'&&entry.src.startsWith('data:image/png;base64,')){
    warm.set(urls[i],entry)
   }
  }))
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
  if(known?.icon&&(!item.bookmarkId||known.icon.startsWith('data:image/svg')))return img(known)
  const site=item.bookmarkId&&Platform.extension?origin(item.url):''
  const host=site&&online()?site:''
  const cache=chromium?cached(item.url):''
  const hit=warm.get(cache||site)
  if(hit&&hit.expires>Date.now()&&hit.n>=8&&
   (hit.n>=64||(!host||hit.online)&&!state.enhanceIcons)){
   return '<img class="mini" draggable="false" alt="" data-letter="'+esc(letter)+'" src="'+esc(hit.src)+'">'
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
 let cleanup=false
 function observe(el){
  visible.observe(el)
  pending.add(el)
  if(cleanup)return
  cleanup=true
  queueMicrotask(()=>{
   cleanup=false
   for(const image of pending)if(!image.isConnected){
    visible.unobserve(image)
    pending.delete(image)
   }
  })
 }
 const keys=new WeakMap()
 markup.renderer=root=>{
  const pool=new Map()
  for(const image of root.querySelectorAll('img.mini')){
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
