// Browsers cannot read Steam's registry or execute Wallpaper Engine. A
// user-installed native messaging host is the only link to that application.
// There is no web server and no untrusted project code runs in this page.
const WallpaperEngine=(()=>{
 const name='io.tablay.wallpaper',permission={permissions:['nativeMessaging']}
 const supported=()=>Platform.extension&&!Core.via&&!privateHost&&!!Platform.api?.runtime?.id
 const allowed=()=>supported()?Platform.api.permissions.contains(permission).catch(()=>false):false
 const request=()=>Platform.api.permissions.request(permission)
 const missing='没有连上本机程序，请安装或更新 Tablay 壁纸连接。'
 const decode=encoded=>Uint8Array.fromBase64?Uint8Array.fromBase64(encoded):Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))
 function connect(){
  if(!supported())throw Error(missing)
  let port
  try{port=Platform.api.runtime.connectNative(name)}catch{throw Error(missing)}
  const waiters=new Map()
  let seq=0,closed=false,stopping=false
  function close(){
   if(closed)return
   closed=true
   for(const {reject,timer} of waiters.values()){
    clearTimeout(timer)
    reject(Error(missing))
   }
   waiters.clear()
   port.disconnect()
  }
  port.onDisconnect.addListener(()=>{void Platform.api.runtime.lastError;close()})
  port.onMessage.addListener(message=>{
   const item=waiters.get(message.seq)
   if(!item)return
   // Only complete frames may reach the decoder. Keep the original request
   // timeout across all parts, and discard late replies after cancellation.
   if(message.more&&!message.error){
    (item.parts??=[]).push(message.value)
    return
   }
   waiters.delete(message.seq)
   clearTimeout(item.timer)
   if(message.error)item.reject(Error(message.error))
   else if(item.parts){
    item.parts.push(message.value)
    item.resolve(item.parts.join(''))
   }else item.resolve(message.value)
  })
  function call(op,params={},limit=16000){
   return new Promise((resolve,reject)=>{
    if(closed)return reject(Error(missing))
    const n=++seq
    const timer=setTimeout(()=>{
     waiters.delete(n)
     reject(Error('本机程序没有响应，请重新扫描。'))
     close()
    },limit)
    waiters.set(n,{resolve,reject,timer})
    try{port.postMessage({op,seq:n,...params})}catch{close()}
   })
  }
  function stop(){
   if(closed||stopping)return
   stopping=true
   call('stop',{},15000).catch(()=>{}).finally(close)
  }
  return {call,close,stop}
 }
 async function scan(port,valid){
  const first=await port.call('scan',{},60000)
  const items=first.items
  while(items.length<first.total&&valid()){
   const page=await port.call('page',{offset:items.length})
   if(!page.items.length)break
   items.push(...page.items)
  }
  if(valid()&&items.some(p=>p.mime))await ProjectVideo.attach()
  for(const project of items)project.native=true
  return first
 }
 async function read(id,valid,progress,cover=false){
  const port=connect(),chunks=[]
  try{
   let offset=0
   while(valid()){
    const part=await port.call(cover?'cover':'read',{id,offset})
    if(!valid())return
    const bytes=decode(part.data)
    if(!bytes.length||!Number.isSafeInteger(part.total)||offset+bytes.length>part.total||part.total>2147483647)throw Error('无法直接导入此文件。')
    chunks.push(bytes)
    offset+=bytes.length
    if(offset===part.total)return new File(chunks,part.name)
    progress(Math.floor(offset*100/part.total))
   }
  }finally{port.close()}
 }
 async function exportVideo(id){
  const port=connect()
  try{return (await port.call('export',{id},600000)).saved}
  finally{port.close()}
 }

 // A first decoded frame is saved with the wallpaper. It also works when
 // disconnected or reduced motion is enabled. Hand the same open port to
 // the live view once the media transaction commits.
 let pending,live,preparing
 function cancelSelection(){
  preparing?.stop()
  preparing=null
  if(pending){
   clearTimeout(pending.timer)
   pending.session.stop()
   pending=null
  }
 }
 function remember(session,id){
  const timer=setTimeout(()=>{
   if(pending?.session===session){pending=null;session.stop()}
  },15000)
  pending={session,id,timer}
 }
 async function prepareVideo(project,valid){
  const session=preparing=ProjectVideo.create(project,connect,decode)
  try{
   await session.ready()
   if(!valid()||preparing!==session)return
   const blob=await session.poster()
   if(!valid()||preparing!==session)return
   remember(session,project.id)
   return blob
  }finally{
   if(preparing===session)preparing=null
   if(pending?.session!==session)session.stop()
  }
 }
 async function prepare(project,valid){
  const port=preparing=connect(),id=project.id
  try{
   const first=await port.call(project.kind==='application'?'app':'play',{id,...wallpaperPixels()},project.kind==='application'?180000:24000)
   if(!valid()||port!==preparing)return
   const blob=new Blob([decode(first)],{type:'image/jpeg'})
   remember(port,id)
   return blob
  }finally{
   if(port===preparing)preparing=null
   if(pending?.session!==port)port.stop()
  }
 }
 let status=''
 function describe(item){
  const project=item?.project
  if(!project)return ''
  const label=project.clip?'场景视频':WallpaperProjects.types[project.kind]||'本地项目'
  return 'Wallpaper Engine · '+label+(project.live?' · '+(status||'静态预览'):project.poster?' · 仅封面':'')
 }
 function report(item,text){
  if(PaperMedia.record!==item)return
  status=text
  const label=$('#wallKind')
  if(label)label.textContent=describe(item)
 }
 function stopLive(){
  if(live){
   const old=live
   live=null
   clearTimeout(old.timer)
   old.port?.stop()
   old.media?.stop()
  }
 }
 const dynamic=item=>!!item?.project?.live&&supported()
 function playback(item,paused,image,layer){
  if(live&&live.item===item){
   if(!paused&&!live.paused)return
   if(live.media&&live.started){
    live.paused=paused
    if(paused){live.media.el.pause();report(item,'已暂停')}
    else live.resume()
    return
   }
  }
  stopLive()
  status=''
  if(!dynamic(item))return
  const {id,kind}=item.project
  let port
  if(pending?.id===id){
   clearTimeout(pending.timer)
   port=pending.session
   pending=null
  }
  if(paused){port?.stop();report(item,'已暂停');return}
  // Executable wallpapers require native confirmation on every launch.
  if(!port&&kind==='application'){report(item,'点选后确认播放');return}
  const owner={item,port}
  live=owner
  const valid=()=>live===owner&&PaperMedia.record===item
  report(item,'连接中')
  if(item.project.stream){
   const media=owner.media=port||ProjectVideo.create(item.project,connect,decode)
   owner.port=null
   function fail(){
    if(!valid())return
    stopLive()
    PaperMedia.blur(state.wallBlur)
    report(item,'静态预览，请重新选择视频')
   }
   owner.resume=()=>{
    media.el.play().then(()=>{if(valid()&&!owner.paused)report(item,'原视频播放')})
     .catch(err=>{if(err.name!=='AbortError')fail()})
   }
   async function play(){
    if(!port){
     if(!await allowed())throw Error(missing)
     if(!valid())return
     await ProjectVideo.attach()
     if(!valid())return
     await media.ready()
    }
    if(!valid())return
    media.el.onerror=fail
    layer.append(media.el)
    PaperMedia.blur(state.wallBlur)
    owner.started=true
    owner.resume()
   }
   play().catch(fail)
   return
  }
  // Resize only once the viewport has settled. Sample the pixel ratio as
  // well so the same CSS-sized tab moves cleanly between different screens.
  let size=wallpaperPixels(),target=size,changed=0
  function frameSize(now){
   const pixels=wallpaperPixels()
   if(target.width!==pixels.width||target.height!==pixels.height){
    target=pixels;changed=now
   }
   if(now-changed>=160)size=target
   return size
  }
  async function next(){
   try{
    let frame
    const start=performance.now()
    if(!owner.port){
     if(!await allowed())throw Error(missing)
     if(!valid())return
     owner.port=connect()
     frame=await owner.port.call('play',{id,...size},24000)
    }else frame=await owner.port.call('frame',frameSize(start))
    if(!valid())return
    if(frame){
     if(owner.last!==frame){
      owner.last=frame
      image.src='data:image/jpeg;base64,'+frame
      await image.decode()
     }
     if(!valid())return
     if(status!=='实时播放')report(item,'实时播放')
    }
    // Exactly one outstanding frame, including JPEG decode, per visible tab.
    owner.timer=setTimeout(next,Math.max(0,1000/24-(performance.now()-start)))
   }catch{
    if(!valid())return
    stopLive()
    report(item,'静态预览，请检查原引擎')
   }
  }
  next()
 }
 function shutdown(){
  cancelSelection()
  stopLive()
  status=''
 }
 window.addEventListener('pagehide',shutdown)
 return {supported,allowed,request,connect,scan,read,prepare,prepareVideo,playback,dynamic,describe,cancelSelection,shutdown,exportVideo}
})()
