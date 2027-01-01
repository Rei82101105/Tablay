// Each mount owns one set of entering effects and at most one reversible
// exit. The catalog exposes only its visible elements and current surface.
function createTileMotion({root,scroller,board,catalog,motion,dismiss,signal}){
 // Opening Start expands around the screen center. Switching between the
 // two views within Start uses a separate bottom-up entrance.
 const entering=new Set()
 let folding,closingGrid
 function stopDisclosure(){
  if(!folding)return
  const {animation,grid,settled}=folding
  folding=closingGrid=null
  animation.cancel()
  grid.classList.remove('t-disclosing')
  grid.inert=false
  if(!signal.aborted&&grid.isConnected)settled()
 }
 function stopEntrance(){
  stopDisclosure()
  for(const animation of entering)animation.cancel()
  entering.clear()
 }
 // Transfer just the pressed element to the gesture before the scroll
 // surface settles everything else. It can be partway through a view switch.
 function holdEntrance(el){
  for(const a of entering)if(a.effect.target===el&&a.effect.getComputedTiming().progress!==null){
   entering.delete(a)
   a.pause()
   return a
  }
 }
 function track(animation){
  entering.add(animation)
  animation.onfinish=animation.oncancel=()=>entering.delete(animation)
 }
 // Commit synchronously and animate just the original grid. Never copy
 // icons, media or folder contents, or resize a many-screen surface per frame.
 function disclosure(section,commit,settled){
  const grid=section.lastElementChild,opening=grid.hidden
  const animate=motion()&&!document.hidden&&section.isConnected
  const interrupted=folding?.grid===grid
  const before=animate?grid.getBoundingClientRect().height:0
  stopEntrance()
  if(!animate)return commit()
  // The viewport measures the final positions. Keep the closing grid's
  // mounted rows for the short reveal, then allow normal eviction again.
  closingGrid=opening?null:grid
  let saved=false
  try{saved=commit()}finally{if(!saved)closingGrid=null}
  if(!saved||!grid.isConnected){closingGrid=null;return}
  const bounds=section.firstElementChild.getBoundingClientRect()
  const limit=Math.max(0,scroller.getBoundingClientRect().bottom-bounds.bottom)
  const from=Math.min(before,limit)
  const to=opening?Math.min(grid.getBoundingClientRect().height,limit):0
  if(!limit){closingGrid=null;settled();return}
  grid.classList.add('t-disclosing')
  grid.inert=!opening
  const duration=opening?UIMotion.time.move:UIMotion.time.exit
  const animation=grid.animate([{height:from+'px'},{height:to+'px'}],{
   id:'tile-disclosure',duration:interrupted?Math.round(duration*.8):duration,
   easing:'cubic-bezier(.2,.72,.24,1)',fill:'both'
  })
  folding={grid,animation,settled}
  const release=()=>{if(folding?.animation===animation)stopDisclosure()}
  animation.finished.then(release,release)
 }
 function enterView(opening=false){
  if(!motion())return
  const view=(opening?root:scroller).getBoundingClientRect(),visible=[]
  if(!view.height)return
  function queue(el){
   const r=el.getBoundingClientRect()
   if(r.top>=view.bottom)return false
   if(r.bottom>view.top){
    const row=Math.max(0,Math.min(1,(r.top+r.height/2-view.top)/view.height))
    visible.push([el,row,r])
   }
   return true
  }
  // Skip whole off-screen sections and stop reading long bookmark lists
  // after their last visible row. Tiles can be out of order within a grid.
  if(catalog.active)catalog.visitVisible(queue)
  else for(const column of board.children)for(const section of column.children){
   if(!section.group){queue(section);continue}
   if(!queue(section.firstElementChild))break
   for(const pin of section.lastElementChild.children)queue(pin)
  }
  // Fade in quickly while the last few pixels continue to settle.
  const frames=[
   {offset:0,transform:'translateY(40px)',easing:'cubic-bezier(.1,.9,.44,.98)'},
   {offset:0,opacity:0,easing:'cubic-bezier(0,0,.28,1)'},
   {offset:110/300,opacity:1},
   {offset:1,opacity:1,transform:'none'}
  ]
  for(const [el,row,r] of visible){
   let animation
   if(opening){
    // Only visible, already sourced images are needed on the first frame.
    for(const image of el.querySelectorAll('.t-mark img[src]')){
     image.loading='eager'
     image.decoding='sync'
    }
    // Use the same pivot for every tile. Lower rows have a head start,
    // so the bottom settles first without moving the rail or wallpaper.
    const origin=(view.left+view.width/2-r.left)+'px '+(view.top+view.height/2-r.top)+'px'
    animation=el.animate([
     {offset:0,transformOrigin:origin,transform:'scale(.937)',easing:'cubic-bezier(.215,.777,.395,.964)'},
     {offset:0,opacity:.45,easing:'cubic-bezier(.33,.66,.67,1)'},
     {offset:44/334,opacity:1},
     {offset:1,opacity:1,transformOrigin:origin,transform:'none'}
    ],{duration:334,delay:-125*row,fill:'backwards'})
   }else animation=el.animate(frames,{duration:300,delay:60*row,fill:'backwards'})
   track(animation)
  }
 }
 function enter(){
  stopEntrance()
  if(!catalog.active)enterView(true)
 }
 // Keep the real surface until the last frame. A second activation reverses
 // the same two effects and preserves the scroll position and open folder.
 let outgoing
 function clearExit(){
  if(!outgoing)return
  for(const a of outgoing)a.cancel()
  outgoing=null
  root.inert=false
 }
 function leave(){
  if(document.hidden||!motion())return
  if(!outgoing){
   dismiss()
   for(const a of entering)a.pause()
   const surface=catalog.surface
   const view=root.getBoundingClientRect(),r=surface.getBoundingClientRect()
   const origin=(view.left+view.width/2-r.left)+'px '+(view.top+view.height/2-r.top)+'px'
   const timing={duration:110,fill:'both'}
   outgoing=[
    root.animate([{opacity:1},{opacity:.98,offset:.22},{opacity:0}],timing),
    surface.animate([{transformOrigin:origin,transform:'none'},
     {transformOrigin:origin,transform:'scale(.967)'}],{...timing,easing:'cubic-bezier(.4,0,.84,.52)'})
   ]
  }else for(const a of outgoing){a.playbackRate=1;a.play()}
  root.inert=true
  return outgoing[0].finished.catch(()=>{})
 }
 function reopen(){
  if(!outgoing)return false
  root.inert=false
  for(const a of entering)a.play()
  const [fade]=outgoing
  if(!fade.currentTime)clearExit()
  else{
   for(const a of outgoing){a.playbackRate=-1;a.play()}
   fade.finished.then(()=>{
    if(outgoing?.[0]===fade&&fade.playbackRate<0)clearExit()
   },()=>{})
  }
  return true
 }
 // Finish in the current direction so leave or reopen still owns cleanup.
 function finishExit(){
  if(outgoing)for(const a of outgoing)a.finish()
 }
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden){stopDisclosure();finishExit()}
 },{signal})
 matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change',e=>{
  if(!e.matches)return
  stopEntrance()
  finishExit()
 },{signal})
 scroller.addEventListener('pointerdown',e=>{
  if(folding&&e.target.closest('.t-group-toggle')===folding.grid.parentElement?.disclosure)return
  stopEntrance()
 },{signal})
 signal.addEventListener('abort',stopEntrance,{once:true})
 return {enter,leave,reopen,stopEntrance,holdEntrance,enterView,disclosure,clearExit,stopDisclosure,
  get closingGrid(){return closingGrid}}
}

// The panel owns its height. Its visible children and the trigger share a
// separate reversible transition, independent of any simultaneous board slide.
function createTileFolderMotion(scroller,settle){
 const effects=new Set()
 function stop(preserve=false){
  const frames=new Map()
  // Read the whole interrupted frame before cancelling any child effects.
  if(preserve)for(const a of effects){
   const el=a.effect.target
   if(!el.isConnected||a.effect.getComputedTiming().progress===null)continue
   const {opacity,transform}=getComputedStyle(el)
   frames.set(el,{opacity,transform})
  }
  for(const a of effects)a.cancel()
  effects.clear()
  return frames
 }
 function play(trigger,panel,opening,cols,pitch,frames){
  const visible={transform:'none',opacity:1}
  const upward='cubic-bezier(.5,0,.85,.45)'
  function move(el,closed,open,duration,delay=0,easing=settle){
   if(!el)return
   const current=frames.get(el)
   const a=el.animate([current||(opening?closed:open),opening?open:closed],
    {duration,delay:current?0:delay,fill:'backwards',easing})
   effects.add(a)
   a.onfinish=a.oncancel=()=>effects.delete(a)
  }
  // Use the same vertical path in both directions. Keep the icon mosaic
  // inside the clipped tile, and return it as the children retract.
  move(trigger.querySelector('.is-folder'),visible,{transform:'translateY(120%)',opacity:0},
   opening?130:205,0,opening?'cubic-bezier(.65,0,.95,.35)':settle)
  for(const label of trigger.querySelectorAll('.t-label,.t-copy,.t-folder-symbol'))
   move(label,visible,{transform:'none',opacity:0},opening?65:120,opening?0:55)
  move(trigger.querySelector('.t-fold'),{transform:'translateY(-120%)',opacity:0},visible,
   opening?130:105,opening?240:0)
  function drop(el,offset,delay,duration,opacity=1){
   move(el,{transform:'translateY('+offset+')',opacity},visible,
    opening?duration:135,opening?delay:0,opening?settle:upward)
  }
  // Limit the stagger and the reverse motion to one screen of children.
  const grid=panel.lastElementChild,pins=grid.children
  const limit=Math.min(pins.length,cols*Math.ceil(scroller.clientHeight/(2*pitch)))
  for(let i=0;i<limit;i++){
   const cell=grid.cells.get(pins[i].entry)
   const col=cell?cell.x/2:i%cols
   const delay=92+(cols-1-col)*14
   if(cell?cell.y<2:i<cols)drop(pins[i],'calc(-100% - 36px)',delay,206)
   else drop(pins[i],'-30%',delay+36,180,0)
  }
  drop(panel.firstElementChild,'-100%',218,135)
 }
 return {stop,play}
}
