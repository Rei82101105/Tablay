// @ts-check
// The gesture takes one set of measurements. Drop results refer to the same
// lanes, sections and live buttons used by the preview and commit in drag.js.
/**
 * @typedef {TileButton & {site:Pick<TileItem,'uid'>}} TileJoinButton
 * @typedef {TileJoinButton|(Element & {site?:undefined})} TileDropChild
 * @typedef {{children:HTMLCollectionOf<TileDropChild>} & TileGrid} TileDropGrid
 * @typedef {HTMLElement & {group:TileGroup}} TileDropSection
 * @typedef {{section:TileDropSection,grid:TileDropGrid,top:number,bottom:number} & (
 *   {folded:true,rows?:never,targets?:never,fold?:never} |
 *   {folded?:false,rows:number,targets:TileJoinButton[]|null,fold?:{top:number,bottom:number,height:number}|null}
 * )} TileDropSlot
 * @typedef {{column:HTMLElement,index:number,x:number,width:number,slots:TileDropSlot[],
 *   extra?:ReturnType<typeof planTileLanes>}} TileDropLane
 * @typedef {{lane:TileDropLane,grid:TileGrid,x:number,y:number,cells?:TilePlan,append?:TileDropSlot,inside?:true,
 *   join?:never,next?:never}} TileCellDrop
 * @typedef {TileCellDrop |
 *   {lane:TileDropLane,grid:TileGrid,join:TileJoinButton,next?:never,x?:never,y?:never,append?:never,inside?:never} |
 *   {lane:TileDropLane,next?:TileDropSection,x?:number,y?:never,grid?:never,join?:never,append?:never,inside?:never}
 * } TileDrop
 * @typedef {{trigger:TileButton,grid:TileGrid,lane:TileDropLane,top:number,bottom:number,rows:number,extend:boolean}} TileInnerDrop
 * @typedef {{bounds:Pick<DOMRect,'left'|'right'|'top'|'bottom'>,lanes:[TileDropLane,...TileDropLane[]],
 *   edges?:[TileDropLane,TileDropLane],cols:number,gap:number,pitch:number,drop?:TileDrop|null}} TileDropBoard
 * @typedef {{p:TilePin,g:TileGroup,source:HTMLElement,dx:number,dy:number,inner?:TileInnerDrop}} TilePinDrag
 */
// Hit testing uses the geometry measured at lift, with the current scroll
// offset. A virtual grid refreshes join targets as its visible rows change.
/** @param {TileDropGrid} grid @param {TilePinDrag} d */
function joinTargets(grid,d){
 return [...grid.children].filter(/** @returns {b is TileJoinButton} */ b=>!!b.site&&b.site.uid!==d.p.uid&&b!==d.inner?.trigger)
}
/** @param {TileDropBoard} d @param {number} x */
function closestLane(d,x){
 if(d.edges){
  const [left,right]=d.edges
  const first=d.lanes[0],last=d.lanes[d.lanes.length-1]
  if(x<first.x-18||d.drop?.lane===left&&x<left.x+left.width)return left
  if(x>last.x+last.width+18||d.drop?.lane===right&&x>right.x)return right
 }
 /** @param {TileDropLane} lane */
 const distance=lane=>Math.abs(x-lane.x-lane.width/2)
 return d.lanes.reduce((a,b)=>distance(a)<=distance(b)?a:b)
}
/** @param {number} value @param {number} [previous] */
function snap(value,previous){
 // Keep an intentional half-cell until the cursor clearly crosses its edge.
 return previous!==undefined&&Math.abs(value-previous)<.58?previous:Math.round(value)
}
/** @param {TileDropBoard & (TilePinDrag|{p?:null})} d
 * @param {number} x @param {number} y @param {number} scrollTop @returns {TileDrop|null} */
function findDrop(d,x,y,scrollTop){
 if(x<d.bounds.left||x>=d.bounds.right||y<d.bounds.top||y>=d.bounds.bottom)return null
 const lane=closestLane(d,x)
 const {drop:prev,cols,gap}=d
 const pitch=lane.extra?(lane.width+gap)/cols:d.pitch
 const py=y+scrollTop
 if(!d.p){
  const next=lane.slots.find(s=>py<(s.top-48+s.bottom)/2)
  return {lane,next:next?.section}
 }
 const span=footprint(d.p.size,cols)
 if(lane.slots.some(s=>s.folded&&py>=s.top-48&&py<=s.bottom))return null
 const gx=snap((x-d.dx-lane.x)/pitch,prev?.lane===lane?prev.x:undefined)
 const left=Math.max(0,Math.min(cols-span.w,gx))
 const inner=d.inner
 const tail=inner?.extend?pitch*1.4+(prev?.inside?5:prev?.grid?-5:0):0
 if(inner&&lane===inner.lane&&x>=lane.x&&x<lane.x+lane.width&&
    py>=inner.top-gap&&py<=inner.bottom+tail){
  const gy=snap((py-inner.top-d.dy)/pitch,prev?.grid===inner.grid?prev.y:undefined)
  return {lane,grid:inner.grid,x:left,y:Math.max(0,Math.min(inner.rows,gy)),inside:true}
 }
 /** @param {TileDropSlot} slot @returns {TileCellDrop|null} */
 const append=slot=>slot.folded?null:{lane,grid:slot.grid,x:left,y:slot.rows,append:slot}
 // Hit-test the original gaps, never the animated row or spacer. Crossing
 // the middle of the gap must also work after an append preview has opened.
 for(const [i,slot] of lane.slots.entries()){
  if(py>=slot.top)continue
  const above=lane.slots[i-1]
  const start=above?.bottom??slot.top-48
  const mid=(start+slot.top)/2
  const active=prev?.lane===lane&&prev.next===slot.section
  const band=Math.min(12,(slot.top-start)/4)+(active?3:0)
  if((above?Math.abs(py-mid)<=band:py<=mid+band)&&
     (d.inner||slot.section.group!==d.g||d.g.pins.length>1))
   return {lane,next:slot.section,x:left}
  break
 }
 // Keep the last row open while it grows into free space at the lane end.
 const open=prev?.lane===lane&&prev.append
 if(open&&open===lane.slots.at(-1)&&py>=open.bottom-pitch*.4&&py<open.bottom+Math.min(span.h*pitch,56+pitch*.7))return append(open)
 for(const [i,slot] of lane.slots.entries()){
  const {grid,section,top,bottom,fold,rows=0}=slot
  if(py<top){
   const above=lane.slots[i-1]
   if(!above){
    if(section.group===d.g&&d.g.pins.length===1)return null
   }else if(py<(above.bottom+top)/2+(prev?.grid===above.grid?6:prev?.grid===grid?-6:0))return append(above)
   return slot.folded?null:{lane,grid,x:left,y:0}
  }
  if(py>bottom){
   // At the end of a column the folder can preview an extra internal
   // row. Leave a full board row beyond it before offering a new group.
   const extra=inner?.extend&&fold&&Math.abs(bottom-fold.bottom)<1?span.h*pitch:0
   if(i===lane.slots.length-1&&py<=bottom+extra+Math.min(pitch*1.5,d.dy+pitch*.5))return append(slot)
   continue
  }
  if(fold&&py>=fold.top&&py<fold.bottom)return null
  const inGrid=py-top-(fold&&py>=fold.bottom?fold.height:0)
  if(inner&&grid===inner.trigger.parentElement){
   const origin=grid.cells.get(inner.trigger.entry)
   const u=(x-lane.x)/pitch,v=inGrid/pitch
   if(u>=origin.x&&u<origin.x+origin.w&&v>=origin.y&&v<origin.y+origin.h)return null
  }
  // Use the resting cells. Grabbing a tile near an edge must not offset
  // the pointer's hit zone or turn a centre drop into an append.
  const targets=slot.targets??joinTargets(grid,d)
  const join=targets.find(el=>{
   const r=grid.cells.get(el.entry)
   const w=r.w*pitch-gap,h=r.h*pitch-gap
   const margin=el===prev?.join?Math.min(6,w*.1,h*.1):0
   return Math.abs(x-lane.x-r.x*pitch-w/2)<w*.30+margin&&
          Math.abs(inGrid-r.y*pitch-h/2)<h*.30+margin
  })
  if(join)return {lane,grid,join}
  const gy=snap((inGrid-d.dy)/pitch,prev?.grid===grid?prev.y:undefined)
  const row=Math.min(rows,Math.max(0,gy))
  if(row===rows||grid!==d.source.parentElement&&py>bottom-Math.min(14,pitch*.3))return append(slot)
  return {lane,grid,x:left,y:row}
 }
 return {lane,x:left}
}
