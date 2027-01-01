const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')

const code=readFileSync(require.resolve('../plugins/community/tiles/layout.js'),'utf8')
const {applySiteSize,tileLayout}=runInNewContext(code+'\n;({applySiteSize,tileLayout})')
const viewport=readFileSync(require.resolve('../plugins/community/tiles/viewport.js'),'utf8')
const createTileViewport=runInNewContext(viewport+'\n;createTileViewport')

test('a partial coordinate pair cannot reserve an invisible row or cover a saved pin',()=>{
 const manual={uid:'placed',size:'m',x:0,y:0}
 const pins=[{uid:'only-x',size:'m',x:0},manual,{uid:'only-y',size:'m',y:5}]
 const cells=tileLayout(pins,6)
 assert.deepEqual(pins.map(p=>[cells.get(p).x,cells.get(p).y]),[[2,0],[0,0],[4,0]])
 assert.equal(pins[0].y,undefined,'measuring a board must not mutate it')
})

test('invalid mixed sizes cannot coerce a JSON value into a size or interrupt other restores',()=>{
 for(const bad of [['full'],{toString:null},'toString',false,null]){
  const pins=[{uid:'bad',size:'strip'},{uid:'good',size:'strip'}]
  const model={columns:4,groups:[{pins}],mixedPins:{bad:[bad,2,5],good:['short',4,3]}}
  applySiteSize(model,'mixed')
  assert.deepEqual(pins,[{uid:'bad',size:'m'},{uid:'good',size:'short',x:4,y:3}])
  assert.equal(model.mixedPins,undefined)
 }
})

test('opaque bookmark IDs retain mixed coordinates over a save, reload and restore',()=>{
 const pins=[{uid:'__proto__',size:'s',x:1,y:3},{uid:'constructor',size:'short',x:4,y:1}]
 const original=structuredClone(pins)
 const model={columns:4,groups:[{pins}]}
 applySiteSize(model,'full')
 const saved=JSON.parse(JSON.stringify(model))
 assert.deepEqual(saved.mixedPins['__proto__'],['s',1,3])
 applySiteSize(saved,'mixed')
 for(const pin of original)assert.deepEqual(saved.groups[0].pins.find(p=>p.uid===pin.uid),pin)
})

test('lookahead only primes site IDs and never instantiates cards before grid measurement',()=>{
 const scroller={clientHeight:400,offsetTop:0,scrollTop:0}
 const card={card:'timeCard',size:'m'},site={uid:'one',size:'m'}
 const grid={offsetTop:0,children:[],style:{},insertBefore(b){this.children.push(b)},
  cells:new Map([[card,{x:0,y:16,w:2,h:2}],[site,{x:0,y:18,w:2,h:2}]])}
 const primed=[]
 const view=createTileViewport({scroller,pitch:40,gap:4,drawIcon:{prime:uid=>primed.push(uid)},
  buildPin:(grid,group,entry)=>({entry,style:{}})})
 view.registerGrid(grid,{pins:[card,site]})
 view.windowPins()
 assert.equal(grid.children.length,0)
 view.windowPins(true)
 assert.deepEqual(grid.children.map(b=>b.entry),[card])
 scroller.scrollTop++
 view.windowPins()
 assert.deepEqual(primed,['one'])
})
