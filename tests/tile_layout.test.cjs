// Exercise the same coordinate planner that ships inside the desktop plugin.
const test=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const code=readFileSync(require.resolve('../plugins/community/tiles/desktop.js'),'utf8')
const {tileLayout,footprint,makeRoom,storeCells,restoreCell}=runInNewContext(
 code+'\n;({tileLayout,footprint,makeRoom,storeCells,restoreCell})',{})
const xy=r=>[r.x,r.y]
const snapshot=cells=>Array.from(cells,([p,r])=>[p.uid,...xy(r),r.w,r.h]).sort((a,b)=>a[0]-b[0])

function valid(plan,cols){
 const occupied=new Set()
 for(const r of plan.values()){
  assert.ok(r.x>=0&&r.y>=0&&r.x+r.w<=cols)
  for(let y=r.y;y<r.y+r.h;y++)for(let x=r.x;x<r.x+r.w;x++){
   const cell=y*cols+x
   assert.ok(!occupied.has(cell),'two tiles share '+x+','+y)
   occupied.add(cell)
  }
 }
}

test('half steps, deliberate holes, and a small tile inside an occupied row',()=>{
 const pins=Array.from({length:8},(_,uid)=>({size:'m',uid}))
 const base=tileLayout(pins,8)
 const [a,b,c,d]=pins
 const lower=makeRoom(base,c,{x:5,y:5,w:2,h:2},8)
 assert.deepEqual(xy(lower.get(c)),[5,5])
 for(const p of pins)if(p!==c)assert.equal(lower.get(p),base.get(p))
 const small=makeRoom(lower,c,{x:2,y:0,w:1,h:1},8)
 assert.deepEqual(xy(small.get(b)),[3,0])
 for(const p of [a,d,...pins.slice(4)])assert.equal(small.get(p),base.get(p))
 assert.deepEqual(xy(base.get(c)),[4,0])
 valid(small,8)
})

test('malformed imported coordinates cannot overlap or force a giant grid',()=>{
 const pins=[[2,0],[2,0],[3,-1],[-1,0],[1,1e9],[2,.5],[6,0],[null,2]].map(([x,y],uid)=>
  restoreCell({uid,size:'m'},{x,y}))
 assert.equal(pins.filter(p=>p.x!==undefined).length,3)
 for(const cols of [6,8]){
  const result=tileLayout(pins,cols)
  valid(result,cols)
  assert.equal(result.size,pins.length)
  assert.deepEqual(xy(result.get(pins[0])),[2,0])
 }
})

test('mixed sizes keep their exact preview on drop, restore, and column changes',()=>{
 let seed=325
 function pick(n){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0
  return Math.floor(seed/4294967296*n)
 }
 const size=()=>['s','m','m','w','l','full'][pick(6)]
 const group={pins:Array.from({length:34},(_,uid)=>({uid,size:size()}))}
 for(let i=0;i<1600;i++){
  const cols=i%35<20?8:6
  const pin=group.pins[pick(group.pins.length)]
  const base=tileLayout(group.pins,cols),before=snapshot(base)
  valid(base,cols)
  pin.size=size()
  const shape=footprint(pin.size,cols)
  const target={x:pick(cols-shape.w+1),y:pick(32),...shape}
  const plan=makeRoom(base,pin,target,cols)
  assert.deepEqual(snapshot(base),before)
  assert.equal(plan.size,group.pins.length)
  assert.deepEqual(xy(plan.get(pin)),xy(target))
  valid(plan,cols)
  storeCells(group,plan)
  const restored=tileLayout(JSON.parse(JSON.stringify(group.pins)),cols)
  assert.deepEqual(snapshot(restored),snapshot(plan))
 }
})
