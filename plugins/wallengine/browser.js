// Prepare off screen, then promote the same decoded frame. A live iframe
// must stay in one place: moving it would restart the WebGL context.
const ProjectPlayer=(()=>{
 let warm,pending,active,filter='',transform=''
 function supported(item){
  if(!item.ready||item.kind!=='scene'||!Platform.extension||privateHost)return false
  if(item.native)return !!item.package
  return !!item.entry&&(!/\.pkg$/i.test(item.entry)||!(item.file.size<16))
 }
 function scene(item,file){
  const frame=document.createElement('iframe')
  frame.title='本地场景'
  frame.sandbox='allow-scripts'
  frame.referrerPolicy='no-referrer'
  const {port1:port,port2}=new MessageChannel()
  let closed=false,first,capture
  const send=msg=>{if(!closed)port.postMessage(msg)}
  function fail(){
   first?.reject(Error('此场景需要原引擎。'))
   capture?.reject(Error('未能保存场景画面。'))
   if(active?.media===media)active.failure()
  }
  function task(ms){
   let resolve,reject
   const promise=new Promise((ok,no)=>{resolve=ok;reject=no})
   const timer=setTimeout(fail,ms)
   return {resolve,reject,promise:promise.finally(()=>clearTimeout(timer))}
  }
  port.onmessage=async({data})=>{
   if(closed)return
   if(data.type==='ready')first.resolve()
   if(data.type==='poster'&&data.blob instanceof Blob)capture?.resolve(data.blob)
   if(data.type==='error')fail()
   if(data.type!=='asset'||!item.asset)return
   let bytes=null
   try{
    const asset=await item.asset(data.name)
    if(!closed&&asset)bytes=new Uint8Array(await asset.arrayBuffer())
   }catch{}
   if(!closed)port.postMessage({type:'asset',id:data.id,bytes},bytes?[bytes.buffer]:[])
  }
  const media={el:frame,
   ready(){
    first=task(18000)
    frame.onerror=fail
    frame.onload=()=>{
     frame.onload=null
     if(closed)return
     try{
      const meta=item.meta||{type:'scene',file:'scene.pkg'}
      frame.contentWindow.postMessage({type:'tablay-scene',file,meta,pixels:wallpaperPixels()},'*',[port2])
     }catch{fail()}
    }
    frame.src=Platform.api.runtime.getURL('plugins/wallengine/scene.html')+'?resources=native'
    return first.promise
   },
   pause(value){send({type:'pause',value})},
   density(){send({type:'density',pixels:wallpaperPixels()})},
   poster(){
    capture=task(6000)
    send({type:'capture'})
    return capture.promise
   },
   stop(){
    if(closed)return
    send({type:'stop'})
    closed=true
    first?.reject(Error('已切换项目。'))
    capture?.reject(Error('已切换项目。'))
    port.close();port2.close()
    frame.onload=frame.onerror=null;frame.remove()
   }
  }
  return media
 }
 function effects(blur,scale){
  filter=blur;transform=scale
  for(const slot of [active,pending,warm]){
   const el=slot?.media?.el
   if(el){el.style.filter=filter;el.style.transform=transform}
  }
 }
 function stop(slot){
  if(!slot||slot.stopped)return
  slot.stopped=true
  clearTimeout(slot.timer)
  slot.media?.stop()
 }
 function cancel(){stop(pending);pending=null}
 function cool(){stop(warm);warm=null}
 function clear(){stop(active);active=null}
 function shutdown(nativeOnly=false){
  if(!nativeOnly||warm?.native)cool()
  if(!nativeOnly||pending?.native)cancel()
  if(!nativeOnly||active?.native)clear()
 }
 function stopSteam(){
  if(warm?.steam)cool()
  if(pending?.steam)cancel()
  if(active?.steam){
   active.revoked?.()
   clear()
  }
 }
 function check(slot){if(slot.stopped)throw Error('已切换项目。')}
 async function mount(slot,media){
  check(slot)
  slot.media=media
  const el=media.el
  el.className='wePlayer'
  el.inert=true;el.setAttribute('aria-hidden','true')
  el.style.filter=filter;el.style.transform=transform
  const first=media.ready()
  $('#shade').before(el)
  await first
  check(slot)
 }
 async function open(slot,item){
  const valid=()=>!slot.stopped
  if(item.file?.readRange&&item.kind==='video')return mount(slot,await ProjectVideo.disk(item.file,valid))
  if(item.stream){
   if(!ProjectVideo.available(item)){
    await ProjectVideo.attach()
    check(slot)
   }
   if(!ProjectVideo.available(item)||!await WallpaperEngine.allowed())throw Error('请重新连接本机。')
   check(slot)
   return mount(slot,WallpaperEngine.video(item))
  }
  let file
  if(item.native){
   if(!await WallpaperEngine.allowed())throw Error('请重新连接本机。')
   file=await WallpaperEngine.read(item.id,valid,()=>{},false,true)
  }else if(item.file?.readRange&&item.file.size>512*1024*1024)file=item.file
  else file=await WallpaperProjects.fileOf(item.file)
  check(slot)
  if(item.kind==='video')return mount(slot,ProjectVideo.local(file))
  const pkg=/\.pkg$/i.test(item.entry||file?.name||'')
  const clip=async()=>{
   if(!pkg||!file)return false
   const video=await ProjectClip.find(file,valid)
   check(slot)
   if(!video)return false
   await mount(slot,video.readRange?await ProjectVideo.disk(video,valid):ProjectVideo.local(video))
   slot.clip=true
   return true
  }
  if(item.clip&&await clip())return
  if(pkg&&file.size>512*1024*1024){
   if(await clip())return
   throw Error('此大型场景需要原引擎。')
  }
  try{await mount(slot,scene(item,pkg?file:null))}
  catch(err){
   check(slot)
   slot.media.stop()
   if(!await clip())throw err
  }
 }
 function create(item){
  const slot={id:item.id,stopped:false,native:!!item.native,steam:!!item.file?.readRange}
  slot.ready=open(slot,item)
  return slot
 }
 function streaming(item){
  return item.kind==='video'&&ProjectVideo.available(item)
 }
 function direct(item){
  return !item.native&&item.root!=='files'&&ProjectVideo.supported(item)
 }
 function preheat(item){
  // Keep at most one muted decoder. Never launch the original engine, run
  // an application or request a new permission on hover.
  if(warm?.id===item.id||active?.id===item.id||pending||document.hidden)return
  cool()
  const scene=supported(item)&&!reducedMotion.matches&&!state.wallPaused&&
   (!item.native||item.size<=32*1024*1024)&&(!item.file?.readRange||item.file.size<=32*1024*1024)
  if(!direct(item)&&!streaming(item)&&!scene)return
  const slot=warm=create({...item,stream:streaming(item)})
  slot.ready.then(()=>{
   if(warm===slot)slot.media.pause?.(true)
  }).catch(()=>{if(warm===slot)cool()})
  slot.timer=setTimeout(()=>{if(warm===slot)cool()},9000)
 }
 async function prepare(item,project,current){
  cancel()
  if(warm?.id===item.id){
   pending=warm;warm=null;clearTimeout(pending.timer);pending.timer=0
  }else{cool();pending=create(item)}
  const slot=pending
  try{
   await slot.ready
   if(!current()||pending!==slot)return
   // The old wallpaper stays visible through file I/O and shader compilation.
   // Reveal the first frame now, before encoding or persisting the poster.
   slot.media.el.classList.add('weOn')
   slot.media.pause?.(false)
   const blob=await slot.media.poster()
   if(!current()||pending!==slot)return
   const stored={browser:true,live:true,clip:!!(item.clip||slot.clip)}
   if(item.native){
    stored.native=true
    if(item.stream)Object.assign(stored,{stream:true,mime:item.mime,movieSize:item.movieSize})
    else stored.package=true
   }else if(item.root==='files'){
    if(/\.pkg$/i.test(item.entry))Object.assign(stored,{file:item.file,meta:item.meta,entry:item.entry})
    else stored.temporary=true
   }else stored.ref={root:item.root,route:item.route,id:item.id}
   Object.assign(project,stored)
   slot.timer=setTimeout(()=>{if(pending===slot)cancel()},15000)
   return blob
  }finally{
   if(!slot.timer){
    if(pending===slot)pending=null
    stop(slot)
   }
  }
 }
 async function restore(slot,project){
  const item=project.ref?await WallpaperProjects.restore(project.ref):project
  check(slot)
  if(project.temporary||item.kind!==project.kind||item.id!==(project.ref?.id||project.id))throw Error('请重新选择项目目录。')
  await open(slot,{...item,clip:project.clip})
 }
 function playback(item,paused,report){
  if(active?.item===item){active.update(paused);return}
  clear()
  const project=item.project
  const prepared=(project.ref?.id||project.id)===pending?.id
  if(!prepared&&document.hidden){report(item,'已暂停');return}
  const slot=active=prepared?pending:{id:project.id,native:!!project.native,steam:project.ref?.root?.startsWith('steam:')}
  if(prepared){pending=null;clearTimeout(slot.timer)}
  slot.item=item
  const current=()=>active===slot&&PaperMedia.record===item
  const announce=text=>{if(current())report(item,text)}
  slot.revoked=()=>announce('静态预览，自动查找已关闭')
  slot.failure=()=>{
   if(!current())return
   announce('静态预览，请重新选择项目')
   clear()
  }
  slot.update=value=>{
   slot.paused=value
   if(!slot.started)return
   const media=slot.media
   if(media.pause)media.pause(value)
   else if(value)media.el.pause()
   else media.el.play().catch(err=>{if(err.name!=='AbortError')slot.failure()})
   announce(value?'已暂停':media.pause?'本地实时渲染':'原视频播放')
  }
  slot.paused=paused
  async function start(){
   if(!prepared){announce('载入中');await restore(slot,project)}
   if(!current())return
   if(!slot.media.pause)slot.media.el.onerror=slot.failure
   slot.media.el.classList.add('weOn')
   slot.started=true
   slot.update(slot.paused)
  }
  start().catch(slot.failure)
 }
 let density=devicePixelRatio,hiddenTimer
 function watchDensity(){
  matchMedia('(resolution: '+density+'dppx)').addEventListener('change',()=>{
   density=devicePixelRatio
   active?.media?.density?.()
   pending?.media?.density?.()
   cool();watchDensity()
  },{once:true})
 }
 watchDensity()
 document.addEventListener('visibilitychange',()=>{
  clearTimeout(hiddenTimer)
  if(!document.hidden)return
  cool()
  // A background new tab should not retain a GPU context or open movie
  // forever. Returning to it restores from the saved frame and reference.
  hiddenTimer=setTimeout(()=>{if(document.hidden)clear()},30000)
 })
 return {supported,direct,preheat,cool,prepare,playback,effects,clear,cancel,shutdown,stopSteam}
})()
