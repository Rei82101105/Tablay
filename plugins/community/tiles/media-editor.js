// A single editor serves standalone media and the back of an entire group.
// Keep all changes local until Save. An outer group editor may retain the
// cancellation callback while its own settings are still a draft.
function pictureEditor({root,groups,group,pin,file,icon,signal,shape,commit,live=false,onClose},
 {make,button,UIMotion,TilePictures,pictureSizes,openTileVideo,styleTileFrame}){
 if(signal.aborted||root.querySelector('.t-picture-editor[open]'))return
 const dlg=make('dialog','t-picture-editor uiSheet',root)
 const title=live?'分组画面':pin?'编辑媒体磁贴':'添加媒体磁贴'
 dlg.setAttribute('aria-label',title)
 const close=()=>dlg.close()
 const head=make('div','t-photo-head',dlg)
 make('h2','',head).textContent=title
 button(head,'关闭',close,'t-photo-close').innerHTML=icon('close')
 let append=false
 const picker=make('input','',dlg)
 picker.type='file';picker.multiple=true;picker.hidden=true
 const accept='image/*,video/mp4,video/webm,video/ogg,.m4v'
 picker.accept=accept
 function pick(more=false){
  if(busy)return
  append=more
  picker.accept=more?'image/*':accept
  picker.click()
 }
 const stage=make('div','t-photo-stage',dlg)
 const crop=make('div','t-crop',stage)
 crop.tabIndex=0
 crop.setAttribute('role','group')
 crop.setAttribute('aria-label','拖动或使用方向键调整取景')
 const empty=button(stage,'选择图片或视频',()=>pick(),'t-photo-pick')
 empty.innerHTML=icon('paint')
 make('span','',empty).textContent='选择图片或视频'
 make('small','',empty).textContent='也可拖入 GIF 或视频，多选图片组成轮播'
 const controls=make('div','t-media-controls',dlg)
 function textButton(parent,label,run,cls){
  const b=button(parent,label,run,cls)
  b.textContent=label
  return b
 }
 function range(parent,label,min,max,step){
  const input=make('input','',parent)
  input.type='range';input.min=min;input.max=max;input.step=step
  input.setAttribute('aria-label',label)
  return input
 }
 const movie=make('div','t-media-line t-video-line',controls)
 const toggle=textButton(movie,'暂停',()=>{
  const clip=preview.node
  if(clip.paused)clip.play().catch(()=>{})
  else clip.pause()
 })
 const seek=range(movie,'视频进度',0,1,.01)
 const cover=textButton(movie,'设为封面',async()=>{
  const current=preview
  if(!current||current.kind!=='video')return
  busy=true;refresh()
  try{
   const frame=await current.capture()
   if(current!==preview||!dlg.open)return
   poster={blob:frame}
   coverLabel.textContent='封面 '+current.node.currentTime.toFixed(1)+' 秒'
  }catch{note.textContent='无法保存当前帧，请重新选择。'}
  finally{busy=false;refresh()}
 })
 const coverLabel=make('span','',movie)
 seek.oninput=()=>{
  const clip=preview.node
  clip.pause()
  clip.currentTime=Number(seek.value)
 }
 const sequence=make('div','t-media-line t-slides-line',controls)
 const prev=textButton(sequence,'上一张',()=>select(index-1))
 const order=make('span','',sequence)
 const next=textButton(sequence,'下一张',()=>select(index+1))
 const first=textButton(sequence,'设为首张',()=>{
  if(!index)return
  entries=[entries[index],...entries.filter((_,i)=>i!==index)]
  index=0;refresh()
 })
 const remove=textButton(sequence,'移除',()=>open(entries.filter((_,i)=>i!==index),Math.min(index,entries.length-2)))
 const more=textButton(sequence,'追加图片',()=>pick(true))
 const tools=make('div','t-photo-tools',controls)
 const fitGroup=make('div','t-fit',tools)
 const fill=textButton(fitGroup,'填充',()=>{fit='cover';refresh()})
 const contain=textButton(fitGroup,'完整显示',()=>{fit='contain';refresh()})
 const mirrorButton=textButton(tools,'镜像',()=>{mirror=!mirror;refresh()})
 const reset=textButton(tools,'居中',()=>{fx=fy=50;refresh()})
 textButton(tools,'更换素材',()=>pick())
 const zoomLine=make('div','t-media-line t-media-scale',controls)
 make('span','',zoomLine).textContent='缩放'
 const scale=range(zoomLine,'缩放',100,300,5)
 const scaleLabel=make('output','',zoomLine)
 scale.oninput=()=>{zoom=Number(scale.value);refresh()}
 const addPhoto=textButton(zoomLine,'追加图片',()=>pick(true))
 const playback=make('div','t-media-line t-playback',controls)
 const playGroup=make('div','t-fit',playback)
 const loop=textButton(playGroup,'循环播放',()=>{hover=false;refresh()})
 const hoverPlay=textButton(playGroup,'悬停播放',()=>{hover=true;refresh()})
 const intervalLabel=make('label','t-slide-interval',playback)
 make('span','',intervalLabel).textContent='间隔'
 const delay=make('input','',intervalLabel)
 delay.type='number';delay.min='2';delay.max='60';delay.value=pin?.interval||5
 delay.setAttribute('aria-label','轮播间隔（秒）')
 make('span','',intervalLabel).textContent='秒'
 const sizes=make('div','t-frames',dlg)
 sizes.hidden=live
 if(!live){
  sizes.setAttribute('role','group')
  sizes.setAttribute('aria-label','图片尺寸')
  const unit=16/shape('panorama').h
  for(const [id,label] of Object.entries(pictureSizes)){
   const b=button(sizes,label,()=>{size=id;refresh()})
   b.dataset.size=id
   const {w,h}=shape(id)
   const symbol=make('i','',b)
   symbol.style.width=w*unit+'px'
   symbol.style.height=h*unit+'px'
   make('span','',b).textContent=label
  }
 }
 function field(tag,label){
  const line=make('label','t-picture-field',dlg)
  make('span','',line).textContent=label
  const input=make(tag,'',line)
  input.setAttribute('aria-label',label)
  return input
 }
 let where,url
 if(!live&&!pin&&groups.length>1){
  where=field('select','分组')
  for(const [i,g] of groups.entries()){
   const option=make('option','',where)
   option.value=String(i)
   option.textContent=g.name||'第 '+(i+1)+' 组'
   option.selected=g===group
  }
 }
 if(!live){
  url=field('input','链接')
  url.type='url';url.autocomplete='off';url.spellcheck=false;url.maxLength=8192
  url.placeholder='选填，留空仅展示画面'
  url.value=pin?.href||''
  url.oninput=()=>{url.removeAttribute('aria-invalid');note.textContent=''}
 }
 const note=make('div','t-photo-note',dlg)
 note.setAttribute('role','status')
 const buttons=make('div','t-photo-actions',dlg)
 textButton(buttons,'取消',close)
 const apply=textButton(buttons,live?'使用画面':pin?'保存':'添加',save,'t-photo-save')
 let size=pin?.size||'w',fit=pin?.fit||'cover',fx=pin?.fx??50,fy=pin?.fy??50
 let zoom=pin?.zoom||100,mirror=!!pin?.mirror,hover=!live&&pin?.play==='hover'
 let entries=[],index=0,poster=pin?.poster?{id:pin.poster}:null,preview,drag,busy=false,saving=false
 const life=new AbortController()
 const movable=()=>fit==='cover'||zoom>100
 function position(x=fx,y=fy){
  if(preview)styleTileFrame(preview.node,{fit,fx:x,fy:y,zoom,mirror})
  reset.disabled=!movable()||x===50&&y===50
 }
 function refresh(){
  endCrop()
  const ready=!!preview,video=preview?.kind==='video',slides=entries.length>1
  empty.hidden=ready;crop.hidden=controls.hidden=!ready
  controls.inert=busy
  empty.disabled=busy
  apply.disabled=!ready||busy
  sizes.inert=saving
  const {w,h}=shape(size)
  crop.style.aspectRatio=w+' / '+h
  crop.style.setProperty('--ratio',w/h)
  position()
  crop.dataset.fit=fit
  crop.classList.toggle('can-pan',movable())
  scale.value=zoom;scaleLabel.textContent=zoom+'%'
  fill.setAttribute('aria-pressed',String(fit==='cover'))
  contain.setAttribute('aria-pressed',String(fit==='contain'))
  mirrorButton.setAttribute('aria-pressed',String(mirror))
  for(const b of sizes.children)b.setAttribute('aria-pressed',String(b.dataset.size===size))
  movie.hidden=!video
  sequence.hidden=!slides
  if(slides){
   order.textContent=(index+1)+' / '+entries.length
   prev.disabled=index===0
   next.disabled=index===entries.length-1
   first.disabled=index===0
   more.disabled=entries.length>=TilePictures.slideLimit
  }
  addPhoto.hidden=video||slides
  playback.hidden=live?!slides:!preview?.kind&&!slides
  playGroup.hidden=live
  intervalLabel.hidden=!slides
  loop.textContent=video?'静音循环':'循环播放'
  loop.setAttribute('aria-pressed',String(!hover))
  hoverPlay.setAttribute('aria-pressed',String(hover))
 }
 const clamp=n=>Math.max(0,Math.min(100,n))
 function overflow(){
  const w=crop.clientWidth,h=crop.clientHeight
  const {width,height}=preview
  const scale=(fit==='cover'?Math.max:Math.min)(w/width,h/height)*zoom/100
  return {x:width*scale-w,y:height*scale-h}
 }
 crop.onpointerdown=e=>{
  if(drag||busy||!movable()||!e.isPrimary||e.button!==0||!preview)return
  crop.setPointerCapture(e.pointerId)
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,fx,fy,extra:overflow()}
  crop.setAttribute('data-dragging','')
  window.addEventListener('blur',endCrop)
  window.addEventListener('resize',endCrop)
 }
 function moveCrop(e){
  // Consume even the excess movement at a boundary. The first pixel in the
  // opposite direction should move the picture, regardless of the overshoot.
  if(drag.extra.x>1)drag.fx=clamp(drag.fx-(mirror?-100:100)*(e.clientX-drag.x)/drag.extra.x)
  if(drag.extra.y>1)drag.fy=clamp(drag.fy-100*(e.clientY-drag.y)/drag.extra.y)
  drag.x=e.clientX
  drag.y=e.clientY
 }
 function endCrop(){
  if(!drag)return
  const {id}=drag
  drag=null
  window.removeEventListener('blur',endCrop)
  window.removeEventListener('resize',endCrop)
  crop.removeAttribute('data-dragging')
  if(crop.hasPointerCapture(id))crop.releasePointerCapture(id)
  position()
 }
 crop.onpointermove=e=>{
  if(drag?.id!==e.pointerId)return
  moveCrop(e)
  position(drag.fx,drag.fy)
 }
 crop.onpointerup=e=>{
  if(drag?.id!==e.pointerId)return
  moveCrop(e)
  // A preview tracks fractional pixels. The saved focal point keeps the
  // existing whole-percent format, including the keyboard step size.
  fx=Math.round(drag.fx)
  fy=Math.round(drag.fy)
  endCrop()
 }
 crop.onpointercancel=crop.onlostpointercapture=e=>{if(drag?.id===e.pointerId)endCrop()}
 crop.onkeydown=e=>{
  if(!preview||!movable()||!e.key.startsWith('Arrow'))return
  e.preventDefault()
  const step=e.shiftKey?10:2,extra=overflow()
  if(extra.x>1)fx=clamp(fx+(mirror?-1:1)*(e.key==='ArrowLeft'?step:e.key==='ArrowRight'?-step:0))
  if(extra.y>1)fy=clamp(fy+(e.key==='ArrowUp'?step:e.key==='ArrowDown'?-step:0))
  endCrop()
  position()
 }
 async function readPreview(item){
  const blob=item.blob||await TilePictures.read(item.id)
  if(blob.type.startsWith('video/')){
   const clip=await openTileVideo(blob,life.signal)
   const node=clip.video,width=node.videoWidth,height=node.videoHeight
   const capture=()=>{
    const frame=document.createElement('canvas')
    const factor=Math.min(1,960/Math.max(width,height))
    frame.width=Math.max(1,Math.round(width*factor))
    frame.height=Math.max(1,Math.round(height*factor))
    frame.getContext('2d').drawImage(node,0,0,frame.width,frame.height)
    return new Promise((resolve,reject)=>frame.toBlob(blob=>blob?resolve(blob):reject(Error()),'image/jpeg',.9))
   }
   return {node,width,height,capture,kind:'video',close(){
    node.onpause=node.onplay=node.ontimeupdate=node.onseeking=node.onseeked=null
    clip.close()
   }}
  }
  const src=URL.createObjectURL(blob),node=new Image()
  node.alt='';node.draggable=false
  const close=()=>{node.removeAttribute('src');URL.revokeObjectURL(src)}
  try{
   node.src=src
   await node.decode()
   return {node,close,width:node.naturalWidth,height:node.naturalHeight,
    kind:await TilePictures.animated(blob)?'animated':''}
  }catch(error){close();throw error}
 }
 function configureMovie(clip){
  const node=clip.node
  function playing(){
   toggle.textContent=node.paused?'播放':'暂停'
   toggle.setAttribute('aria-label',toggle.title=toggle.textContent+'预览')
  }
  node.onpause=node.onplay=playing
  node.ontimeupdate=()=>{seek.value=node.currentTime}
  node.onseeking=()=>{cover.disabled=true}
  node.onseeked=()=>{cover.disabled=false}
  seek.value=0
  seek.max=Math.max(0,node.duration-.025)
  cover.disabled=false
  coverLabel.textContent=poster?.id?'原封面':'首帧'
  playing()
  if(!document.hidden&&!matchMedia('(prefers-reduced-motion: reduce)').matches)node.play().catch(playing)
 }
 async function open(parts,at=0,newContent=false){
  if(busy||!dlg.open)return
  busy=true;refresh();note.textContent=''
  let prepared
  try{
   const list=[]
   if(parts.length>TilePictures.slideLimit)throw Error('一次可轮播最多 '+TilePictures.slideLimit+' 张图片。')
   if(parts.reduce((n,x)=>n+(x.file?.size||0),0)>100*1024*1024)throw Error('一次选择的素材不能超过 100 MB。')
   for(const item of parts){
    const entry=item.file?{blob:await TilePictures.prepare(item.file)}:item
    if(!dlg.open||life.signal.aborted)return
    if(parts.length>1&&entry.blob?.type.startsWith('video/'))throw Error('轮播仅支持图片，视频请单独选择。')
    list.push(entry)
   }
   prepared=await readPreview(list[at])
   if(!dlg.open||life.signal.aborted)return
   if(list.length>1&&prepared.kind==='video')throw Error('轮播仅支持图片，视频请单独选择。')
   const newPoster=prepared.kind==='video'&&(newContent||!poster)?{blob:await prepared.capture()}:null
   if(!dlg.open||life.signal.aborted)return
   preview?.close()
   preview=prepared
   prepared=null
   entries=list;index=at
   crop.replaceChildren(preview.node)
   if(newContent){fx=fy=50;zoom=100;mirror=false;poster=null}
   if(preview.kind==='video'){
    if(newPoster)poster=newPoster
    configureMovie(preview)
   }
  }catch(error){
   if(dlg.open)note.textContent=error?.name==='Error'?error.message:'无法读取素材，请重新选择。'
  }finally{
   prepared?.close()
   busy=false
   if(dlg.open)refresh()
  }
 }
 function select(i){if(i>=0&&i<entries.length)open(entries,i)}
 function load(files,more=false){
  const list=Array.from(files,file=>({file}))
  if(list.length)open(more?[...entries,...list]:list,more?entries.length:0,!more)
 }
 picker.onchange=()=>{
  const files=[...picker.files]
  picker.value=''
  load(files,append)
 }
 dlg.ondragover=e=>{e.preventDefault();e.stopPropagation()}
 dlg.ondrop=e=>{
  e.preventDefault();e.stopPropagation()
  load(e.dataTransfer.files)
 }
 async function save(){
  if(busy||!preview)return
  const href=TilePictures.link(url?.value||'')
  if(href===null){
   note.textContent='请输入有效的网页地址，例如 https://example.com'
   url.setAttribute('aria-invalid','true');url.focus()
   return
  }
  const interval=Number(delay.value)
  if(entries.length>1&&(!Number.isInteger(interval)||interval<2||interval>60)){
   note.textContent='轮播间隔请填写 2 到 60 之间的整数。'
   delay.focus();return
  }
  busy=saving=picker.disabled=true;refresh();note.textContent=''
  const target=where?groups[where.selectedIndex]:group
  const created=[]
  const discard=async()=>{await Promise.allSettled(created.map(item=>item.cancel()))}
  const kind=entries.length===1&&preview.kind
  const existing=new Set()
  if(kind==='video')for(const g of groups){
   if(g.live?.media?.kind==='video')existing.add(g.live.media.media)
   for(const p of g.pins)if(p.kind==='video')existing.add(p.media)
  }
  async function write(item){
   if(item.id)return item.id
   const record=await TilePictures.create(item.blob,existing)
   created.push(record)
   return record.id
  }
  let accepted=false
  try{
   const ids=[]
   for(const item of entries){
    if(!dlg.open||signal.aborted)return
    ids.push(await write(item))
   }
   const raw={card:'imageCard',size,fit,fx,fy,href,zoom,mirror,media:ids[0],kind,
    play:hover?'hover':'loop',slides:ids.slice(1),interval}
   if(kind==='video'&&poster)raw.poster=await write(poster)
   if(!dlg.open||signal.aborted)return
   accepted=!!commit(target,TilePictures.normalize(raw),discard)
   if(!accepted){
    note.textContent='磁贴布局已更改或空间不足，请重新打开后再试。'
    return
   }
   close()
  }catch{
   note.textContent='素材未保存，请检查浏览器本地存储空间。'
  }finally{
   if(!accepted)await discard()
   busy=saving=picker.disabled=false
   if(dlg.open)refresh()
  }
 }
 dlg.onkeydown=e=>{
  e.stopPropagation()
  if(drag&&e.key==='Escape'){e.preventDefault();endCrop();return}
  if(e.key==='Enter'&&e.target===url&&!e.isComposing)save()
 }
 dlg.oncancel=e=>{if(drag){e.preventDefault();endCrop()}}
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&preview?.kind==='video')preview.node.pause()
 },{signal:life.signal})
 signal.addEventListener('abort',close,{once:true})
 dlg.onclose=()=>{
  endCrop()
  life.abort()
  if(preview?.kind==='video')preview.node.pause()
  signal.removeEventListener('abort',close)
  UIMotion.afterClose(dlg,()=>{
   preview?.close()
   dlg.remove()
   onClose?.()
  })
 }
 refresh()
 UIMotion.show(dlg)
 if(file)load(Array.isArray(file)?file:[file])
 else if(pin)open([pin.media,...(pin.slides||[])].map(id=>({id})))
 else empty.focus()
 return dlg
}
