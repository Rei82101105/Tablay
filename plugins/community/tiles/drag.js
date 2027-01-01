// A gesture owns its preview, pointer capture and timers. The board supplies
// live geometry, handles the context menu, and commits only a completed drop.
function createTileDrag(view){
 const {root,board,scroller,signal,motion,settle,viewport,gap,laneMetrics,measure}=view
 const {positionGrid,windowPins}=viewport
 let dragging=null
 // Track the actual on-screen positions, including unfinished slides. A
 // new preview can interrupt an old one without snapping back for a frame.
 function watchedPins(section,watch){
  const grid=section.lastElementChild,expanded=view.expanded
  if(expanded?.grid===grid&&watch.has(expanded.panel.lastElementChild))
   return [...grid.children,...expanded.panel.lastElementChild.children]
  return grid.children
 }
 function positions(watch){
  if(!motion())return
  const boxes=new Map()
  for(const section of board.querySelectorAll('.t-section')){
   if(section.classList.contains('dragging'))continue
   const r=section.getBoundingClientRect()
   boxes.set(section.group,r)
   if(watch.has(section.group)){
    for(const b of watchedPins(section,watch))if(b.entry)boxes.set(b.entry,b.getBoundingClientRect())
   }
  }
  return boxes
 }
 // A 130px shift in the reference travels ~55px in the first 42ms,
 // ~91px at 83ms, and then eases into the remaining distance.
 const drift={duration:300,easing:'cubic-bezier(.2,.65,.3,1)'}
 function slideFrom(boxes,watch,landing){
  if(!boxes)return
  const sections=board.querySelectorAll('.t-section')
  // Horizontal movement in an open row must not repeatedly restart the
  // animation moving the next group down. Compare positions without transforms.
  const continuing=new Set(),cancel=[]
  function inspect(el){
   const a=el.slide
   if(!a||a.playState==='idle'||a.playState==='finished')return
   if(a.parent===el.parentElement&&a.left===el.offsetLeft&&a.top===el.offsetTop&&
      a.column===el.parentElement.offsetLeft)continuing.add(el)
   else cancel.push(a)
  }
  for(const section of sections){
   inspect(section)
   if(watch.has(section.group))for(const b of watchedPins(section,watch))inspect(b)
  }
  for(const a of cancel)a.cancel()
  // A section absorbs the movement of its whole column. Animate only
  // each pin's remaining offset inside that section. Batch reads and writes.
  const moves=[]
  function move(el,x,y){
   if(Math.abs(x)<.5&&Math.abs(y)<.5)return
   moves.push([el,x,y,{parent:el.parentElement,left:el.offsetLeft,top:el.offsetTop,column:el.parentElement.offsetLeft}])
  }
  for(const section of sections){
   if(section.classList.contains('dragging'))continue
   const r=section.getBoundingClientRect(),prev=boxes.get(section.group)
   const dx=prev?prev.x-r.x:0,dy=prev?prev.y-r.y:0
   if(prev&&!continuing.has(section))move(section,dx,dy)
   if(!watch.has(section.group))continue
   for(const b of watchedPins(section,watch)){
    const from=boxes.get(b.entry)
    if(!from||continuing.has(b)||b.classList.contains('dragging'))continue
    const to=b.getBoundingClientRect()
    move(b,from.x-to.x-dx,from.y-to.y-dy)
   }
  }
  for(const [el,x,y,layout] of moves){
   const frames=[{translate:x+'px '+y+'px'},{translate:'0 0'}]
   // A returning item can cross another lane. Keep it above the neighbours
   // until it lands, including for the next pointer hit.
   if(landing&&(el.entry===landing||el.group===landing))for(const frame of frames)frame.zIndex=1
   const a=el.animate(frames,drift)
   el.slide=Object.assign(a,layout)
   a.onfinish=a.oncancel=()=>{if(el.slide===a)el.slide=null}
  }
 }

 function bindDrag(el,g,p,nested){
  el.onpointerdown=e=>{
   if(!e.isPrimary||e.button!==0||dragging)return
   // Empty search tiles can be grabbed even in the middle. Keep native
   // selection on populated fields and let the submit button handle clicks.
   if(p?.card&&!view.editing&&e.target.closest('.t-query button,input:not(:placeholder-shown)'))return
   const touch=e.pointerType==='touch'
   // A returning tile or its group may still be moving during the 7px
   // threshold. Take the grab point now, before the slide can advance.
   const handle=p?el:el.parentElement
   const rect=handle.getBoundingClientRect()
   const d=dragging={el,g,p,id:e.pointerId,x:e.clientX,y:e.clientY,
    grabX:(e.clientX-rect.left)/rect.width,grabY:(e.clientY-rect.top)/rect.height,
    entrance:view.holdEntrance(handle)}
   for(const a of [el.slide,el.closest('.t-section').slide])if(a?.playState==='running'){
    d.paused??=[]
    d.paused.push(a)
    a.pause()
   }
   if(nested)d.inner={grid:nested,folder:view.folder,trigger:view.expanded.trigger}
   if(touch&&!view.editing&&p)d.timer=setTimeout(()=>{
    if(dragging!==d)return
    d.hold=true
    view.hold(el,g,p,nested)
   },420)
   el.setPointerCapture(d.id)
  }
 }
 // Measure once, with the lifted group collapsed. Hit testing follows this
 // map, not animated elements moving back and forth under the pointer.
 function measureDrop(d){
  const {expanded,pitch,cols}=view
  d.cols=cols
  d.gap=gap
  const scroll=scroller.scrollTop
  d.bounds=scroller.getBoundingClientRect()
  d.lanes=[...board.children].map((column,index)=>{
   const {x,y,width}=column.getBoundingClientRect()
   const slots=[]
   for(const section of column.children){
    if(section===d.source)continue
    const grid=section.lastElementChild
    if(grid.hidden){
     const head=section.firstElementChild.getBoundingClientRect()
     slots.push({section,grid,top:head.bottom+scroll,bottom:head.bottom+scroll,folded:true})
     continue
    }
    const rect=grid.getBoundingClientRect()
    const panel=expanded?.grid===grid?expanded.panel.getBoundingClientRect():null
    const fold=panel&&{top:panel.top+scroll,bottom:panel.bottom+scroll,height:panel.height+gap}
    const rows=Math.round((rect.height+gap-(fold?.height||0))/pitch)
    let targets=[]
    if(d.p&&!d.p.card&&!d.source.site?.items)targets=viewport.hasGrid(grid)?null:joinTargets(grid,d)
    slots.push({section,grid,top:rect.top+scroll,bottom:rect.bottom+scroll,fold,rows,targets})
   }
   return {column,index,x,width,top:y+scroll,slots}
  })
  const count=d.lanes.length
  const more=laneMetrics(count+1)
  d.pitch=pitch
  // A preview spacer, displaced neighbours and the drag-only footer can all
  // increase scrollHeight. Stop auto-scroll relative to the resting rows so
  // the last row stays reachable even in a short window. Leave room below
  // it for an append or new group, and don't limit manual wheel scrolling.
  const end=d.lanes.reduce((last,lane)=>Math.max(last,lane.slots.at(-1)?.bottom||lane.top),0)
  d.scrollEnd=end+Math.min(d.bounds.height/2,2*pitch+40)-d.bounds.bottom
  if(d.inner){
   const inner=d.inner,rect=inner.grid.getBoundingClientRect()
   inner.lane=d.lanes.find(l=>l.column.contains(inner.grid))
   inner.top=rect.top+scroll;inner.bottom=rect.bottom+scroll
   inner.rows=Math.round((rect.height+gap)/pitch)
   // A new row is useful only if the previous row would still contain a tile.
   inner.extend=[...inner.grid.cells].some(([p,r])=>p!==d.p&&r.y+r.h===inner.rows)
  }
  if(more.count<=count||count>=128)return
  const {w,space,width}=more
  const origin=board.getBoundingClientRect().left+(width-more.count*w-count*space)/2
  d.edges=[0,count].map(index=>{
   const column=document.createElement('div')
   column.className='t-column'
   return {index,column,extra:more,x:origin+index*(w+space),width:w,slots:[]}
  })
 }
 // Preview a real additional column only when the pointer reaches unused
 // side space. Its width and origin match the final centred board.
 function showEdge(previous,lane){
  if(previous===lane)return
  if(previous?.extra)previous.column.remove()
  if(lane?.extra){
   if(lane.index)board.append(lane.column)
   else board.prepend(lane.column)
   measure(lane.extra)
  }else if(previous?.extra)measure()
 }
 function restoreDrop(drop){
  if(!drop?.grid||drop.join)return
  positionGrid(drop.grid)
 }
 function previewDrop(d,drop){
  const old=d.drop
  if(drop?.join&&old?.join===drop.join)return
  if(old===drop||old&&drop&&old.grid===drop.grid&&old.next===drop.next&&
    old.lane===drop.lane&&old.x===drop.x&&old.y===drop.y&&old.join===drop.join)return
  // Crossing between merge targets only changes their highlight. It must
  // neither reposition a grid nor measure the board on each pointer move.
  if(!d.lifted&&(!old||old.join)&&(!drop||drop.join)){
   old?.join?.classList.remove('t-join')
   drop?.join?.classList.add('t-join')
   d.drop=drop
   return
  }
  if(old&&drop&&!old.grid&&!drop.grid&&old.lane===drop.lane&&old.next===drop.next){
   d.drop=drop
   return
  }
  const watch=new Set([old?.grid?.parentElement.group,drop?.grid?.parentElement.group])
  if(d.inner){watch.add(d.g);watch.add(d.inner.grid)}
  const before=d.lifted||positions(watch)
  d.lifted=null
  d.drop=drop
  if(old?.grid!==drop?.grid||drop?.join)restoreDrop(old)
  old?.join?.classList.remove('t-join')
  d.spacer.remove()
  if(!drop?.grid||drop.join)d.target.remove()
  showEdge(old?.lane,drop?.lane)
  if(drop?.join){
   drop.join.classList.add('t-join')
  }else if(drop?.grid){
   const {grid,x,y}=drop,cols=d.cols
   const target={x,y,...footprint(d.p.size,cols)}
   drop.cells=closeEmptyRows(makeRoom(grid.cells,d.p,target,cols))
   positionGrid(grid,drop.cells,d.source,d)
   if(d.target.parentElement!==grid)grid.append(d.target)
  }else if(drop){
   drop.lane.column.insertBefore(d.spacer,drop.next||null)
   d.markerTop=d.spacer.getBoundingClientRect().top+scroller.scrollTop+6
  }
  slideFrom(before,watch)
 }
 function aim(d,x,y,immediate=false){
  d.px=x;d.py=y
  const scroll=scroller.scrollTop
  d.ghost.style.translate=(x-d.dx)+'px '+(y-d.dy)+'px'
  const drop=findDrop(d,x,y,scroll)
  // Let the pointer cross an occupied edge before displacing the row.
  // Only the displacement waits. The drag and the release never do.
  const pending=d.pending
  if(!immediate&&drop?.grid&&!drop.join&&!drop.inside&&!drop.append&&
     !d.p.card&&!d.source.site?.items&&
     (d.drop?.grid!==drop.grid||d.drop.x!==drop.x||d.drop.y!==drop.y)){
   if(pending&&pending.grid===drop.grid&&pending.x===drop.x&&pending.y===drop.y)return
   const area={x:drop.x,y:drop.y,...footprint(d.p.size,d.cols)}
   for(const [pin,cell] of drop.grid.cells)if(pin!==d.p&&!pin.card&&overlaps(area,cell)){
    clearTimeout(d.wait)
    d.pending=drop
    d.wait=setTimeout(()=>{
     if(dragging===d&&d.pending===drop)aim(d,d.px,d.py,true)
    },80)
    if(d.drop?.join||d.drop?.grid!==drop.grid)previewDrop(d,null)
    d.bar.hidden=true
    return
   }
  }
  clearTimeout(d.wait)
  d.pending=null
  previewDrop(d,drop)
  d.bar.hidden=!d.drop||!!d.drop.grid
  if(d.bar.hidden)return
  const {lane}=d.drop,markerHeight=32
  d.bar.style.left=lane.x+'px'
  d.bar.style.width=lane.width+'px'
  const y0=d.markerTop-scroll
  const top=Math.max(0,Math.min(y0,innerHeight-markerHeight))
  d.bar.style.top=top+'px'
 }
 function lift(d){
  view.dismiss()
  d.entrance?.cancel()
  const src=d.source=d.p?d.el:d.el.closest('.t-section')
  const rect=(d.p?src:src.firstElementChild).getBoundingClientRect()
  d.dx=d.grabX*rect.width
  d.dy=d.grabY*rect.height
  const moving=[]
  for(const section of board.querySelectorAll('.t-section'))if(section.slide)moving.push(section.slide)
  const before=(!d.p||moving.length||view.expanded?.animation)&&positions(new Set())
  view.settleFolder()
  for(const a of moving)a.cancel()
  const height=board.offsetHeight
  if(d.p){
   src.slide?.cancel()
   d.ghost=src.cloneNode(!!d.p.card)
   if(!d.p.card){
    d.mark=src.querySelector('.t-mark')
    d.ghost.append(d.mark)
    const folderIcon=src.querySelector('.t-folder-symbol')
    if(folderIcon)d.ghost.append(folderIcon.cloneNode(true))
    const label=src.querySelector('.t-label,.t-copy')
    if(label)d.ghost.append(label.cloneNode(true))
   }
   if(src===view.expanded?.trigger)d.ghost.setAttribute('aria-expanded','false')
   d.ghost.classList.add('t-ghost')
   if(src.closest('.t-book-group'))d.ghost.classList.add('t-ghost-book')
   root.append(d.ghost)
  }else{
   d.ghost=make('div','t-ghost t-group-ghost',root)
   if(src.classList.contains('t-book-group'))d.ghost.classList.add('t-ghost-book')
   make('span','',d.ghost).textContent=d.g.name
   make('i','t-grip',d.ghost)
   if(motion())d.ghost.animate([{opacity:.65},{opacity:1}],{duration:100,easing:settle})
  }
  d.ghost.style.width=rect.width+'px'
  d.ghost.style.height=rect.height+'px'
  d.ghost.inert=true
  d.bar=make('div','t-drop-bar',root)
  d.bar.setAttribute('aria-hidden','true')
  d.target=document.createElement('div')
  d.target.className='t-target'
  d.target.setAttribute('aria-hidden','true')
  d.spacer=document.createElement('div')
  d.spacer.className='t-spacer'
  d.spacer.setAttribute('aria-hidden','true')
  board.style.minHeight=height+'px'
  src.classList.add('dragging')
  board.classList.add('t-moving')
  measureDrop(d)
  // Collapsing a group and inserting the first placeholder share a frame.
  // Animate that visible result once, without an intermediate empty lane.
  if(!d.p)d.lifted=before
  else if(before)slideFrom(before,new Set())
 }
 function scrollDrag(d,time){
  d.frame=0
  if(dragging!==d||!d.ghost)return
  const edge=52
  const speed=Math.max(0,d.py-d.bounds.bottom+edge)-Math.max(0,d.bounds.top+edge-d.py)
  if(!speed)return
  const prev=scroller.scrollTop
  if(speed>0&&prev>=d.scrollEnd)return
  const ms=Math.min(32,time-(d.last||time-16))
  d.last=time
  const step=Math.max(1,Math.min(1,Math.abs(speed)/edge)*ms)
  scroller.scrollTop=speed>0?Math.min(d.scrollEnd,prev+step):prev-step
  if(prev===scroller.scrollTop)return
  aim(d,d.px,d.py)
  d.frame=requestAnimationFrame(t=>scrollDrag(d,t))
 }
 root.onpointermove=e=>{
  const d=dragging
  if(!d||d.id!==e.pointerId)return
  const x=e.clientX,y=e.clientY
  if(!d.ghost){
   if(Math.hypot(d.x-x,d.y-y)<7)return
   clearTimeout(d.timer)
   if(e.pointerType==='touch'&&!view.editing&&d.p&&!d.hold)return cancel()
   lift(d)
  }
  aim(d,x,y)
  if(!d.frame&&(y<d.bounds.top+52||y>d.bounds.bottom-52)){
   d.last=0
   d.frame=requestAnimationFrame(t=>scrollDrag(d,t))
  }
 }
 scroller.addEventListener('scroll',()=>{
  if(dragging?.ghost)aim(dragging,dragging.px,dragging.py)
 },{signal})

 function finish(d,commit){
  dragging=null
  clearTimeout(d.timer)
  clearTimeout(d.wait)
  cancelAnimationFrame(d.frame)
  if(d.el.hasPointerCapture(d.id))d.el.releasePointerCapture(d.id)
  if(d.ghost||d.hold)view.skipClick()
  if(!d.ghost){
   d.entrance?.cancel()
   for(const a of d.paused||[])if(a.playState==='paused')a.play()
   return
  }
  const drop=d.drop,dest=drop?.grid?.parentElement.group
  const watch=new Set([d.g,dest])
  if(d.inner)watch.add(d.inner.grid)
  const before=positions(watch)
  before?.set(d.p||d.g,d.ghost.getBoundingClientRect())
  restoreDrop(drop)
  drop?.join?.classList.remove('t-join')
  if(commit&&drop?.join)view.prepareFolder(d,drop.join)
  if(d.mark)d.source.prepend(d.mark)
  d.source.classList.remove('dragging')
  d.ghost.remove()
  d.target.remove()
  d.spacer.remove()
  showEdge(drop?.lane,null)
  d.bar.remove()
  board.classList.remove('t-moving')
  board.style.minHeight=''
  const entry=commit&&drop?view.commitDrop(d,drop,dest,watch):null
  if(commit&&drop&&!signal.aborted){
   // Crossing from a long lane to a short one can put the destination
   // above the viewport. Keep the released tile (or group title) in view.
   const landed=entry?[...board.querySelectorAll('.t-grid > .t-pin')].find(el=>el.entry===entry):
    [...board.querySelectorAll('.t-section')].find(el=>el.group===d.g)?.firstElementChild
   if(landed){
    const r=landed.getBoundingClientRect()
    if(r.top<d.bounds.top||r.bottom>d.bounds.bottom)scroller.scrollTop+=r.top<d.bounds.top?
     r.top-d.bounds.top-8:r.bottom-d.bounds.bottom+8
   }
  }
  if(!signal.aborted){
   windowPins(true)
   slideFrom(before,watch,d.p||d.g)
  }
 }
 function cancel(){
  if(dragging)finish(dragging,false)
 }
 root.onpointerup=e=>{
  const d=dragging
  if(!d||d.id!==e.pointerId)return
  if(d.ghost)aim(d,e.clientX,e.clientY,true)
  finish(d,true)
 }
 root.onpointercancel=root.onlostpointercapture=e=>{if(dragging?.id===e.pointerId)cancel()}
 window.addEventListener('blur',cancel,{signal})
 return {bindDrag,cancel,positions,slideFrom,get current(){return dragging}}
}
