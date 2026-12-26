// A sheet is always one viewport. Coordinates are local to its centred plane.
// Slots count usable cells; a manual drop also remembers its physical cell.
// This keeps sparse layouts usable when a widget moves or the window shrinks.
const DeskGrid=(()=>{
 // Let wide screens add columns gradually, without spreading a short row
 // across the monitor. The grid's physical pitch also drives drag snapping.
 function planeWidth(viewport,limitWidth=true){
  const margin=Math.min(86,Math.max(32,Math.round(viewport*.045)))
  const room=viewport-2*margin
  return limitWidth?Math.min(room,1440,Math.round(1024+.36*Math.max(0,viewport-1120))):room
 }
 // Anchor automatic rows from the top so adding a row on taller phones
 // doesn't push the first icons a full row below the search bar.
 function phoneRows(height,h,spacing='balanced'){
  const pitch=h+({compact:4,balanced:9,wide:18}[spacing]??9)
  const top=Math.max(70,Math.round(height*.09)-6)
  return {pitch,top,rows:Math.min(10,1+Math.floor((height-34-top-h)/pitch))}
 }
 function measure({viewport,height,w,h,columns,rows,widgets,limitWidth,iconSpacing='balanced',horizontal=true}){
  // On phones reserve a narrow gutter, or space for the vertical pager.
  // Fit the label and hit area to the column without shrinking the glyph.
  const phone=viewport>=300&&viewport<=480
  const region=phone?viewport-2*(horizontal?12:24):Math.max(w,planeWidth(viewport,limitWidth))
  const edge=Math.min(60,Math.round(height*.07))
  const room=Math.max(h,height-2*edge)
  const gap={compact:0,balanced:10,wide:28}[iconSpacing]
  const gapX=viewport<540?Math.round(gap*.4):gap
  if(phone)w=Math.min(w,Math.max(62,Math.floor(region/4)-gapX))
  const pitchX=w+gapX,pitchY=h+8+gap
  const autoCols=phone?4:Math.min(16,Math.round(region/pitchX))
  const cols=Math.max(1,Math.min(Math.floor(region/w),columns||autoCols))
  const mobile=phone&&!rows&&height>=480?phoneRows(height,h,iconSpacing):null
  rows=mobile?.rows??Math.max(1,Math.min(Math.floor(room/h),rows||Math.min(10,Math.round(room/pitchY))))
  const width=Math.min(region,cols*pitchX)
  const pitch=mobile?.pitch??Math.min(room/rows,pitchY),top=mobile?.top??(height-rows*pitch+pitch-h)/2
  const size=cols*rows,blocked=new Set(),available=[],ranks=new Map()
  for(let i=0;i<size;i++){
   const x=(viewport-width)/2+(i%cols+.5)*width/cols-w/2
   const y=top+Math.floor(i/cols)*pitch
   if(widgets.some(r=>x<r.right+6&&x+w>r.left-6&&y<r.bottom+6&&y+h>r.top-6))blocked.add(i)
  }
  // Fill uninterrupted rows before side pockets. A short desktop should form
  // one block; partial rows remain fully addressable for deliberate drops.
  const runs=[],partial=[]
  for(let row=0;row<rows;row++){
   const cells=Array.from({length:cols},(_,i)=>row*cols+i).filter(n=>!blocked.has(n))
   if(cells.length<cols){partial.push(cells);continue}
   if(runs.at(-1)?.end!==row)runs.push({cells:[],end:row})
   const run=runs.at(-1)
   run.cells.push(...cells);run.end++
  }
  runs.sort((a,b)=>b.cells.length-a.cells.length||b.end-a.end)
  partial.sort((a,b)=>b.length-a.length)
  for(const run of runs)available.push(...run.cells)
  for(const cells of partial)available.push(...cells)
  available.forEach((n,k)=>ranks.set(n,k))
  return {width,span:width,height,w,h,cols,rows,pitch,top,size,blocked,available,ranks,capacity:available.length}
 }
 // Only screens with local widgets need a distinct capacity. Keep
 // logical slots dense across them while physical anchors stay stable.
 function withParts(regular,parts){
  const entries=[...parts].sort(([a],[b])=>a-b)
  return {...entries[0][1],profile:{regular,entries}}
 }
 function withHome(regular,home,part){return withParts(regular,[[part,home]])}
 function forPart(m,part){
  const p=m.profile
  return p?p.entries.find(([i])=>i===part)?.[1]||p.regular:m
 }
 function slotStart(m,part){
  const p=m.profile
  if(!p)return part*m.capacity
  let start=part*p.regular.capacity
  for(const [i,shape] of p.entries){
   if(i>=part)break
   start+=shape.capacity-p.regular.capacity
  }
  return start
 }
 function partOf(m,slot){
  const p=m.profile
  if(!p)return Math.floor(slot/m.capacity)
  const base=p.regular.capacity
  for(const [i,shape] of p.entries){
   if(slot<i*base)break
   if(slot<i*base+shape.capacity)return i
   slot+=base-shape.capacity
  }
  return Math.floor(slot/base)
 }
 function cellAt(m,slot){
  const part=partOf(m,slot)
  return part*m.size+forPart(m,part).available[slot-slotStart(m,part)]
 }
 function slotOf(m,n){
  const part=Math.floor(n/m.size)
  return slotStart(m,part)+forPart(m,part).ranks.get(n%m.size)
 }
 function ordered(items){
  return items.map((item,i)=>({item,rank:item.slot??i})).sort((a,b)=>a.rank-b.rank).map(t=>t.item)
 }
 // A folder owns four physical cells but keeps one logical slot. Recompute
 // its footprint for each viewport without changing the saved position.
 function footprint(m,n){
  const local=n%m.size
  if(local%m.cols>=m.cols-1||local+m.cols>=m.size)return null
  const blocked=forPart(m,Math.floor(n/m.size)).blocked
  const box=[n,n+1,n+m.cols,n+m.cols+1]
  return box.some(i=>blocked.has(i%m.size))?null:box
 }
 function nearestSquare(m,origin,taken){
  const part=Math.floor(origin/m.size),base=part*m.size
  const col=origin%m.cols,row=Math.floor((origin-base)/m.cols)
  let best,score=Infinity
  for(const local of forPart(m,part).available){
   const dist=(local%m.cols-col)**2+(Math.floor(local/m.cols)-row)**2
   if(dist>=score)continue
   const box=footprint(m,base+local)
   if(!box||box.some(n=>taken.has(n)))continue
   best=box
   if(!dist)break
   score=dist
  }
  return best
 }
 function partition(m,items){
  if(!m.capacity)return []
  const cells=new Map(),occupied=new Set(),sheets=new Map()
  const large=new Map(),covered=new Map()
  function sheetFor(part){
   if(!sheets.has(part))sheets.set(part,{...forPart(m,part),profile:m.profile,base:part*m.size,part,cells,large,covered,tiles:new Map(),items:[]})
   return sheets.get(part)
  }
  function claim(item,n){
   const part=Math.floor(n/m.size)
   if(cells.has(item)||occupied.has(n)||forPart(m,part).blocked.has(n%m.size))return
   const sheet=sheetFor(part)
   cells.set(item,n);occupied.add(n);sheet.items.push(item)
  }
  const anchored=({anchor:a})=>a&&a[0]===m.cols&&a[1]===m.rows
  const fixed=items.some(anchored)
  const order=ordered(items)
  // Claim large folders first. Defer any displaced single icons to the
  // normal free-slot pass. Very short windows retain the compact preview.
  const regular=m.profile?.regular||m
  if(order.some(x=>x.items&&x.largeFolder)&&regular.available.some(n=>footprint(regular,n))){
   let firstOpen=0
   for(const [i,item] of order.entries()){
    if(!item.items||!item.largeFolder)continue
    const origin=anchored(item)?item.anchor[2]:cellAt(m,fixed?item.slot??i:i)
    const part=Math.floor(origin/m.size)
    let box=part>=firstOpen&&nearestSquare(m,origin,covered)
    if(!box){
     let next=Math.max(part+1,firstOpen)
     while(!(box=nearestSquare(m,next*m.size,covered)))next++
     if(part<=firstOpen)firstOpen=next
    }
    claim(item,box[0])
    large.set(item,box)
    for(const n of box){covered.set(n,item);occupied.add(n)}
   }
  }
  for(const item of items)if(anchored(item))claim(item,item.anchor[2])
  // Old free coordinates and holes from a different grid are not meaningful
  // in this shape. Keep them in storage so returning to it restores the layout.
  for(const [i,item] of order.entries()){
   if(cells.has(item))continue
   const s=fixed?item.slot??i:i
   claim(item,cellAt(m,s))
  }
  let next=0
  const at=s=>cellAt(m,s)
  for(const item of order){
   if(cells.has(item))continue
   while(occupied.has(at(next)))next++
   claim(item,at(next++))
  }
  // Don't create thousands of empty pages for a sparse imported backup.
  if(m.profile)for(const [part] of m.profile.entries)sheetFor(part)
  else if(!sheets.size)sheetFor(0)
  return [...sheets.values()].sort((a,b)=>a.part-b.part)
 }
 return {phoneRows,measure,partition,footprint,slotOf,planeWidth,ordered,withHome,withParts,forPart,slotStart,partOf,cellAt}
})()
if(typeof module!=='undefined')module.exports=DeskGrid
