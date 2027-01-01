const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')

const source=name=>readFileSync(require.resolve('../plugins/community/tiles/'+name+'.js'),'utf8')

test('a remounted catalog restores the focused query without stealing focus or scrolling',()=>{
 const document={activeElement:null}
 function mount(){
  let input
  const create=runInNewContext(source('catalog-view')+'\ncreateTileCatalog',{document,make(tag){
   if(tag!=='input')return {setAttribute(){}}
   return input={setAttribute(){},focus(options){
    assert.equal(options.preventScroll,true)
    document.activeElement=input
   },setSelectionRange(...range){this.range=range}}
  }})
  const catalog=create({})
  return {catalog,input}
 }
 const before=mount()
 Object.assign(before.input,{value:'cards.example',selectionStart:1,selectionEnd:5,selectionDirection:'backward'})
 document.activeElement=before.input
 const view=structuredClone(before.catalog.capture())
 document.activeElement=null
 const after=mount()
 after.catalog.query=view.query
 after.catalog.restoreFocus(view)
 assert.equal(document.activeElement,after.input)
 assert.equal(after.input.value,'cards.example')
 assert.deepEqual(after.input.range,[1,5,'backward'])
 document.activeElement=null
 after.catalog.restoreFocus(before.catalog.capture())
 assert.equal(document.activeElement,null)
})

test('parking a window releases rows without losing the grid, folder, input or focus',()=>{
 const document={activeElement:null}
 const viewport=runInNewContext(source('viewport')+'\ncreateTileViewport',{document})
 const children=[]
 const grid={children,style:{},cells:new Map(),offsetTop:0,
  get firstElementChild(){return children[0]},
  insertBefore(el,next){children.splice(next?children.indexOf(next):children.length,0,el)}}
 const scroller={clientHeight:400,scrollTop:120000,offsetTop:0}
 const view={scroller,gap:4,pitch:40,drawIcon:{},buildPin(grid,g,entry){
  const button={entry,style:{},contains:el=>el===button,
   remove(){children.splice(children.indexOf(this),1)},
   get nextElementSibling(){return children[children.indexOf(this)+1]}}
  return button
 }}
 for(let i=0;i<5000;i++)grid.cells.set(i===0?{card:'searchCard'}:{uid:i},{x:0,y:i*2,w:2,h:2})
 const vp=viewport(view)
 vp.registerGrid(grid,{})
 vp.windowPins(true)
 const input=children[0],trigger=children[1],focused=children[3]
 const panel={style:{},offsetHeight:200,get nextElementSibling(){return children[children.indexOf(this)+1]}}
 view.expanded={grid,trigger,panel}
 document.activeElement=focused
 children.splice(2,0,panel)
 vp.positionGrid(grid)
 vp.windowPins(true)
 const first=children.map(el=>el.entry)
 const css={...grid.style}
 assert.ok(first.length>8)
 const visible=children.slice(-3)
 const count=children.length
 assert.equal(vp.releasePins(button=>{
  assert.equal(children.length,count,'read the visible rows before removing any buttons')
  return visible.includes(button)
 }),true)
 assert.deepEqual(children,[input,trigger,panel,focused,...visible])
 assert.deepEqual(grid.style,css)
 // Refilling the buffer at exactly the same scroll offset must not hit
 // the old first/end shortcut or require measuring every group again.
 Object.defineProperty(grid,'offsetTop',{configurable:true,get(){assert.fail('unexpected reflow')}})
 vp.windowPins()
 assert.deepEqual(children.map(el=>el.entry),first)
 assert.ok(visible.every(el=>children.includes(el)))
 Object.defineProperty(grid,'offsetTop',{value:0})
 vp.releasePins()
 assert.deepEqual(children,[input,trigger,panel,focused])
 assert.deepEqual(grid.style,css)
 assert.equal(grid.cells.size,5000)
 vp.windowPins(true)
 assert.deepEqual(children.map(el=>el.entry),first)
 assert.equal(scroller.scrollTop,120000)
})

test('pictures revoke URLs, reject stale reads and do not treat standby as missing artwork',async()=>{
 const pending=[],released=[]
 const URL={createObjectURL:id=>'blob:'+id,revokeObjectURL:url=>released.push(url)}
 const {pictureSurface,TilePictures}=runInNewContext(source('pictures')+'\n;({pictureSurface,TilePictures})',{
  URL,make(tag,cls,parent){
   const node={parentElement:parent,style:{},dataset:{},setAttribute(){},
    removeAttribute(key){delete this[key]},classList:{add(){assert.fail('unexpected missing picture')}}}
   if(tag==='img')parent.image=node
   return node
  }
 })
 TilePictures.read=media=>new Promise((ok,fail)=>pending.push({media,ok,fail}))
 const controller=new AbortController()
 const board={contains:()=>true,querySelectorAll:()=>[button.image]}
 const photos=pictureSurface({board,root:{addEventListener(){}},signal:controller.signal,
  bindPin:(b,g,p)=>{b.entry=p}})
 const button=photos.tile(board,{}, {card:'imageCard',media:'photo',fit:'contain'})
 const img=button.image
 const flush=()=>new Promise(resolve=>setImmediate(resolve))
 pending[0].ok('first')
 await flush()
 assert.equal(img.src,'blob:first')
 photos.release(true)
 assert.deepEqual(released,['blob:first'])
 assert.equal(img.src,undefined,'a revoked URL alone does not detach the decoded frame')
 for(let i=0;i<2;i++){
  photos.resume()
  photos.release(true)
 }
 photos.resume()
 assert.deepEqual(pending.map(job=>job.media),Array(4).fill('photo'))
 pending[3].ok('current')
 await flush()
 pending[1].fail(Error('discarded read'))
 pending[2].ok('stale')
 await flush()
 assert.equal(img.src,'blob:current')
 photos.release(true)
 photos.resume()
 controller.abort()
 photos.release(true)
 pending[4].ok('disposed')
 await flush()
 assert.deepEqual(released,['blob:first','blob:current'])
 assert.equal(img.src,undefined)
})
