// Icons stay in memory and never enter backups.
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
 function load(src){
  const image=new Image()
  image.referrerPolicy='no-referrer'
  image.src=src
  return image.decode().then(()=>image,()=>null)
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
   remoteCache.set(host,(async()=>{
    const touch=await load(host+'/apple-touch-icon.png')
    if((touch&&size(touch)>=64)||!online())return touch
    const ico=await load(host+'/favicon.ico')
    return ico&&(!touch||size(ico)>size(touch))?ico:touch
   })())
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
 async function resolve(event){
  const el=event.target
  if(!el.matches?.('img[data-letter]')||!el.isConnected)return
  const {cache,origin}=el.dataset
  if(!el.hasAttribute('data-resolve')){
   if(event.type==='error')letter(el)
   else reveal(el,el)
   return
  }
  delete el.dataset.resolve
  delete el.dataset.cache
  delete el.dataset.origin
  let best=event.type==='load'?el:null
  let n=best?size(best):0
  if(cache){
   if(el.src===cache){
    n=await cacheSize(best)
    if(n<8){
     if(misses.size>=512)misses.delete(misses.keys().next().value)
     misses.set(cache,performance.now()+60000)
    }
   }
   else if(n<64&&!el.src.startsWith('data:image/svg')){
    const local=await load(cache),pixels=await cacheSize(local)
    if(pixels>n){best=local;n=pixels}
   }
  }
  if(!el.isConnected)return
  if(n<64&&origin&&online()){
   const candidate=await remote(origin)
   if(candidate&&online()&&size(candidate)>n){best=candidate;n=size(candidate)}
  }
  if(!el.isConnected)return
  if(n<8)return letter(el)
  const src=state.enhanceIcons&&Core.active(state,'bookmarks')&&n<64&&!best.src.startsWith('data:image/svg')?enhance(best,n):best.src
  if(src!==el.src)el.src=src
  else reveal(el,el)
 }
 document.addEventListener('error',resolve,true)
 document.addEventListener('load',resolve,true)
 function markup(item){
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
  const host=item.bookmarkId&&online()?origin(item.url):''
  const cache=chromium?cached(item.url):''
  if(!known?.icon&&!host&&misses.get(cache)>performance.now())return text
  // Even without a browser cache, start locally. Lazy-loaded images can
  // become visible after access has been revoked or the plugin disabled.
  const src=known?.icon||cache||(host?'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=':'')
  if(!src)return text
  const image='<img class="mini" draggable="false" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-resolve data-letter="'+esc(letter)+'"'+
   (cache?' data-cache="'+esc(cache)+'"':'')+
   (host?' data-origin="'+esc(host)+'"':'')+' src="'+esc(src)+'">'
  return known?.icon?image:'<span class="mini pendingIcon" aria-hidden="true">'+esc(letter)+image+'</span>'
 }
 // Reuse validated, decoded images for one synchronous redraw. Do not keep
 // detached desktops or failed placeholders alive across renders.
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
   parent.innerHTML=markup(item)
   const fresh=parent.querySelector('img.mini')
   if(fresh&&key)keys.set(fresh,key)
  }
 }
 return markup
})()
