// Imported books have no browser bookmark ID. Cache trusted site artwork by
// origin, and keep untrusted thumbnails in a separate book + URL namespace.
// Neither namespace is part of the editable tree, sync stamp or JSON backup.
function createBookArtwork({store,online,load,bitmap,size,origin,localIcon,known,limit,day}){
 const namespace='book-icon/2/'
 const siteKey=host=>namespace+'host/'+host
 const localKey=(id,url)=>namespace+'file/'+id+'/'+url
 const memory=new Map(),pending=new Map(),imageFlags=new Map()
 const fresh=entry=>entry?.expires>Date.now()
 const pixels=entry=>entry?.n>=8&&entry.src?.startsWith('data:image/png;base64,')
 const hit=entry=>fresh(entry)&&pixels(entry)
 const run=limit(6)
 const sources=['/apple-touch-icon.png','/favicon.ico','/favicon/android-chrome-192x192.png','/favicon.png','/favicon.svg']
 const providers=['https://icons.duckduckgo.com','https://t3.gstatic.com']
 const asleep=()=>typeof PageStandby!=='undefined'&&PageStandby.asleep
 function discard(key){
  const entry=memory.get(key)
  // Keep misses, display-only paths and hits unavailable on disk. Concurrent
  // automatic and manual requests compare against the best in-memory hit.
  if(!pixels(entry)||entry.persisted===false)return
  for(const task of pending.values())if(task.id===key)return
  memory.delete(key)
 }
 function trim(){
  for(const key of memory.keys())discard(key)
 }
 function remember(key,entry){
  if(!entry)return
  if(memory.size>=320&&!memory.has(key))memory.delete(memory.keys().next().value)
  memory.set(key,entry)
 }
 function file(id){
  if(!id)return false
  const cached=imageFlags.get(id)
  if(cached&&(!cached.retryAt||Date.now()<cached.retryAt))return cached.value
  // Another tab can import images under the same book ID. Recheck a miss
  // only on demand. A slow read must never replace a newer local import.
  const flag={retryAt:0}
  flag.value=store.lookup(namespace+id).then(({entry})=>{
   if(!entry?.embedded)flag.retryAt=Date.now()+30000
   return !!entry?.embedded
  })
  imageFlags.set(id,flag)
  return flag.value
 }
 function importImages(){
  const raw=new Map()
  let bytes=0
  return {
   add(url,value){
    // Never follow ICON_URI or load mark-up, even on a trusted-looking URL.
    if(!value||value.length>131072||value.length+bytes>24*1024*1024||raw.size>=10000||raw.has(url))return
    if(!/^data:image\/(?:png|gif|jpeg|webp|x-icon|vnd\.microsoft\.icon);base64,[a-z0-9+/]+=*$/i.test(value))return
    if(!/^(?:iVBORw0KGgo|R0lGOD|\/9j\/|UklGR|AAABAA)/.test(value.split(',')[1]))return
    raw.set(url,value)
    bytes+=value.length
   },
   async save(id){
    if(!raw.size)return
    // Decode bounded batches. Identical thumbnails share a single decode.
    const recent=new Map(),items=raw.entries()
    let wrote=false
    async function worker(){
     for(const [url,src] of items){
      try{
       if(!recent.has(src)){
        if(recent.size>=64)recent.delete(recent.keys().next().value)
        recent.set(src,load(src).then(image=>{
         if(!image||size(image)<8||Math.max(image.naturalWidth,image.naturalHeight)>1024)return
         const data=bitmap(image)
         if(data)return {data,n:Math.min(128,size(image))}
        }))
       }
       const art=await recent.get(src)
       if(!art)continue
       const {key}=await store.lookup(localKey(id,url))
       if(await store.put(key,art.data,art.n,365*day,false))wrote=true
      }catch{} // One broken image never prevents importing the book.
     }
    }
    await Promise.all(Array.from({length:6},worker))
    if(wrote){
     imageFlags.set(id,{value:true})
     const {key}=await store.lookup(namespace+id)
     await store.put(key,'',0,366*day,false,{embedded:true})
    }
   }
  }
 }
 function site(url){
  if(!Core.web(url))return ''
  const u=new URL(url)
  // An HTTP bookmark may have an HTTPS icon. Never fetch over plain HTTP.
  if(u.port)return ''
  u.protocol='https:'
  return origin(u.href)
 }
 // Only the application's fixed paths may be replayed for a display-only
 // image. Remote HTML, embedded file URLs and third-party URLs are never saved.
 function candidate(image,path){
  if(!image||size(image)<8)return
  const scale=Math.max(image.naturalWidth,image.naturalHeight)
  if(scale>2048||scale>size(image)*3)return
  const src=bitmap(image)
  if(src)return {src,n:Math.min(128,size(image))}
  if(path!==undefined)return {src:'',path,n:size(image)}
 }
 // Do not execute or mount the author page. Read a bounded prefix without
 // cookies, credentials, private paths, referrers or cross-site redirects.
 async function read(url,html,active,displayPath){
  if(!active())return
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),3200)
  try{
   const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',
    redirect:'error',signal:controller.signal})
   if(!active()||!response.ok||!response.body)return
   const type=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()||''
   if(html?!['text/html','application/xhtml+xml'].includes(type):!type.startsWith('image/'))return
   const reader=response.body.getReader(),chunks=[]
   let left=html?128*1024:512*1024
   if(!html&&Number(response.headers.get('content-length'))>left)return
   while(left>0){
    const {done,value}=await reader.read()
    if(done)break
    if(!active()||!html&&value.length>left)return
    chunks.push(value.subarray(0,left))
    left-=value.length
   }
   if(!active())return
   const blob=new Blob(chunks,{type})
   if(html)return await blob.text()
   const src=URL.createObjectURL(blob)
   try{return candidate(await load(src))}finally{URL.revokeObjectURL(src)}
  }catch{
   // An origin may refuse a CORS read but still allow a normal image.
   // Never repeat an HTTP error, a timeout, or a stopped job this way.
   if(displayPath!==undefined&&active()&&!controller.signal.aborted)
    return candidate(await load(url),displayPath)
  }finally{
   clearTimeout(timer)
   controller.abort()
  }
 }
 async function declared(host,active){
  const text=await read(host+'/',true,active)
  if(!text||!active())return []
  const head=document.createElement('template')
  head.innerHTML=text.split(/<\/head\s*>|<body\b/i,1)[0]
  const candidates=new Map(),root=new URL(host).hostname.replace(/^www\./,'')
  for(const el of head.content.querySelectorAll('link[href][rel]')){
   if(!/(?:^|\s)(?:icon|apple-touch-icon(?:-precomposed)?)(?:$|\s)/i.test(el.rel))continue
   try{
    const url=new URL(el.getAttribute('href'),host+'/')
    if(!origin(url.href)||url.href.length>2048||!(url.hostname===root||url.hostname.endsWith('.'+root)))continue
    const side=Number(/(\d+)x\d+/i.exec(el.getAttribute('sizes'))?.[1])||(/apple-touch/i.test(el.rel)?160:32)
    candidates.set(url.href,side>512?16:side)
   }catch{}
  }
  return [...candidates].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([url])=>url)
 }
 async function request(host,{discover,services,active}){
  let best
  const choose=art=>{if(art&&(!best||art.n>best.n||!best.src&&art.src))best=art}
  const tried=new Set()
  // Try the site's declared icons only during a user-requested deep pass.
  if(discover){
   for(const url of await declared(host,active)){
    tried.add(url)
    choose(await read(url,false,active))
    if(best?.n>=64)return best
   }
  }
  for(const [i,path] of sources.entries()){
   if(!active()||best?.n>=64||i>=2&&best||!discover&&i>=3)break
   const url=host+path
   if(tried.has(url))continue
   choose(await read(url,false,active,discover?undefined:i))
  }
  if(!best&&services&&active()){
   // An additional, explicit opt-in. Never submit a bookmark URL or title.
   const name=new URL(host).hostname
   if(!/\.(?:invalid|example|test|corp|private)$/i.test(name)){
    for(const url of [providers[0]+'/ip3/'+name+'.ico',
      providers[1]+'/faviconV2?client=SOCIAL&type=FAVICON&url='+encodeURIComponent('https://'+name)+'&size=128']){
     choose(await read(url,false,active))
     if(best)break
    }
   }
  }
  return best
 }
 function lookup(host,url,options={}){
  const id=host?siteKey(host):namespace+'local/'+url
  const {retry=false,discover=false,services=false,active=()=>true}=options
  const access=()=>!!host&&online()&&active()
  const ready=entry=>hit(entry)&&(!discover||entry.n>=48)||fresh(entry)&&!retry&&(entry.online||!access())
  const saved=memory.get(id)
  if(ready(saved)&&!(retry&&saved.persisted===false))return Promise.resolve(saved)
  // Share in-flight work for duplicate domains. A manual retry can upgrade
  // an uncacheable, ordinary display-only hit.
  const taskId=id+(services?'/external':discover?'/deep':retry?'/retry':'')
  if(pending.has(taskId))return pending.get(taskId).work
  const work=(async()=>{
   const {entry,key}=await store.lookup(id)
   if(ready(entry)){remember(id,entry);return entry}
   if(!active())return
   let best=pixels(entry)?entry:hit(saved)?saved:null
   if(!best&&localIcon){
    if(!options.probed)best=await localIcon(url)
    if(!best&&host&&url!==host+'/'&&active())best=await localIcon(host+'/')
   }
   if(!active())return
   const allowed=access()
   if(allowed&&(!best||best.n<64)){
    // Recheck at execution time. A settings change or cancelled pass must
    // stop queued tasks before they contact another host.
    const art=await run(()=>request(host,{discover,services,active:access}))
    if(!active())return
    if(art&&access()&&(!best||art.n>best.n&&art.src))best=art
   }
   // A slow automatic pass must not overwrite a better result from a
   // simultaneous manual pass, even if it started with an empty cache.
   const previous=memory.get(id)
   if(hit(previous)&&previous.persisted!==false&&(!best?.src||previous.n>=best.n))return previous
   if(!best&&entry?.path!==undefined&&fresh(entry))return entry
   const ttl=best?.src?30*day:best?7*day:allowed?6*3600000:600000
   const result={src:best?.src||'',n:best?.n||0,online:allowed,expires:Date.now()+ttl}
   if(best?.path!==undefined)result.path=best.path
   remember(id,result)
   result.persisted=await store.put(key,result.src,result.n,ttl,result.online,{path:result.path})
   return result
  })().finally(()=>{
   pending.delete(taskId)
   if(asleep())discard(id)
  })
  pending.set(taskId,{id,work})
  return work
 }
 async function embeddedImage(book,url){
  if(await file(book)){
   const {entry}=await store.lookup(localKey(book,url))
   if(pixels(entry))return entry
  }
 }
 async function stored(url,book){
  const embedded=await embeddedImage(book,url)
  if(embedded)return embedded
  const host=site(url)
  if(!host)return
  const id=siteKey(host),saved=memory.get(id)
  if(pixels(saved))return saved
  const {entry}=await store.lookup(id)
  if(pixels(entry)){
   if(!asleep())remember(id,entry)
   return entry
  }
 }
 async function resolve(url,book,active,probed=false){
  const embedded=await embeddedImage(book,url)
  if(embedded)return embedded
  if(!active())return
  const host=site(url)
  let art=await lookup(host,url,{active,probed})
  // The first waiter for a shared domain may have scrolled out of view.
  if(!art&&active())art=await lookup(host,url,{active,probed})
  if(pixels(art))return art
  if(art?.path!==undefined&&host&&online()&&Object.hasOwn(sources,art.path))return {...art,src:host+sources[art.path]}
 }
 function targets(items){
  const hosts=new Map()
  function collect(item){
   if(item.items)return item.items.forEach(collect)
   if(item.children)return item.children.forEach(collect)
   if(item.title)item={name:item.title,url:item.url}
   if(!item.url||Core.bookDivider?.(item)||known(item)?.icon)return
   const host=site(item.url)
   if(host&&!hosts.has(host))hosts.set(host,item.url)
  }
  items.forEach(collect)
  return hosts
 }
 // Resolve the scope before the user clicks the permission button. Discard
 // each batch of bitmaps immediately, keeping only the to-do list in the UI.
 async function plan(items,book,active){
  const hosts=targets(items),total=hosts.size,embedded=await file(book)
  const entries=[...hosts]
  for(let i=0;i<entries.length;i+=96){
   if(!active())return
   const part=entries.slice(i,i+96)
   const cached=await store.lookupMany(part.map(([host])=>siteKey(host)))
   const images=embedded?await store.lookupMany(part.map(([,url])=>localKey(book,url))):[]
   part.forEach(([host],j)=>{
    const data=cached[j]?.entry
    if(hit(data)&&data.n>=48||pixels(images[j]?.entry))hosts.delete(host)
   })
  }
  return {hosts,total}
 }
 async function complete(items,options={}){
  const hosts=options.hosts||targets(items)
  const loaded=(options.total??hosts.size)-hosts.size
  const progress={found:loaded,done:loaded,total:hosts.size+loaded,saved:loaded}
  const next=hosts.entries(),embedded=await file(options.book)
  const active=()=>!options.signal?.aborted&&online()
  async function worker(){
   for(const [host,url] of next){
    if(!active())break
    try{
     const existing=embedded&&(await store.lookup(localKey(options.book,url))).entry
     const art=pixels(existing)?existing:await lookup(host,url,{...options,active})
     if(!active()&&!art)break
     if(art?.n>=8)progress.found++
     if(pixels(art)&&art.persisted!==false)progress.saved++
    }catch{}
    progress.done++
    options.progress?.({...progress})
   }
  }
  options.progress?.({...progress})
  await Promise.all(Array.from({length:4},worker))
  return progress
 }
 return {complete,importImages,resolve,stored,targets,providers,plan,trim}
}
