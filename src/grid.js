// A sheet is always one viewport. Coordinates are local to its centred plane.
// Slots count usable cells; a manual drop also remembers its physical cell.
// This keeps sparse layouts usable when a widget moves or the window shrinks.
const DeskGrid=(()=>{
 function measure({viewport,height,w,h,columns,rows,widgets}){
  const margin=Math.min(86,Math.max(32,Math.round(viewport*.045)))
  const width=Math.max(w,viewport-margin*2)
  const edge=Math.min(60,Math.round(height*.07))
  const room=Math.max(h,height-2*edge)
  const cols=Math.max(1,Math.min(Math.floor(width/w),columns||Math.min(16,Math.round(width/(w+(viewport<540?4:24))))))
  rows=Math.max(1,Math.min(Math.floor(room/h),rows||Math.min(10,Math.round(room/(h+24)))))
  const pitch=room/rows,top=edge+(pitch-h)/2
  const size=cols*rows,blocked=new Set(),available=[],ranks=new Map()
  // Start around the upper third, then wrap to the top. The origin depends
  // only on the grid dimensions, never on the height of the search widget.
  const start=Math.round(rows/3)*cols
  for(let index=0;index<size;index++){
   const i=(index+start)%size
   const x=(viewport-width)/2+(i%cols+.5)*width/cols-w/2
   const y=top+Math.floor(i/cols)*pitch
   if(widgets.some(r=>x<r.right+6&&x+w>r.left-6&&y<r.bottom+6&&y+h>r.top-6))blocked.add(i)
  }
  // Only displace sites whose own cells are covered. Unaffected slots
  // keep their physical coordinates as the user moves the widgets.
  const capacity=size-blocked.size
  const spare=[]
  for(let k=capacity;k<size;k++){
   const i=(start+k)%size
   if(!blocked.has(i))spare.push(i)
  }
  for(let k=0;k<capacity;k++){
   const i=(start+k)%size
   const n=blocked.has(i)?spare.shift():i
   ranks.set(n,k);available.push(n)
  }
  return {width,span:width,height,w,h,cols,rows,pitch,top,size,blocked,available,ranks,capacity:available.length}
 }
 function slotOf(m,n){
  return Math.floor(n/m.size)*m.capacity+m.ranks.get(n%m.size)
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
  for(const item of items){
   if(cells.has(item))continue
   const s=item.slot
   if(s!=null)claim(item,Math.floor(s/m.capacity)*m.size+m.available[s%m.capacity])
   else if(item.pos){
    const [x,y]=item.pos
    const col=Math.min(m.cols-1,Math.floor(x*m.cols))
    const row=Math.min(m.rows-1,Math.floor(y*m.rows))
    claim(item,row*m.cols+col)
   }
  }
  let next=0
  for(const item of items){
   if(cells.has(item))continue
   while(occupied.has(next)||m.blocked.has(next%m.size))next++
   claim(item,next)
  }
  // Don't create thousands of empty pages for a sparse imported backup.
  if(!sheets.size)return [{...m,part:0,base:0,cells,tiles:new Map(),items:[]}]
  return [...sheets.values()].sort((a,b)=>a.part-b.part)
 }
 return {measure,partition,slotOf}
})()
if(typeof module!=='undefined')module.exports=DeskGrid
