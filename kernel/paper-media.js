// Tablay Wallpapers. Assets live outside the config and are never exported.
const PaperMedia=(()=>{
 const {scenes,scene}=TablayBase
 const motion=reducedMotion
 const layer=document.createElement('div')
 layer.id='wallMedia'
 layer.setAttribute('aria-hidden','true')

 const image=$('#photo')
 let current='',record=null,url='',video=null,job=0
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
  return new Promise((resolve,reject)=>{
   if(storeImage||!globalThis.indexedDB)return reject(Error('当前页面不支持保存本地媒体。'))
   const req=indexedDB.open('tablay.wallpapers.v1',1)
   req.onupgradeneeded=()=>req.result.createObjectStore('media')
   req.onerror=()=>reject(req.error)
   req.onsuccess=()=>{
    const store=req.result,tx=store.transaction('media',action==='get'?'readonly':'readwrite')
    const table=tx.objectStore('media')
    const op=action==='put'?table.put(value,key):table[action](key)
    tx.oncomplete=()=>{store.close();resolve(op.result)}
    tx.onabort=()=>{store.close();reject(tx.error||Error('壁纸写入失败'))}
   }
  })
 }
 function discard(id){
  if(id&&!scene(id))db('delete',id).catch(()=>note('清理旧文件失败',true))
 }
 function refresh(){
  if(!inSettings())return
  if(!$('#wallFile')){sample();note();return}
  const top=content.scrollTop
  renderStudio();content.scrollTop=top
 }
 function choose(id,mode=state.mode,bg){
  job++
  const old=state.wall
  delete state.bg;delete state.wall;delete state.wallPaused
  if(id)state.wall=id
  if(bg)state.bg=bg
  state.mode=mode
  if(!draw())return false
  if(old!==id)discard(old)
  return true
 }

 async function apply(data,token,valid=()=>true){
  if(token!==job||!ready||!valid())return false
  const id=Core.uid()
  await db('put',id,data)
  if(token!==job||!valid()||!choose(id)){discard(id);return false}
  refresh()
  return true
 }
 function playback(){
  const pause=document.hidden||motion.matches||state.wallPaused
  layer.classList.toggle('still',!!pause)
  for(const source of providers)source.playback?.(record,!!pause,image,layer)
  if(!video)return
  if(pause)video.pause()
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
  if(tile)tile.style.setProperty('--sample-blur',n/5+'px')
 }
 function release(){
  for(const source of providers)source.playback?.(null,true,image)
  if(video){video.onloadeddata=video.onerror=null;video.pause();video.removeAttribute('src');video.load();video=null}
  layer.className='';layer.replaceChildren()
  image.hidden=true;image.removeAttribute('src')
  if(url)URL.revokeObjectURL(url)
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
  el.style.setProperty('--sample-blur',(state.wallBlur||0)/(container.id==='wallSample'?5:1)+'px')
  container.prepend(el)
 }
 async function paint(){
  const key=state.wall||state.bg||'preset:'+state.mode
  if(key===current){
   if(appliedBlur!==(state.wallBlur||0))blur(state.wallBlur)
   if(layer.classList.contains('still')!==!!(document.hidden||motion.matches||state.wallPaused))playback()
   return
  }
  job++;current=key;release()
  if(scene(state.wall))layer.className='wallArt '+state.wall
  else if(state.wall){
   try{
    const item=await db('get',key)
    if(current!==key)return
    if(!item?.blob){
     if(ready){choose('');refresh()}
     note('本机壁纸文件已丢失，请重新选择。',true);return
    }
    record=item;url=URL.createObjectURL(item.blob)
    if(item.video){
     video=document.createElement('video')
     video.muted=true;video.loop=true;video.playsInline=true;video.preload='auto'
     video.onloadeddata=()=>{if(current===key)sample()}
     video.onerror=()=>{if(current===key)note('当前浏览器无法解码该视频，请改用 WebM 或 H.264。',true)}
     video.src=url;layer.append(video)
    }else{image.src=url;image.hidden=false}
    schedule()
   }catch(err){if(current===key){note(err.message,true);sample();$('#wallName')?.replaceChildren('文件不可用');applyWallpaperTone()}return}
  }else if(state.bg){image.src=state.bg;image.hidden=false}
  playback();blur(state.wallBlur);sample()
 }
 function visibility(){
  if(document.hidden)studio.classList.remove('wallPeeking')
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
 function unpeek(){studio.classList.remove('wallPeeking')}
 document.addEventListener('visibilitychange',visibility)
 window.addEventListener('resize',resize)
 window.addEventListener('blur',unpeek)
 $('#studio').addEventListener('close',unpeek)
 motion.addEventListener('change',changeMotion)
 $('#shade').before(layer)
 function checkVideo(blob){
  const v=document.createElement('video'),src=URL.createObjectURL(blob)
  return new Promise((ok,no)=>{
   const timer=setTimeout(()=>end(false),15000)
   function end(good){
    clearTimeout(timer);v.onloadeddata=v.onerror=null
    v.removeAttribute('src');v.load();URL.revokeObjectURL(src)
    if(good)ok();else no(Error('视频无法解码，请试用 WebM 或 H.264 MP4。'))
   }
   v.muted=true;v.playsInline=true;v.preload='auto'
   v.onloadeddata=()=>end(v.videoWidth>0);v.onerror=()=>end(false);v.src=src
  })
 }
 // Decode once to validate the file. Keep the original encoded pixels, colour
 // profile, alpha, animation, and orientation instead of exporting a canvas.
 async function still(file){
  const header=String.fromCharCode(...new Uint8Array(await file.slice(0,32).arrayBuffer()))
  const type=header.startsWith('\xff\xd8\xff')?'jpeg':
   header.startsWith('\x89PNG\r\n\x1a\n')?'png':
   header.startsWith('RIFF')&&header.slice(8,12)==='WEBP'?'webp':
   header.slice(4,8)==='ftyp'&&/avi[fs]/.test(header.slice(8))?'avif':
   /^GIF8[79]a/.test(header)?'gif':header.startsWith('BM')?'bmp':''
  if(!type)throw Error('请选择支持的图片格式。')
  try{(await createImageBitmap(file)).close()}catch{throw Error('无法读取图片，请换一张。')}
  return file.slice(0,file.size,'image/'+type)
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
 async function local(file,valid,source='',label=file.name,token=++job){
  try{
   if(storeImage){
    const photo=await storeImage(file)
    if(token!==job||!valid()||!choose('',state.mode,photo))return false
    refresh();return true
   }
   note('正在检查文件…')
   const video=/\.(mp4|webm|m4v)$/i.test(file.name)||/^video\/(mp4|webm)$/.test(file.type)
   if(video){
    if(file.size>300*1024*1024)throw Error('请选择 300 MB 以内的视频。')
    await checkVideo(file)
   }
   return await apply({blob:video?new Blob([file],{type:file.name.toLowerCase().endsWith('.webm')?'video/webm':'video/mp4'}):await still(file),video,label:label.slice(0,160),source:source||(video?'本地视频':'本地图片')},token,valid)
  }catch(err){if(token===job&&valid())fail(err);return false}
 }
 function currentHTML(extra=''){
  return `
   <div class="wallCurrent"><button id="wallSample" aria-label="按住预览桌面" title="按住预览桌面"><span class="wallView">${icon('lens')}</span></button><div class="wallInfo"><b id="wallName"></b><p><span id="wallKind"></span></p></div>
    <div class="wallActions"><button id="wallPause" hidden></button>${extra}<button id="wallClear" hidden>移除</button></div>
   </div>
  `
 }
 function settingsHTML(rows){
  return `<div class="sectionTitle wallTitle">壁纸<button class="soft" id="wallPick">${icon('plus')} ${storeImage?'本地图片':'图片 / 视频'}</button></div>
  <div class="surface wallPapers wallTools">
   <div class="wallPicker">
   ${currentHTML()}
   <div class="wallOptions">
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
  </div>`
 }
 function bindCurrent(){
  if(!$('#wallSample'))return
  studio.classList.remove('wallPeeking')
  sample()
  const peek=$('#wallSample')
  peek.onpointerdown=e=>{
   if(e.button!==0)return
   peek.setPointerCapture(e.pointerId)
   studio.classList.add('wallPeeking')
  }
  peek.onlostpointercapture=peek.onpointercancel=peek.onpointerup=()=>studio.classList.remove('wallPeeking')
  peek.oncontextmenu=e=>e.preventDefault()
  peek.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();studio.classList.add('wallPeeking')}}
  peek.onkeyup=peek.onblur=()=>studio.classList.remove('wallPeeking')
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
  bindEffects($('#shadeLevel'),$('#wallBlur'))
  const picker=$('#wallFile'),owner=state
  $('#wallPick').onclick=()=>picker.click()
  picker.onchange=()=>{
   const file=picker.files[0];picker.value=''
   if(file)local(file,()=>picker.isConnected&&inSettings()&&state===owner)
  }
  for(const b of content.querySelectorAll('[data-scene]'))b.onclick=()=>{choose(b.dataset.scene);refresh()}
 }
 return {note,fail,apply,still,imageData,checkVideo,local,choose,scene,blur,bindEffects,settingsHTML,bind,currentHTML,bindCurrent,
  get accept(){return accept()},useImageStorage(write){storeImage=write},
  get record(){return record},get current(){return current},get job(){return job},begin:()=>++job,paint,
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
   }
   sample()
  }
 }
})()
