// The shipping coordinate planner must run without any DOM, renderer, or host.
const test=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const code=readFileSync(require.resolve('../plugins/community/tiles/layout.js'),'utf8')
const {tileLayout,footprint,makeRoom,closeEmptyRows,storeCells,restoreCell,
 mixSites,arrangeSites,resizeAll,siteSize,applySiteSize,importGroups}=runInNewContext(code+
 '\n;({tileLayout,footprint,makeRoom,closeEmptyRows,storeCells,restoreCell,'+
 'mixSites,arrangeSites,resizeAll,siteSize,applySiteSize,importGroups})',{})
const xy=r=>[r.x,r.y]
const snapshot=cells=>Array.from(cells,([p,r])=>[p.uid,...xy(r),r.w,r.h]).sort((a,b)=>a[0]-b[0])

test('an imported toolbar becomes first-level groups without flattening nested folders',()=>{
 const link=i=>({uid:'link'+i,name:'Site '+i})
 const folder=(uid,name,...items)=>({uid,name,items})
 const inner=folder('inner','工具',link(100))
 const dirs=[folder('first','学习',link(82),inner),folder('second','学习',link(83))]
 const links=Array.from({length:33},(_,i)=>link(i))
 const roots=[folder('wrapper','书签栏',...dirs,...links)]
 const original=JSON.stringify(roots)
 const groups=importGroups(roots,4,true)
 const asJSON=x=>JSON.parse(JSON.stringify(x))
 assert.deepEqual(asJSON(groups.map(g=>g.name)),['未分类','未分类 2','未分类 3','学习','学习'])
 assert.deepEqual(asJSON(groups.slice(-2).map(g=>g.pins.map(p=>p.uid))),[['link82','inner'],['link83']])
 assert.deepEqual(asJSON(groups.slice(0,3).flatMap(g=>g.pins.map(p=>p.uid))),links.map(x=>x.uid))
 assert.equal(JSON.stringify(roots),original)
 assert.equal(importGroups(roots,4,false)[0].name,'书签栏') // a real browser folder
 for(const cols of [3,4])for(const count of [1,12,13,16,17,32,33,4000]){
  const list=Array.from({length:count},(_,i)=>link(i))
  const split=importGroups(list,cols,false)
  assert.equal(split.length,Math.ceil(count/(cols*4)))
  assert.ok(split.every(g=>g.pins.length>0&&g.pins.length<=cols*4))
  assert.equal(split.flatMap(g=>g.pins).length,count)
  if(split.length>1)assert.ok(split.at(-1).pins.length>cols)
 }
})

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

test('paired half bookmarks, stacked full rows and pictures share the logo grid',()=>{
 for(const cols of [6,8]){
  const pins=['short','short','strip','full','tall','l','panorama'].map((size,uid)=>({size,uid}))
  const plan=tileLayout(pins,cols)
  assert.deepEqual(snapshot(plan),[
   [0,0,0,cols/2,1],[1,cols/2,0,cols/2,1],[2,0,1,cols,1],[3,0,2,cols,2],
   [4,0,4,2,4],[5,2,4,4,4],[6,0,8,cols,4]
  ])
  valid(plan,cols)
  for(const pitch of [26,37.5,52,63.25,75])for(const gap of [2,4,6]){
   const span=n=>n*pitch-gap
   assert.equal(2*span(plan.get(pins[0]).w)+gap,span(cols))
   assert.equal(2*span(plan.get(pins[2]).h)+gap,span(footprint('m',cols).h))
  }
  storeCells({pins},plan)
  assert.deepEqual(snapshot(tileLayout(pins,cols)),snapshot(plan))
 }
})

test('fresh mixed boards keep a row of logos and fit both links and folders to whole rows',()=>{
 const items=new Map()
 const groups=[7,3,3,6].map((n,i)=>({pins:Array.from({length:n},(_,j)=>{
  const uid=i*10+j
  items.set(uid,i===1?{items:[]}:{name:'Website '+uid})
  return {uid,size:'m'}
 })}))
 mixSites(groups,items,4)
 assert.deepEqual(groups.map(g=>g.pins.map(p=>p.size)),[
  ['m','m','m','m','strip','short','short'],['full','strip','strip'],
  ['full','strip','strip'],['m','m','m','m','strip','strip']
 ])
})

test('group layout changes only sites, holding a picture and clock in place',()=>{
 for(const cols of [6,8]){
  const clock={card:'timeCard',size:'w',x:0,y:0}
  const picture={card:'imageCard',size:'tall',x:4,y:0}
  const sites=Array.from({length:9},(_,uid)=>({uid,size:'m'}))
  const g={pins:[clock,picture,...sites]}
  for(const size of ['short','strip','full','m']){
   arrangeSites(g,sites,size,cols)
   assert.equal(g.pins.length,11)
   assert.deepEqual([clock.x,clock.y,picture.x,picture.y],[0,0,4,0])
   assert.ok(sites.every(p=>p.size===size))
   valid(tileLayout(g.pins,cols),cols)
  }
 }
})

test('bulk changes resize all pinned links and folders once, leaving cards and already matching groups alone',()=>{
 for(const cols of [6,8]){
  const picture={card:'imageCard',media:'image1',size:'tall',x:4,y:0}
  const clock={card:'timeCard',size:'w',x:0,y:0}
  const groups=[
   {name:'A',lane:1,pins:[clock,picture,{uid:'folder',size:'l'},{uid:'link',size:'m'}]},
   {name:'B',lane:0,pins:[{uid:'site',size:'short'},{uid:'other',size:'strip'}]},
   {name:'C',lane:0,pins:[{card:'searchCard',size:'m'}]},
   {name:'D',lane:1,pins:[{uid:'keep',size:'m',x:3,y:0}]}
  ]
  const cards=structuredClone(groups.flatMap(g=>g.pins.filter(p=>p.card)))
  for(const [size,n] of [['m',3],['strip',5],['full',5],['m',5]]){
   assert.equal(resizeAll(groups,size,cols),n)
   if(n===3)assert.equal(groups[3].pins[0].x,3)
   assert.deepEqual(groups.map(g=>g.pins.filter(p=>!p.card).map(p=>p.uid)),[['folder','link'],['site','other'],[],['keep']])
   assert.deepEqual(groups.flatMap(g=>g.pins.filter(p=>p.card)),cards)
   assert.deepEqual(groups.map(g=>g.lane),[1,0,0,1])
   for(const g of groups){
    assert.ok(g.pins.every(p=>p.card||p.size===size))
    valid(tileLayout(g.pins,cols),cols)
   }
   const unchanged=JSON.stringify(groups)
   assert.equal(resizeAll(groups,size,cols),0)
   assert.equal(JSON.stringify(groups),unchanged)
  }
 }
})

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

test('only empty grid tracks collapse, including gaps left by a mixed-height drag',()=>{
 const pins=[
  {uid:0,x:6,y:1,size:'s'},{uid:1,x:1,y:2,size:'l'},{uid:2,x:6,y:5,size:'m'},
  {uid:3,x:0,y:9,size:'m'},{uid:4,x:5,y:9,size:'s'},{uid:5,x:0,y:65530,size:'full'}
 ]
 const base=tileLayout(pins,8),original=snapshot(base)
 const compact=closeEmptyRows(base)
 assert.deepEqual(snapshot(base),original)
 assert.deepEqual(snapshot(compact),[
  [0,6,0,1,1],[1,1,1,4,4],[2,6,4,2,2],[3,0,6,2,2],[4,5,6,1,1],[5,0,8,8,2]
 ])
 valid(compact,8)
 assert.deepEqual(snapshot(closeEmptyRows(compact)),snapshot(compact))
 storeCells({pins},compact)
 assert.deepEqual(snapshot(tileLayout(pins,8)),snapshot(compact))
})

test('moving the only middle tile onto a full row leaves no stripes or overlap',()=>{
 const pins=Array.from({length:9},(_,uid)=>({uid,size:'m',
  x:uid<4?uid*2:uid===4?3:(uid-5)*2,y:uid<4?0:uid===4?2:4}))
 const base=tileLayout(pins,8)
 const without=new Map(base)
 without.delete(pins[4])
 const moved=closeEmptyRows(without)
 assert.deepEqual(xy(moved.get(pins[8])),[6,2])
 for(const y of [0,2,4]){
  const preview=closeEmptyRows(makeRoom(moved,pins[4],{x:3,y,w:2,h:2},8))
  valid(preview,8)
  assert.deepEqual(xy(preview.get(pins[4])),[3,y])
  assert.deepEqual([...new Set([...preview.values()].map(r=>r.y))].sort(),[0,2,4])
 }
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
 const size=()=>['s','m','m','w','l','full','short','strip','panorama','tall'][pick(10)]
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

test('switching back to mixed sizes restores only surviving pins by ID, including deliberate holes',()=>{
 const a={uid:'a',size:'short',x:4,y:1},b={uid:'b',size:'l',x:0,y:2}
 const group={name:'Initial',bookCollapsed:true,pins:[a,b]}
 const model={columns:4,groups:[group]}
 assert.equal(siteSize(model),'mixed')
 assert.equal(applySiteSize(model,'full'),2)
 assert.equal(siteSize(model),'full')
 assert.equal(applySiteSize(model,'full'),0)
 group.name='Renamed'
 group.pins.splice(group.pins.indexOf(b),1,{uid:'c',size:'full'})
 assert.equal(applySiteSize(model,'mixed'),2)
 assert.deepEqual(group,{name:'Renamed',bookCollapsed:true,pins:[
  {uid:'a',size:'short',x:4,y:1},{uid:'c',size:'m'}
 ]})
 assert.equal(model.mixedPins,undefined)
})

test('a preset chosen before the first mount waits for the actual library',()=>{
 const model={groups:null}
 assert.equal(siteSize(model),'full')
 assert.equal(applySiteSize(model,'strip'),0)
 assert.equal(siteSize(model),'strip')
 assert.equal(model.groups,null)
})
