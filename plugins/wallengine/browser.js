// Prepare off screen, then promote the same decoded frame. A live iframe
// must stay in one place: moving it would restart the WebGL context.
const ProjectPlayer=(()=>{
 let warm,pending,active,staged,filter='',transform=''
 // Neither playback positions nor temporary file selections cross tabs.
 // Key by the exact committed record so a replacement cannot inherit them.
 const positions=new WeakMap(),temporary=new WeakMap()
 function supported(item){
  if(!item.ready||item.kind!=='scene'||!Platform.extension||privateHost)return false
  return !!item.entry&&(!/\.pkg$/i.test(item.entry)||!(item.file.size<16))
 }
 function scene(item,file,preferences){
  const frame=document.createElement('iframe')
  frame.title='本地场景'
  frame.sandbox='allow-scripts'
  frame.allow='autoplay'
  frame.referrerPolicy='no-referrer'
  const {port1:port,port2}=new MessageChannel()
  let closed=false,first,capture,projection
  const send=msg=>{if(!closed)port.postMessage(msg)}
  function fail(){
   first?.reject(Error('浏览器暂不支持此场景。'))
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
   if(data.type==='ready'){
    media.sceneItem=item
    item.bank=data.bank===true
    item.draggable=data.draggable===true
    item.imageKeys=Array.isArray(data.imageKeys)?data.imageKeys:[]
    if(Array.isArray(data.tracks)&&data.tracks.length&&ProjectPrefs.fields(item.meta).some(f=>f.type==='combo'&&f.id===data.trackKey)){
     item.trackKey=data.trackKey
     item.tracks=data.tracks
    }
    first.resolve()
   }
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
    frame.onload=async()=>{
     frame.onload=null
     if(closed)return
     try{
      const meta=item.meta||{type:'scene',file:'scene.pkg'}
      const p=preferences||ProjectPrefs.get(item.historyKey)
      const properties=ProjectPrefs.values(meta,p)
      const hasImages=Object.values(meta.general?.properties||{}).some(f=>f?.type==='scenetexture')
      const images=hasImages?await ProjectPrefs.images(item.historyKey,meta).catch(()=>({})):{}
      if(closed)return
      item.images=images
      frame.contentWindow.postMessage({type:'tablay-scene',file,meta,properties,images,pixels:wallpaperPixels()},'*',[port2])
     }catch{fail()}
    }
    frame.src=Platform.api.runtime.getURL('plugins/wallengine/scene.html')+'?resources=native'
    return first.promise
   },
   pause(value){send({type:'pause',value})},
   volume(value){send({type:'volume',value})},
   signal(packet){send({type:'audio',...packet})},
   pointer(value,click=false,drag){send({type:'pointer',value,click,drag})},
   configure(p){
    const track=item.trackKey?(p.properties[item.trackKey]??item.meta.general.properties[item.trackKey].value):undefined
    send({type:'configure',fps:p.fps,fit:p.fit,x:p.x,y:p.y,pointer:p.pointer,react:p.react,track})
    if(!projection&&(p.fit==='none'||p.x!==50||p.y!==50)){
     projection=file?ProjectClip.projection(file):item.asset(item.entry).then(async blob=>
      blob?.size<=4194304?JSON.parse(await blob.text())?.general?.orthogonalprojection:null)
     projection.then(size=>send({type:'projection',width:Number(size?.width),height:Number(size?.height)})).catch(()=>{})
    }
   },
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
 // A live preview can already be visible while its poster is being saved.
 // Only the exact record about to be published may keep that decoder.
 function supersede(incoming){
  if(pending&&pending.project!==incoming?.project)cancel()
 }
 function discard(){stop(staged);staged=null}
 function cool(){stop(warm);warm=null}
 function clear(){
  if(active)ProjectPlayback.bind(null,null,null,true)
  stop(active);active=null
 }
 function shutdown(){cool();cancel();discard();clear()}
 window.addEventListener('pagehide',shutdown)
 function stopSteam(){
  if(warm?.steam)cool()
  if(pending?.steam)cancel()
  if(staged?.steam)discard()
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
  const first=media.ready(positions.get(slot.item))
  $('#shade').before(el)
  await first
  check(slot)
  ProjectPlayback.configure(media,slot.preferences||ProjectPrefs.get(slot.key))
 }
 async function open(slot,item){
  slot.key=item.historyKey||await ProjectPrefs.identify(item)
  check(slot)
  const valid=()=>!slot.stopped
  if(item.file?.readRange&&item.kind==='video')return mount(slot,await ProjectVideo.disk(item.file,valid))
  const file=item.file?.readRange&&item.file.size>512*1024*1024?item.file:await WallpaperProjects.fileOf(item.file)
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
   throw Error('此场景过大，无法直接播放。')
  }
  try{await mount(slot,scene(item,pkg?file:null,slot.preferences))}
  catch(err){
   check(slot)
   slot.media.stop()
   if(!await clip())throw err
  }
 }
 function create(item,preferences){
  const slot={id:item.id,stopped:false,steam:!!item.file?.readRange,preferences}
  slot.ready=open(slot,item)
  return slot
 }
 function direct(item){
  return item.root!=='files'&&ProjectVideo.supported(item)
 }
 function preheat(item){
  // Keep at most one muted decoder. Hover never requests new permissions.
  if(warm?.id===item.id||active?.id===item.id||pending||document.hidden)return
  cool()
  const scene=supported(item)&&!reducedMotion.matches&&!state.wallPaused&&
   (!item.file?.readRange||item.file.size<=32*1024*1024)
  if(!direct(item)&&!scene)return
  const slot=warm=create(item)
  slot.ready.then(()=>{
   if(warm===slot)slot.media.pause?.(true)
  }).catch(()=>{if(warm===slot)cool()})
  slot.timer=setTimeout(()=>{if(warm===slot)cool()},9000)
 }
 async function prepare(item,project,current,backup){
  // Import renders with the incoming controls in isolation. The old
  // wallpaper owns the screen and audio until the host commits its config.
  if(backup){
   discard()
   staged=create(item,backup.preferences)
  }else if(warm?.id===item.id){
   cancel()
   pending=warm;warm=null;clearTimeout(pending.timer);pending.timer=0
  }else{cancel();cool();pending=create(item)}
  const slot=backup?staged:pending
  slot.project=project
  const valid=()=>current()&&!slot.stopped&&slot===(backup?staged:pending)
  function arm(){slot.timer=setTimeout(()=>{if(pending===slot)cancel()},15000)}
  try{
   await slot.ready
   if(!valid())return
   // The old wallpaper stays visible through file I/O and shader compilation.
   // Reveal the first frame now, before encoding or persisting the poster.
   if(!backup){
    slot.media.el.classList.add('weOn')
    slot.media.pause?.(false)
   }
   const blob=await slot.media.poster()
   if(!valid())return
   const stored={browser:true,live:true,clip:!!(item.clip||slot.clip)}
   if(item.root==='files'){
    if(/\.pkg$/i.test(item.entry))Object.assign(stored,{file:item.file,meta:item.meta,entry:item.entry})
    else{
     stored.temporary=true
     // A loose scene has no persistent directory grant. Keep its original
     // resolver for this page only, without the sandbox, textures or player.
     const {id,kind,root,entry,meta,file,asset,title,ready}=item
     temporary.set(project,{id,kind,root,entry,meta,file,asset,title,ready})
    }
   }else stored.ref={root:item.root,route:item.route,id:item.id}
   Object.assign(project,stored)
   if(backup){
    slot.media.pause?.(true)
    backup.cancel=()=>{
     if(staged===slot)discard()
     if(pending===slot)cancel()
    }
    backup.commit=()=>{
     if(staged!==slot)return
     cancel();cool()
     pending=slot;staged=null;arm()
    }
   }else arm()
   return blob
  }finally{
   if(!slot.timer&&!backup?.commit){
    if(pending===slot)pending=null
    if(staged===slot)staged=null
    stop(slot)
   }
  }
 }
 async function restore(slot,project){
  // Saved packets have a file, not a directory handle. Restore their
  // catalogue fields too so the editor can re-apply them after a reload.
  const item=project.temporary?temporary.get(project):project.ref?await WallpaperProjects.restore(project.ref):{
   ...project,root:'files',ready:project.file instanceof Blob,title:slot.item?.label||'本地场景'
  }
  check(slot)
  if(!item||item.kind!==project.kind||item.id!==(project.ref?.id||project.id))throw Error('请重新选择项目目录。')
  await open(slot,{...item,historyKey:project.key,clip:project.clip})
 }
 // Overlap poster decode with the existing, permitted folder lookup. Stay
 // transparent until playback claims this exact record, even if it is ready
 // sooner than the poster. Do not request access during startup.
 function prime(item,signal){
  const project=item.project
  if(document.hidden||!project?.browser||!project.live||!project.ref||
     !['video','scene'].includes(project.kind)||warm||pending||active||signal.aborted)return
  const slot=warm={item,id:project.id,steam:project.ref.root?.startsWith('steam:')}
  const discard=()=>{if(warm===slot)cool()}
  signal.addEventListener('abort',discard,{once:true})
  slot.ready=restore(slot,project)
  slot.ready.catch(discard)
  slot.timer=setTimeout(discard,9000)
 }
 // Share the opening transition when the poster is still covered. Once
 // it is visible, give late frames their own full crossfade. A ribbon
 // already exposes different areas of the page at different times.
 function blendDuration(){
  if(!state.motion||state.paperEntrance==='instant'||reducedMotion.matches||document.hidden)return 0
  const veil=$('#paperIntro')
  if(!veil)return 420
  const fade=veil.getAnimations({subtree:true})[0]
  if(!fade)return 0
  if(fade.effect.target!==veil)return 420
  const exposed=1-Number(getComputedStyle(veil).opacity)
  if(exposed<=1/255)return 0
  const {duration,progress}=fade.effect.getComputedTiming()
  // Match the remaining intro when possible, returning to the full blend
  // by the time 40% of the poster has been exposed.
  return Math.round(Math.min(420,Math.max(160,duration*(1-progress),420*exposed/.4)))
 }
 function show(el){
  el.style.transition='none'
  el.classList.add('weOn')
  const duration=blendDuration()
  if(duration)el.animate([{opacity:0},{opacity:1}],{duration,easing:'ease-in-out'})
 }
 function playback(item,paused,report){
  if(active?.item===item){active.update(paused);return}
  clear()
  const project=item.project
  const prepared=!!pending&&(project.ref?.id||project.id)===pending.id
  if(!prepared&&document.hidden){report(item,'已暂停');return}
  const primed=!prepared&&warm?.item===item
  const slot=active=prepared?pending:primed?warm:{id:project.id,steam:project.ref?.root?.startsWith('steam:')}
  if(prepared){pending=null;clearTimeout(slot.timer)}
  if(primed){warm=null;clearTimeout(slot.timer)}
  slot.item=item
  const current=()=>active===slot&&PaperMedia.record===item
  const announce=text=>{if(current())report(item,text)}
  slot.revoked=()=>announce('静态预览，自动查找已关闭')
  slot.failure=()=>{
   if(!current())return
   ProjectPrefs.verified({historyKey:project.key},false)
   announce('静态预览，请重新选择项目')
   clear()
  }
  slot.update=value=>{
   slot.paused=value
   if(!slot.started)return
   const media=slot.media
   ProjectPlayback.bind(slot.key,media,$('#photo'),value)
   if(media.pause)media.pause(value)
   else if(value)media.el.pause()
   else media.el.play().catch(err=>{if(err.name!=='AbortError')slot.failure()})
   announce(value?'已暂停':media.pause?'本地实时渲染':'原视频播放')
  }
  slot.paused=paused
  async function start(){
   if(!prepared){announce('载入中');await (primed?slot.ready:restore(slot,project))}
   if(!current())return
   positions.delete(item)
   if(!slot.media.pause)slot.media.el.onerror=slot.failure
   if(!prepared||slot.preferences)show(slot.media.el)
   slot.started=true
   slot.update(slot.paused)
  }
  start().catch(slot.failure)
 }
 let density=devicePixelRatio
 function watchDensity(){
  matchMedia('(resolution: '+density+'dppx)').addEventListener('change',()=>{
   density=devicePixelRatio
   active?.media?.density?.()
   pending?.media?.density?.()
   cool();watchDensity()
  },{once:true})
 }
 watchDensity()
 document.addEventListener('visibilitychange',()=>{if(document.hidden)cool()})
 function sleep(){
  cool()
  if(active?.started&&active.media.el.tagName==='VIDEO')positions.set(active.item,active.media.el.currentTime)
  clear()
 }
 function sceneLoading(key){
  return !!key&&active?.item?.project?.key===key&&!active.started&&active.item.project.kind==='scene'&&!active.item.project.clip
 }
 function sceneItem(key){
  const item=active?.media?.sceneItem
  if(item?.historyKey===key)return item
 }
 function currentVideo(item){
  if(!active?.started||active.item!==item)return
  const el=active.media.el
  if(el.tagName==='VIDEO'&&el.classList.contains('weOn'))return el
 }
 return {supported,direct,preheat,cool,prepare,prime,playback,sleep,effects,clear,cancel,supersede,shutdown,stopSteam,blendDuration,sceneItem,sceneLoading,currentVideo}
})()
