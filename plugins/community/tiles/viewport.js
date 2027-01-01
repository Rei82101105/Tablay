// Both lists share one scroller and one direction history. The board owns
// selection, drag and menu state through live getters. This module owns the
// measured tracks, mounted rows, and lookahead for local icons.
const windowThreshold=240
const listRowHeight=44
/**
 * TilePin, TileRect and TileGroup come from layout.js. A viewport retains
 * the entire plan even when the DOM contains only a few visible buttons.
 * @typedef {HTMLElement & {cellX?:number,cellY?:number,cellW?:number,cellH?:number}} TileNode
 * @typedef {TileNode & {entry:TilePin}} TileButton
 * @typedef {HTMLElement & {cells:TilePlan}} TileGrid
 * @typedef {{grid:TileGrid,trigger:TileButton,panel:HTMLElement}} TileExpansion
 * @typedef {{el:HTMLElement,ghost?:HTMLElement,source?:TileNode & {entry?:TilePin},
 *   p?:TilePin,target?:TileNode,drop?:{grid?:TileGrid,join?:HTMLElement,cells?:TilePlan}|null}} TileGesture
 * @typedef {{grid:TileGrid,g:TileGroup|null,rows:TilePin[],fixed:TilePin[],height:number,tallest:number,
 *   start?:number,cut?:number,first?:number,end?:number,empty?:boolean,nextRow?:number}} TileWindow
 * @typedef {{label:string,site:{uid:string,name:string,url:string}}} TileListEntry
 * @typedef {HTMLElement & {entries:TileListEntry[],live:Map<number,HTMLElement>,start?:number,nextRow?:number}} TileListBlock
 * @typedef {object} TileView
 * @property {HTMLElement} scroller
 * @property {number} gap
 * @property {number} pitch
 * @property {boolean} catalog
 * @property {TileExpansion|null} expanded
 * @property {TileGesture|null} dragging
 * @property {Element|null} menuOwner
 * @property {HTMLElement|null} [closingGrid] Retain mounted rows only while the original grid closes.
 * @property {{prime?:(uid:string)=>void}} drawIcon
 * @property {(grid:TileGrid,group:TileGroup|null,pin:TilePin,reuse?:TileButton)=>TileButton} buildPin
 * @property {(block:TileListBlock,row:TileListEntry)=>HTMLElement} buildRow
 */
/** @param {TileNode} el @param {TileRect} r */
function positionTile(el,r,row=r.y){
 if(el.cellX!==r.x||el.cellW!==r.w){
  el.style.gridColumn=(r.x+1)+' / span '+r.w
  el.cellX=r.x;el.cellW=r.w
 }
 if(el.cellY!==row||el.cellH!==r.h){
  el.style.gridRow=(row+1)+' / span '+r.h
  el.cellY=row;el.cellH=r.h
 }
}
// Reorder only the children that moved. Recreating the whole board on a
// drop would put every asynchronous site icon back into its loading state.
/** @param {Element} parent @param {Element[]} nodes */
function arrange(parent,nodes){
 let next=parent.firstElementChild
 for(const el of nodes){
  if(next===el)next=next.nextElementSibling
  else parent.insertBefore(el,next)
 }
 while(next){
  const after=next.nextElementSibling
  next.remove()
  next=after
 }
}

// A single folder can contain an entire import. Search for the first
// overlapping track instead of scanning thousands of pins per tick.
/** @param {TileWindow} window @param {number} track */
function firstIndex({rows,grid},track){
 let lo=0,hi=rows.length
 while(lo<hi){
  const mid=(lo+hi)>>>1
  if(grid.cells.get(rows[mid]).y<track)lo=mid+1
  else hi=mid
 }
 return lo
}

/** @param {TileView} view */
function createTileViewport(view){
 const {scroller,gap,drawIcon,buildPin,buildRow}=view
 let measuredHeight=0
 // Coordinates belong to the model, not to the mounted buttons. Keep all
 // tracks available for hit-testing, including full off-screen groups.
 /** @type {Map<TileGrid,TileWindow>} */
 const windows=new Map()
 let lastViewport=0
 function paintRange(){
  const h=scroller.clientHeight,margin=Math.max(164,Math.min(380,h*.26))
  const y=scroller.scrollTop,delta=y-lastViewport
  lastViewport=y
  return [y-margin,y+h+margin,Math.abs(delta)<h*.45?Math.sign(delta):0]
 }
 /** @param {HTMLElement} el */
 function contentTop(el){
  // Ignore transforms from opening Start and FLIP animations.
  /** @param {HTMLElement|null} node */
  const offset=node=>{
   let y=0
   for(;node;node=/** @type {HTMLElement|null} */ (node.offsetParent))y+=node.offsetTop
   return y
  }
  return offset(el)-offset(scroller)
 }
 /** @param {TileGrid} grid @param {TileGroup|null} g */
 function registerGrid(grid,g){
  const rows=[...grid.cells.keys()].sort((a,b)=>{
   const u=grid.cells.get(a),v=grid.cells.get(b)
   return u.y-v.y||u.x-v.x
  })
  let height=0,tallest=1
  const fixed=[]
  for(const pin of rows){
   const r=grid.cells.get(pin)
   height=Math.max(height,r.y+r.h)
   tallest=Math.max(tallest,r.h)
   if(pin.card)fixed.push(pin)
  }
  // Empty grids must reserve their height before measuring visible rows.
  grid.style.minHeight='calc('+height+' * (var(--step) + var(--gap)) - var(--gap))'
  windows.set(grid,{grid,g,rows,height,tallest,fixed})
 }

 // Keep the tracks and visible buttons untouched. Read all positions
 // before detaching anything so trimming a long board needs one layout.
 /** @param {(button:TileButton)=>boolean} [visible] */
 function releasePins(visible){
  const focus=document.activeElement,trigger=view.expanded?.trigger
  const removed=[]
  for(const part of windows.values()){
   for(const b of /** @type {HTMLCollectionOf<TileButton>} */ (part.grid.children)){
    if(!b.entry||b.entry.card||b===trigger||b.contains(focus)||visible?.(b))continue
    // A refill can use the measured start even when scrollTop didn't change.
    part.first=undefined
    removed.push(b)
   }
  }
  for(const b of removed)b.remove()
  return removed.length>0
 }

 /**
  * @param {boolean} [measure]
  * @param {ReadonlyMap<TilePin,TileButton>} [reuse]
  * @param {string} [folderUid] Mount a folder trigger for this pass while restoring a panel or focus.
  */
 function windowPins(measure=false,reuse,folderUid){
  if(!windows.size||view.catalog||!view.pitch)return
  const {pitch,expanded,dragging,menuOwner,closingGrid}=view
  const [top,bottom,direction]=paintRange()
  if(measure){
   measuredHeight=scroller.clientHeight
   // Retain logical tracks, but don't mount offscreen links in a folded group.
   for(const part of windows.values())part.start=part.grid.hidden?Infinity:contentTop(part.grid)
  }
  const open=expanded&&windows.get(expanded.grid)
  const fold=open&&expanded?expanded.panel.offsetHeight+gap:0
  for(const part of windows.values()){
   if(part.start===undefined||part.grid===closingGrid)continue
   const {grid,g,rows,height,tallest,fixed,start}=part
   const cut=part===open?part.cut??Infinity:Infinity
   /** @param {number} y */
   function rowAt(y){
    const local=y-start
    return (local-Math.min(fold,Math.max(0,local-cut*pitch)))/pitch
   }
   const first=Math.max(0,Math.floor(rowAt(top))-tallest+1)
   const end=Math.min(height,Math.ceil(rowAt(bottom)))
   // Read only local artwork for the next three square rows. This does not
   // mount buttons, probe websites, or chase a large scrollbar jump.
   if(direction&&!measure&&drawIcon.prime){
    const edge=direction>0?end:first
    const a=direction>0?edge:edge-6,z=direction>0?edge+6:edge
    if(a<height&&z>0&&part.nextRow!==edge){
     part.nextRow=edge
     for(let i=firstIndex(part,a);i<rows.length&&grid.cells.get(rows[i]).y<z;i++){
      const {uid}=rows[i]
      if(uid!==undefined)drawIcon.prime(uid)
     }
    }
   }
   const trigger=folderUid&&!grid.hidden&&(!expanded||grid===expanded.panel.lastElementChild)&&
    rows.find(pin=>pin.uid===folderUid)
   if(!measure&&!trigger&&(part.first===first&&part.end===end||first>=end&&part.empty))continue
   part.first=first;part.end=end;part.empty=first>=end
   const wanted=new Set(fixed)
   if(trigger)wanted.add(trigger)
   if(first<end){
    for(let i=firstIndex(part,first);i<rows.length&&grid.cells.get(rows[i]).y<end;i++)wanted.add(rows[i])
   }
   if(!wanted.size&&!grid.childElementCount)continue
   /** @type {Map<TilePin,TileButton>} */
   const live=new Map()
   for(const b of /** @type {TileButton[]} */ ([...grid.children]))if(b.entry){
    if(!reuse&&grid.cells.has(b.entry)&&(b===expanded?.trigger||b===dragging?.el||
      b===dragging?.drop?.join||b===menuOwner||b.contains(document.activeElement)))wanted.add(b.entry)
    if(wanted.has(b.entry))live.set(b.entry,b)
    else b.remove()
   }
   const buttons=[]
   for(const pin of wanted){
    let b=live.get(pin)
    if(reuse||!b)b=buildPin(grid,g,pin,reuse?.get(pin))
    buttons.push(b)
   }
   buttons.sort((a,b)=>{
    const u=grid.cells.get(a.entry),v=grid.cells.get(b.entry)
    return u.y-v.y||u.x-v.x
   })
   if(!dragging?.ghost){
    if(part===open&&expanded)
     /** @type {HTMLElement[]} */ (buttons).splice(buttons.indexOf(expanded.trigger)+1,0,expanded.panel)
    arrange(grid,buttons)
   }
   const preview=dragging?.drop?.grid===grid&&dragging.drop.cells
   positionGrid(grid,preview||grid.cells,dragging?.source,preview?dragging:undefined)
  }
 }

 // Keep CSS row numbers bounded, too. A tall folder may span thousands of
 // tracks. Only materialise runs occupied by a visible tile, the keyboard
 // anchor, or the drop preview. A gap is exactly one equivalent length.
 /** @param {TileGrid} grid @param {[TileNode,TileRect][]} positions @param {number} height @param {number} cut */
 function compactTracks(grid,positions,height,cut){
  /** @type {Set<number>} */
  const used=new Set()
  for(const [,r] of positions)for(let y=r.y;y<r.y+r.h;y++)used.add(y)
  const rows=[...used].sort((a,b)=>a-b)
  /** @type {Map<number,number>} */
  const index=new Map()
  /** @type {string[]} */
  const parts=[]
  let next=0,line=0
  /** @param {number} end */
  function gapTo(end){
   if(end<=next)return
   parts.push('calc('+(end-next)+' * (var(--step) + var(--gap)) - var(--gap))')
   line++;next=end
  }
  function insertPanel(){
   gapTo(cut)
   parts.push('auto')
   if(view.expanded)view.expanded.panel.style.gridRow=String(++line)
  }
  let panel=false
  for(let i=0;i<rows.length;){
   if(!panel&&rows[i]>=cut){insertPanel();panel=true}
   gapTo(rows[i])
   const start=i
   do{
    index.set(rows[i++],line++)
    next++
   }while(rows[i]===next&&next!==cut)
   parts.push('repeat('+(i-start)+',var(--step))')
  }
  if(!panel&&Number.isFinite(cut))insertPanel()
  gapTo(height)
  grid.style.gridTemplateRows=parts.join(' ')
  return index
 }
 /** @param {TileGrid} grid @param {TilePlan} [cells] @param {TileGesture['source']} [source] @param {TileGesture|null} [drag] */
 function positionGrid(grid,cells=grid.cells,source,drag){
  const part=windows.get(grid),expanded=view.expanded
  const compact=part&&part.height>240
  let row=Infinity
  if(expanded?.grid===grid){
   // Keep a real track below the folder even during collision previews.
   // A large tile can bridge the cut into another row with a second tall tile.
   const {trigger,panel}=expanded
   const slot=(trigger===source?grid.cells:cells).get(trigger.entry)
   row=slot.y+slot.h
   const ordered=part&&cells===grid.cells?part.rows:[...cells.keys()].sort((a,b)=>cells.get(a).y-cells.get(b).y)
   for(const pin of ordered){
    const r=cells.get(pin)
    if(r.y>=row)break
    row=Math.max(row,r.y+r.h)
   }
   if(part)part.cut=row
   if(!compact){
    const below=part?part.height-row:0
    grid.style.gridTemplateRows='repeat('+row+',var(--step)) auto'+(below>0?' repeat('+below+',var(--step))':'')
    panel.style.gridRow=String(row+1)
   }
  }
  /** @type {[TileNode,TileRect][]} */
  const positions=[]
  for(const el of /** @type {HTMLCollectionOf<TileButton>} */ (grid.children))if(el.entry&&el!==source)
   positions.push([el,cells.get(el.entry)])
  if(drag?.target&&drag.p)positions.push([drag.target,cells.get(drag.p)])
  if(compact&&source?.parentElement===grid&&source.entry)
   positions.push([source,grid.cells.get(source.entry)])
  const tracks=compact&&compactTracks(grid,positions,part.height,row)
  for(const [el,r] of positions){
   positionTile(el,r,tracks?tracks.get(r.y):r.y+(r.y>=row?1:0))
  }
 }

 // Keep the letter headers and the exact height of each block. The index,
 // keyboard search and the scrollbar still refer to the full directory.
 /** @param {ReadonlyMap<string,HTMLElement>} headings @param {number} listSize @param {number} cols */
 function windowList(headings,listSize,cols,measure=false){
  if(!listSize||!measure&&listSize<=windowThreshold)return
  const [top,bottom,direction]=paintRange()
  const blocks=[...headings.values()].map(h=>/** @type {TileListBlock} */ (h.nextElementSibling))
  if(measure)for(const block of blocks)block.start=contentTop(block)
  for(const block of blocks){
   if(block.start===undefined)continue
   const rows=block.entries
   const start=listSize<=windowThreshold?0:Math.max(0,Math.floor((top-block.start)/listRowHeight)*cols)
   const end=listSize<=windowThreshold?rows.length:Math.min(rows.length,Math.ceil((bottom-block.start)/listRowHeight)*cols)
   if(direction&&!measure&&listSize>windowThreshold&&drawIcon.prime){
    const edge=direction>0?end:start
    if(block.nextRow!==edge){
     block.nextRow=edge
     const a=Math.max(0,direction>0?edge:edge-6*cols),z=Math.min(rows.length,direction>0?edge+6*cols:edge)
     for(let i=a;i<z;i++)drawIcon.prime(rows[i].site.uid)
    }
   }
   const nodes=[]
   for(let i=start;i<end;i++){
    const row=rows[i]
    let b=block.live.get(i)
    if(!b){
     b=buildRow(block,row)
     block.live.set(i,b)
    }
    nodes.push(b)
   }
   for(const [i,b] of block.live)if(i<start||i>=end){
    if(b===document.activeElement||b===view.menuOwner){
     if(i<start)nodes.unshift(b)
     else nodes.push(b)
    }else block.live.delete(i)
   }
   if(measure||nodes.length||block.childElementCount){
    for(const [i,b] of block.live){
     // Absolute rows still use the grid's real column tracks. Some engines
     // clamp grid line numbers, even when most of the rows are unmounted.
     if(listSize>windowThreshold){
      b.style.position='absolute'
      b.style.insetInline='0'
      b.style.top=Math.floor(i/cols)*listRowHeight+'px'
     }else b.style.gridRow=String(1+Math.floor(i/cols))
     b.style.gridColumn=String(1+i%cols)
    }
    arrange(block,nodes)
   }
  }
 }

 function atEnd(){
  // The resize observer runs after the viewport changes but before we
  // rebuild the columns. At the end of a long board a preserved pixel
  // offset alone can put the reader thousands of entries away.
  return windows.size&&scroller.scrollTop>0&&
   scroller.scrollTop+Math.max(scroller.clientHeight,measuredHeight)>=scroller.scrollHeight-1
 }
 return {registerGrid,positionGrid,windowPins,windowList,releasePins,atEnd,
  hasGrid:/** @param {TileGrid} grid */ grid=>windows.has(grid),
  removeGrid:/** @param {TileGrid} grid */ grid=>windows.delete(grid),clear:()=>windows.clear()}
}
