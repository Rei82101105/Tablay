const test=require('node:test')
const assert=require('node:assert/strict')
const Core=require('../src/core')
const restore=s=>Core.validate(JSON.parse(Core.backupText(s)),{})

test('legacy widget positions are assigned once, independent of later home changes',()=>{
 const s=Core.initial()
 assert.equal(s.placements,undefined)
 const first=s.pages[0].uid
 s.pages.push({uid:'second',items:[]})
 s.home={uid:'second',part:2}
 s.desktopPosition={clockX:20,clockY:15,searchX:70,searchY:85}
 s.widgetPages={search:{uid:first,part:1}}
 const rows=Core.placements(s)
 assert.deepEqual(rows.map(({uid,...item})=>item),[
  {type:'clock',page:'second',part:2,x:20,y:15},
  {type:'search',page:first,part:1,x:70,y:85}
 ])
 const before=structuredClone(rows)
 s.home={uid:first,part:0}
 s.pages.reverse()
 assert.equal(Core.placements(s),rows)
 assert.deepEqual(Core.placements(restore(s)),before)
})

test('legacy everywhere means one independent copy per existing desktop',()=>{
 const s=Core.initial()
 s.pages.push({uid:'second',items:[]})
 s.tabletBrand={x:30,y:34,mode:'bing',size:63}
 s.brandEverywhere=s.searchEverywhere=s.music=true
 s.hiddenWidgets=['tablet.clock','minimal.search']
 const rows=Core.placements(s)
 assert.deepEqual(rows.map(x=>x.type),['search','search','brand','brand'])
 assert.equal(new Set(rows.map(x=>x.uid)).size,rows.length)
 assert.deepEqual(rows.filter(x=>x.type==='brand').map(x=>x.page),s.pages.map(p=>p.uid))
 rows[2].mode='google'
 rows[2].size=199
 rows[2].y=80.5
 assert.equal(rows[3].mode,'bing')
 assert.equal(rows[3].size,63)
 assert.equal(s.tabletBrand.y,34)
 s.pages.push({uid:'third',items:[]})
 assert.deepEqual(Core.placements(restore(s)),rows)
})

test('legacy hidden or disabled music does not create players, explicit removal persists',()=>{
 const s=Core.initial()
 assert.deepEqual(Core.placements(s).map(x=>x.type),['clock','search'])
 const hidden=Core.initial()
 hidden.music=true
 hidden.uninstalled=['music']
 assert.deepEqual(restore(hidden).uninstalled,[])
 hidden.hiddenWidgets=['tablet.music','tablet.clock','tablet.brand','tablet.search']
 hidden.tabletBrand.mode='google'
 assert.deepEqual(Core.placements(hidden),[])
 hidden.hiddenWidgets=[]
 assert.deepEqual(Core.placements(restore(hidden)),[])
})

test('repeated widgets retain independent geometry even when a plugin is unavailable',()=>{
 const s=Core.initial(),page=s.pages[0].uid
 const base={page,part:0,x:42.2,y:16}
 s.placements=[
  {...base,type:'clock',uid:'one',timeSize:32,dateSize:50},
  {...base,type:'clock',uid:'two',timeSize:180,dateSize:16},
  {...base,type:'search',uid:'three',searchWidth:450,searchHeight:50},
  {...base,type:'search',uid:'four',searchWidth:720,searchHeight:100},
  {...base,type:'brand',uid:'five',mode:'google'},
  {...base,type:'music',uid:'six'}
 ]
 Core.setInstalled(s,'clock',false)
 const saved=restore(s)
 assert.deepEqual(saved.placements,s.placements.slice(0,-1))
 saved.placements[0].timeSize=39
 assert.equal(saved.placements[1].timeSize,180)
 assert.equal(s.placements[0].timeSize,32)
 s.placements.push({...base,type:'clock',uid:'seven',page:'deleted'})
 assert.deepEqual(restore(s).placements,s.placements.slice(0,-2))
 s.placements=[]
 assert.deepEqual(Core.placements(restore(s)),[])
})

test('placement import validates references, dimensions and brand, retains no arbitrary fields',()=>{
 const s=Core.initial(),page=s.pages[0].uid
 const row={uid:'unit',page,type:'brand',mode:'bing',part:0,x:0,y:100}
 for(const bad of [{uid:page},{uid:'<img>'},{type:'constructor'},{part:-1},{part:1.5},{part:20001},
  {x:'0'},{x:NaN},{y:100.01},{type:'search',searchWidth:279},{type:'search',searchHeight:101},
  {type:'clock',dateSize:5},{type:'clock',timeSize:241},{mode:undefined},{mode:'hidden'},{mode:'bad'},
  {size:201},{size:15},{page:3}]){
  assert.throws(()=>Core.validate({...s,placements:[{...row,...bad}]},{}))
 }
 for(const placements of [null,{},[null],[row,row]])assert.throws(()=>Core.validate({...s,placements},{}))
 assert.deepEqual(restore({...s,placements:[{...row,secret:'private',url:'data:,',searchWidth:1}]}).placements,[row])
})
