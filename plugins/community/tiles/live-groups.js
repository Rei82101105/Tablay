// @ts-check
// Read actual mounted cells. A small group uses the whole grid, including
// deliberate gaps. A virtualized group only allocates its visible portion.
/**
 * @typedef {HTMLElement & {entry?:TilePin}} LivePin
 * @typedef {{pin:LivePin,w:number,h:number,x:number,y:number,radius:number}} LiveCell
 * @typedef {LiveCell & {edge:HTMLElement,delay:number,full:string,active:boolean,complete:boolean}} LiveFace
 * @typedef {{left:number,top:number,width:number,height:number,cells:LiveCell[]}} LiveGeometry
 * @param {HTMLElement} section
 * @returns {LiveGeometry|undefined}
 */
function liveTileGeometry(section){
 const grid=section.lastElementChild
 if(!(grid instanceof HTMLElement)||grid.hidden)return
 const all=[],visible=[]
 let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity
 for(const pin of /** @type {HTMLCollectionOf<LivePin>} */ (grid.children)){
  if(!pin.entry)continue
  const r=pin.getBoundingClientRect()
  if(!r.width||!r.height)continue
  all.push({pin,r})
  if(r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth)visible.push({pin,r})
 }
 if(!visible.length)return
 const bounds=grid.getBoundingClientRect()
 for(const {r} of bounds.height<=innerHeight*1.5?all:visible){
  left=Math.min(left,r.left);right=Math.max(right,r.right)
  top=Math.min(top,r.top);bottom=Math.max(bottom,r.bottom)
 }
 const cells=visible.map(({pin,r})=>{
  const {width:w,height:h}=r
  const corner=parseFloat(getComputedStyle(pin).borderTopLeftRadius)||0
  return {pin,w,h,x:r.left-left,y:r.top-top,radius:Math.min(w/2,h/2,corner)}
 })
 return {left,top,width:right-left,height:bottom-top,cells}
}

// Sequence is reading order even if pins have been dragged to arbitrary
// tracks. Wave fronts reach equal diagonals together. Never queue seconds
// of animations on a single long imported folder.
/** @param {{x:number,y:number}[]} cells @param {TileMedia.Timing['order']} order */
function tileWaveDelays(cells,order){
 if(order==='together'||cells.length<2)return cells.map(()=>0)
 if(order==='wave'){
  const sums=cells.map(c=>c.x+c.y),first=Math.min(...sums),last=Math.max(...sums)
  // Group size must not stretch the period of a synchronized page.
  const ratio=360/(last-first||1)
  return sums.map(n=>Math.round((n-first)*ratio))
 }
 const indices=cells.map((_,i)=>i).sort((a,b)=>cells[a].y-cells[b].y||cells[a].x-cells[b].x)
 /** @type {number[]} */
 const delays=[]
 const step=480/(cells.length-1)
 indices.forEach((index,i)=>delays[index]=Math.round(i*step))
 return delays
}

// Clip a single media plane (or cut holes in a single wallpaper wash).
// All coordinates are in CSS pixels, never rounded to the nearest grid unit.
/** @param {number} x @param {number} y @param {number} w @param {number} h @param {number} r */
function liveTileCut(x,y,w,h,r){
 if(!(w>0&&h>0))return ''
 /** @param {number} v */
 const n=v=>Math.round(100*v)/100
 const a=n(x),b=n(y),c=n(x+w),d=n(y+h),k=n(Math.min(r,w/2,h/2))
 if(!k)return 'M'+a+' '+b+'H'+c+'V'+d+'H'+a+'Z'
 return 'M'+n(a+k)+' '+b+'H'+n(c-k)+'Q'+c+' '+b+' '+c+' '+n(b+k)+
  'V'+n(d-k)+'Q'+c+' '+d+' '+n(c-k)+' '+d+'H'+n(a+k)+'Q'+a+' '+d+' '+a+' '+n(d-k)+
  'V'+n(b+k)+'Q'+a+' '+b+' '+n(a+k)+' '+b+'Z'
}

// The original wallpaper keeps playing in its own element. Move the one
// board-level wash to a clipped layer only while a window is open. Nothing
// samples a video, copies pixels across origins or starts a second scene.
/** @param {HTMLElement} root @returns {(layer:HTMLElement,path:string)=>void} */
function tileWallpaperWindows(root){
 /** @type {Map<HTMLElement,string>} */
 const openings=new Map()
 /** @type {HTMLElement|null} */
 let wash=null
 let outer=''
 function update(){
  if(!openings.size){
   wash?.remove()
   wash=null
   root.classList.remove('t-live-open')
   return
  }
  if(!wash){
   const style=getComputedStyle(root,root.dataset.tileFrame==='panel'?'::before':null)
   const background=style.background,filter=style.backdropFilter
   const box=root.getBoundingClientRect()
   outer=liveTileCut(0,0,box.width,box.height,0)
   wash=make('div','t-live-wash',root)
   wash.setAttribute('aria-hidden','true')
   wash.style.background=background
   wash.style.backdropFilter=filter
   root.classList.add('t-live-open')
  }
  wash.style.clipPath='path(evenodd,"'+outer+[...openings.values()].join('')+'")'
 }
 return (layer,path)=>{
  if(path)openings.set(layer,path)
  else if(!openings.delete(layer))return
  update()
 }
}

// Orthographic width compensation keeps the two rotating faces inside
// the tile's hit area. Both faces meet at the same depth and share a seam.
/** @param {LiveFace} cell @param {number} p @param {TileMedia.Timing['effect']} effect */
function turnTileFace(cell,p,effect){
 const {pin,edge,w,h}=cell
 const front=pin.style,back=edge.style
 let x=0,y=0,width=w,height=h
 if(effect==='cube'){
  const angle=p*Math.PI/2,s=Math.sin(angle),c=Math.cos(angle)
  const half=w/2
  const common='perspective('+Math.max(450,w*5)+'px) scale3d('+(1/(s+c))+',1,'+Math.min(1,h/w)+') translateZ('+(-half*(s+c))+'px) rotateY('
  const end='deg) translateZ('+half+'px)'
  front.transform=common+(-90*p)+end
  back.transform=common+(90-90*p)+end
  x=w*c/(s+c);width=w-x
 }else if(effect==='flip'){
  front.transform='perspective(680px) rotateY('+(-180*p)+'deg)'
  back.transform='perspective(680px) rotateY('+(180-180*p)+'deg)'
  width=w*Math.max(0,-Math.cos(p*Math.PI))
  x=(w-width)*.5
 }else if(effect==='fade'){
  front.opacity=String(1-p)
  back.opacity=String(p)
 }else if(effect==='blinds'){
  const n=Math.min(h/3,18)
  front.maskImage='repeating-linear-gradient(to bottom,#000 0 '+((1-p)*n)+'px,transparent '+((1-p)*n)+'px '+n+'px)'
  back.opacity=String(p)
 }else{
  const offset=(Math.round(p*10000)/100)+'%'
  if(effect==='left'||effect==='right'){
   const left=effect==='left'
   front.transform='translateX('+(left?'-':'')+offset+')'
   front.clipPath='inset('+(left?'0 0 0 '+offset:'0 '+offset+' 0 0')+')'
   width=w*p
   if(left)x=w-width
  }else{
   const up=effect==='up'
   front.transform='translateY('+(up?'-':'')+offset+')'
   front.clipPath='inset('+(up?offset+' 0 0 0':'0 0 '+offset+' 0')+')'
   height=h*p
   if(up)y=h-height
  }
  back.opacity=String(p)
 }
 return {x,y,width,height}
}

/** @typedef {{root:HTMLElement,photos?:TileMedia.Surface,motion:()=>boolean}} LiveBoard
 * @param {LiveBoard & {section:HTMLElement,live:TileMedia.Live,geometry:LiveGeometry,
 *  beat?:(now:number)=>number,cut:ReturnType<typeof tileWallpaperWindows>,ready:()=>void,failed:()=>void}} options
 * @returns {LiveStop} Stop immediately on teardown, or rewind the painted frame on a normal return.
 * @typedef {(() => void) & {reverse:(done:()=>void,quick?:boolean)=>void}} LiveStop
 */
function paintLiveTiles({root,section,live,geometry,cut,photos,motion,ready,failed,beat}){
 const {left,top,width,height}=geometry
 const box=section.getBoundingClientRect(),origin=root.getBoundingClientRect()
 const wallpaper=live.source==='wallpaper',offsetX=wallpaper?left-origin.left:0,offsetY=wallpaper?top-origin.top:0
 const delays=tileWaveDelays(geometry.cells,live.order)
 const layer=document.createElement('div')
 layer.className='t-live-layer'
 layer.setAttribute('aria-hidden','true')
 Object.assign(layer.style,{left:left-box.left+'px',top:top-box.top+'px',width:width+'px',height:height+'px'})
 const surface=wallpaper?null:make('div','t-live-surface',layer)
 let stopped=false,started=false,previous=''
 /** @type {TileMedia.Player|undefined} */
 let player
 /** @type {number|undefined} */
 let frame
 /** @type {number|undefined} */
 let timeout
 const cells=geometry.cells.map((cell,i)=>{
  const {x,y,w,h,radius}=cell
  const edge=make('div','t-live-edge',layer)
  Object.assign(edge.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px',borderRadius:radius+'px'})
  const full=liveTileCut(x+offsetX,y+offsetY,w,h,radius)
  return {...cell,edge,delay:delays[i],full,active:false,complete:false}
 })
 section.classList.add('t-live-host')
 section.insertBefore(layer,section.lastElementChild)
 /** @param {LiveFace} cell */
 function restore(cell){
  if(!cell.active)return
  cell.active=false
  if(cell.complete&&cell.pin.entry?.card==='imageCard')photos?.covered?.(cell.pin,false)
  const s=cell.pin.style
  s.transform=s.opacity=s.clipPath=s.maskImage=''
  cell.pin.classList.remove('t-live-front','t-live-hidden')
 }
 function stop(){
  if(stopped)return
  stopped=true
  clearTimeout(timeout)
  if(frame!==undefined)cancelAnimationFrame(frame)
  // Keep the board's ordinary 300 ms rearrange transition out of the
  // recovery frame. The shortcuts must be readable on the next paint.
  /** @type {HTMLElement[]} */
  const reset=[]
  for(const cell of cells)if(cell.active){
   if(!document.hidden&&cell.pin.isConnected){
    cell.pin.classList.add('t-live-reset')
    reset.push(cell.pin)
   }
   restore(cell)
  }
  if(reset.length)requestAnimationFrame(()=>requestAnimationFrame(()=>{
   for(const pin of reset)pin.classList.remove('t-live-reset')
  }))
  if(wallpaper)cut(layer,'')
  player?.destroy()
  layer.remove()
  section.classList.remove('t-live-host')
 }
 const duration=live.effect==='fade'?440:600
 const total=duration+Math.max(0,...delays)
 let position=0,returning=false
 // Both directions seek the same timeline. Delays stay attached to each
 // cell, so a wave rewinds in reverse order and untouched pins stay still.
 /** @param {number} ms */
 function seek(ms){
  position=ms
  let path=''
  for(const cell of cells){
   const time=(ms-cell.delay)/duration
   if(time<=0){
    if(cell.active){
     restore(cell)
     cell.complete=false
     cell.edge.style.opacity='0'
    }
    continue
   }
   if(time>=1){
    if(!cell.complete){
     restore(cell)
     cell.active=cell.complete=true
     cell.pin.classList.add('t-live-hidden')
     if(cell.pin.entry?.card==='imageCard')photos?.covered?.(cell.pin,true)
     cell.edge.style.transform=''
     cell.edge.style.opacity='1'
    }
    path+=cell.full
    continue
   }
   if(cell.complete){
    restore(cell)
    cell.complete=false
   }
   if(!cell.active){
    cell.active=true
    cell.pin.classList.add('t-live-front')
    cell.edge.style.opacity='1'
   }
   const p=time*time*(3-2*time)
   const {x,y,width,height}=turnTileFace(cell,p,live.effect)
   path+=width===cell.w&&height===cell.h?cell.full:
    liveTileCut(cell.x+offsetX+x,cell.y+offsetY+y,width,height,cell.radius)
  }
  if(path===previous)return
  previous=path
  if(wallpaper)cut(layer,path)
  else if(surface){
   surface.style.clipPath=path?'path("'+path+'")':''
   surface.style.opacity=path?'1':'0'
  }
 }
 /** @param {()=>void} done */
 stop.reverse=(done,quick=false)=>{
  if(returning||stopped)return
  if(!position||!motion()||document.hidden){stop();done();return}
  returning=true
  if(frame!==undefined)cancelAnimationFrame(frame)
  layer.classList.remove('is-ready')
  const from=position,now=performance.now(),begin=quick?now:beat?.(now)??now
  // Pointer returns take the short path in time only. A click or focus
  // can still finish immediately, without waiting for a decorative frame.
  const length=quick?Math.min(from,240):from
  /** @param {number} now */
  function rewind(now){
   if(stopped)return
   const progress=Math.max(0,(now-begin)/length)
   if(progress>=1||document.hidden||!motion()){stop();done();return}
   seek(from*(1-progress))
   frame=requestAnimationFrame(rewind)
  }
  frame=requestAnimationFrame(rewind)
 }
 function start(){
  if(started||stopped)return
  started=true
  clearTimeout(timeout)
  const instant=!motion()
  /** @type {number|undefined} */
  let begin
  /** @param {number} now */
  function tick(now){
   if(stopped||returning)return
   begin??=beat?.(now)??now
   seek(instant?total:Math.min(total,now-begin))
   if(position>=total){
    layer.classList.add('is-ready')
    ready()
   }else frame=requestAnimationFrame(tick)
  }
  frame=requestAnimationFrame(tick)
 }
 function error(){
  if(stopped)return
  stop()
  failed()
 }
 if(wallpaper)start()
 else if(photos&&surface){
  timeout=setTimeout(error,12000)
  try{
   player=photos.live(surface,live.media,{onReady:start,onError:()=>queueMicrotask(error)})
   if(motion())player.play()
   else player.pause()
  }catch{queueMicrotask(error)}
 }else queueMicrotask(error)
 return stop
}

// One observer for configured grids. Only visible groups own an idle timer.
// No observers, timers or input handlers are installed on a static board.
/** @typedef {HTMLElement & {group:TileGroup}} LiveSection
 * @typedef {{section:LiveSection,live:TileMedia.Live,timer?:number,stop?:LiveStop}} LiveJob
 * @param {LiveBoard & {sections:LiveSection[],signal:AbortSignal,blocked:()=>boolean}} options
 * @returns {TileMedia.Watch}
 */
function watchLiveTileGroups({root,sections,photos,signal,motion,blocked}){
 /** @type {Map<Element,LiveJob>} */
 const jobs=new Map()
 const cut=tileWallpaperWindows(root)
 const scope=new AbortController()
 const events={capture:true,passive:true,signal:scope.signal}
 const reduced=matchMedia('(prefers-reduced-motion:reduce)')
 const forced=matchMedia('(forced-colors:active)')
 const opaque=matchMedia('(prefers-reduced-transparency:reduce)')
 const hover=matchMedia('(any-hover:hover)')
 let activity=performance.now(),touch=false
 // Timers, decoding and geometry measurement can straddle a frame. Align
 // nearby arrivals with the first RAF, but never hold up a ready group.
 let origin=-Infinity
 /** @param {number} now */
 function beat(now){
  if(now-origin>160)origin=now
  return origin
 }
 /** @param {TileMedia.Live} live */
 const allowed=live=>!scope.signal.aborted&&!document.hidden&&motion()&&!reduced.matches&&!forced.matches&&
  !(live.source==='wallpaper'&&opaque.matches)
 /** @param {LiveJob} job */
 function arm(job){
  const {section,live}=job
  if(!allowed(live))return
  const wait=live.idle*1000
  function start(){
   job.timer=undefined
   if(!allowed(live)||!section.isConnected)return
   const remaining=wait-(performance.now()-activity)
   if(remaining>1){job.timer=setTimeout(start,remaining);return}
   if(blocked()||hover.matches&&section.matches(':hover')||
      section.querySelector(':focus-visible,input:focus')){
    job.timer=setTimeout(start,wait)
    return
   }
   const geometry=liveTileGeometry(section)
   if(!geometry)return
   job.stop=paintLiveTiles({root,section,live,geometry,cut,photos,motion,beat,
    ready(){
     if(live.loop)job.timer=setTimeout(()=>reveal(job,false),live.hold*1000)
    },
    failed(){
     // Keep the original shortcuts available. A later interaction,
     // remount or scroll into view can retry a missing local asset.
     job.stop=undefined
    }})
  }
  job.timer=setTimeout(start,wait)
 }
 /** @param {LiveJob} job */
 function reset(job,restart=true){
  clearTimeout(job.timer)
  job.timer=undefined
  job.stop?.()
  job.stop=undefined
  if(restart)arm(job)
 }
 /** @param {LiveJob} job @param {boolean} quick */
 function reveal(job,quick){
  clearTimeout(job.timer)
  job.timer=undefined
  const stop=job.stop
  stop?.reverse(()=>{
   if(job.stop!==stop)return
   job.stop=undefined
   arm(job)
  },quick)
 }
 function interrupt(){
  activity=performance.now()
  // Waiting timers consult the latest timestamp themselves. Do not
  // recreate every visible timer on every frame of a fast scroll.
  for(const job of jobs.values()){
   if(job.stop||job.timer==null||!allowed(job.live))reset(job)
  }
 }
 const observer=new IntersectionObserver(entries=>{
  if(scope.signal.aborted)return
  for(const entry of entries){
   const section=/** @type {LiveSection|null} */ (entry.target.parentElement)
   if(!section)continue
   const job=jobs.get(section)
   // A grid merely touching the scrollport has no visible cells to animate.
   if(!entry.isIntersecting||!entry.intersectionRect.width||!entry.intersectionRect.height){
    if(job)reset(job,false)
    jobs.delete(section)
   }else if(!job&&section.group?.live){
    const next={section,live:section.group.live}
    jobs.set(section,next)
    arm(next)
   }
  }
 },{threshold:Number.EPSILON})
 for(const section of sections)if(section.lastElementChild)observer.observe(section.lastElementChild)
 /** @param {EventTarget|null} target */
 function jobAt(target){
  const section=target instanceof Element&&target.closest('.t-section')
  return section?jobs.get(section):undefined
 }
 /** @param {PointerEvent} e */
 function move(e){
  activity=performance.now()
  if(e.pointerType==='touch')return
  const job=jobAt(e.target)
  if(job?.stop)reveal(job,true)
 }
 // A touch screen has no hover. The first tap on a hidden group reveals
 // all its links and consumes only that tap. A second tap works normally.
 document.addEventListener('pointerdown',e=>{
  const job=jobAt(e.target)
  // During media preload the front still shows its real destination.
  // Only a tap on an actually transitioning or hidden grid needs a reveal.
  touch=e.pointerType==='touch'&&!!job?.stop&&e.target instanceof Element&&!!e.target.closest('.t-grid')&&
   !!job.section.querySelector('.t-live-front,.t-live-hidden')
  activity=performance.now()
  for(const current of jobs.values()){
   if(!current.stop)continue
   if(current===job&&!touch)reset(current)
   else reveal(current,true)
  }
  if(touch){e.preventDefault();e.stopImmediatePropagation()}
 },{capture:true,signal:scope.signal})
 document.addEventListener('click',e=>{
  if(!touch||!e.detail)return
  touch=false
  e.preventDefault()
  e.stopImmediatePropagation()
 },{capture:true,signal:scope.signal})
 for(const type of /** @type {const} */ (['pointermove','pointerover']))document.addEventListener(type,move,events)
 function restoreLinks(){
  activity=performance.now()
  for(const job of jobs.values())if(job.stop)reveal(job,true)
 }
 for(const type of ['keydown','focusin','contextmenu'])document.addEventListener(type,restoreLinks,events)
 for(const type of ['visibilitychange','close'])document.addEventListener(type,interrupt,events)
 for(const media of [reduced,forced,opaque])media.addEventListener('change',interrupt,events)
 function dispose(){
  scope.abort()
  observer.disconnect()
  for(const job of jobs.values())reset(job,false)
  jobs.clear()
  signal.removeEventListener('abort',dispose)
 }
 signal.addEventListener('abort',dispose,{once:true})
 return {interrupt,dispose}
}
