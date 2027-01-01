// Layout uses half-cell coordinates and pin identity. No DOM, storage or
// host callbacks are needed to compute a plan. Apply it with storeCells.
const sizes={s:'小',m:'中',w:'宽',l:'大'}
const cardSizes={...sizes,full:'整行'}
const siteSizes={...sizes,short:'半行书签',strip:'整行书签',full:'双行书签'}
const folderSizes={...sizes,short:'半行文件夹',strip:'整行文件夹',full:'双行文件夹'}
const bulkSizes={m:'方形图标',strip:siteSizes.strip,full:siteSizes.full}
/**
 * @typedef {keyof typeof siteSizes} TileSiteSize
 * @typedef {TileSiteSize|'panorama'|'tall'} TileSize
 * @typedef {keyof typeof bulkSizes|'mixed'} TilePreset
 * @typedef {{x?:number,y?:number}} TileOffset
 * @typedef {{uid:string,size:TileSiteSize,card?:never} & TileOffset} TileSitePin
 * @typedef {({card:'timeCard'|'searchCard'|'wordCard'|'weekCard',size:TileSize,uid?:never} & TileOffset)|TileMedia.Picture} TileCard
 * @typedef {TileSitePin|TileCard} TilePin
 * @typedef {{x:number,y:number,w:number,h:number}} TileRect
 * @typedef {Map<TilePin,TileRect>} TileCells
 * A complete plan always has a cell for every pin in its group. Only look
 * up members. Partial maps, such as a proposed slide, remain TileCells.
 * @typedef {{get(pin:TilePin):TileRect} & TileCells} TilePlan
 * @typedef {{pins:TilePin[],live?:TileMedia.Live}} TileGroup
 * @typedef {{groups?:TileGroup[]|null,columns:number,sitePreset?:TilePreset,mixedPins?:Record<string,unknown>}} TileLayout
 * @typedef {{uid:string,name:string,items?:TileItem[]}} TileItem
 */
/** @param {TileSize} size */
const isBookmark=size=>size==='short'||size==='strip'||size==='full'

/**
 * Size the live grid and a possible extra drag lane identically. Only the
 * available width matters, never the height or contents of an open folder.
 * @param {{auto:boolean,size:number,columns:number}} model
 * @param {number} width @param {number} viewport @param {number} lanes @param {number} gap
 */
function planTileLanes(model,width,viewport,lanes,gap){
 const desired=Math.min(96,Math.max(28,viewport*.037))
 const gutter=Math.round(desired)
 const tile=model.auto?96:model.size
 const lane=(/** @type {number} */ n)=>model.columns*(n+gap)-gap
 const compact=16
 const capacity=(/** @type {number} */ n)=>Math.floor((width+compact)/(lane(n)+compact))
 let count=Math.max(1,Math.min(lanes,capacity(tile)))
 let w=Math.min(width,lane(tile))
 if(model.auto){
  const fit=(width+desired)/(lane(tile)+desired)
  count=Math.max(1,Math.min(lanes,Math.round(fit),capacity(78)))
  // Narrow gutters a little before shrinking a standard 100px tile. Keep
  // equal widths and leave room for group handles even in a cramped pane.
  const room=(/** @type {number} */ space)=>(width-(count-1)*space)/count
  const standard=Math.min(lane(100),room(.8*gutter))
  w=Math.min(width,lane(114),Math.max(lane(78),standard,room(gutter)))
 }
 const space=Math.min(gutter,Math.max(0,width-count*w)/Math.max(1,count-1))
 return {count,width,w,space}
}

/** @param {string} uid @param {TileSiteSize} [size] @returns {TileSitePin} */
function sitePin(uid,size='m'){
 return {uid,size}
}
// Coordinates are in small tiles (a medium tile covers 2 x 2). Automatic
// layouts and old saves need no coordinates. Explicit holes belong to the user.
/** @param {TileSize} size @param {number} cols */
function footprint(size,cols){
 // Half rows share a seam even on a three-column board. Include the
 // internal gutters in every span so paired edges line up at any zoom.
 if(size==='short')return {w:cols/2,h:1}
 if(size==='strip')return {w:cols,h:1}
 if(size==='panorama')return {w:cols,h:4}
 if(size==='tall')return {w:2,h:4}
 const w=size==='s'?1:size==='m'?2:size==='full'?cols:4
 return {w,h:size==='s'?1:size==='l'?4:2}
}
/** @template {object} P @param {P & TileOffset} pin @param {{x?:unknown,y?:unknown}} raw */
function restoreCell(pin,raw){
 if(typeof raw.x==='number'&&Number.isInteger(raw.x)&&raw.x>=0&&raw.x<8&&
    typeof raw.y==='number'&&Number.isInteger(raw.y)&&raw.y>=0&&raw.y<65536){
  pin.x=raw.x;pin.y=raw.y
 }
 return pin
}
/** @param {TilePin[]} pins @param {number} cols @returns {TilePlan} */
function tileLayout(pins,cols){
 /** @type {TileCells} */
 const cells=new Map()
 /** @type {number[]} */
 const rows=[]
 /** @param {TilePin} p @param {number} x @param {number} y @param {number} w @param {number} h */
 function place(p,x,y,w,h){
  const mask=((1<<w)-1)<<x
  for(let i=y;i<y+h;i++)if(rows[i]&mask)return false
  for(let i=y;i<y+h;i++)rows[i]=(rows[i]||0)|mask
  cells.set(p,{x,y,w,h})
  return true
 }
 // Reserve positions first. An added bookmark must not take a saved spot.
 for(const p of pins)if(p.x!==undefined&&p.y!==undefined){
  const {w,h}=footprint(p.size,cols)
  if(p.x+w<=cols)place(p,p.x,p.y,w,h)
 }
 let x=0,y=0
 for(const p of pins)if(!cells.has(p)){
  const {w,h}=footprint(p.size,cols)
  while(true){
   if(x+w>cols){x=0;y++}
   if(place(p,x,y,w,h))break
   x++
  }
  x+=w
 }
 return /** @type {TilePlan} */ (cells)
}
/** @param {TileRect} a @param {TileRect} b */
function overlaps(a,b){
 return a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h
}
// Remove only horizontal bands with no occupied cells. Track the bottom of
// the entire band, so a tall tile still protects every row it crosses.
/** @param {TilePlan} cells */
function closeEmptyRows(cells){
 let bottom=0,removed=0,result=cells
 for(const [pin,r] of [...cells].sort((a,b)=>a[1].y-b[1].y)){
  if(r.y>bottom){
   if(result===cells)result=/** @type {TilePlan} */ (new Map(cells))
   removed+=r.y-bottom
  }
  bottom=Math.max(bottom,r.y+r.h)
  if(removed)result.set(pin,{...r,y:r.y-removed})
 }
 return result
}
// Try sliding only the colliding chains. A shallow push into a nearby hole
// wins over shifting a whole row. Downward movement is always available.
/** @param {TilePlan} base @param {TilePin} pin @param {TileRect} target @param {number} cols */
function makeRoom(base,pin,target,cols,insertRow=true){
 const result=/** @type {TilePlan} */ (new Map(base))
 result.set(pin,target)
 /** @type {TilePin[]} */
 const tiles=[]
 let collision=false
 for(const [p,r] of base)if(p!==pin){
  tiles.push(p)
  if(overlaps(target,r))collision=true
 }
 if(!collision)return result
 let best=Infinity
 /** @type {TileCells|undefined} */
 let solution
 /** @param {'x'|'y'} axis @param {1|-1} sign */
 function slide(axis,sign){
  const horizontal=axis==='x'
  const len=horizontal?'w':'h',cross=horizontal?'y':'x',breadth=horizontal?'h':'w'
  // Sweep from the dragged tile outwards. Track the furthest occupied
  // edge separately on every row/column so mixed-size chains stay disjoint.
  /** @type {Map<number,number>} */
  const edge=new Map()
  /** @type {TileCells} */
  const shifted=new Map()
  /** @param {TileRect} r */
  const start=r=>sign>0?r[axis]:-r[axis]-r[len]
  /** @param {TileRect} r @param {number} end */
  function reserve(r,end){
   for(let i=r[cross];i<r[cross]+r[breadth];i++)edge.set(i,end)
  }
  reserve(target,start(target)+target[len])
  let cost=0
  tiles.sort((a,b)=>start(base.get(a))-start(base.get(b)))
  for(const p of tiles){
   const r=base.get(p),from=start(r)
   if(from+r[len]<=start(target))continue
   let to=from
   for(let i=r[cross];i<r[cross]+r[breadth];i++)to=Math.max(to,edge.get(i)??from)
   if(from===to)continue
   const pos=r[axis]+sign*(to-from)
   if(pos<0||horizontal&&pos+r.w>cols)return
   cost+=to-from+.25
   if(cost>=best)return
   shifted.set(p,{...r,[axis]:pos})
   reserve(r,to+r[len])
  }
  best=cost;solution=shifted
 }
 slide('x',1)
 slide('x',-1)
 // A crowded row with no sideways exit opens as a unit. Do not tear
 // through tall tiles or open a new row when simply resizing a pin.
 if(insertRow&&!solution){
  let occupied=0,clear=true
  for(const p of tiles){
   const r=base.get(p)
   if(r.y===target.y)occupied+=r.w
   if(r.y<target.y&&r.y+r.h>target.y)clear=false
  }
  if(clear&&occupied>=cols-2){
   for(const p of tiles){
    const r=base.get(p)
    if(r.y>=target.y)result.set(p,{...r,y:r.y+target.h})
   }
   return result
  }
 }
 slide('y',1)
 slide('y',-1)
 if(!solution)throw new RangeError('Invalid tile geometry')
 for(const [p,r] of solution)result.set(p,r)
 return result
}
/** @param {TileGroup} group @param {TilePlan} cells */
function storeCells(group,cells){
 for(const p of group.pins){
  const {x,y}=cells.get(p)
  p.x=x;p.y=y
 }
 // Keyboard navigation follows the same reading order as the visible grid.
 /** @type {(TilePin & Required<TileOffset>)[]} */ (group.pins).sort((a,b)=>a.y-b.y||a.x-b.x)
}
// The original mixed arrangement is still available as a one-click preset.
/** @param {{pins:TileSitePin[]}[]} groups @param {ReadonlyMap<string,TileItem>} items @param {number} columns */
function mixSites(groups,items,columns){
 for(const group of groups){
  const pins=group.pins
  if(pins.length<3)continue
  const folders=pins.filter(p=>items.get(p.uid)?.items).length
  if(folders&&folders!==pins.length)continue
  if(pins.length<columns){
   pins.forEach((p,i)=>p.size=i===0?'full':'strip')
   continue
  }
  // Complete rows stay as logos. Fill the partial row with two tracks.
  const n=pins.length%columns
  const tail=pins.slice(pins.length-n)
  for(const [i,p] of tail.entries())p.size=n===3&&i>0?'short':'strip'
 }
}
/** @param {TileGroup} group @param {TilePin[]} sites @param {TileSiteSize} size @param {number} cols */
function arrangeSites(group,sites,size,cols){
 const before=tileLayout(group.pins,cols)
 const changing=new Set(sites)
 for(const p of group.pins){
  if(changing.has(p)){p.size=size;delete p.x;delete p.y}
  else{const r=before.get(p);p.x=r.x;p.y=r.y}
 }
 storeCells(group,closeEmptyRows(tileLayout(group.pins,cols)))
}
// Change the actual pins in the current source, never a default or a view mode.
// A folder has a single pin here. Its private grid lives in folderCells.
/** @param {TileGroup[]} groups @param {TileSiteSize} size @param {number} cols */
function resizeAll(groups,size,cols){
 let changed=0
 for(const group of groups){
  const pins=group.pins.filter(p=>!p.card)
  const count=pins.reduce((n,p)=>n+(p.size!==size?1:0),0)
  if(!count)continue
  changed+=count
  if(pins.length===group.pins.length){
   // Homogeneous rows need no saved coordinates, even for large collections.
   // Use the current visual order before discarding any manual positions.
   if(pins.some(p=>p.x!==undefined))storeCells(group,tileLayout(pins,cols))
   for(const p of pins){p.size=size;delete p.x;delete p.y}
  }else arrangeSites(group,pins,size,cols)
 }
 return changed
}
/** @param {TileLayout} model */
function siteSize(model){
 let size
 for(const g of model.groups||[])for(const p of g?.pins||[]){
  if(!p?.uid||p.card)continue
  if(size&&size!==p.size)return 'mixed'
  size=p.size
 }
 return size?(Object.hasOwn(bulkSizes,size)?size:'mixed'):model.sitePreset||'full'
}
// Save only geometry. No website, widget, group name or folder is restored
// from an old copy when the user switches sizes again.
/** @param {TileLayout} model @param {TilePreset} size */
function applySiteSize(model,size){
 const {groups,columns}=model
 if(!groups){model.sitePreset=size;return 0}
 const current=siteSize(model)
 if(size===current&&size!=='mixed')return 0
 if(size!=='mixed'){
  if(current==='mixed'){
   /** @type {Record<string,[TileSiteSize]|[TileSiteSize,number,number]>} */
   const previous=Object.create(null)
   for(const g of groups)for(const p of g.pins)if(p.uid&&!p.card)
    previous[p.uid]=p.x===undefined||p.y===undefined?[p.size]:[p.size,p.x,p.y]
   model.mixedPins=previous
  }
  return resizeAll(groups,size,columns*2)
 }
 const saved=model.mixedPins
 let changed=0
 for(const g of groups){
  const pins=g.pins.filter(p=>!p.card)
  if(!pins.length)continue
  const sizes=pins.map(p=>p.size)
  for(const p of pins){p.size='m';delete p.x;delete p.y}
  mixSites([{pins}],new Map(),columns)
  for(const [i,p] of pins.entries()){
   const old=saved?.[p.uid]
   if(Array.isArray(old)&&typeof old[0]==='string'&&Object.hasOwn(siteSizes,old[0])){
    p.size=/** @type {TileSiteSize} */ (old[0])
    restoreCell(p,{x:old[1],y:old[2]})
   }
   if(sizes[i]!==p.size)changed++
  }
 }
 delete model.mixedPins
 return changed
}
// A Netscape export often wraps the real first level in a toolbar folder.
// Browser APIs already return that level, so never unwrap a user's own
// similarly named folder there. Keep every deeper folder as one live pin.
/** @param {TileItem[]} roots @param {boolean} fromFile */
function importedRoots(roots,fromFile){
 return fromFile?roots.flatMap(x=>x.items&&/^(书签栏|收藏夹?栏|书签工具栏|bookmarks? (bar|toolbar)|favorites bar)$/i.test(x.name)?x.items:[x]):roots
}
/** @param {TileItem[]} roots @param {number} columns @param {boolean} fromFile */
function importGroups(roots,columns,fromFile){
 const items=importedRoots(roots,fromFile),groups=[]
 /** @param {TileItem} item */
 const pin=item=>sitePin(item.uid)
 const loose=items.filter(item=>!item.items)
 // Split unfiled sites into at most four rows per group, spreading complete
 // rows across the groups so an overflow of one does not stand on its own.
 for(let i=0;i<loose.length;){
  const remaining=loose.length-i,n=Math.ceil(remaining/(columns*4))
  const take=n===1?remaining:Math.round(remaining/n/columns)*columns
  // Keep the serialized field order identical on restore. Opening Start
  // without editing it must not write a new entry into desktop history.
  groups.push({name:groups.length?'未分类 '+(groups.length+1):'未分类',pins:loose.slice(i,i+take).map(pin),loose:true})
  i+=take
 }
 for(const item of items)if(item.items?.length){
  groups.push({name:item.name,pins:item.items.map(pin),sourceFolder:item.uid,sourceTitle:item.name,firstLevel:true})
 }
 return groups
}
/** @param {ReadonlyMap<TileSitePin,TileRect>} cells */
function folderCoordinates(cells){
 /** @type {Map<string,{uid:string,x:number,y:number,size?:TileSiteSize}>} */
 const coords=new Map()
 for(const [{uid,size},{x,y}] of cells)coords.set(uid,{uid,x,y,...(size&&size!=='m'?{size}:{})})
 return coords
}
