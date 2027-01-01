// Tablay Wallpapers. Assets live outside the config and are never exported.
const PaperMedia=(()=>{
 const {scenes,scene}=TablayBase
 const motion=reducedMotion
 const layer=document.createElement('div')
 layer.id='wallMedia'
 layer.setAttribute('aria-hidden','true')

 let image=$('#photo'),generation=0,pending=null,candidate=null
 let current='',record=null,url='',video=null,parked=null,job=0
 let releaseFile,checkPrevious=true,deferred=false
 const providers=new Set()
 function schedule(){for(const source of providers)source.schedule?.()}
 const inSettings=()=>$('#studio').open&&!!$('#wallNote')
 let storeImage
 const accept=()=>'image/png,image/jpeg,image/webp,image/avif,image/gif,image/bmp'+(storeImage?'':',video/mp4,video/webm,.m4v')
 function note(text='',error=false){
  const el=$('#wallNote')
  if(el&&inSettings()){el.textContent=text;el.classList.toggle('bad',error)}
  else if(error&&dlg.open)reportSaveError(text)
  else if(error)statusText(text,true)
 }
 function fail(err){
  note(err.name==='QuotaExceededError'?'本机空间不足，请换一个较小的文件。':err.message||'壁纸加载失败',true)
 }
 // Commit media before publishing the id. Never replace a file in use by another tab.
 function db(action,key,value){
  if(storeImage)return Promise.reject(Error('当前页面不支持保存本地媒体。'))
  return paperStorage(action,key,value)
 }
 function discard(id){
  if(storeImage||!TablayBase.localFile(id))return
  try{
   if(JSON.parse(localStorage.getItem(curveKey))?.id===id)localStorage.removeItem(curveKey)
  }catch{}
  return db('delete',id).catch(()=>note('清理旧文件失败',true))
 }
 // A replacement is still needed by the recovery slot. Inspect the old
 // slot once after opening a tab or leaving a local file, never per drag.
 function retire(raw){
  if(storeImage||!checkPrevious||!navigator.locks)return
  checkPrevious=false
  if(!raw.includes('"wall"'))return
  let id
  try{id=JSON.parse(raw)?.wall}catch{return}
  if(!TablayBase.localFile(id)||id===state.wall)return
  // A second tab may still be showing the file behind an open dialog.
  // Recheck both generations after every player has released its lock.
  navigator.locks.request(paperLock(id),()=>{
   if(storeImage||JSON.parse(configStore.read())?.wall===id||JSON.parse(configStore.previous())?.wall===id)return
   return discard(id)
  }).catch(()=>{}) // Unreadable records are never a reason to delete data.
 }
 function refresh(){
  if(!inSettings())return
  if(!$('#wallFile')){sample();note();return}
  const top=content.scrollTop
  renderStudio();content.scrollTop=top
 }
 function begin(incoming){
  for(const source of providers)source.supersede?.(incoming)
  candidate?.cancel()
  candidate=null
  return ++job
 }
 function choose(id,mode=state.mode,bg){
  if(!candidate||candidate.key!==id)begin()
  delete state.bg;delete state.wall;delete state.wallPaused
  if(id)state.wall=id
  if(bg)state.bg=bg
  state.mode=mode
  return draw()
 }

 async function apply(data,token,valid=()=>true){
  if(token!==job||!ready||!valid())return false
  // Validate the actual display element once and retain it through the
  // transaction. Only paint() can take ownership of its blob URL.
  candidate?.cancel()
  const id=Core.uid(),stage=candidate=stagePaper(id,null,data)
  let stored=false,committed=false
  try{
   const result=await stage.result
   if(stage!==candidate||token!==job||!valid())return false
   if(result?.error)throw result.error
   if(!result)throw Error('无法读取本地壁纸。')
   await db('put',id,data)
   stored=true
   if(stage!==candidate||token!==job||!valid()||!choose(id))return false
   committed=true
   refresh()
   return true
  }finally{
   if(candidate===stage){candidate=null;stage.cancel()}
   if(stored&&!committed)discard(id)
  }
 }
 // An import can take several independent steps. Decode and store a new,
 // locally produced record first, then publish it alongside the other settings.
 // Preserve the previous asset so that undo still has a working wallpaper.
 async function stageRestore(data,valid,track){
  const id=Core.uid(),stage=stagePaper(id,null,data)
  let stored=false,committed=false
  function cancel(){
   if(committed)return
   stage.cancel()
   if(stored&&!track)return discard(id)
  }
  try{
   const value=await stage.result
   if(!value||value.error||!valid())throw Error('无法读取或播放原壁纸。')
   // This local id has never appeared in a saved configuration.
   // A joint restore owns cleanup, including a tab closed during the put.
   track?.('wall',id)
   await db('put',id,data)
   stored=true
   return {id,cancel,commit(){begin(data);candidate=stage;committed=true}}
  }catch(error){cancel();throw error}
 }
 // Reopen a decoder behind its poster. Never start sound or promote the
 // first frame at t=0 while a seek to the previous frame is outstanding.
 function reopenVideo(el,src,at,ready){
  const events=new AbortController(),options={signal:events.signal}
  const cancel=()=>events.abort()
  function frame(){
   if(el.seeking||el.readyState<2)return
   cancel();ready(true)
  }
  el.addEventListener('loadedmetadata',()=>{
   // A file opened through an existing grant may have been shortened.
   if(at>0&&at<el.duration)try{el.currentTime=at}catch{} // Non-seekable media starts at zero.
  },{...options,once:true})
  el.addEventListener('loadeddata',frame,options)
  el.addEventListener('seeked',frame,options)
  el.addEventListener('canplay',frame,options)
  el.addEventListener('error',()=>{cancel();ready(false)},options)
  el.src=src
  return cancel
 }
 function parkVideo(){
  if(!video||parked&&!parked.cancel)return
  if(parked)parked.cancel()
  else{
   if(video.readyState<2||video.error)return
   // Keep a small, tab-local poster while the same object URL and shared
   // media lock continue to protect the stored file. No persistent writes.
   try{
    const canvas=document.createElement('canvas')
    const scale=Math.min(1,480/Math.max(video.videoWidth,video.videoHeight))
    canvas.width=Math.max(1,Math.round(video.videoWidth*scale))
    canvas.height=Math.max(1,Math.round(video.videoHeight*scale))
    canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height)
    video.poster=canvas.toDataURL('image/jpeg',.8)
   }catch{} // Releasing a decoder does not depend on being able to sample it.
  }
  parked={at:parked?.at??video.currentTime}
  video.removeAttribute('src');video.load()
 }
 // A peer has already committed this source. Drop the outgoing player and
 // its lock, then let wake read just the latest key. Invalidate an in-flight
 // read before cancelling it so it cannot be mistaken for a missing file.
 function deferSource(){
  ++generation
  pending?.cancel();pending=null
  deferred=true
  release()
  reveal()
 }
 function sleep(){
  if(pending&&!pending.selected)deferSource()
  else playback()
 }
 function wake(){
  if(deferred){paint(true);return}
  if(parked){
   const slot=parked
   slot.cancel=reopenVideo(video,url,slot.at,ok=>{
    if(slot!==parked)return
    // Keep the saved position and poster after a decoder error. Only a
    // subsequent standby wake should retry, never a playback refresh.
    if(!ok){parkVideo();return}
    parked=null
    video.removeAttribute('poster');playback()
   })
  }
  playback()
 }
 const paused=()=>!!(PageStandby.asleep||document.hidden||motion.matches||state.wallPaused||parked)
 function playback(){
  const pause=paused()
  layer.classList.toggle('still',pause)
  for(const source of providers)source.playback?.(record,pause,image,layer)
  TablayAccent.wallpaperChanged()
  if(PageStandby.asleep)for(const source of providers)source.sleep?.()
  if(!video)return
  if(pause){
   video.pause()
   if(PageStandby.asleep)parkVideo()
  }
  else if(video.paused){
   const v=video
   v.play().catch(err=>{if(video===v&&err.name!=='AbortError')note('浏览器暂停了播放，请在壁纸设置中恢复。',true)})
  }
 }
 let appliedBlur=0
 function blur(n){
  appliedBlur=n||0
  const el=scene(state.wall)||record?.video||layer.childElementCount?layer:state.bg||record?image:$('#land')
  for(const item of [layer,image,$('#land')]){
   item.style.filter=item===el&&n?'blur('+n+'px)':''
   item.style.transform=item===el&&n?'scale('+(1+5*n/Math.max(240,Math.min(innerWidth,innerHeight)))+')':''
  }
  for(const source of providers)source.effects?.(el.style.filter,el.style.transform)
  const tile=$('#wallSample')
  if(tile)sampleEffects(tile,n)
 }
 function sampleEffects(tile,n){
  // Match the visible crop and blur to the *current* thumbnail width.
  // Both initial rendering and uncommitted slider edits write the same properties.
  tile.style.setProperty('--sample-blur',100*n/Math.max(innerWidth,1)+'cqw')
  tile.style.setProperty('--sample-zoom',1+5*n/Math.max(240,Math.min(innerWidth,innerHeight)))
 }
 function release(){
  for(const source of providers)source.playback?.(null,true,image)
  parked?.cancel?.();parked=null
  if(video){video.onloadeddata=video.onerror=null;video.pause();video.removeAttribute('poster');video.removeAttribute('src');video.load();video=null}
  layer.className='';layer.replaceChildren()
  image.hidden=true;image.removeAttribute('src')
  if(url)URL.revokeObjectURL(url)
  releaseFile?.();releaseFile=null
  url='';record=null;schedule()
 }
 function sample(){
  const box=$('#wallSample')
  if(!box)return
  preview(box)
  const caption=$('#wallName')
  caption.textContent=scene(state.wall)?scenes[state.wall]:record?.label||(state.wall?'正在读取本机壁纸…':state.bg?'本地图片':Core.palettes.get(state.mode).name)
  caption.title=caption.textContent
  let description='',dynamic=false
  for(const source of providers){
   description=source.describe?.(record)||description
   dynamic||=source.dynamic?.(record)
  }
  $('#wallKind').textContent=scene(state.wall)?'动态渐变':description||(record?.video?'动态视频 · 静音循环':record?.source||'静态壁纸')
  const pause=$('#wallPause')
  pause.hidden=!(scene(state.wall)||record?.video||dynamic)
  pause.textContent=motion.matches?'已减少动态':state.wallPaused?'继续播放':'暂停'
  pause.disabled=motion.matches
  $('#wallClear').hidden=!state.wall&&!state.bg
 }
 function preview(container){
  container.querySelector('.paperSample')?.remove()
  let el
  if(scene(state.wall)){
   el=document.createElement('div');el.className='wallArt '+state.wall
  }else if(state.bg||record&&!record.video){
   el=new Image();el.src=state.bg||url
  }else{
   el=document.createElement('canvas')
   const source=video&&video.readyState>=2?video:$('#land')
   if(source===$('#land')&&paperGradient(state.mode))el.style.backgroundImage=paperGradient(state.mode)
   const w=source.videoWidth||source.width,h=source.videoHeight||source.height
   el.width=Math.min(720,w);el.height=Math.max(1,Math.round(el.width*h/w))
   el.getContext('2d').drawImage(source,0,0,el.width,el.height)
  }
  el.classList.add('paperSample')
  sampleEffects(container,state.wallBlur||0)
  container.prepend(el)
 }
 // Sample the visible cover crop once. Never read the full display canvas,
 // persist pixels or ask a remote source for additional access.
 function coverCrop(w,h){
  const scale=Math.max(innerWidth/w,innerHeight/h),sw=innerWidth/scale,sh=innerHeight/scale
  return [(w-sw)/2,(h-sh)/2,sw,sh]
 }
 function sampleColors(src,crop,base){
  const canvas=document.createElement('canvas')
  canvas.width=10;canvas.height=6
  const c=canvas.getContext('2d',{willReadFrequently:true})
  c.fillStyle=base;c.fillRect(0,0,10,6)
  c.drawImage(src,...crop,0,0,10,6)
  const p=c.getImageData(0,0,10,6).data
  return Array.from({length:60},(_,i)=>[p[4*i],p[4*i+1],p[4*i+2]])
 }
 function sceneColors(){
  const css=getComputedStyle(layer)
  return ['--sky','--a','--b','--c'].flatMap(k=>css.getPropertyValue(k).match(/#[0-9a-f]{6}/ig)||[])
 }
 // A requested file can still be decoding. Only offer the committed element,
 // including a local poster when the live player is a separate scene frame.
 function palette(){
  const colors=Core.palettes.get(state.mode).colors
  if(layer.classList.contains('wallArt')){
   const stops=sceneColors()
   return {colors:stops.length?stops:colors}
  }
  let media=video||(!image.hidden?image:null)
  if(record)for(const provider of providers){
   const player=provider.currentVideo?.(record)
   if(player){media=player;break}
  }
  return {colors,media:media?.isConnected?media:null,paused:!!state.wallPaused}
 }
 function introSamples(prepared){
  const colors=Core.palettes.get(state.mode).colors
  const rgb=hex=>hex.slice(1).match(/../g).map(v=>parseInt(v,16))
  let samples=colors.map(rgb)
  if(scene(state.wall)){
   const stops=sceneColors()
   if(stops.length)samples=stops.map(rgb)
  }else if(prepared){
   samples=prepared
  }else if(video||!image.hidden){
   const src=video||image
   const w=src.videoWidth||src.naturalWidth,h=src.videoHeight||src.naturalHeight
   if(w&&h&&innerWidth&&innerHeight)try{
    samples=sampleColors(src,coverCrop(w,h),colors[0])
   }catch{} // A display-only image can still fade using the palette.
  }
  const shade=document.body.classList.contains('plainPaper')?0:(state[shadeKey()]||0)/100
  return samples.map(rgb=>rgb.map((v,i)=>v*(1-shade)+[4,16,39][i]*shade))
 }
 // Fade the entire composition together, including bright controls on a
 // dark background. If media stalls, separate the controls from the backing
 // instead of exposing the wrong preset or hiding the launcher indefinitely.
 let intro=$('#paperIntro'),controlsTimer,frontFade
 const introEvents=new AbortController()
 function fadeOut(el,frames,duration,target=el){
  const fade=target.animate(frames,{duration,easing:'linear',fill:'forwards'})
  fade.onfinish=fade.oncancel=()=>{
   el.remove()
   if(frontFade===fade){frontFade=null;introEvents.abort()}
  }
  return fade
 }
 function accents(base,samples){
  // Stretch existing chroma for the two folds. A monochrome wallpaper
  // produces a silver ribbon rather than introducing a new accent colour.
  const chroma=rgb=>Math.max(...rgb)-Math.min(...rgb)
  const first=samples.reduce((a,b)=>chroma(a)>=chroma(b)?a:b)
  const distance=rgb=>chroma(rgb)*rgb.reduce((n,v,i)=>n+(first[i]-v)**2,0)
  const second=samples.reduce((a,b)=>distance(a)>=distance(b)?a:b)
  function tint(rgb){
   const luminance=.213*rgb[0]+.715*rgb[1]+.072*rgb[2]
   const gain=Math.min(6,165/Math.max(1,chroma(rgb)))
   return rgb.map((v,i)=>Math.round(Math.max(0,Math.min(255,base[i]+(v-luminance)*gain))))
  }
  return [tint(first),tint(second)]
 }
 // Draw a feathered wave once. Its outer thirds are transparent and solid,
 // so both endpoints match the regular fade exactly, including on resize.
 function ribbon(base,[tone,edge]){
  const strip=document.createElement('canvas'),w=384,h=216
  strip.className='paperRibbon'
  strip.width=w*3;strip.height=h
  const c=strip.getContext('2d')
  if(!c)return
  const rgba=(rgb,a)=>'rgba('+rgb.join(',')+','+a+')'
  for(let y=0;y<h;y++){
   const t=y/(h-1),bend=Math.sin(Math.PI*(1.58*t-.29))
   const axis=.5+.24*(t-.5)+.083*bend
   const fold=.49+.105*Math.cos(2*Math.PI*(t+.1))
   const crest=.75+.069*Math.sin(Math.PI*(1.6*t+.42))
   const radius=Math.min(.39,axis,1-axis)
   const gradient=c.createLinearGradient(w*(1+axis-radius),0,w*(1+axis+radius),0)
   // The folds vary in hue, never in coverage. A dark/light boundary
   // must pass each point once, without a second flash behind the wave.
   for(const [x,color] of [
    [0,edge],[.12,edge],[.26,tone],[fold-.06,tone],[fold,base],
    [fold+.022,edge],[fold+.07,edge],[crest-.035,base],[crest,tone],
    [crest+.075,base],[.93,base],[1,base]
   ])gradient.addColorStop(x,rgba(color,x*x*(3-2*x)))
   c.fillStyle=gradient
   c.fillRect(0,y,w*3,1)
  }
  return strip
 }
 // Reading even a tiny canvas can force another full JPEG decode. Cache
 // only the animation parameters for the last immutable local asset.
 const curveKey='tablay.paper.curve.v1'
 const aspect=()=>Math.round(100*innerWidth/Math.max(1,innerHeight))
 const planKey=from=>[state.mode,state[shadeKey()]||0,aspect(),...from].join('/')
 function introBase(veil){
  const base=getComputedStyle(veil).getPropertyValue('--paper-base').trim()
  const from=base.slice(1).match(/../g)?.map(v=>parseInt(v,16))
  if(from?.length===3&&from.every(Number.isFinite))return from
 }
 function readPlan(id,key){
  if(id)try{
   const raw=localStorage.getItem(curveKey)
   const plan=raw&&raw.length<2048&&JSON.parse(raw)
   if(plan?.id===id&&plan.key===key){
    const {alpha,duration,tones}=plan
    if(Number.isInteger(duration)&&duration>=135&&duration<=565&&
       Array.isArray(alpha)&&alpha.length===33&&alpha[0]===1&&alpha[32]===0&&
       alpha.every((v,i)=>Number.isFinite(v)&&(!i||alpha[i-1]>=v))&&
       Array.isArray(tones)&&tones.length===2&&tones.every(rgb=>Array.isArray(rgb)&&rgb.length===3&&
        rgb.every(v=>Number.isInteger(v)&&v>=0&&v<=255)))
     return {frames:alpha.map(opacity=>({opacity})),duration,tones}
   }
  }catch{}
 }
 // Reading the original JPEG on a 2D canvas can synchronously re-decode
 // millions of pixels. Only on a cache miss, ask the browser for an async
 // 10 x 6 crop from the blob while the full-resolution display image loads.
 async function prepareColors(blob,img,signal){
  const w=img.naturalWidth,h=img.naturalHeight
  // Avoid a second in-flight decoder on very large originals, or needless
  // setup on small ones. This cap never changes the display image.
  if(!w||!h||!innerWidth||!innerHeight||w*h<512*512||w*h>4096*4096)return
  const from=introBase(intro)
  if(!from)return
  const key=planKey(from)
  if(readPlan(state.wall,key))return
  const [x,y,sw,sh]=coverCrop(w,h).map(Math.round)
  const bitmap=await createImageBitmap(blob,x,y,sw,sh,{resizeWidth:10,resizeHeight:6})
  try{
   if(intro&&!signal.aborted&&key===planKey(from)&&bitmap.width===10&&bitmap.height===6)
    return {key,samples:sampleColors(bitmap,[0,0,10,6],Core.palettes.get(state.mode).colors[0])}
  }finally{bitmap.close()}
 }
 function introPlan(from,prepared){
  const id=record&&!storeImage&&current===state.wall?state.wall:null
  const key=planKey(from)
  const cached=readPlan(id,key)
  if(cached)return cached
  const samples=introSamples(prepared?.key===key?prepared.samples:null)
  const {frames,duration}=paperTransition(from,samples)
  const tones=accents(from,samples)
  if(id)try{
   localStorage.setItem(curveKey,JSON.stringify({id,key,alpha:frames.map(f=>f.opacity),duration,tones}))
  }catch{}
  return {frames,duration,tones}
 }
 function playIntro(veil,prepared){
  const from=introBase(veil)
  if(!from){veil.remove();return}
  const {frames,duration,tones}=introPlan(from,prepared)
  if(state.paperEntrance==='flow'){
   const strip=ribbon(from,tones)
   if(strip){
    veil.append(strip)
    veil.style.background='transparent'
    const sweep=frames.map(({opacity})=>({
     transform:'translateX('+(-200*opacity/3)+'%)',opacity:.44+.56*opacity
    }))
    return fadeOut(veil,sweep,Math.round(440+duration*.74),strip)
   }
  }
  return fadeOut(veil,frames,duration)
 }
 function revealControls(){
  if(!intro||intro.classList.contains('waitForMedia'))return
  intro.classList.add('waitForMedia')
  if(instant()||document.hidden)return
  const front=intro.cloneNode(false)
  front.removeAttribute('id')
  front.className='paperControlsIntro'
  intro.after(front)
  frontFade=fadeOut(front,[{opacity:1},{opacity:0}],135)
 }
 const instant=()=>state.paperEntrance==='instant'||!state.motion||motion.matches||window!==window.top
 function reveal(prepared){
  if(!intro)return
  const veil=intro
  intro=null
  clearTimeout(controlsTimer)
  introEvents.abort()
  if(instant()||document.hidden){
   return veil.remove()
  }
  const fade=playIntro(veil,prepared)
  if(!veil.classList.contains('waitForMedia'))frontFade=fade
 }
 // Keep the previous display intact through both storage and decode. A
 // generation (not the file name) owns the result, even for A -> B -> A.
 async function paint(waking=false){
  const key=state.wall||state.bg||'preset:'+state.mode
  const resuming=waking&&deferred&&key===current&&!PageStandby.asleep
  if(key===current&&!resuming){
   if(appliedBlur!==(state.wallBlur||0))blur(state.wallBlur)
   if(layer.classList.contains('still')!==paused())playback()
   return
  }
  deferred=false
  if(intro&&!current){
   if(instant()||document.hidden)revealControls()
   else{
    for(const type of ['pointerdown','keydown'])window.addEventListener(type,revealControls,{capture:true,signal:introEvents.signal})
    controlsTimer=setTimeout(revealControls,65)
   }
  }
  const token=++generation
  const warm=candidate?.key===key?candidate:startupMedia
  if(candidate===warm)candidate=null
  if(!resuming){
   if(TablayBase.localFile(current))checkPrevious=true
   begin(warm?.selected);current=key
  }
  pending?.cancel();pending=null
  startupMedia=null
  if(warm&&(storeImage||warm.key!==state.wall))warm.cancel()
  let analysis
  if(customPaper()&&!scene(state.wall)){
   // A user selection/import has already validated its own element and
   // owns a transaction. Only postpone cold reads from shared storage.
   if(PageStandby.asleep&&!warm?.selected){
    warm?.cancel()
    return deferSource()
   }
   try{
    if(storeImage&&state.wall)throw Error('当前页面不支持保存本地媒体。')
    pending=warm&&warm.key===state.wall?warm:stagePaper(key,state.wall?null:state.bg)
    if(intro&&ready&&!storeImage)pending.prepare((item,signal,media)=>{
     if(token!==generation||document.hidden)return
     if(!item.video&&!instant()){
      const sample=()=>{
       if(intro&&token===generation&&!document.hidden&&!signal.aborted)
        analysis=prepareColors(item.blob,media,signal).catch(()=>null)
      }
      if(media.naturalWidth)sample()
      else media.addEventListener('load',sample,{once:true,signal})
     }
     if(!state.wallPaused&&!motion.matches)for(const provider of providers)provider.prepare?.(item,signal)
    })
    const result=await pending.result
    if(token!==generation)return
    pending=null
    if(result?.error)throw result.error
    if(!result){
     if(ready){choose('');refresh()}else reveal()
     note('本机壁纸文件已丢失，请重新选择。',true);return
    }
    const {item,media}=result
    release()
    record=item;url=result.url;releaseFile=result.release
    if(item?.video){
     video=media;layer.append(video)
     video.onerror=()=>{if(token===generation)note('当前浏览器无法解码该视频，请改用 WebM 或 H.264。',true)}
    }else{
     image.replaceWith(media)
     image=media
    }
    schedule()
   }catch(err){
    if(token===generation){
     // Retry a failed deferred read on the next wake, never on unrelated
     // UI repaints. A newer source owns its own generation.
     if(resuming&&!record)deferred=true
     reveal();note(err.message,true);sample();$('#wallName')?.replaceChildren('文件不可用');applyWallpaperTone()
    }
    return
   }
  }else{
   release()
   if(scene(state.wall))layer.className='wallArt '+state.wall
  }
  playback();blur(state.wallBlur);sample()
  if(!intro)return
  // The first animation keyframe is fully opaque. Start on the next paint
  // without waiting an additional refresh interval after decoding.
  if(!customPaper()||scene(state.wall)||instant()||document.hidden)return reveal()
  requestAnimationFrame(async()=>{
   if(token!==generation)return
   let timer,prepared
   if(analysis){
    prepared=await Promise.race([analysis,new Promise(done=>{timer=setTimeout(done,80)})])
    clearTimeout(timer)
   }
   if(token===generation)reveal(prepared)
  })
 }
 function visibility(){
  if(document.hidden){
   unpeek()
   frontFade?.finish()
   revealControls()
  }
  playback()
  schedule()
 }
 let resizeFrame=0
 function resize(){
  if(resizeFrame)return
  resizeFrame=requestAnimationFrame(()=>{
   resizeFrame=0
   const {width,height}=wallpaperPixels(),land=$('#land')
   if(land&&(land.width!==width||land.height!==height)&&!paperGradient(state.mode)&&Core.palettes.get(state.mode)?.colors.length>1)
    landscape(state.mode,land)
   if(state.wallBlur)blur(state.wallBlur)
  })
 }
 // Moving between displays can change the pixel ratio without a CSS resize.
 function watchDensity(){
  matchMedia('(resolution: '+devicePixelRatio+'dppx)').addEventListener('change',()=>{
   resize();watchDensity()
  },{once:true})
 }
 watchDensity()
 function changeMotion(){playback();sample()}
 let peeking=null
 function unpeek(){peeking=null;studio.classList.remove('wallPeeking')}
 PageStandby.watch({sleep,wake})
 document.addEventListener('visibilitychange',visibility)
 window.addEventListener('resize',resize)
 window.addEventListener('blur',unpeek)
 $('#studio').addEventListener('close',unpeek)
 motion.addEventListener('change',changeMotion)
 $('#shade').before(layer)
 // Keep the original encoded pixels, colour profile, alpha, animation and
 // orientation. Direct imports are decoded by apply() before persistence.
 async function imageBlob(file){
  const header=String.fromCharCode(...new Uint8Array(await file.slice(0,32).arrayBuffer()))
  const type=header.startsWith('\xff\xd8\xff')?'jpeg':
   header.startsWith('\x89PNG\r\n\x1a\n')?'png':
   header.startsWith('RIFF')&&header.slice(8,12)==='WEBP'?'webp':
   header.slice(4,8)==='ftyp'&&/avi[fs]/.test(header.slice(8))?'avif':
   /^GIF8[79]a/.test(header)?'gif':header.startsWith('BM')?'bmp':''
  if(!type)throw Error('请选择支持的图片格式。')
  return file.slice(0,file.size,'image/'+type)
 }
 async function still(file){
  const blob=await imageBlob(file)
  try{(await createImageBitmap(blob)).close()}catch{throw Error('无法读取图片，请换一张。')}
  return blob
 }
 async function imageData(file){
  const photo=await still(file)
  return new Promise((resolve,reject)=>{
   const reader=new FileReader()
   reader.onerror=()=>reject(Error('无法读取本地图片。'))
   reader.onload=()=>resolve(reader.result)
   reader.readAsDataURL(photo)
  })
 }
 async function local(file,valid,source='',label=file.name,token=begin()){
  try{
   if(storeImage){
    const photo=await storeImage(file)
    if(token!==job||!valid()||!choose('',state.mode,photo))return false
    refresh();return true
   }
   note('正在检查文件…')
   const video=/\.(mp4|webm|m4v)$/i.test(file.name)||/^video\/(mp4|webm)$/.test(file.type)
   if(video&&file.size>300*1024*1024)throw Error('请选择 300 MB 以内的视频。')
   const blob=video?new Blob([file],{type:file.name.toLowerCase().endsWith('.webm')?'video/webm':'video/mp4'}):await imageBlob(file)
   return await apply({blob,video,label:label.slice(0,160),source:source||(video?'本地视频':'本地图片')},token,valid)
  }catch(err){if(token===job&&valid())fail(err);return false}
 }
 function currentHTML(extra=''){
  return `
   <div class="wallCurrent"><button id="wallSample" aria-label="按住预览桌面" title="按住预览桌面"><span class="wallView">${icon('lens')}</span></button><div class="wallInfo"><b id="wallName"></b><p><span id="wallKind"></span></p></div>
    <div class="wallActions"><button id="wallPause" hidden></button>${extra}<button id="wallClear" hidden>移除</button></div>
   </div>
  `
 }
 // Keep the disclosure open through rerenders while trying out colors.
 let presetsExpanded=false
 function settingsHTML(rows){
  return `<div class="sectionTitle wallTitle">壁纸<button class="soft" id="wallPick">${icon('plus')} ${storeImage?'本地图片':'图片 / 视频'}</button></div>
  <div class="surface wallPapers wallTools">
   <div class="wallPicker">
   ${currentHTML()}
   <button id="wallPresets" aria-controls="wallOptions" aria-expanded="${presetsExpanded}">预设壁纸${icon('right')}</button>
   <div class="wallOptions" id="wallOptions">
   ${rows}
   <div class="wallRow" role="group" aria-label="动态壁纸"><span>动态</span>
   <div id="wallDynamicPanel" class="wallScenes">${Object.entries(scenes).map(([id,name])=>'<button data-scene="'+id+'" class="wallArt '+id+'" aria-pressed="'+(id===state.wall)+'"><span>'+name+'</span></button>').join('')}</div>
   </div>
   </div>
   </div>
   <p id="wallNote" role="status"></p>
   <input id="wallFile" type="file" accept="${accept()}" hidden>
   <div class="paperEffects">
   ${row('高斯模糊','','<input id="wallBlur" type="range" aria-label="高斯模糊" min="0" max="40" value="'+(state.wallBlur||0)+'"><output id="wallBlurValue">'+(state.wallBlur||0)+' px</output>')}
   ${customPaper()||Core.palettes.get(state.mode).group!=='无壁纸'?row('壁纸遮罩','','<input id="shadeLevel" type="range" aria-label="壁纸遮罩" min="0" max="70" value="'+(state[shadeKey()]??0)+'"><output id="shadeValue">'+(state[shadeKey()]??0)+'%</output>'):''}
   </div>
   ${row('新标签页过渡','','<div id="paperEntrance" role="group" aria-label="新标签页过渡">'+
    Object.entries({instant:'瞬间切换',soft:'柔和',flow:'流光'}).map(([key,name])=>
     '<button data-entrance="'+key+'" aria-pressed="'+(state.paperEntrance===key)+'">'+name+'</button>'
    ).join('')+'</div>')}
  </div>`
 }
 function bindCurrent(){
  if(!$('#wallSample'))return
  unpeek()
  sample()
  const peek=$('#wallSample')
  function hold(source){
   peeking=source
   studio.classList.add('wallPeeking')
  }
  peek.onpointerdown=e=>{
   if(e.button!==0||!e.isPrimary||peeking!==null)return
   peek.setPointerCapture(e.pointerId)
   hold(e.pointerId)
  }
  peek.onlostpointercapture=peek.onpointercancel=peek.onpointerup=e=>{
   if(peeking===e.pointerId)unpeek()
  }
  peek.oncontextmenu=e=>e.preventDefault()
  peek.onkeydown=e=>{
   if(e.key==='Escape'&&peeking!==null){e.preventDefault();unpeek();return}
   if(e.key!=='Enter'&&e.key!==' ')return
   e.preventDefault()
   if(!e.repeat&&peeking===null)hold(e.key)
  }
  peek.onkeyup=e=>{if(peeking===e.key)unpeek()}
  peek.onblur=unpeek
  $('#wallPause').onclick=()=>{state.wallPaused=!state.wallPaused;draw();sample()}
  $('#wallClear').onclick=()=>{choose('');refresh()}
 }
 // Both entry points preview on input and persist only on commit.
 function bindEffects(shade,slider,valid=()=>true){
  for(const [input,key,unit,preview] of [[shade,shadeKey(), '%',applyWallpaperTone],[slider,'wallBlur',' px',blur]]){
   if(!input)continue
   const output=input.nextElementSibling
   function display(){
    paintRange(input)
    output.textContent=input.value+unit
    input.setAttribute('aria-valuetext',output.textContent)
   }
   input.value=state[key]??0
   display()
   input.oninput=()=>{
    if(!valid())return
    display()
    const prior=state[key]
    state[key]=Number(input.value)
    preview(state[key])
    if(prior==null)delete state[key]
    else state[key]=prior
   }
   input.onchange=()=>{
    if(!valid())return
    state[key]=Number(input.value)
    if(!commitView(()=>preview(state[key]))){
     preview(state[key]);refresh()
     input.value=state[key]??0;display()
    }
   }
  }
 }
 function bind(){
  bindCurrent()
  const presets=$('#wallPresets')
  presets.onclick=()=>{
   presetsExpanded=!presetsExpanded
   presets.setAttribute('aria-expanded',String(presetsExpanded))
  }
  bindEffects($('#shadeLevel'),$('#wallBlur'))
  const entrances=content.querySelectorAll('#paperEntrance button')
  for(const button of entrances)button.onclick=()=>{
   const glide=UIMotion.capture($('#paperEntrance'))
   state.paperEntrance=button.dataset.entrance
   const ok=commitView(()=>{})
   for(const b of entrances)b.setAttribute('aria-pressed',state.paperEntrance===b.dataset.entrance)
   glide?.()
   const sample=$('#wallSample')
   sample.querySelector('.paperIntroDemo')?.remove()
   if(!ok||state.paperEntrance==='instant'||motion.matches||!state.motion)return
   const demo=document.createElement('span')
   demo.className='paperIntroDemo'
   sample.append(demo)
   playIntro(demo)
  }
  const picker=$('#wallFile'),owner=state
  $('#wallPick').onclick=()=>picker.click()
  picker.onchange=()=>{
   const file=picker.files[0];picker.value=''
   if(file)local(file,()=>picker.isConnected&&inSettings()&&state===owner)
  }
  for(const b of content.querySelectorAll('[data-scene]'))b.onclick=()=>{choose(b.dataset.scene);refresh()}
 }
 return {note,fail,apply,stageRestore,still,imageBlob,imageData,local,choose,scene,blur,bindEffects,settingsHTML,bind,currentHTML,bindCurrent,reopenVideo,
  get accept(){return accept()},useImageStorage(write){storeImage=write},
  get record(){return record},get current(){return current},get job(){return job},begin,paint,palette,retire,
  watch(source,on){
   if(providers.has(source)===on)return
   if(on){
    providers.add(source)
    source.schedule?.()
    if(source.playback)playback()
   }else{
    providers.delete(source)
    source.playback?.(null,true,image)
    if(source.dynamic?.(record)&&url){
     image.src=url
     blur(state.wallBlur)
    }
    TablayAccent.wallpaperChanged()
   }
   sample()
  }
 }
})()
