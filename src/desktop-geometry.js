// All distances are CSS pixels in the local surface. Coordinates persisted
// by setFreePoint are ratios or integer cells. A projection is view-local.
/**
 * @typedef {[number,number]} DeskPair
 * @typedef {{x:number,y:number,w?:number,h?:number}} DeskPoint
 * @typedef {{uid?:string,slot?:number,pos?:DeskPair,posHeight?:number,
 *   desktopCell?:DeskPair,desktopCols?:number,items?:DeskItem[]}} DeskItem
 * @typedef {{items:DeskItem[]}} DeskContainer
 * @typedef {{item:DeskItem}} DeskTile
 * @typedef {{w:number,h:number,width:number,height:number,span:number,cols:number,pitch:number,top:number,
 *   stepX?:number,placed?:Map<DeskItem,DeskPoint>,large?:{has(item:DeskItem):boolean}}} DeskBounds
 * @typedef {DeskBounds & ({spots:DeskPoint[],spot?:(index:number)=>DeskPoint,
 *   viewport:number,positionHeight?:number}|{spots?:never})} DeskSurface
 * @typedef {DeskSurface & {size?:never,cells?:never}} DeskCanvas
 * @typedef {DeskSurface & {rows:number,base?:number,cells:Map<DeskItem,number>,tiles:Map<number,DeskTile>}} DeskCells
 * @typedef {DeskCells & {size?:never,items:DeskItem[],occupied:Map<number,DeskItem>,placed:Map<DeskItem,DeskPoint>}} DeskTrayGrid
 * @typedef {DeskCells & {size:number,blocked:ReadonlySet<number>,covered?:{has(cell:number):boolean}}} DeskPagedGrid
 * @typedef {DeskSurface & {size:number,cells?:never}} DeskUnpartitioned
 * @typedef {DeskCanvas|DeskTrayGrid|DeskPagedGrid} DeskMetrics
 * @typedef {{metrics:DeskMetrics}} DeskSheet
 * @typedef {{item:DeskItem,src:DeskContainer,el:DeskSheet}} DeskDrag
 * @typedef {{tile:DeskTile,to:DeskPoint,slot?:number,coords?:DeskPair,swap?:boolean}} DeskMove
 * @typedef {{moves:DeskMove[],coords?:DeskPair}} DeskShift
 */

/**
 * @param {object} plane
 * @param {(m:DeskBounds)=>{w:number,h:number}} plane.folderBox
 * @param {(d:DeskDrag,el:DeskSheet,other:DeskTile)=>DeskShift|undefined} [plane.swap]
 */
function createDesktopGeometry({folderBox,swap}){
 // Free coordinates are never rounded in storage. Remember the projected cell
 // only for this view so moving a neighbour doesn't pull icons into its hole.
 /** @type {WeakMap<DeskItem,{container:DeskContainer,shape:string,n:number,pos?:DeskPair}>} */
 const gridProjection=new WeakMap()
 /** @param {DeskItem} x @param {DeskMetrics|DeskUnpartitioned} m @returns {DeskPoint} */
 function point(x,m){
  if(m.size){
   // A paged item has either a projected cell or an explicit slot.
   const n=/** @type {number} */ (m.cells?.get(x)??x.slot)%m.size
   return {x:(n%m.cols+.5)*m.width/m.cols-m.w/2,y:m.top+Math.floor(n/m.cols)*m.pitch}
  }
  const placed=m.placed?.get(x)
  if(placed)return placed
  if(!x.pos&&m.spots&&x.slot!==undefined&&Number.isInteger(x.slot)&&x.slot>=0){
   if(m.spots[x.slot])return m.spots[x.slot]
   if(m.spot&&!x.uid)return m.spot(x.slot)
  }
  if(x.pos){
   // Raw saved cell before freeCanvas projects the entire row for this
   // window. Keep the original for displacement checks during a drop.
   if(m.stepX&&x.desktopCell)return {x:x.desktopCell[0]*m.stepX,y:m.top+x.desktopCell[1]*m.pitch}
   const {w,h}=m.large?.has(x)?folderBox(m):m
   // Extra rows from new bookmarks must not stretch a hand-placed icon.
   const height=m.spots&&x.uid?Math.max(m.viewport,x.posHeight||m.positionHeight||0):m.height
   return {x:x.pos[0]*Math.max(0,m.width-w),y:x.pos[1]*Math.max(0,height-h)}
  }
  const n=x.slot||0
  return {x:(m.width-m.span)/2+(n%m.cols+.5)*m.span/m.cols-m.w/2,y:m.top+Math.floor(n/m.cols)*m.pitch}
 }
 /** @template {DeskItem} T @param {T} item @param {DeskPair} coords @param {DeskMetrics} [m] */
 function setFreePoint(item,coords,m){
  item.pos=coords
  if(m?.stepX){
   item.desktopCell=[
    Math.round(coords[0]*(m.width-m.w)/m.stepX),
    Math.max(0,Math.round((coords[1]*(m.height-m.h)-m.top)/m.pitch))
   ]
   // At the left edge both the ratio and column are zero, so a drop
   // must also remember which lattice produced its preview.
   item.desktopCols=m.cols
  }else{
   delete item.desktopCell
   delete item.desktopCols
  }
  if(m?.spots&&m.height>m.viewport+.01)item.posHeight=Math.ceil(m.height)
  else delete item.posHeight
  return item
 }
 /** @param {DeskItem} item */
 function clearFreePoint(item){
  delete item.pos
  delete item.posHeight
  delete item.desktopCell
  delete item.desktopCols
 }
 /** @param {DeskPoint} p @param {DeskCells} m */
 function gridCell(p,m){
  const col=Math.floor(((p.x+m.w/2)-(m.width-m.span)/2)*m.cols/(m.span||1))
  const row=Math.round((p.y-m.top)/m.pitch)
  return (m.base||0)+Math.max(0,Math.min(m.cols-1,col))+m.cols*Math.max(0,Math.min(m.rows-1,row))
 }
 /** @param {DeskTrayGrid} m @param {DeskContainer} container */
 function projectGrid(m,container){
  /** @param {DeskItem} item @param {number|undefined} n */
  const claim=(item,n)=>{
   if(n==null||m.occupied.has(n))return false
   m.occupied.set(n,item)
   m.cells.set(item,n)
   m.placed.set(item,point({slot:n},m))
   return true
  }
  // Explicit slots always win. Never compact the array to fill holes.
  for(const item of m.items)claim(item,item.slot)
  const shape=[m.width,m.height,m.cols,m.pitch].join('/')
  for(const item of m.items){
   const prior=gridProjection.get(item)
   if(!m.cells.has(item)&&prior?.container===container&&prior.shape===shape&&prior.pos===item.pos)
    claim(item,prior.n)
  }
  // Older layouts may contain overlapping free coordinates after a resize.
  // Find the nearest available cell, skipping complete rows.
  /** @type {Map<number,Set<number>>} */
  const free=new Map()
  for(const item of m.items){
   if(m.cells.has(item))continue
   const p=point(item,m)
   let n=gridCell(p,m)
   if(m.occupied.has(n)){
    if(!free.size){
     for(let i=0;i<m.rows*m.cols;i++){
      if(m.occupied.has(i))continue
      const row=Math.floor(i/m.cols)
      let options=free.get(row)
      if(!options)free.set(row,options=new Set())
      options.add(i)
     }
    }
    let best=Infinity
    for(const [row,options] of free){
     const dy=(m.top+row*m.pitch-p.y)**2
     if(dy>best)continue
     for(const i of options){
      const dist=dy+(point({slot:i},m).x-p.x)**2
      if(dist<best){best=dist;n=i}
     }
    }
   }
   const row=Math.floor(n/m.cols)
   const options=free.get(row)
   if(options){options.delete(n);if(!options.size)free.delete(row)}
   claim(item,n)
   gridProjection.set(item,{container,shape,n,pos:item.pos})
  }
  return m
 }
 // Keep the original coordinates. A smaller window can require a temporary
 // offset, which must never be written back as a user's drag.
 /** @param {DeskCanvas} m @param {DeskContainer} container */
 function adaptFree(m,container){
  const occupied=container.items.filter(x=>!x.pos).map(x=>point(x,m))
  /** @param {DeskPoint} p */
  const clear=p=>!occupied.some(q=>intersects(p,q,m))
  m.placed=new Map()
  for(const item of container.items.filter(x=>x.pos)){
   let p=point(item,m)
   if(!clear(p)){
    let best=Infinity,free
    for(let y=0;y<=m.height-m.h;y+=8)for(let x=0;x<=m.width-m.w;x+=8){
     const dist=(x-p.x)**2+(y-p.y)**2
     if(dist<best&&clear({x,y})){best=dist;free={x,y}}
    }
    if(!free){
     const y=m.height+4
     m.height+=m.h+10
     free={x:p.x,y}
    }
    p=free
   }
   m.placed.set(item,p);occupied.push(p)
  }
  return m
 }
 /** @param {DeskPoint} a @param {DeskPoint} b @param {DeskSurface} m */
 function intersects(a,b,m){
  if(m.spots||a.w||b.w)return a.x+(a.w??m.w)>b.x+.01&&b.x+(b.w??m.w)>a.x+.01&&
   a.y+(a.h??m.h)>b.y+.01&&b.y+(b.h??m.h)>a.y+.01
  return Math.abs(a.x-b.x)<m.h*.72&&Math.abs(a.y-b.y)<m.h*.91
 }
 // Predict the insertion on this sheet without mutating slots or moving DOM nodes.
 // Prefer the gap left by the dragged tile; skip cells occupied by widgets.
 /** @param {DeskDrag} d @param {DeskSheet} el @param {DeskTile} other @param {number|null} slot @returns {DeskShift|undefined} */
 function planShift(d,el,other,slot){
  const m=el.metrics
  if(!m.cells){
   if(el!==d.el)return
   const from=point(d.item,m),to=point(other.item,m)
   /** @param {DeskPoint} p @returns {DeskPair} */
   const coords=p=>[p.x/Math.max(1,m.width-m.w),Math.min(1,p.y/Math.max(1,m.height-m.h))]
   return {moves:[{tile:other,to:from,coords:coords(from)}],coords:coords(to)}
  }
  if(slot===null)return
  const first=m.base||0,end=first+m.cols*m.rows
  const origin=m.cells.get(d.item)
  const direction=origin!==undefined&&origin>=first&&origin<slot?-1:1
  for(const step of [direction,-direction]){
   const moves=[]
   /** @type {DeskTile|undefined} */
   let tile=other
   for(let n=slot+step;n>=first&&n<end;n+=step){
    if(m.size&&(m.blocked.has(n-first)||m.covered?.has(n)))continue
    moves.push({tile,slot:n,to:point({slot:n},m)})
    tile=m.tiles.get(n)
    if(!tile||tile.item===d.item||tile.item===d.src&&d.src.items.length===1)return {moves}
   }
  }
  return swap?.(d,el,other)
 }
 return {point,setFreePoint,clearFreePoint,gridCell,projectGrid,adaptFree,intersects,planShift}
}
if(typeof module!=='undefined')module.exports=createDesktopGeometry
