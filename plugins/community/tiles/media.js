// @ts-check
// Each source has one muted timeline. A target holds only the pixels needed
// for its own frame. No board, observers or sources are created for a desktop
// consisting entirely of ordinary links, widgets or static pictures.
/**
 * @param {Blob} blob
 * @param {AbortSignal} [signal]
 * @returns {Promise<{video:HTMLVideoElement,close:()=>void}>}
 */
function openTileVideo(blob,signal){
 return new Promise((resolve,reject)=>{
  const video=document.createElement('video'),url=URL.createObjectURL(blob)
  let closed=false
  const timeout=setTimeout(fail,15000)
  function clear(){
   clearTimeout(timeout)
   video.onloadeddata=video.onerror=null
   signal?.removeEventListener('abort',fail)
  }
  function close(){
   if(closed)return
   closed=true
   clear()
   video.pause()
   video.removeAttribute('src')
   video.load()
   URL.revokeObjectURL(url)
  }
  function fail(){
   close()
   reject(Error('无法播放该视频，请选择浏览器支持的 MP4 或 WebM 视频。'))
  }
  if(signal?.aborted)return fail()
  signal?.addEventListener('abort',fail,{once:true})
  video.playsInline=video.muted=video.defaultMuted=video.loop=true
  video.volume=0
  video.disablePictureInPicture=true
  video.preload='auto'
  video.onerror=fail
  video.onloadeddata=()=>{
   if(!(video.videoWidth&&video.videoHeight&&Number.isFinite(video.duration)&&video.duration>0))return fail()
   clear()
   resolve({video,close})
  }
  video.src=url
 })
}

/** @typedef {{draw:(video:HTMLVideoElement)=>void,missing:()=>void}} MovieListener
 * @typedef {{listeners:Set<MovieListener>,abort:AbortController,video?:HTMLVideoElement,stop?:()=>void}} MovieSource
 */
function tileMovies(){
 /** @type {Map<string,MovieSource>} */
 const movies=new Map()
 // A shared decoder is keyed by asset, not by the current cell or crop.
 /** @param {string} id @param {MovieListener['draw']} draw @param {MovieListener['missing']} missing */
 function subscribe(id,draw,missing){
  /** @type {MovieListener} */
  const listener={draw(video){try{draw(video)}catch{missing()}},missing}
  const current=movies.get(id)
  /** @type {MovieSource} */
  const item=current||{listeners:new Set(),abort:new AbortController()}
  if(!current){
   movies.set(id,item)
   start(item,id).catch(()=>fail(item))
  }
  item.listeners.add(listener)
  if(item.video&&item.video.readyState>=2)listener.draw(item.video)
  return ()=>{
   item.listeners.delete(listener)
   if(item.listeners.size||movies.get(id)!==item)return
   movies.delete(id)
   item.abort.abort()
   item.stop?.()
  }
 }
 /** @param {MovieSource} item */
 function fail(item){
  if(item.abort.signal.aborted)return
  for(const listener of [...item.listeners])listener.missing()
 }
 /** @param {MovieSource} item @param {string} id */
 async function start(item,id){
  const {signal}=item.abort,blob=await TilePictures.read(id)
  if(signal.aborted)return
  if(!blob.type.startsWith('video/'))throw Error()
  const {video,close}=await openTileVideo(blob,signal)
  if(signal.aborted){close();return}
  const native=typeof video.requestVideoFrameCallback==='function'
  let idFrame=0
  item.video=video
  function stopFrames(){
   if(native)video.cancelVideoFrameCallback(idFrame)
   else cancelAnimationFrame(idFrame)
  }
  item.stop=()=>{stopFrames();close()}
  video.onerror=()=>fail(item)
  let last=-1
  function frame(){
   if(signal.aborted)return
   if(video.readyState>=2&&video.currentTime!==last){
    last=video.currentTime
    for(const listener of item.listeners)listener.draw(video)
   }
   if(!signal.aborted)idFrame=native?video.requestVideoFrameCallback(frame):requestAnimationFrame(frame)
  }
  frame()
  if(!signal.aborted)try{await video.play()}catch(error){
   // A browser can block autoplay even for muted clips. Keep its valid
   // first frame. A missing-file notice would be misleading in that case.
   if(!(error instanceof Error)||error.name!=='NotAllowedError')throw error
   stopFrames()
  }
 }
 return {subscribe}
}

// The original movie or animated image can be much larger than the tile.
// Match the source ratio and let object-fit do the same crop as the editor.
/** @param {HTMLCanvasElement} canvas @param {HTMLVideoElement|HTMLImageElement} source
 * @param {number} w @param {number} h @param {number} [zoom] */
function tileFrameCanvas(canvas,source,w,h,zoom){
 const width='videoWidth' in source?source.videoWidth:source.naturalWidth
 const height='videoHeight' in source?source.videoHeight:source.naturalHeight
 const density=Math.min(2,window.devicePixelRatio||1)*(zoom||100)/100
 const scale=Math.min(1,Math.max(w/width,h/height)*density,Math.sqrt(2097152/(width*height)))
 const x=Math.max(1,Math.round(width*scale)),y=Math.max(1,Math.round(height*scale))
 if(canvas.width!==x||canvas.height!==y){canvas.width=x;canvas.height=y}
 const ctx=canvas.getContext('2d')
 if(!ctx)throw Error('无法生成磁贴画面。')
 ctx.globalCompositeOperation='copy'
 ctx.drawImage(source,0,0,x,y)
}

/** @param {TileMedia.Picture} pin */
function mediaFrameKey(pin){
 return [pin.kind||'slides',pin.media,pin.play,pin.poster,...(pin.slides||[])].join(':')
}
/**
 * @typedef {{visible:boolean,covered:boolean,refresh:()=>void,resize:(size:DOMRectReadOnly)=>void,
 *   destroy:()=>void,take:()=>TileMedia.Frame|undefined}} MediaView
 * @param {HTMLElement} board
 * @param {AbortSignal} signal
 * @returns {TileMedia.Deck}
 */
function createTileMediaDeck(board,signal){
 const movies=tileMovies()
 /** @type {Map<TileMedia.Host,MediaView>} */
 const views=new Map()
 const reduced=matchMedia('(prefers-reduced-motion: reduce)')
 let sleeping=false
 // Edge contact alone can keep isIntersecting true. Ask for another
 // notification when the first positive area appears or disappears.
 const seen=new IntersectionObserver(entries=>{
  for(const {target,isIntersecting,intersectionRect} of entries){
   const view=views.get(/** @type {HTMLElement} */ (target))
   if(!view)continue
   view.visible=isIntersecting&&intersectionRect.width>0&&intersectionRect.height>0
   view.refresh()
  }
 },{threshold:Number.EPSILON})
 const sized=new ResizeObserver(entries=>{
  for(const {target,contentRect} of entries)views.get(/** @type {HTMLElement} */ (target))?.resize(contentRect)
 })
 function refresh(){
  for(const view of views.values())view.refresh()
 }
 document.addEventListener('visibilitychange',refresh,{signal})
 reduced.addEventListener('change',refresh,{signal})
 function release(all=false){
  if(all)sleeping=true
  for(const [host,view] of views){
   if(!board.contains(host))view.destroy()
   else if(all)view.refresh()
  }
 }
 function resume(){sleeping=false;refresh()}
 function destroy(){
  seen.disconnect();sized.disconnect()
  for(const view of views.values())view.destroy()
 }
 /** @param {HTMLElement} host @param {boolean} value */
 function covered(host,value){
  const view=views.get(host)
  if(!view||view.covered===value)return
  view.covered=value
  view.refresh()
 }
 /** @param {Map<string,TileMedia.Frame[]>} frames */
 function collect(frames){
  for(const [host,view] of views){
   if(!host.entry||!board.contains(host))continue
   const shot=view.take()
   if(!shot)continue
   const key=mediaFrameKey(host.entry)
   const bucket=frames.get(key)
   if(bucket)bucket.push(shot)
   else frames.set(key,[shot])
  }
 }
 /** @param {TileMedia.Picture} pin */
 function take(pin){
  for(const [host,view] of views)if(host.entry===pin)return view.take()
 }
 /** @param {TileMedia.Host} host @param {TileMedia.Picture} pin
  * @param {TileMedia.Callbacks & {prior?:TileMedia.Frame}} [options]
  * @returns {TileMedia.Player} */
 function mount(host,pin,{onReady,onError,prior}={},manual=false){
  views.get(host)?.destroy()
  const frame=make('span','t-media-frame',host)
  frame.setAttribute('aria-hidden','true')
  const sequence=pin.slides?[pin.media,...pin.slides]:null
  let width=0,height=0,hover=false,focused=false,explicit=false
  let phase='',sourceURL='',stamp=0,ready=false,index=0
  /** @type {number|undefined} */
  let timer
  /** @type {(()=>void)|null} */
  let unsubscribe=null
  /** @type {MediaView} */
  const view={visible:false,covered:false,refresh:update,resize:({width:w,height:h})=>{width=w;height=h},destroy:remove,
   take(){
    const img=/** @type {TileMedia.Frame['img']|null} */ (frame.firstElementChild)
    if(!img||manual)return
    const url=sourceURL
    stop()
    sourceURL=''
    img.remove()
    return {img,url}
   }
  }
  const hoverOnly=pin.play==='hover'
  function enter(){hover=true;update()}
  function leave(){hover=false;update()}
  function focus(){focused=host.matches(':focus-visible');update()}
  function blur(){focused=false;update()}
  /** @param {boolean} on */
  function activate(on){
   for(const [event,run] of /** @type {const} */ ([['pointerenter',enter],['pointerleave',leave],['focus',focus],['blur',blur]])){
    if(on)host.addEventListener(event,run)
    else host.removeEventListener(event,run)
   }
  }
  function remove(){
   if(views.get(host)!==view)return
   views.delete(host)
   seen.unobserve(host);sized.unobserve(host)
   if(!manual)activate(false)
   stop();clear();frame.remove()
  }
  function stop(){
   ++stamp
   clearTimeout(timer)
   unsubscribe?.()
   unsubscribe=null
  }
  function clear(){
   frame.replaceChildren()
   if(sourceURL)URL.revokeObjectURL(sourceURL)
   sourceURL=''
  }
  /** @param {TileMedia.Frame['img']} node */
  function show(node,url='',fade=false){
   if(frame.firstChild===node)return
   const animate=fade&&frame.firstChild&&!reduced.matches&&document.body.classList.contains('motion')
   styleTileFrame(node,pin)
   clear()
   sourceURL=url
   frame.append(node)
   if(animate)node.animate([{opacity:.5},{opacity:1}],{duration:190,easing:'ease-out'})
   if(!ready){ready=true;onReady?.()}
  }
  /** @param {number} n */
  function missing(n){
   if(n!==stamp)return
   remove()
   onError?.()
  }
  /** @param {HTMLCanvasElement} canvas @param {HTMLVideoElement|HTMLImageElement} source */
  function paint(canvas,source){
   if(!width||!height){width=host.clientWidth;height=host.clientHeight}
   tileFrameCanvas(canvas,source,width||256,height||144,pin.zoom)
   show(canvas)
  }
  /** @param {number} n @param {boolean} playing */
  function movie(n,playing){
   const canvas=document.createElement('canvas')
   const off=movies.subscribe(pin.media,video=>{
    if(n!==stamp)return
    paint(canvas,video)
    if(!playing)stop()
   },()=>missing(n))
   if(n!==stamp)off()
   else unsubscribe=off
  }
  /** @param {string} id @param {number} n @param {boolean} play */
  async function image(id,n,play,fade=false){
   let url
   try{
    const blob=await TilePictures.read(id)
    if(n!==stamp)return
    if(!blob.type.startsWith('image/'))throw Error()
    const img=new Image()
    img.draggable=false;img.alt=''
    img.src=url=URL.createObjectURL(blob)
    await img.decode()
    if(n!==stamp)return
    if(!play&&(pin.kind==='animated'||await TilePictures.animated(blob))){
     if(n===stamp)paint(document.createElement('canvas'),img)
    }else if(n===stamp){
     show(img,url,fade)
     url=''
    }
   }finally{if(url)URL.revokeObjectURL(url)}
  }
  /** @param {number} n @param {boolean} playing */
  async function slide(n,playing){
   if(!sequence||!pin.slides)return
   let skipped=0
   while(n===stamp){
    try{
     await image(sequence[index],n,playing,playing&&ready)
     if(n!==stamp||!playing)return
     timer=setTimeout(()=>{
      index=(index+1)%sequence.length
      slide(n,true)
     },pin.interval*1000)
     return
    }catch{
     if(++skipped===sequence.length){missing(n);return}
     index=(index+1)%sequence.length
    }
   }
  }
  // A tab switch stops the decoder immediately. Only the visible front
  // keeps its last painted pixels while the shared source reopens.
  function park(){
   const last=pin.kind==='video'&&!manual&&frame.querySelector('canvas')
   if(!last){clear();return}
   // A busy desktop can skip its standby callback. Bound each preview
   // here, including zoomed and high-DPI panorama tiles.
   const scale=128/Math.max(last.width,last.height)
   if(scale>=1)return
   const poster=document.createElement('canvas')
   poster.width=Math.max(1,Math.round(last.width*scale))
   poster.height=Math.max(1,Math.round(last.height*scale))
   const ctx=poster.getContext('2d')
   if(!ctx){clear();return}
   ctx.drawImage(last,0,0,poster.width,poster.height)
   show(poster)
  }
  function update(){
   // Group teardown uncovers its front before the host hands off frames.
   // Preserve those pixels without re-opening a source for a dying board.
   if(signal.aborted||views.get(host)!==view)return
   const visible=view.visible&&!board.hidden
   const play=manual?explicit:(!hoverOnly&&!reduced.matches)||hover||focused
   const next=!visible?'away':sleeping||document.hidden?'parked':
    view.covered?'covered':play?'playing':'still'
   if(next===phase)return
   stop()
   const n=stamp
   phase=next
   if(!visible){clear();return}
   if(next==='parked'){park();return}
   if(view.covered){
    // Keep a still frame underneath a shared group back so that a pointer
    // can restore the front immediately without waiting for another read.
    const img=frame.querySelector('img')
    if(img&&img.naturalWidth)paint(document.createElement('canvas'),img)
    return
   }
   if(sequence){
    if(!play)index=0
    slide(n,play)
   }else if(pin.kind==='video'){
    if(!play&&pin.poster)image(pin.poster,n,false).catch(()=>{if(n===stamp)movie(n,false)})
    else movie(n,play)
   }else image(pin.media,n,play).catch(()=>missing(n))
  }
  views.set(host,view)
  if(prior)show(prior.img,prior.url)
  seen.observe(host);sized.observe(host)
  if(!manual)activate(true)
  return {play(){explicit=true;update()},pause(){explicit=false;update()},destroy:remove}
 }
 return {mount,release,resume,destroy,covered,collect,take}
}
