const test=require('node:test')
const assert=require('node:assert/strict')
const A=require('../plugins/full/arrange.js')
const canvas=(points,blocked=()=>false,width=1180,height=850)=>({
 width,height,w:90,h:80,blocked,placed:new Map(points.map((p,i)=>[i,{x:p[0],y:p[1],...(p[2]?{w:p[2],h:p[3]}:{})}]))
})
const intersects=(a,b,m)=>a.x+(a.w||m.w)>b.x+.01&&b.x+(b.w||m.w)>a.x+.01&&
 a.y+(a.h||m.h)>b.y+.01&&b.y+(b.h||m.h)>a.y+.01
test('the Windows lattice splits the spare pixels, even for imported hand-placed rows',()=>{
 const layout=(width,items)=>A.lattice(width-20,82,8,items)
 const row=(cols,ids,extra=0)=>ids.map(c=>({desktopCell:[c,3],pos:[c/(cols-1+extra),.4]}))
 const auto=layout(1440,[])
 assert.equal(auto.cols,15)
 assert.equal(auto.width,1342)
 for(const cols of [14,15]){
  const mid=Math.floor((cols-1)/2)
  const ids=cols%2?[mid-1,mid,mid+1]:[mid,mid+1]
  for(const extra of [0,.88]){
   const items=row(cols,ids,extra),before=structuredClone(items)
   for(const width of [1920,730,1141,1750,1440,1272,1362]){
    const grid=layout(width,items)
    const center=item=>(width-grid.width)/2+41+grid.column(item)*90
    assert.ok(grid.width<=width-20)
    assert.equal(center(items[0])+center(items.at(-1)),width)
    for(let i=1;i<items.length;i++)assert.equal(center(items[i])-center(items[i-1]),90)
   }
   assert.deepEqual(items,before)
  }
 }
 const items=row(15,[0,1,6,7,8,13,14])
 for(const width of [1920,1141,1362]){
  const grid=layout(width,items)
  const c=(grid.cols-1)/2
  assert.deepEqual(items.map(grid.column),[0,1,c-1,c,c+1,grid.cols-2,grid.cols-1])
 }
 const edited=row(9,[2,4,5,6,8])
 assert.deepEqual(edited.map(layout(1362,edited).column),[4,7,8,9,14])
 const left={pos:[0,.5],desktopCell:[0,4],desktopCols:11}
 assert.equal(layout(1141,[left]).cols,11)
 assert.equal(layout(1141,[left]).column(left),0)
})
test('Windows desktop snaps to a stable cell and clamps both sizes at the edges',()=>{
 const m={...canvas([],()=>false,640,450),cols:6,top:12,stepX:98,pitch:88}
 assert.deepEqual(A.snap(m,{x:48,y:55}),{x:0,y:12})
 assert.deepEqual(A.snap(m,{x:50,y:57}),{x:98,y:100})
 assert.deepEqual(A.snap(m,{x:620,y:440}),{x:490,y:364})
 assert.deepEqual(A.snap(m,{x:620,y:440,w:188,h:168}),{x:392,y:276,w:188,h:168})
})
test('Windows desktop moves a selection as a unit with no partial or off-grid drops',()=>{
 const m={...canvas([[0,12],[98,100],[294,188]],()=>false,640,450),cols:6,top:12,stepX:98,pitch:88}
 const start=new Map([[0,m.placed.get(0)],[1,m.placed.get(1)]])
 assert.deepEqual([...A.move(m,start,60,110).values()],[{x:98,y:100},{x:196,y:188}])
 assert.deepEqual([...A.move(m,start,800,510).values()],[{x:392,y:276},{x:490,y:364}])
 assert.equal(A.move(m,start,196,88),null)
})
test('a centred icon plane does not trim a wide search widget or its drag area',()=>{
 const m={...canvas([],()=>false,450,700),cols:5,top:12,stepX:90,pitch:88,
  widgetArea:{left:-54,top:36,right:504,bottom:680}}
 const search={x:-45,y:80,w:540,h:46,widget:true}
 const icons={x:0,y:276}
 const single=new Map([['q',search]])
 assert.equal(A.move(m,single,-30,14).get('q').x,-54)
 assert.equal(A.move(m,single,60,14).get('q').x,-36)
 const mixed=new Map([['q',search],['site',icons]])
 const shifted=A.move(m,mixed,110,92)
 assert.deepEqual(shifted.get('q'),{...search,y:168})
 assert.deepEqual(shifted.get('site'),{...icons,y:364})
})
test('rearranging deep in a long Windows desktop keeps the selection nearby, even with earlier holes',()=>{
 const fixed=Array.from({length:144},(_,i)=>[i%6*98,12+Math.floor(i/6)*88])
 const m={...canvas(fixed,()=>false,580,2128),cols:6,top:12,stepX:98,pitch:88,visibleRows:4,scrollable:true}
 const ids=[96,104,112]
 for(const gap of [0,1])for(const mode of ['row','column','grid']){
  for(const holes of [false,true]){
   const target={...m,placed:new Map(m.placed)}
   if(holes)for(const n of [0,1,2,3,4])target.placed.delete(n)
   const plan=A.plan(target,ids,{mode,gap,columns:2})
   assert.equal(plan?.size,ids.length,mode+' gap '+gap)
   assert.ok(A.bounds(m,plan).top>=12+16*m.pitch,'shortcuts jumped to the beginning of the desktop')
   valid({...target,height:4000},plan)
  }
 }
})
function valid(m,plan){
 const occupied=[...m.placed].filter(([id])=>!plan.has(id)).map(([,p])=>p)
 for(const p of plan.values()){
  assert.ok(p.x>=0&&p.y>=0&&p.x+(p.w||m.w)<=m.width+.01&&p.y+(p.h||m.h)<=m.height+.01)
  assert.ok(!m.blocked(p))
  assert.ok(!occupied.some(q=>intersects(p,q,m)))
  occupied.push(p)
 }
}
test('resize leaves exact user spacing, including the last column, intact',()=>{
 const m=canvas([[2,70],[128,69],[218,70],[310,71]],()=>false,400)
 const placed=[...m.placed]
 assert.deepEqual(A.manualLines(m,placed),[placed])
})
test('resize keeps nearby runs in order and does not merge distant islands',()=>{
 const m=canvas([[0,90],[44,91],[75,90],[355,90],[395,91],[440,90]],()=>false,550)
 const lines=A.manualLines(m,[...m.placed].reverse())
 assert.deepEqual(lines.map(line=>line.map(([i])=>i)),[[0,1,2],[3,4,5]])
 valid(m,new Map(lines.flat()))
})
test('resize wraps only when a full row cannot fit, without dropping a tail',()=>{
 for(let width=90;width<=680;width++){
  const n=7,m=canvas(Array.from({length:n},(_,i)=>[i*(width-90)/(n+1),245]),()=>false,width)
  const lines=A.manualLines(m,[...m.placed])
  assert.deepEqual(lines.flat().map(([i])=>i),[0,1,2,3,4,5,6])
  assert.equal(lines.length,Math.ceil(n/Math.floor(width/m.w)))
  for(const line of lines)valid({...m,placed:new Map()},new Map(line))
 }
})
test('adjacent aligned rows wrap continuously without swallowing intentional gaps',()=>{
 const points=[75,169,500].flatMap(y=>Array.from({length:5},(_,i)=>[17+i*28,y]))
 const m=canvas(points,()=>false,380)
 const lines=A.manualLines(m,[...m.placed])
 assert.deepEqual(lines.map(line=>line.map(([i])=>i)),[[0,1,2,3],[4,5,6,7],[8,9],[10,11,12,13],[14]])
 for(const line of lines)assert.equal(new Set(line.map(([,p])=>p.y)).size,1)
 assert.equal(lines[3][0][1].y,500)
 valid(m,new Map(lines.flat()))
})
test('nearby alignment preserves islands, rejects collisions, and runs without model writes',()=>{
 const m=canvas([[90,160],[193,163],[792,157],[888,159],[391,340]])
 const before=structuredClone(m.placed)
 const next=A.plan(m,[3,2,1,0],{mode:'near',gap:10})
 assert.equal(next.size,4)
 valid(m,next)
 assert.ok(next.get(2).x-next.get(1).x>470)
 assert.equal(next.get(1).x-next.get(0).x,100)
 assert.equal(next.get(1).y,next.get(3).y)
 assert.ok(!next.has(4))
 assert.deepEqual(m.placed,before)
})
test('alignment reads slightly uneven rows as one grid, without new holes or reversing a pair',()=>{
 const m=canvas(Array.from({length:50},(_,i)=>[128+i%10*136+(i*7%19)-9,288+Math.floor(i/10)*124+(i*13%21)-10]),()=>false,1576,1000)
 m.w=108;m.h=99
 const ids=Array.from({length:15},(_,i)=>i%5+Math.floor(i/5)*10)
 for(const preservePitch of [true,false]){
  const p=A.plan(m,ids,{mode:'near',gap:8,preservePitch})
  valid(m,p)
  const dx=p.get(1).x-p.get(0).x,dy=p.get(10).y-p.get(0).y
  for(const i of ids){
   assert.equal(p.get(i).x,p.get(0).x+dx*(i%10))
   assert.equal(p.get(i).y,p.get(0).y+dy*Math.floor(i/10))
   if(preservePitch){
    assert.ok(Math.abs(p.get(i).x-m.placed.get(i).x)<=18)
    assert.ok(Math.abs(p.get(i).y-m.placed.get(i).y)<=18)
   }
  }
 }
})
test('50 freely positioned shortcuts keep their visual order, including when selected backwards',()=>{
 const m=canvas(Array.from({length:50},(_,i)=>[68+i%10*103+(i%3),286+Math.floor(i/10)*96-(i%5)]))
 const ids=[...m.placed.keys()].reverse()
 const plan=A.plan(m,ids,{mode:'grid',columns:10,gap:12})
 valid(m,plan)
 assert.equal(plan.size,50)
 for(let i=0;i<50;i++){
  assert.equal(plan.get(i).x-plan.get(0).x,i%10*102)
  assert.equal(plan.get(i).y-plan.get(0).y,Math.floor(i/10)*92)
 }
 for(const mode of ['row','column']){
  const wrapped=A.plan(m,ids,{mode,gap:8})
  assert.equal(wrapped.size,50)
  valid(m,wrapped)
  assert.deepEqual(wrapped,A.plan(m,[...ids].reverse(),{mode,gap:8}))
 }
 assert.deepEqual(A.plan(m,ids,{mode:'near',gap:8}),A.plan(m,ids.reverse(),{mode:'near',gap:8}))
})
test('row, column and a rigid translation respect large folders, edges, neighbours and widgets',()=>{
 const m=canvas([[50,150],[287,162,190,170],[550,143],[950,185]],p=>p.y<95)
 const row=A.plan(m,[1,0,2],{mode:'row',gap:15})
 valid(m,row)
 assert.equal(row.get(1).x-row.get(0).x,105)
 assert.equal(row.get(2).x-row.get(1).x,205)
 const col=A.plan(m,[1,0,2],{mode:'column',gap:9})
 valid(m,col)
 assert.equal(new Set([...col.values()].map(p=>p.x+(p.w||m.w)/2)).size,1)
 const shift=A.move(m,row,-1200,245)
 valid(m,shift)
 assert.equal(shift.get(0).x,0)
 assert.equal(shift.get(1).x,105)
 assert.equal(A.move(m,row,0,-600),null)
 assert.equal(A.move(m,row,950-row.get(2).x,185-row.get(2).y),null)
})
test('rows and columns use the last slot before wrapping and skip fixed items',()=>{
 const m=canvas(Array.from({length:8},(_,i)=>[i%3*100,Math.floor(i/3)*90]),()=>false,290,260)
 const ids=[7,6,5,4,3,2,1,0]
 for(const mode of ['row','column']){
  const plan=A.plan(m,ids,{mode,gap:10})
  valid(m,plan)
  const axes=mode==='row'?['x','y']:['y','x']
  const points=[...plan.values()]
  assert.equal(points[0][axes[1]],points[2][axes[1]])
  assert.equal(points[0][axes[0]],points[3][axes[0]])
  assert.ok(points[3][axes[1]]>points[0][axes[1]])
  assert.ok(points[1][axes[0]]>points[0][axes[0]])
  m.placed.set('fixed',{x:100,y:90})
  const around=A.plan(m,ids,{mode,gap:10})
  assert.equal(around.size,8)
  valid(m,around)
  m.placed.delete('fixed')
 }
})
test('automatic arrangement fills down the left edge first and respects widget bounds',()=>{
 const m=canvas([[210,130],[120,60],[0,0],[95,150]],p=>p.x<90&&p.y<70,300,260)
 const plan=A.flow(m,m.placed,{gap:10})
 valid(m,plan)
 assert.deepEqual([...plan.values()],[{x:0,y:90},{x:0,y:180},{x:100,y:0},{x:100,y:90}])
})
test('a wrapped line stays in visual reading order on repeat, even on a long canvas',()=>{
 const m=canvas(Array.from({length:8},(_,i)=>[i%3*100,Math.floor(i/3)*90]),()=>false,290,1280)
 m.viewport=260
 m.scrollable=true
 const keys=[...m.placed.keys()]
 for(const mode of ['row','column']){
  const plan=A.plan(m,keys,{mode,gap:10})
  valid(m,plan)
  assert.equal(new Set([...plan.values()].map(p=>p.x)).size,3)
  assert.equal(new Set([...plan.values()].map(p=>p.y)).size,3)
  const again=A.plan({...m,placed:plan},[...keys].reverse(),{mode,gap:10})
  assert.deepEqual(again,plan)
 }
})
test('crowded free canvases use another strip without overwriting unselected icons',()=>{
 for(const mode of ['row','column','grid']){
  const m=canvas(Array.from({length:14},(_,i)=>[i%3*100,Math.floor(i/3)*90]),()=>false,290,260)
  const keys=[...m.placed.keys()].slice(1)
  const plan=A.plan({...m,scrollable:true},keys,{mode,gap:10,columns:3})
  assert.equal(plan.size,13)
  valid({...m,height:900},plan)
  assert.ok(A.bounds(m,plan).bottom>260)
 }
})
test('no solution cannot partially move selected icons',()=>{
 const m=canvas([[0,0],[90,0]],()=>false,180,80)
 const old=structuredClone(m.placed)
 for(const mode of ['near','grid','row','column']){
  assert.equal(A.plan(m,[0,1],{mode,gap:6,columns:2}),null)
 }
 assert.deepEqual(m.placed,old)
})
