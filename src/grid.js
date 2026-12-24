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
 function measure({viewport,height,w,h,columns,rows,widgets,limitWidth,iconSpacing='balanced'}){
  const region=Math.max(w,planeWidth(viewport,limitWidth))
  const edge=Math.min(60,Math.round(height*.07))
  const room=Math.max(h,height-2*edge)
  const gap={compact:0,balanced:10,wide:28}[iconSpacing]
  const pitchX=w+(viewport<540?Math.round(gap*.4):gap)
  const pitchY=h+8+gap
  const cols=Math.max(1,Math.min(Math.floor(region/w),columns||Math.min(16,Math.round(region/pitchX))))
  rows=Math.max(1,Math.min(Math.floor(room/h),rows||Math.min(10,Math.round(room/pitchY))))
  const width=Math.min(region,cols*pitchX)
  const pitch=Math.min(room/rows,pitchY),top=(height-rows*pitch+pitch-h)/2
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
 function slotOf(m,n){
  return Math.floor(n/m.size)*m.capacity+m.ranks.get(n%m.size)
 }
 function ordered(items){
  return items.map((item,i)=>({item,rank:item.slot??i})).sort((a,b)=>a.rank-b.rank).map(t=>t.item)
 }
 function partition(m,items){
  if(!m.capacity)return []
  const cells=new Map(),occupied=new Set(),sheets=new Map()
  function claim(item,n){
   if(occupied.has(n)||m.blocked.has(n%m.size))return
   const part=Math.floor(n/m.size)
   if(!sheets.has(part))sheets.set(part,{...m,base:part*m.size,part,cells,tiles:new Map(),items:[]})
   const sheet=sheets.get(part)
   cells.set(item,n);occupied.add(n);sheet.items.push(item)
  }
  for(const item of items){
   const a=item.anchor
   if(a&&a[0]===m.cols&&a[1]===m.rows)claim(item,a[2])
  }
  // Old free coordinates and holes from a different grid are not meaningful
  // in this shape. Keep them in storage so returning to it restores the layout.
  const fixed=items.some(({anchor:a})=>a&&a[0]===m.cols&&a[1]===m.rows)
  const order=ordered(items)
  for(const [i,item] of order.entries()){
   if(cells.has(item))continue
   const s=fixed?item.slot??i:i
   claim(item,Math.floor(s/m.capacity)*m.size+m.available[s%m.capacity])
  }
  let next=0
  const at=s=>Math.floor(s/m.capacity)*m.size+m.available[s%m.capacity]
  for(const item of order){
   if(cells.has(item))continue
   while(occupied.has(at(next)))next++
   claim(item,at(next++))
  }
  // Don't create thousands of empty pages for a sparse imported backup.
  if(!sheets.size)return [{...m,part:0,base:0,cells,tiles:new Map(),items:[]}]
  return [...sheets.values()].sort((a,b)=>a.part-b.part)
 }
 return {measure,partition,slotOf,planeWidth,ordered}
})()
if(typeof module!=='undefined')module.exports=DeskGrid
