// Free desktop coordinates stay in the plane's CSS pixels until commit. Plans
// are disposable: no item, grid anchor or browser bookmark is edited here.
const FreeArrange=(()=>{
 const clamp=(n,max)=>Math.max(0,Math.min(n,max))
 const width=(p,m)=>p.w??m.w,height=(p,m)=>p.h??m.h
 // Fit whole cells into a centred plane. A manual row can straddle the
 // centre (even) or have one cell on it (odd). Keep that phase across
 // zoom levels instead of oscillating half a cell when the count changes.
 function lattice(available,w,gap,items){
  const step=w+gap,capacity=Math.max(1,Math.floor((available+gap)/step))
  const sources=new Map(),counts=new Map()
  let common=0
  for(const item of items){
   const c=item.desktopCell?.[0],ratio=item.pos?.[0]
   if(c==null)continue
   // The old plane included a trailing fraction of a column. Its saved
   // ratio was c / (columns - 1 + fraction). No backup migration needed.
   const n=item.desktopCols??(c&&ratio?Math.floor(c/ratio+1e-7)+1:0)
   if(n<=c||n>20001)continue
   sources.set(item,n)
   counts.set(n,(counts.get(n)||0)+1)
   if(counts.get(n)>(counts.get(common)||0))common=n
  }
  // On a very narrow screen keep the full row if removing one cell
  // would needlessly wrap it (e.g. three large icons on three columns).
  let keepPhase=common&&capacity>1&&(capacity-common)%2!==0
  if(keepPhase&&capacity<=3){
   const rows=new Map()
   for(const item of items){
    if(!item.desktopCell)continue
    const row=item.desktopCell[1],count=(rows.get(row)||0)+1
    if(count>=capacity){keepPhase=false;break}
    rows.set(row,count)
   }
  }
  const cols=keepPhase?capacity-1:capacity
  const width=(cols-1)*step+w
  // Move neighbouring columns together. An island against an edge stays
  // there, a centred island retains its spacing, and aligned rows agree.
  const groups=new Map()
  for(const item of items){
   const n=sources.get(item)||common
   if(!item.desktopCell||!n||n===cols)continue
   if(!groups.has(n))groups.set(n,new Map())
   groups.get(n).set(item.desktopCell[0],0)
  }
  for(const [n,map] of groups){
   const used=[...map.keys()].sort((a,b)=>a-b)
   let edge=0
   for(let i=0,j;i<used.length;i=j){
    j=i+1
    while(j<used.length&&used[j]===used[j-1]+1)j++
    const len=j-i,first=used[i],room=cols-len
    // Overfull bands are wrapped later by manualLines in source order.
    const central=first<=Math.floor(n/2)&&used[j-1]>=Math.ceil(n/2)-1
    const fromCenter=first+(cols-n)/2
    const ideal=central?fromCenter:first*room/(n-len)
    const left=used.length>cols?fromCenter:
     Math.max(edge,Math.min(Math.round(ideal),room-(used.length-j)))
    for(let k=i;k<j;k++)map.set(used[k],left+k-i)
    edge=left+len
   }
  }
  const column=item=>{
   const c=item.desktopCell[0]
   return groups.get(sources.get(item)||common)?.get(c)??c
  }
  return {width,cols,column,projected:groups.size>0}
 }
 // The pointer, the preview and the committed icon use the same cell.
 // Widgets can still be positioned independently of the icon lattice.
 function snap(m,p,extend=false){
  if(!m.stepX||p.widget)return p
  const col=Math.min(m.cols-1,Math.floor((m.width-width(p,m)+.01)/m.stepX))
  const row=extend?Infinity:Math.floor((m.height-height(p,m)-m.top+.01)/m.pitch)
  return {...p,x:clamp(Math.round(p.x/m.stepX),col)*m.stepX,
   y:m.top+clamp(Math.round((p.y-m.top)/m.pitch),row)*m.pitch}
 }
 function bounds(m,points){
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity
  for(const p of points.values()){
   left=Math.min(left,p.x);top=Math.min(top,p.y)
   right=Math.max(right,p.x+width(p,m));bottom=Math.max(bottom,p.y+height(p,m))
  }
  return {left,top,right,bottom,w:right-left,h:bottom-top}
 }
 function limits(m,points){
  const b=bounds(m,points)
  const max=Math.max(1,Math.min(points.size,m.stepX?m.cols:Math.floor(m.width/m.w)))
  const cols=Math.round(Math.sqrt(points.size*b.w*m.h/(b.h*m.w)))
  return {max,columns:Math.max(1,Math.min(max,cols))}
 }
 // Index obstacles by row. Testing a single preview must not compare every
 // icon with every other icon on a long, scrollable sheet.
 function space(m,selected,extend=false){
  const bands=new Map()
  function reserve(p){
   for(let i=Math.floor(p.y/m.h);i<=Math.floor((p.y+height(p,m)-.01)/m.h);i++){
    if(!bands.has(i))bands.set(i,[])
    bands.get(i).push(p)
   }
  }
  for(const [item,p] of m.placed)if(!selected.has(item))reserve(p)
  function clear(p){
   const right=p.x+width(p,m),bottom=p.y+height(p,m)
   const a=p.widget?m.widgetArea:null
   if(p.x<(a?.left??0)-.01||p.y<(a?.top??0)-.01||right>(a?.right??m.width)+.01||
      !extend&&bottom>(a?.bottom??m.height)+.01||m.blocked(p,selected))return false
   for(let i=Math.floor((p.y-20)/m.h);i<=Math.floor((bottom+20-.01)/m.h);i++){
    if(bands.get(i)?.some(q=>{
     const gap=p.widget&&q.widget?20:p.widget||q.widget?6:0
     return q.x<right+gap-.01&&q.y<bottom+gap-.01&&
      q.x+width(q,m)>p.x-gap+.01&&q.y+height(q,m)>p.y-gap+.01
    }))return false
   }
   return true
  }
  return {clear,reserve}
 }
 function move(m,start,dx,dy){
  if(!start.size)return null
  // The outer margins belong to the viewport. A widget can extend into
  // them, even while moving with icons confined to the inset lattice.
  let left=-Infinity,top=-Infinity,right=Infinity,bottom=Infinity,icons=false
  for(const p of start.values()){
   const a=p.widget?m.widgetArea:null
   if(!p.widget)icons=true
   left=Math.max(left,(a?.left??0)-p.x)
   right=Math.min(right,(a?.right??m.width)-p.x-width(p,m))
   top=Math.max(top,(a?.top??(m.stepX&&!p.widget?m.top:0))-p.y)
   bottom=Math.min(bottom,(a?.bottom??m.height)-p.y-height(p,m))
  }
  if(left>right+.01||top>bottom+.01)return null
  if(m.stepX&&icons){
   const delta=(d,step,min,max)=>step*Math.max(Math.ceil((min-.01)/step),Math.min(Math.round(d/step),Math.floor((max+.01)/step)))
   dx=delta(dx,m.stepX,left,right)
   dy=delta(dy,m.pitch,top,bottom)
  }else{
   dx=Math.max(left,Math.min(dx,right))
   dy=Math.max(top,Math.min(dy,bottom))
  }
  const result=new Map(),room=space(m,start)
  for(const [item,p] of start){
   const dest={...p,x:p.x+dx,y:p.y+dy}
   if(!room.clear(dest))return null
   result.set(item,dest)
  }
  return result
 }
 // Read one complete line at a time. Sorting every icon by x alone would
 // interleave the rows on the second application of the exact same command.
 function visualOrder(m,items,vertical=false){
  const line=p=>vertical?p.x+width(p,m)/2:p.y+height(p,m)/2
  const along=p=>vertical?p.y:p.x
  const compare=(a,b)=>along(a[1])-along(b[1])
  const list=[...items].sort((a,b)=>line(a[1])-line(b[1])||compare(a,b))
  const rows=[],slack=(vertical?m.w:m.h)*.48
  for(const pair of list){
   if(!rows.length||line(pair[1])-line(rows.at(-1)[0][1])>slack)rows.push([])
   rows.at(-1).push(pair)
  }
  return rows.flatMap(row=>row.sort(compare))
 }
 // On resize, the saved centres get closer but the artwork and labels
 // retain their pixel size. Recover nearby runs before resolving collisions
 // so a single blocked tile cannot scatter a row across the page.
 function manualLines(m,items){
  const bands=[],lines=[]
  const columns=Math.max(1,Math.floor(m.width/m.w))
  for(const entry of [...items].sort((a,b)=>a[1].y-b[1].y)){
   if(!bands.length||entry[1].y-bands.at(-1)[0][1].y>m.h*.24)bands.push([])
   bands.at(-1).push(entry)
  }
  for(const band of bands)band.sort((a,b)=>a[1].x-b[1].x)
  const near=(a,b)=>b[1].x-a[1].x<=m.w*1.85
  for(let i=0;i<bands.length;i++){
   const band=bands[i]
   // A block of aligned rows that no longer fits should read across the
   // whole block (5+5 becomes 4+4+2). Never join separate islands.
   if(band.length>columns&&band.every((p,j)=>!j||near(band[j-1],p))){
    const block=band.slice(),pitch=m.width/columns
    while(i+1<bands.length){
     const next=bands[i+1]
     if(next.length>band.length||next[0][1].y-bands[i][0][1].y>m.h*1.75||
        next.some(([,p],j)=>Math.abs(p.x-band[j][1].x)>m.w*.18))break
     for(const pair of next)block.push(pair)
     i++
    }
    for(let k=0;k<block.length;k+=columns){
     const y=band[0][1].y+k/columns*(m.h+6)
     lines.push(block.slice(k,k+columns).map(([id],j)=>[id,{x:(j+.5)*pitch-m.w/2,y}]))
    }
    continue
   }
   const fits=band.length<=columns
   let edge=0
   for(let start=0;start<band.length;){
    let end=start+1
    while(end<band.length&&near(band[end-1],band[end]))end++
    const run=band.slice(start,end)
    start=end
    const cols=Math.min(columns,run.length)
    // Keep independent clusters apart if the whole band still fits.
    // Padding belongs inside a tile, so a legal zero-gap row never moves.
    const right=m.width-m.w-(fits?(band.length-end)*m.w:0)
    const offsets=[0]
    for(let i=1;i<cols;i++){
     // Preserve hand-set gaps, expanding only compressed pairs. Leave
     // enough room for every remaining column before wrapping a line.
     const dx=run[i][1].x-run[i-1][1].x
     const limit=right-edge-(cols-1-i)*m.w
     offsets.push(Math.min(limit,offsets[i-1]+Math.max(m.w,dx)))
    }
    const span=offsets.at(-1)
    const left=Math.max(edge,Math.min((run[0][1].x+run.at(-1)[1].x-span)/2,right-span))
    if(fits)edge=left+span+m.w
    for(let i=0;i<run.length;i+=cols){
     lines.push(run.slice(i,i+cols).map(([id,p],j)=>[id,{x:left+offsets[j],y:p.y}]))
    }
   }
  }
  return lines
 }
 // Recognize rows and columns before snapping individual icons. Otherwise
 // rounding absolute coordinates can split a slightly wavy line in two.
 function alignedAxis(items,key,size,limit,gap,preservePitch){
  const bands=[]
  for(const [id,p] of [...items].sort((a,b)=>a[1][key]-b[1][key])){
   const v=p[key]
   if(!bands.length||v-bands.at(-1).start>size*.45)bands.push({start:v,sum:0,ids:[]})
   const band=bands.at(-1)
   band.ids.push(id);band.sum+=v
  }
  let step=size+gap,previous
  for(const band of bands){
   band.center=band.sum/band.ids.length
   band.slot=previous?previous.slot+Math.max(1,Math.round((band.center-previous.center)/step)):0
   previous=band
  }
  const last=bands.at(-1)
  if(preservePitch&&last.slot)step=Math.max(size,Math.round((last.center-bands[0].center)/last.slot))
  if(last.slot*step+size>limit+.01)return
  const mean=bands.reduce((sum,b)=>sum+b.sum-b.ids.length*b.slot*step,0)/items.size
  const start=clamp(Math.round(mean),limit-size-last.slot*step)
  const axis=new Map()
  for(const band of bands)for(const id of band.ids)axis.set(id,start+band.slot*step)
  return axis
 }
 function nearby(m,items,b,gap,preservePitch){
  if(![...items.values()].some(p=>p.w||p.h)){
   const x=alignedAxis(items,'x',m.w,m.width,gap,preservePitch)
   const y=alignedAxis(items,'y',m.h,m.height,gap,preservePitch)
   if(x&&y){
    const aligned=new Map(),room=space(m,items)
    for(const id of items.keys()){
     const p={x:x.get(id),y:y.get(id)}
     if(!room.clear(p))break
     aligned.set(id,p);room.reserve(p)
    }
    if(aligned.size===items.size)return aligned
   }
  }
  // Large folders or fixed neighbours can block an entire row. Fall
  // back to nearby vacancies without moving any of those obstacles.
  const dx=m.w+gap,dy=m.h+gap
  const cols=Math.floor((m.width+gap)/dx),rows=Math.floor((m.height+gap)/dy)
  if(!cols||!rows||cols*rows<items.size)return null
  const origin=(edge,step,slack)=>clamp(edge-Math.round(edge/step)*step,slack)
  const left=origin(b.left,dx,m.width+gap-cols*dx)
  const top=origin(b.top,dy,m.height+gap-rows*dy)
  const result=new Map(),room=space(m,items)
  const list=visualOrder(m,items).sort((a,b)=>Number(!!b[1].w)-Number(!!a[1].w))
  for(const [item,p] of list){
   const x0=clamp(Math.round((p.x-left)/dx),cols-1)
   const y0=clamp(Math.round((p.y-top)/dy),rows-1)
   let best,distance=Infinity
   function consider(x,y){
    if(x<0||y<0||x>=cols||y>=rows)return
    const dest={...p,x:left+x*dx,y:top+y*dy}
    const d=(dest.x-p.x)**2+(dest.y-p.y)**2
    if(d<distance&&room.clear(dest)){distance=d;best=dest}
   }
   for(let r=0;r<Math.max(rows,cols)&&!best;r++){
    for(let x=Math.max(0,x0-r);x<=Math.min(cols-1,x0+r);x++){
     consider(x,y0-r)
     if(r)consider(x,y0+r)
    }
    if(x0-r>=0||x0+r<cols)for(let y=y0-r+1;y<y0+r;y++){
     consider(x0-r,y);consider(x0+r,y)
    }
   }
   if(!best)return null
   result.set(item,best);room.reserve(best)
  }
  return result
 }
 // Sweep down a column (or across a row), skipping blocked cells. Reuse
 // the same order for one-shot tidy, live auto-arrange and crowded previews.
 // Overflow continues in a new strip below the viewport on scrollable pages.
 function flow(m,items,{mode='column',gap=8,columns=Infinity,extend=false}={}){
  const vertical=mode==='column',room=space(m,items,extend)
  const dx=m.w+gap,dy=m.h+gap
  const cols=Math.min(columns,Math.floor((m.width+gap+.01)/dx))
  const visible=vertical&&extend?Math.min(m.height,Math.max(m.h,m.viewport??m.height)):m.height
  const rows=Math.floor((visible+gap+.01)/dy)
  if(!cols||!rows)return null
  const count=cols*rows,result=new Map()
  let cursor=0
  for(const [item,p] of items){
   if(width(p,m)>m.width+.01||!extend&&height(p,m)>m.height+.01)return null
   // A wide item may need two rows. Bound every search even if a
   // page's entire visible area is reserved by fixed controls.
   const max=extend&&!p.widget?Math.max(count,cursor)+count+cols*4:count
   let found=false
   while(cursor<max){
    const i=cursor++,n=i%count
    const x=(vertical?Math.floor(n/rows):n%cols)*dx
    const y=(vertical?n%rows:Math.floor(n/cols))*dy+Math.floor(i/count)*rows*dy
    const dest={...p,x,y}
    if(!room.clear(dest))continue
    result.set(item,dest)
    room.reserve(dest)
    found=true
    break
   }
   if(!found)return null
  }
  return result
 }
 // A line can contain different sized objects. Wrap by physical length,
 // including the requested gap, rather than by the number of icons.
 function lines(m,list,vertical,gap){
  const limit=vertical?Math.min(m.viewport??m.height,m.height):m.width
  const length=list.reduce((sum,[,p])=>sum+(vertical?height(p,m):width(p,m))+gap,-gap)
  if(length<=limit+.01)list.sort(([,a],[,b])=>vertical?a.y-b.y:a.x-b.x)
  const packed=new Map()
  let cross=0,start=0
  while(start<list.length){
   let length=0,thick=0,end=start
   while(end<list.length){
    const p=list[end][1],size=vertical?height(p,m):width(p,m)
    if(end>start&&length+size>limit+.01)break
    thick=Math.max(thick,vertical?width(p,m):height(p,m))
    length+=size+gap
    end++
   }
   let along=0
   for(let j=start;j<end;j++){
    const [id,p]=list[j],offset=cross+(thick-(vertical?width(p,m):height(p,m)))/2
    packed.set(id,{...p,x:vertical?offset:along,y:vertical?along:offset})
    along+=(vertical?height(p,m):width(p,m))+gap
   }
   start=end
   cross+=thick+gap
  }
  return packed
 }
 function pack(m,items,mode,columns,gap){
  const list=visualOrder(m,items,mode==='column')
  if(mode==='row'||mode==='column')return lines(m,list,mode==='column',gap)
  const cols=Math.min(columns,Math.max(1,Math.floor((m.width+gap)/(m.w+gap))))
  const widths=Array(cols).fill(0),heights=Array(Math.ceil(list.length/cols)).fill(0)
  list.forEach(([,p],i)=>{
   const c=i%cols,r=Math.floor(i/cols)
   widths[c]=Math.max(widths[c],width(p,m));heights[r]=Math.max(heights[r],height(p,m))
  })
  function centers(sizes){
   let offset=0
   return sizes.map(size=>{const center=offset+size/2;offset+=size+gap;return center})
  }
  const x=centers(widths),y=centers(heights)
  return new Map(list.map(([item,p],i)=>[item,{...p,
   x:x[i%cols]-width(p,m)/2,y:y[Math.floor(i/cols)]-height(p,m)/2}]))
 }
 // Arrange desktop icons in whole cells, treating any selected widget as
 // a block. The output is both the hover preview and the persisted plan.
 function desktopPlan(m,items,mode,columns,gap){
  const stride=1+gap,dx=m.stepX*stride,dy=m.pitch*stride
  const cols=Math.ceil(m.cols/stride)
  const rows=Math.ceil((m.visibleRows??Math.max(1,Math.floor((m.height-m.top-m.h)/m.pitch)+1))/stride)
  const shape={width:cols*dx,height:rows*dy,w:dx,h:dy}
  const blocks=new Map()
  for(const [id,p] of items){
   const w=p.widget?Math.ceil((p.w+20)/dx)*dx:dx
   const h=p.widget?Math.ceil((p.h+20)/dy)*dy:dy
   blocks.set(id,{x:p.x,y:p.y,w,h})
  }
  if(mode==='near'){
   const bands=new Map()
   for(const p of items.values()){
    const row=Math.round((p.y-m.top)/m.pitch)
    bands.set(row,(bands.get(row)||0)+1)
   }
   columns=Math.max(...bands.values())
  }
  const packed=pack(shape,blocks,mode,Math.min(columns,items.size),0)
  const offsets=new Map()
  for(const [id,p] of packed)offsets.set(id,{...items.get(id),
   x:Math.round(p.x/m.stepX)*m.stepX,y:Math.round(p.y/m.pitch)*m.pitch})
  const old=bounds(m,items),box=bounds(m,offsets)
  const anchor=snap(m,{x:(old.left+old.right-box.w)/2,y:(old.top+old.bottom-box.h)/2,w:box.w,h:box.h})
  const extend=!!m.scrollable&&![...items.values()].some(p=>p.widget)
  const room=space(m,items,extend)
  // Prefer the current centre. Slide the arrangement by whole cells around
  // occupied positions before falling back to the next available line.
  const tries=[]
  for(let r=-4;r<=4;r++)for(let c=-4;c<=4;c++)tries.push([c,r])
  tries.sort(([a,b],[c,d])=>a*a+b*b-c*c-d*d)
  for(const [c,r] of tries){
   const x=anchor.x+c*m.stepX,y=anchor.y+r*m.pitch
   if(x<0||y<m.top||x+box.w>m.width+.01||!extend&&y+box.h>m.height+.01)continue
   const result=new Map()
   for(const [id,p] of offsets){
    const q={...p,x:p.x+x,y:p.y+y}
    if(!room.clear(q))break
    result.set(id,q)
   }
   if(result.size===items.size)return result
  }
  const vertical=mode==='column',across=mode==='grid'||mode==='near'?Math.min(cols,columns):cols
  const count=across*rows,result=new Map()
  // When the nearby block is occupied, start at the selection's own
  // strip. Long desktops may be several screens deep. Earlier holes
  // should neither take the selection offscreen nor cap the search.
  const first=extend?Math.floor(Math.max(0,old.top-m.top)/dy):0
  let cursor=vertical?Math.floor(first/rows)*count:first*across
  const strips=Math.ceil(m.height/(rows*dy))
  const end=(strips+(extend?Math.ceil(items.size/count)+1:0))*count
  for(const [id,p] of offsets){
   while(cursor<end){
    const i=cursor++,n=i%count
    const q={...p,x:(vertical?Math.floor(n/rows):n%across)*dx,
     y:m.top+((vertical?n%rows:Math.floor(n/across))+Math.floor(i/count)*rows)*dy}
    if(!room.clear(q))continue
    result.set(id,q);room.reserve(q);break
   }
   if(!result.has(id))return null
  }
  return result
 }
 function plan(m,ids,{mode='near',columns=1,gap=m.stepX?0:8,preservePitch=false}={}){
  const items=new Map()
  for(const id of ids){
   if(!m.placed.has(id))return null
   items.set(id,m.placed.get(id))
  }
  if(items.size<2||!Number.isInteger(columns)||columns<1||!Number.isFinite(gap)||gap<0)return null
  if(m.stepX&&[...items.values()].some(p=>!p.widget))return desktopPlan(m,items,mode,columns,gap)
  const b=bounds(m,items)
  if(mode==='near')return nearby(m,items,b,gap,preservePitch)
  if([...items.values()].some(p=>p.widget))gap=Math.max(gap,[...items.values()].filter(p=>p.widget).length>1?20:6)
  const packed=pack(m,items,mode,Math.min(columns,items.size),gap)
  const fallback=()=>flow(m,packed,{mode,gap,columns:mode==='grid'?columns:Infinity,
   extend:!!m.scrollable&&!([...items.values()].some(p=>p.widget))})
  const box=bounds(m,packed)
  if(box.w>m.width+.01||box.h>m.height+.01)return fallback()
  const x=clamp(Math.round((b.left+b.right-box.w)/2),m.width-box.w)
  const y=clamp(Math.round((b.top+b.bottom-box.h)/2),m.height-box.h)
  // Keep the centre when possible. Nudge around small obstacles without
  // jumping to the opposite corner of the desktop.
  const room=space(m,items)
  function fits(x,y){
   for(const p of packed.values())if(!room.clear({...p,x:x+p.x,y:y+p.y}))return false
   return true
  }
  const offsets=[]
  for(let j=-4;j<=4;j++)for(let i=-4;i<=4;i++)offsets.push([i*m.w/4,j*m.h/4])
  offsets.sort(([a,b],[c,d])=>a*a+b*b-c*c-d*d)
  for(const [dx,dy] of offsets){
   const left=clamp(x+dx,m.width-box.w),top=clamp(y+dy,m.height-box.h)
   if(fits(left,top))return new Map([...packed].map(([id,p])=>[id,{...p,x:p.x+left,y:p.y+top}]))
  }
  return fallback()
 }
 return {plan,move,snap,limits,bounds,flow,manualLines,lattice}
})()
if(typeof module!=='undefined')module.exports=FreeArrange
