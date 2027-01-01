// A layout stores only fixed shapes, a focal point and an opaque reference.
// A picture never becomes part of the shared website or favicon catalog.
const TilePictures=(()=>{
 const key=id=>typeof id==='string'&&/^[0-9a-f]{32}$/.test(id)
 const newKey=()=>Core.uid().replaceAll('-','')
 const percent=n=>Number.isInteger(n)&&n>=0&&n<=100?n:50
 function link(value){
  if(typeof value!=='string')return null
  const raw=value.trim()
  if(!raw)return ''
  const explicit=/^https?:\/\//i.test(raw)
  if(!explicit&&/^[a-z][\w+.-]*:(?!\d+(?:[/?#]|$))/i.test(raw))return null
  const url=explicit?raw:'https://'+raw
  if(!Core.web(url)||url.includes('\\'))return null
  return url
 }
 const slideLimit=24,videoLimit=100*1024*1024,imageLimit=32*1024*1024
 function title(p){
  return p.kind==='video'?'视频磁贴':p.slides?'轮播磁贴':p.kind?'动图磁贴':'图片磁贴'
 }
 function normalize(p){
  if(p?.card!=='imageCard'||!key(p.media))return null
  const size=typeof p.size==='string'&&Object.hasOwn(pictureSizes,p.size)?p.size:'w'
  const result={card:'imageCard',size,media:p.media,fit:p.fit==='contain'?'contain':'cover',
   fx:percent(p.fx),fy:percent(p.fy)}
  if(Core.web(p.href))result.href=p.href
  if(p.kind==='video'){
   result.kind='video'
   if(key(p.poster)&&p.poster!==p.media)result.poster=p.poster
  }else if(Array.isArray(p.slides)&&p.slides.some(key)){
   result.slides=p.slides.filter(key).slice(0,slideLimit-1)
   result.interval=Number.isInteger(p.interval)&&p.interval>=2&&p.interval<=60?p.interval:5
  }else if(p.kind==='animated')result.kind='animated'
  if((result.slides||result.kind)&&p.play==='hover')result.play='hover'
  if(Number.isInteger(p.zoom)&&p.zoom>100&&p.zoom<=300)result.zoom=p.zoom
  if(p.mirror===true)result.mirror=true
  return result
 }
 // The backup, orphan collector and WebDAV adapter must see exactly the
 // same references, including inactive sources, poster frames and group backs.
 const mismatch=()=>Error('磁贴素材缺失，或文件类型与布局不符。')
 function records(desktops,replacements,strict=false,roles){
  const ids=new Set(),changes=[]
  for(const [slot,raw] of Object.entries(desktops||{})){
   if(!/^tiles(?:-auto|-manual|-file-[a-f0-9]{32})?$/.test(slot))continue
   if(!raw)continue
   let layout
   try{layout=JSON.parse(raw)}catch(error){if(strict)throw error;continue}
   if(!Array.isArray(layout?.groups))continue
   let changed=false
   function visit(item,field,role='image'){
    const id=item[field]
    if(roles){
     if(!key(id)||roles.has(id)&&roles.get(id)!==role)throw mismatch()
     roles.set(id,role)
    }
    if(!key(id))return
    ids.add(id)
    if(!replacements?.has(id))return
    const next=replacements.get(id)
    if(!key(next))throw Error('磁贴素材标识无效。')
    if(next!==id){item[field]=next;changed=true}
   }
   function collect(p){
    if(p?.card!=='imageCard'||!roles&&!key(p.media))return
    visit(p,'media',p.kind==='video'?'video':'image')
    if(p.kind==='video'){
     if(p.poster!==undefined)visit(p,'poster')
    }else if(Array.isArray(p.slides)){
     if(roles&&p.slides.length>=slideLimit)throw mismatch()
     for(let i=0,n=0;i<p.slides.length&&n<slideLimit-1;i++){
      if(roles||key(p.slides[i])){visit(p.slides,i);n++}
     }
    }
   }
   for(const group of layout.groups){
    if(Array.isArray(group?.pins))group.pins.forEach(collect)
    if(group?.live?.source==='media'){
     if(roles&&group.live.media?.card!=='imageCard')throw mismatch()
     collect(group.live.media)
    }
   }
   if(changed)changes.push([slot,JSON.stringify(layout)])
  }
  for(const [slot,raw] of changes)desktops[slot]=raw
  return ids
 }
 function store(mode,run){
  return new Promise((resolve,reject)=>{
   const req=indexedDB.open('tablay.tile-pictures.v1',1)
   req.onupgradeneeded=()=>req.result.createObjectStore('images')
   req.onerror=()=>reject(req.error)
   req.onsuccess=()=>{
    const db=req.result
    try{
     const tx=db.transaction('images',mode)
     const request=run(tx.objectStore('images'))
     tx.oncomplete=()=>resolve(request?.result)
     tx.onabort=()=>reject(tx.error)
    }catch(error){reject(error)}
    finally{db.close()}
   }
  })
 }
 const drop=id=>store('readwrite',table=>table.delete(id))
 async function put(blob){
  const id=newKey()
  await store('readwrite',table=>table.add(blob,id))
  return id
 }
 async function read(id){
  const blob=await store('readonly',table=>table.get(id))
  if(!(blob instanceof Blob))throw Error('图片不在本机，请重新选择。')
  return blob
 }
 // A different file at the same opaque ID may still belong to the live
 // configuration or an undo generation. Never replace it in place.
 const chunk=1024*1024
 async function sameBytes(a,b){
  if(a.size!==b.size||a.type!==b.type)return false
  for(let off=0;off<a.size;off+=chunk){
   const [x,y]=await Promise.all([a,b].map(file=>file.slice(off,off+chunk).arrayBuffer()))
   const u=new Uint8Array(x),v=new Uint8Array(y)
   for(let i=0;i<u.length;i++)if(u[i]!==v[i])return false
  }
  return true
 }
 // Hash only newly imported movies, not every open. The hash is a local
 // lookup hint. Verify a candidate byte-for-byte before sharing its ID.
 async function movieKey(blob){
  if(!globalThis.crypto?.subtle)return newKey()
  const digest=bytes=>crypto.subtle.digest('SHA-256',bytes)
  const hashes=new Uint8Array(Math.ceil(blob.size/chunk)*32)
  for(let off=0;off<blob.size;off+=chunk){
   const part=await blob.slice(off,off+chunk).arrayBuffer()
   hashes.set(new Uint8Array(await digest(part)),off/chunk*32)
  }
  return Array.from(new Uint8Array(await digest(hashes),0,16),n=>n.toString(16).padStart(2,'0')).join('')
 }
 async function stageFile(id,blob,allowReuse,track){
  if(!key(id))throw Error('磁贴素材标识无效。')
  // Record ownership only once add has succeeded, still inside the same
  // transaction. A collision or a reused image never reaches this callback.
  let failed
  const add=()=>store('readwrite',table=>{
   const request=table.add(blob,id)
   if(track)request.onsuccess=()=>{
    try{track('tile',id)}catch(error){failed=error;table.transaction.abort()}
   }
   return request
  }).catch(error=>{throw failed||error})
  try{await add()}
  catch(error){
   if(error?.name!=='ConstraintError')throw error
   if(allowReuse&&await sameBytes(blob,await read(id)))return {id,async cancel(){}}
   id=newKey()
   await add()
  }
  let retired=false
  return {id,async cancel(){
   if(retired||track)return
   retired=true
   await drop(id)
  }}
 }
 const sync={
  records:(data,replace,strict=true)=>records(data,replace,strict),
  // Check every slot before staging anything. A valid WebM can still be
  // the wrong asset for a poster, slideshow frame or static group back.
  async validateTypes(data,files){
   const roles=new Map()
   const ids=records(data,null,true,roles)
   for(const [id,role] of roles){
    const file=files.get('tile:'+id)
    if(!(file instanceof Blob)||!file.size||file.size>(role==='video'?videoLimit:imageLimit))throw mismatch()
    const type=await mediaType(file)
    if(!type.startsWith(role+'/')||file.type&&file.type!=='application/octet-stream'&&file.type!==type)throw mismatch()
   }
   return ids
  },
  read,
  async stage(id,blob,track){
   if(!key(id))throw Error('磁贴素材标识无效。')
   return stageFile(id,await validate(blob),true,track)
  },
  async release(ids){
   // Never remove a picture subsequently adopted by either saved generation.
   const head=readDesktop(),prior=configStore.previous()
   let keep
   try{
    const layouts=await Promise.all([head,prior].map(raw=>configRepository.layouts(raw)))
    keep=new Set(layouts.flatMap(data=>[...records(data,null,true)]))
   }catch{return} // Unreadable generations cannot prove a picture is unused.
   await store('readwrite',table=>{
    if(head!==readDesktop()||prior!==configStore.previous())throw Error('桌面已变化，已保留磁贴素材。')
    for(const id of ids)if(key(id)&&!keep.has(id))table.delete(id)
   })
  }
 }
 // A newly composed group may be cancelled even after its editor closes.
 // Share only videos referenced in this already committed model, never an
 // uncommitted file from another tab which could still be rolled back.
 async function create(blob,existing){
  const video=blob.type.startsWith('video/')
  const id=video?await movieKey(blob):newKey()
  return stageFile(id,blob,video&&existing.has(id))
 }
 // Track first absence, not import date. A picture that was in use for
 // years needs exactly the same undo grace period as a new one. Inspect
 // keys only, once per page, inside the same transaction as deletion.
 let swept=false
 function sweep(snapshots){
  if(swept)return
  swept=true
  // Never wait for configuration I/O inside a live picture transaction.
  // Skip even layout reads on desktops with no stored artwork.
  store('readonly',table=>table.count()).then(async count=>{
   if(!count)return
   const current=await snapshots()
   return store('readwrite',table=>{
   const all=table.getAllKeys(),prior=table.get('_unused')
   prior.onsuccess=()=>{
    const ids=all.result.filter(key)
    if(!ids.length)return
    let used
    try{used=new Set(current().flatMap(d=>[...records(d,null,true)]))}
    catch{return} // Keep everything when a saved copy cannot be read.
    const now=Date.now(),unused={}
    for(const id of ids)if(!used.has(id)){
     const since=prior.result?.[id]
     if(Number.isSafeInteger(since)&&now-since>=7*86400000)table.delete(id)
     else unused[id]=Number.isSafeInteger(since)&&since<=now?since:now
    }
    if(Object.keys(unused).length)table.put(unused,'_unused')
    else if(prior.result)table.delete('_unused')
   }
   })
  }).catch(()=>{}) // Storage can be blocked. Do not interrupt opening Start.
 }
 // Animated rasters must stay intact. Static graphics, including local SVG,
 // are decoded through an image element and stored as pixels, never markup.
 async function mediaType(file){
  const bytes=new Uint8Array(await file.slice(0,64).arrayBuffer())
  const head=String.fromCharCode(...bytes)
  if(/^GIF8[79]a/.test(head))return 'image/gif'
  if(head.startsWith('\x89PNG\r\n\x1a\n'))return 'image/png'
  if(head.startsWith('RIFF')&&head.slice(8,12)==='WEBP')return 'image/webp'
  if(head.startsWith('\xff\xd8\xff'))return 'image/jpeg'
  if(head.slice(4,12)==='ftypavis'||head.slice(4,12)==='ftypavif')return 'image/avif'
  if(head.startsWith('\x1a\x45\xdf\xa3'))return 'video/webm'
  if(head.slice(4,8)==='ftyp'&&!/^(avif|avis|mif1|heic|heix|msf1)/.test(head.slice(8)))return 'video/mp4'
  if(head.startsWith('OggS'))return 'video/ogg'
  return ''
 }
 async function animated(blob){
  if(blob.type==='image/gif')return true
  if(!['image/webp','image/png','image/avif'].includes(blob.type))return false
  const head=String.fromCharCode(...new Uint8Array(await blob.slice(0,4096).arrayBuffer()))
  return blob.type==='image/webp'?head.includes('ANIM'):blob.type==='image/png'?head.includes('acTL'):head.includes('avis')
 }
 async function validate(file){
  if(!(file instanceof Blob)||!file.size||file.size>videoLimit)throw Error('请选择不超过 100 MB 的视频或不超过 32 MB 的图片。')
  const type=await mediaType(file)
  if(type.startsWith('video/')){
   const blob=file.slice(0,file.size,type)
   const clip=await openTileVideo(blob)
   clip.close()
   return blob
  }
  if(file.size>imageLimit)throw Error('请选择不超过 32 MB 的图片。')
  if(!type)throw Error('无法识别此磁贴素材。')
  const blob=file.slice(0,file.size,type)
  await decode(blob)
  return blob
 }
 async function decode(blob){
  const url=URL.createObjectURL(blob),img=new Image()
  try{
   img.src=url
   await img.decode()
   if(!img.naturalWidth||!img.naturalHeight)throw Error()
   return img
  }catch{throw Error('无法读取这张图片，请换一张浏览器支持的图片。')}
  finally{URL.revokeObjectURL(url)}
 }
 async function prepare(file){
  if(!file?.size)throw Error('请选择图片或视频。')
  const type=await mediaType(file)
  if(type.startsWith('video/')){
   if(file.size>videoLimit)throw Error('请选择不超过 100 MB 的视频。')
   // The editor validates by decoding the very same preview it will show.
   return file.slice(0,file.size,type)
  }
  if(file.size>imageLimit)throw Error('请选择不超过 32 MB 的图片。')
  const blob=type?file.slice(0,file.size,type):file
  const img=await decode(blob)
  const w=img.naturalWidth,h=img.naturalHeight
  if(type&&(Math.max(w,h)<=1600&&file.size<=350000||await animated(blob)))return blob
  const canvas=document.createElement('canvas')
  const scale=Math.min(1,1800/Math.max(w,h))
  canvas.width=Math.max(1,Math.round(w*scale))
  canvas.height=Math.max(1,Math.round(h*scale))
  const ctx=canvas.getContext('2d')
  ctx.imageSmoothingQuality='high'
  ctx.drawImage(img,0,0,canvas.width,canvas.height)
  const result=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',.92))
  if(!result)throw Error('图片转换失败，请换一张图片。')
  return result
 }
 function asData(blob){
  return new Promise((resolve,reject)=>{
   const reader=new FileReader()
   reader.onerror=()=>reject(reader.error)
   reader.onload=()=>resolve(reader.result)
   reader.readAsDataURL(blob)
  })
 }
 async function unpack(value){
  const match=typeof value==='string'&&/^data:(image\/(?:gif|jpeg|png|webp|avif)|video\/(?:mp4|webm|ogg));base64,/.exec(value)
  if(!match||value.length>Core.backupLimit)throw Error()
  const bytes=Uint8Array.from(atob(value.slice(match[0].length)),c=>c.charCodeAt(0))
  const blob=new Blob([bytes],{type:match[1]})
  const checked=await validate(blob)
  if(checked.type!==blob.type)throw Error()
  return checked
 }
 const backup={
  sweep,sync,
  previewConfig({data,next,notes}){
   const ids=records(next.desktopData)
   if(!ids.size)return
   const count=[...ids].filter(id=>typeof data.tilePictures?.[id]==='string').length
   if(count)notes.push('备份含 '+count+' 份磁贴素材。')
   if(count<ids.size)notes.push('另有 '+(ids.size-count)+' 份磁贴素材需要匹配本机文件。')
  },
  async exportAssets(data,warnings){
   const ids=records(data.desktopData)
   if(!ids.size)return
   // Leave space for the final wallpaper descriptor and the JSON envelope.
   let budget=Core.backupLimit-new Blob([JSON.stringify(data)]).size-128000
   const images={}
   let skipped=0
   for(const id of ids){
    try{
     const blob=await read(id)
     if(4*Math.ceil(blob.size/3)+100>budget){skipped++;continue}
     images[id]=await asData(blob)
     budget-=images[id].length+40
    }catch{skipped++}
   }
   if(Object.keys(images).length)data.tilePictures=images
   if(skipped)warnings.push(skipped+' 份磁贴素材缺失或超出备份容量，已保留位置。')
  },
  async restoreSettings(data,tx){
   const ids=records(tx.next.desktopData)
   if(!ids.size)return
   const imported=new Map()
   // A cancelled preview was never published. Undo, however, makes the
   // imported layout the recovery copy. Let the two-generation sweep above
   // retire those assets only after neither saved layout references them.
   tx.effects.push({cancel(){
    for(const id of imported.values())drop(id).catch(()=>{})
   }})
   let missed=0
   for(const id of ids){
    if(!tx.current())return
    try{
     const value=data.tilePictures?.[id]
     // Never overwrite an asset used by an existing layout or its undo.
     if(value!==undefined)imported.set(id,await put(await unpack(value)))
     else await read(id)
    }catch{missed++}
   }
   records(tx.next.desktopData,imported)
   if(missed)tx.warn(missed+' 份磁贴素材无法恢复，可在原位置重新选择。')
  }
 }
 return {link,title,normalize,records,backup,put,drop,read,prepare,animated,create,slideLimit}
})()

// Scaling around the focal point keeps both edges reachable. Mirroring
// reflects the cropped rectangle, not a different part of the source.
function styleTileFrame(node,pin){
 const {fit,fx=50,fy=50,mirror=false,zoom=100}=pin
 const scale=zoom/100,center=fit==='contain'&&scale===1
 const x=center?50:fx,y=center?50:fy
 node.style.objectFit=fit
 node.style.objectPosition=center?'center':x+'% '+y+'%'
 node.style.transformOrigin=x+'% '+y+'%'
 node.style.transform=mirror?'translateX('+(100-2*x)+'%) scale('+-scale+','+scale+')':
  scale===1?'':'scale('+scale+')'
}

function revokePicture(img,url){
 img.removeAttribute('src')
 URL.revokeObjectURL(url)
 // Clearing src after detaching can leave Blink's viewport listener
 // registered. Finish with a DOM removal, without rejoining the page.
 // Connected pictures stay in place for the next wake.
 if(img.isConnected===false){
  if(!img.parentNode)img.ownerDocument.createDocumentFragment().append(img)
  img.remove()
 }
}
// History can replace the board in one turn. Hand off just the loaded
// images, never the old buttons, callbacks or pending storage requests.
let nextPictures
function handoffPictures(key,frames){
 const batch=nextPictures={key,frames}
 queueMicrotask(()=>{
  if(nextPictures===batch)nextPictures=undefined
  for(const bucket of frames.values())for(const {img,url} of bucket)if(url)revokePicture(img,url)
  frames.clear()
 })
}
function pictureSurface({root,board,groups,signal,icon,openPicture,pictureKey,bindPin,edit:editing,menu,current,columns,save,showBoard}){
 const prior=pictureKey&&nextPictures?.key===pictureKey&&!document.hidden?nextPictures.frames:null
 nextPictures=undefined
 // An image element can survive several pauses. Only its latest read may
 // supply pixels or mark the file missing, even after a rapid wake.
 const images=new Map()
 let suspended=false,revision,deck,observer
 const watched=new Set(),near=new Set()
 const media=()=>deck??=createTileMediaDeck(board,signal)
 const live=(container,pin,options)=>media().mount(container,pin,options,true)
 const covered=(host,value)=>deck?.covered(host,value)
 function unload(img){
  const {url}=images.get(img)
  images.delete(img)
  img.onerror=null
  if(url)revokePicture(img,url)
 }
 // Small boards keep their immediate reads and synchronous history handoff.
 // A gallery keeps the same fixed slots but only reads originals within
 // the scrollport plus the board's ordinary lookahead on either side.
 function watch(img,url){
  if(!observer&&images.size>=8&&typeof IntersectionObserver==='function'){
   observer=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries){
     if(!watched.has(target))continue
     if(isIntersecting){
      near.add(target)
      if(!suspended)load(target)
     }else{
      near.delete(target)
      if(images.has(target))unload(target)
     }
    }
   },{root:board.parentElement,rootMargin:'380px 0px'})
   for(const active of images.keys()){
    watched.add(active)
    observer.observe(active)
   }
  }
  if(observer){
   watched.add(img)
   observer.observe(img)
  }
  if(url||!observer&&!suspended)load(img,url)
 }
 function unwatch(img){
  observer?.unobserve(img)
  watched.delete(img)
  near.delete(img)
 }
 function release(all=false){
  if(all)suspended=true
  deck?.release(all)
  for(const img of watched)if(!board.contains(img))unwatch(img)
  for(const img of images.keys())if(all||!board.contains(img))unload(img)
 }
 function ready(img,url){
  return url&&img.src===url&&img.complete&&img.naturalWidth
 }
 function dispose(){
  observer?.disconnect()
  watched.clear();near.clear()
  if(pictureKey&&(images.size||deck)&&!document.hidden){
   const frames=new Map()
   deck?.collect(frames)
   for(const [img,{media,url}] of images){
    if(!ready(img,url)||!board.contains(img))continue
    images.delete(img)
    img.onerror=null
    img.remove()
    if(!frames.has(media))frames.set(media,[])
    frames.get(media).push({img,url})
   }
   if(frames.size)handoffPictures(pictureKey,frames)
  }
  deck?.destroy()
  release(true)
 }
 function load(img,url){
  if(images.has(img)||signal.aborted)return
  const b=img.parentElement,request={media:b.entry.media,url}
  images.set(img,request)
  const active=()=>images.get(img)===request&&!signal.aborted&&board.contains(img)
  function missing(){
   if(!active())return
   unwatch(img)
   unload(img)
   b.classList.add('t-missing')
   b.setAttribute('role','button')
   b.setAttribute('aria-label',b.title='重新选择图片')
   b.textContent=b.title
  }
  img.onerror=missing
  if(url)return
  TilePictures.read(request.media).then(blob=>{
   if(!active())return
   request.url=URL.createObjectURL(blob)
   img.src=request.url
  },missing)
 }
 function resume(){
  // A wake into the catalog does not need any board pictures yet.
  if(!suspended||board.hidden)return
  suspended=false
  deck?.resume()
  for(const img of observer?near:board.querySelectorAll('.t-photo > img'))load(img)
 }
 function tile(grid,g,p){
  const b=make(p.href?'button':'div','t-pin t-widget t-photo',grid)
  b.dataset.card=p.card
  b.tabIndex=0
  const dynamic=!!(p.kind||p.slides)
  const type=TilePictures.title(p)
  b.title=p.href?'打开 '+new URL(p.href).hostname:type
  b.setAttribute('aria-label',b.title)
  if(!p.href)b.setAttribute('role','img')
  if(p.href)make('i','t-photo-link',b).innerHTML='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M4 12l8-8M4 4h8v8"/></svg>'
  b.onclick=e=>{
   if(editing())return menu(b,b.group,p,e)
   if(b.classList.contains('t-missing'))edit(b.group,p)
   else if(p.href)openPicture(p.href)
  }
  if(!p.href)b.onkeydown=e=>{
   if((e.key==='Enter'||e.key===' ')&&(editing()||b.classList.contains('t-missing'))){
    e.preventDefault();b.click()
   }
  }
  bindPin(b,g,p)
  if(dynamic){
   b.dataset.media=p.kind||'slides'
   const local=revision?.pin===p?deck?.take(revision.previous):null
   const bucket=local?null:prior?.get(mediaFrameKey(p))
   media().mount(b,p,{prior:local||bucket?.pop(),onError(){
    b.classList.add('t-missing')
    b.setAttribute('role','button')
    b.setAttribute('aria-label',b.title='重新选择素材')
    b.textContent=b.title
   }})
   return b
  }
  const local=revision?.pin===p?revision:null
  const bucket=local?null:prior?.get(p.media),frame=local||bucket?.at(-1)
  const img=frame?.img||make('img','',b)
  if(frame)b.append(img)
  img.draggable=false;img.alt=''
  styleTileFrame(img,p)
  if(local)images.delete(img) // Rebind error handling to the replacement button.
  watch(img,frame?.url)
  // Keep the handoff responsible for revocation until adoption succeeds.
  if(bucket&&frame&&images.has(img))bucket.pop()
  return b
 }
 function editLive(group,{pin,ratio,commit,onClose}){
  openTileEditor('picture',{root,current,groups,group,pin,icon,signal,live:true,onClose,
   shape:()=>({w:Math.max(.1,ratio||1),h:1}),
   commit(target,next,discard){return commit(next,discard)}})
 }
 function edit(group=groups[0],pin,file){
  showBoard()
  const before=current()
  if(before==null)return
  const cols=columns()
  const shape=size=>{
   const {w,h}=footprint(size,cols)
   const gap=parseFloat(root.style.getPropertyValue('--gap'))||4
   const pitch=(parseFloat(root.style.getPropertyValue('--step'))||46)+gap
   return {w:w*pitch-gap,h:h*pitch-gap}
  }
  return openTileEditor('picture',{root,current,groups,group,pin,file,icon,signal,shape,commit(target,raw){
   if(current()!==before||target&&!groups.includes(target)||pin&&!target?.pins.includes(pin))return false
   if(!target){target={name:'',pins:[]};groups.push(target)}
   const next=TilePictures.normalize(raw)
   const cells=closeEmptyRows(tileLayout(target.pins,cols))
   const span=footprint(next.size,cols)
   if(pin){
    const pos=cells.get(pin)
    cells.delete(pin)
    target.pins.splice(target.pins.indexOf(pin),1,next)
    const slot={x:Math.min(pos.x,cols-span.w),y:pos.y,...span}
    storeCells(target,closeEmptyRows(makeRoom(cells,next,slot,cols,false)))
   }else{
    // Append below existing websites. Consecutive pictures of equal
    // height can share a line without filling a deliberate earlier gap.
    let x=0,y=0
    for(const r of cells.values())y=Math.max(y,r.y+r.h)
    const last=target.pins.at(-1),end=cells.get(last)
    if(last?.media&&end.h===span.h&&end.y+end.h===y&&end.x+end.w+span.w<=cols){
     const slot={x:end.x+end.w,y:end.y,...span}
     if(![...cells.values()].some(r=>overlaps(r,slot))){x=slot.x;y=slot.y}
    }
    target.pins.push(next)
    cells.set(next,{x,y,...span})
    storeCells(target,cells)
   }
   // A link can turn a decorative div into a button. During this paint
   // carry over only the exact pin's pixels, never a sibling with the same media.
   if(pin?.media===next.media&&(next.kind||next.slides))revision={pin:next,previous:pin}
   else if(pin?.media===next.media)for(const [img,{url}] of images){
    if(img.parentElement?.entry===pin&&ready(img,url)){
     revision={pin:next,img,url}
     break
    }
   }
   try{
    const type=TilePictures.title(next)
    if(!save(false,null,(pin?'已更新':'已添加')+type))return false
   }finally{revision=undefined}
   const added=[...board.querySelectorAll('.t-photo')].find(b=>b.entry===next)
   requestAnimationFrame(()=>{
    if(!added?.isConnected)return
    added.scrollIntoView({block:'nearest',inline:'nearest'})
    added.focus({preventScroll:true})
   })
   return true
  }})
 }
 root.addEventListener('dragover',e=>{
  if(e.dataTransfer.types.includes('Files'))e.preventDefault()
 })
 root.addEventListener('drop',e=>{
  const files=[...e.dataTransfer.files]
  if(!files.length)return
  e.preventDefault()
  if(!root.querySelector('dialog[open]'))edit(e.target.closest('.t-section')?.group,undefined,files)
 })
 return {edit,tile,release,resume,dispose,live,editLive,covered}
}
