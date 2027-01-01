const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const source=['icon-handoff','icon-cache'].map(file=>readFileSync(require.resolve('../plugins/bookmarks/'+file+'.js'),'utf8')).join('\n')

function iconRuntime(overrides){
 const context={
  window:new EventTarget(),document:Object.assign(new EventTarget(),{readyState:'complete'}),location:{protocol:'https:'},
  IntersectionObserver:class{},state:{},siteIcon:{},privateHost:true,innerHeight:800,
  TextEncoder,crypto:globalThis.crypto,...overrides
 }
 runInNewContext(source,context)
 return context
}

function connected(request){
 const db={
  closed:false,
  close(){this.closed=true},
  transaction(){
   if(this.closed)throw Error('Closed connection')
   return {objectStore:()=>({get(){
    const read={result:{n:64}}
    queueMicrotask(()=>read.onsuccess())
    return read
   }})}
  }
 }
 request.result=db
 request.onsuccess()
 return db
}

test('blocked icon cache opens are shared, retried and closed if they succeed late',async()=>{
 const requests=[]
 const {createIconStore}=iconRuntime({indexedDB:{open(){const req={};requests.push(req);return req}}})
 const cache=createIconStore('icons')
 const load=()=>cache.lookupMany(['offline'])
 const first=load(),another=load()
 assert.equal(requests.length,1)
 requests[0].onblocked()
 assert.equal((await first).length+(await another).length,0)
 const retry=load()
 assert.equal(requests.length,2)
 const active=connected(requests[1])
 const late=connected(requests[0])
 assert.ok(late.closed)
 assert.equal((await retry)[0].entry.n,64)
 assert.equal((await load())[0].entry.n,64)
 assert.equal(active.closed,false)
 assert.equal(requests.length,2)
})

test('icon storage recovers after permission errors, version changes and forced closes',async()=>{
 let attempts=0,request
 const {createIconStore}=iconRuntime({indexedDB:{open(){
  if(++attempts===1)throw Error('Temporarily unavailable')
  return request={}
 }}})
 const cache=createIconStore('icons')
 const load=()=>cache.lookupMany(['offline'])
 assert.equal((await load()).length,0)
 const failed=load()
 assert.equal(attempts,2)
 request.onerror()
 assert.equal((await failed).length,0)
 for(const event of ['onversionchange','onclose']){
  const retry=load()
  const db=connected(request)
  assert.equal((await retry)[0].entry.n,64)
  db[event]()
  assert.ok(db.closed)
 }
 const last=load()
 connected(request)
 assert.equal((await last)[0].entry.n,64)
 assert.equal(attempts,5)
})

test('large boards opt in to fast scrolling without borrowing the renderer’s CSS',()=>{
 const queued=[]
 const {siteIcon}=iconRuntime({
  performance:{now:()=>100},
  setTimeout:(_,ms)=>queued.push(ms),clearTimeout:()=>{}
 })
 const controller=new AbortController(),root=Object.assign(new EventTarget(),{querySelectorAll:()=>[]})
 const render=siteIcon.renderer(root,controller.signal),list=new EventTarget()
 function scroll(el,y){el.scrollTop=y;el.dispatchEvent(new Event('scroll'))}
 render.setLargeBoard(false,list)
 scroll(list,900)
 assert.deepEqual(queued,[])
 render.setLargeBoard(true,list)
 render.setLargeBoard(true,list)
 scroll(list,1000)
 assert.deepEqual(queued,[140])
 const another=new EventTarget()
 render.setLargeBoard(true,another)
 scroll(list,4000)
 assert.deepEqual(queued,[140])
 scroll(another,4000)
 assert.deepEqual(queued,[140,140])
 controller.abort()
 const count=queued.length
 scroll(another,8000)
 assert.equal(queued.length,count)
 assert.doesNotMatch(source,/\.t-(?:scroll|dense|fallback)\b/)
})

test('landing after a large jump reads only local logos first and never probes from a hidden tab',async()=>{
 const timers=new Map(),activity=[]
 let id=0,intersect,image
 const {siteIcon,document}=iconRuntime({
  siteIcon:Object.assign(()=>'<img>',{known:()=>null}),URL,queueMicrotask,performance,
  privateHost:false,Platform:{extension:true},Core:{active:()=>false,siteSource:()=>'tiles'},
  state:{fileSources:{tiles:{id:'file'}}},
  createBookArtwork:()=>({
   async stored(){activity.push('local')},
   async resolve(){activity.push('probe');return {n:64,src:'data:image/png;base64,AQ=='}}
  }),
  IntersectionObserver:class{
   constructor(fn){intersect=fn}
   observe(){}
   unobserve(){}
  },
  setTimeout(fn,ms){timers.set(++id,{fn,ms});return id},
  clearTimeout(id){timers.delete(id)}
 })
 const board=new EventTarget(),controller=new AbortController()
 const root={
  querySelectorAll:()=>[],querySelector:()=>image,
  set innerHTML(_){
   image={localName:'img',isConnected:true,matches:()=>true,hasAttribute:key=>key==='src'?!!image.src:key==='data-resolve',
    dataset:{letter:'L',web:'https://example.org',book:'file',resolve:''}}
  }
 }
 const draw=siteIcon.renderer(root,controller.signal)
 draw.setLargeBoard(true,board)
 const jump=()=>{board.scrollTop=(board.scrollTop||0)+1000;board.dispatchEvent(new Event('scroll'))}
 async function advance(){
  assert.equal(timers.size,1)
  const [[k,timer]]=timers
  timers.delete(k)
  timer.fn()
  await new Promise(done=>setImmediate(done))
  return timer.ms
 }
 jump()
 draw(root,{uid:'one',name:'Logo',url:'https://example.org'})
 intersect([{target:image,isIntersecting:true}])
 jump()
 assert.deepEqual(activity,[])
 const local=await advance()
 assert.deepEqual(activity,['local'])
 document.hidden=true
 document.dispatchEvent(new Event('visibilitychange'))
 assert.equal(local+await advance(),140)
 assert.deepEqual(activity,['local'])
 document.hidden=false
 document.dispatchEvent(new Event('visibilitychange'))
 await new Promise(done=>setImmediate(done))
 assert.deepEqual(activity,['local','probe'])
 controller.abort()
})

for(const path of ['landing','lookahead'])test(path+' preserves eligible bookmark upgrades and local-only artwork',async()=>{
 for(const kind of ['site','file','denied','excluded','attempted','sharp','revoked','bookmark']){
  const local={src:'data:image/png;base64,AQ==',n:kind==='sharp'?64:16,
   online:kind==='attempted',expires:Date.now()+60000}
  const sharp={src:'data:image/png;base64,Ag==',n:128,online:true}
  const embedded={...local,src:'data:image/png;base64,Aw=='}
  const item={uid:'one',url:'https://example.org/a',name:'Logo'}
  if(kind==='excluded')item.url='https://example.invalid/a'
  const file=kind==='file'
  const preview=file?embedded:local,icons={allowed:kind!=='denied'}
  if(!file&&kind!=='site')item.bookmarkId='42'
  const siteIcon=Object.assign((x,defer,known)=>siteIcon.decorate(x,known,'L','',defer),{known:()=>null})
  const timers=new Map(),listeners={},probes=[]
  const tick=()=>new Promise(done=>setImmediate(done))
  let id=0,image,intersect,observed
  const makeImage=dataset=>({localName:'img',isConnected:true,naturalWidth:1,naturalHeight:1,dataset,
   matches:()=>true,closest:()=>null,hasAttribute(key){return key==='src'?!!this.src:key.slice(5) in dataset}})
  iconRuntime({
   siteIcon,URL,queueMicrotask,performance,privateHost:false,esc:s=>s,
   location:{protocol:'chrome-extension:'},navigator:{onLine:true},
   Platform:{extension:true,icons,api:{runtime:{getURL:p=>'chrome-extension://test'+p}}},
   state:{onlineIcons:true,fileSources:file?{tiles:{id:'book'}}:undefined},
   Core:{active:()=>true,siteSource:()=>'tiles'},
   createBookArtwork({store}){
    store.lookup=async()=>({entry:local})
    return {stored:async(url,book)=>file&&book==='book'?embedded:null,
     resolve:async url=>{probes.push(url);return sharp}}
   },
   document:{readyState:'complete',addEventListener(type,fn){listeners[type]=fn},
    createElement(tag){if(tag==='img')return makeImage({})}},
   // The extension favicon is absent. The stored 16px PNG still decodes.
   fetch:async()=>{throw Error('offline')},
   Image:class{
    constructor(){this.naturalHeight=this.naturalWidth=16}
    async decode(){if(this.src!==local.src)throw Error('no browser favicon')}
   },
   IntersectionObserver:class{
    constructor(fn){intersect=fn}
    observe(el){observed=el}
    unobserve(){}
   },
   setTimeout(fn,ms){timers.set(++id,{fn,ms});return id},clearTimeout(k){timers.delete(k)}
  })
  const root={
   querySelectorAll:()=>[],querySelector:()=>image,append(el){image=el},
   set innerHTML(html){
    const attrs=[...html.matchAll(/ data-([a-z]+)(?:="([^"]*)")?/g)]
    image=makeImage(Object.fromEntries(attrs.map(([,k,v])=>[k,v||''])))
   }
  }
  const board=new EventTarget(),owner=new AbortController(),draw=siteIcon.renderer(root,owner.signal)
  draw.setLargeBoard(true,board)
  async function advance(ms){
   const [[key,timer]]=timers
   assert.equal(timer.ms,ms)
   timers.delete(key);timer.fn()
   await tick()
  }
  if(path==='landing'){
   board.scrollTop=1000
   board.dispatchEvent(new Event('scroll'))
  }else{
   draw.prime(item)
   await tick()
  }
  draw(root,item)
  if(observed)intersect([{target:observed,isIntersecting:true}])
  if(path==='landing'){
   await advance(80)
   assert.deepEqual(probes,[])
   if(kind==='bookmark'||kind==='revoked')assert.equal(image.src,undefined,kind)
   else assert.equal(image.src,preview.src,kind)
   await advance(60)
  }
  if(kind==='revoked')icons.allowed=false
  if(image.src?.startsWith('data:image/gif'))await listeners.load({target:image,type:'load'})
  assert.equal(image.src,kind==='bookmark'?sharp.src:preview.src,kind)
  assert.deepEqual(probes,kind==='bookmark'?[item.url]:[],kind)
  owner.abort()
 }
})

test('standby releases the artwork cache and drops previews of a sleeping board',async()=>{
 let trims=0,reads=0
 const clients=new Set()
 const PageStandby={asleep:false,watch(client){
  clients.add(client)
  client.signal?.addEventListener('abort',()=>clients.delete(client))
 }}
 const {siteIcon,document}=iconRuntime({
  PageStandby,URL,queueMicrotask,clearTimeout,privateHost:false,Platform:{extension:true},
  state:{fileSources:{tiles:{id:'catalog'}}},Core:{active:()=>false,siteSource:()=>'tiles'},
  siteIcon:{known:()=>null},
  createBookArtwork:()=>({trim:()=>trims++,stored:async()=>{reads++;return null}})
 })
 const controller=new AbortController(),root={querySelectorAll:()=>[]}
 const draw=siteIcon.renderer(root,controller.signal)
 const item={uid:'one',url:'https://site.example'}
 draw.prime(item)
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(reads,1)
 document.hidden=PageStandby.asleep=true
 for(const client of clients)client.sleep()
 assert.equal(trims,1)
 draw.prime({...item,uid:'two'})
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(reads,1)
 document.hidden=PageStandby.asleep=false
 draw.prime(item)
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(reads,2)
 controller.abort()
 assert.equal(clients.size,1)
})

for(const handoff of ['recent','pool'])test(handoff+' skips an unfinished bookmark upgrade but reuses its finished canvas',async()=>{
 const reads=[],listeners={},item={uid:'one',name:'X',url:'https://x.example/',bookmarkId:'42'}
 const siteIcon=Object.assign(()=>'<img data-resolve>',{known:()=>({icon:'data:image/png;base64,AA=='})})
 const hit={entry:{src:'data:image/png;base64,AQ==',n:128,expires:Date.now()+60000}}
 iconRuntime({
  siteIcon,privateHost:false,Platform:{extension:true},Core:{active:()=>false},atob,Blob,performance,
  clearTimeout(){},setTimeout(){},ImageBitmapRenderingContext:class{},
  createImageBitmap:async()=>({width:128,height:128}),
  createBookArtwork({store}){
   store.lookup=()=>new Promise(resolve=>reads.push(resolve))
   return {}
  },
  document:{
   readyState:'complete',addEventListener(type,fn){listeners[type]=fn},
   createElement(tag){return {localName:tag,setAttribute(){},remove(){this.isConnected=false},
    getContext:()=>({transferFromImageBitmap(){}})}}
  }
 })
 let image
 const root={
  querySelectorAll:()=>image?.isConnected?[image]:[],querySelector:()=>image,
  append(el){image=el;image.isConnected=true},
  set innerHTML(html){
   assert.match(html,/data-resolve/)
   this.append({localName:'img',complete:true,naturalWidth:32,naturalHeight:32,src:siteIcon.known().icon,
    dataset:{letter:'X',resolve:'',cache:'offline'},matches:()=>true,closest:()=>null,
    hasAttribute(name){return name==='src'||name.slice(5) in this.dataset},
    remove(){this.isConnected=false},replaceWith(el){this.remove();root.append(el)}})
  }
 }
 let owner,append
 function reset(){
  if(handoff==='recent')owner?.abort()
  owner=new AbortController()
  append=siteIcon.renderer(root,owner.signal)
  append.setLargeBoard(true,new EventTarget(),48)
  image?.remove()
 }
 const load=()=>listeners.load({target:image,type:'load'})
 const tick=()=>new Promise(resolve=>setImmediate(resolve))
 reset()
 append(root,item)
 const first=image,pending=load()
 await tick()
 assert.equal(reads.length,1)
 // Close (or rebuild the same root) between loading a 32px bundled logo
 // and receiving the 128px bookmark bitmap from storage.
 reset()
 reads[0](hit)
 await pending
 append(root,item)
 assert.notEqual(image,first)
 assert.ok(image.hasAttribute('data-resolve'))
 const retry=load()
 await tick()
 assert.equal(reads.length,2)
 reads[1](hit)
 await retry
 const complete=image
 assert.equal(complete.localName,'canvas')
 assert.equal(complete.width,128)
 reset()
 append(root,item)
 assert.equal(image,complete)
 assert.equal(reads.length,2)
 // A completed comparison that keeps the original IMG must also be reusable.
 const plain={...item,uid:'plain',url:'https://x.example/other'}
 reset()
 append(root,plain)
 const original=image,comparison=load()
 await tick()
 reads[2]({entry:{...hit.entry,n:32}})
 await comparison
 reset()
 append(root,plain)
 assert.equal(image,original)
 assert.equal(reads.length,3)
 owner.abort()
})

function resolvedIcons(){
 const state={fileSources:{current:{id:'book'}},onlineIcons:true}
 const siteIcon=Object.assign(()=>'<img>',{initial:item=>item.name[0],known:()=>null})
 const platform={extension:true,icons:{allowed:true}}
 const timers=new Map()
 iconRuntime({state,siteIcon,Platform:platform,navigator:{onLine:true},privateHost:false,
  Core:{active:()=>true,siteSource:()=>'current'},
  setTimeout(fn,ms){timers.set(ms,fn);return ms},clearTimeout(ms){timers.delete(ms)}})
 const cells=[]
 const root={querySelectorAll:()=>cells.map(cell=>cell.image).filter(image=>image.isConnected)}
 const site=i=>({uid:String(i),name:'Alpha',url:'https://a.example/'+i})
 function put(append,item){
  const cell={
   set innerHTML(_){
    this.append({localName:'img',complete:true,naturalWidth:32,naturalHeight:32,src:'data:image/png;base64,AA==',
     dataset:{letter:'A'},closest:()=>null,hasAttribute:name=>name==='src',remove(){this.isConnected=false}})
   },
   append(image){this.image=image;image.isConnected=true},
   querySelector(){return this.image}
  }
  cells.push(cell)
  append(cell,item)
  return cell.image
 }
 return {root,siteIcon,site,put,state,platform,timers}
}

test('decoded artwork follows a new title but never a changed source, URL or permission',()=>{
 const {siteIcon,root,site,put,state,platform}=resolvedIcons()
 const item=site(1)
 const original=put(siteIcon.renderer(),item)
 const renamed=put(siteIcon.renderer(root),{...item,name:'Beta'})
 assert.equal(renamed,original)
 assert.equal(renamed.dataset.letter,'B')
 assert.notEqual(put(siteIcon.renderer(root),{...item,url:'https://new.example/'}),original)
 state.fileSources.current.id='other'
 const other=put(siteIcon.renderer(root),item)
 assert.notEqual(other,original)
 platform.icons.allowed=false
 assert.notEqual(put(siteIcon.renderer(root),item),other)
})

test('an extra local preview keeps the original vector only in the same paint',async()=>{
 const {siteIcon,root,site,put}=resolvedIcons()
 const item=site(1)
 const original=put(siteIcon.renderer(),item)
 original.src='data:image/svg+xml,<svg/>'
 original.cloneNode=deep=>{assert.equal(deep,false);return {...original}}
 const render=siteIcon.renderer(root)
 assert.equal(put(render,item),original)
 const preview=put(render,item)
 assert.notEqual(preview,original)
 assert.equal(preview.src,original.src)
 assert.equal(preview.loading,'eager')
 assert.equal(preview.decoding,'sync')
 await Promise.resolve()
 assert.notEqual(put(render,item).src,original.src)
})

test('neither a remote original nor a pending upgrade is cloned for another occurrence',()=>{
 const {siteIcon,root,site,put}=resolvedIcons()
 const item=site(1)
 const remote=put(siteIcon.renderer(),item)
 remote.src='https://a.example/logo.svg'
 remote.cloneNode=()=>assert.fail('cloning a remote image can issue a request')
 const pending=put(siteIcon.renderer(),site(2))
 pending.hasAttribute=name=>name==='data-refine'
 const render=siteIcon.renderer(root)
 assert.equal(put(render,item),remote)
 assert.notEqual(put(render,item).src,remote.src)
 assert.notEqual(put(render,site(2)),pending)
})

test('a tray and images beyond the warm-board budget transfer only during the current paint',async()=>{
 const {siteIcon,root,site,put}=resolvedIcons()
 const first=new AbortController()
 const board=siteIcon.renderer(root,first.signal)
 const images=Array.from({length:202},(_,i)=>put(board,site(i)))
 first.abort()
 const next=siteIcon.renderer(root,new AbortController().signal)
 assert.equal(put(next,site(196)),images[196])
 await Promise.resolve()
 assert.equal(put(next,site(191)),images[191])
 assert.notEqual(put(next,site(197)),images[197])
 const last=put(siteIcon.renderer(),site(210))
 siteIcon.retire(root)
 for(const image of root.querySelectorAll())image.remove()
 assert.equal(put(siteIcon.renderer(),site(210)),last)
 assert.notEqual(put(siteIcon.renderer(),site(196)),images[196])
 await Promise.resolve()
 assert.notEqual(put(next,site(196)),images[196])
})

test('a pending local improvement moves once and cannot enter the preview or undo caches',async()=>{
 const {createIconHandoff}=iconRuntime({clearTimeout(){},setTimeout(){assert.fail('unexpected retention timer')}})
 const image={src:'data:image/png;base64,AA==',complete:true,naturalWidth:16,naturalHeight:16,
  closest:()=>null,hasAttribute:()=>false,remove(){},cloneNode(){assert.fail('cannot duplicate a live job')}}
 const root={querySelectorAll:()=>[image]}
 const handoff=createIconHandoff({keys:new WeakMap([[image,'site']]),immediateOnly:()=>true,
  inactive:()=>false,pending:()=>false})
 const renderer=handoff.open(undefined,true)
 renderer.share(root)
 assert.equal(renderer.claim('site'),undefined)
 renderer.reuse([root],()=>{
  assert.equal(renderer.claim('site'),image)
  assert.equal(renderer.claim('site'),undefined)
 })
 renderer.reuse([root],()=>{})
 await Promise.resolve()
 assert.equal(renderer.claim('site'),undefined)
 handoff.closeBoard(root)
 await Promise.resolve()
 assert.equal(renderer.claim('site'),undefined)
})

test('a local removal can be undone without retaining an unbounded edit history',async()=>{
 const {siteIcon,root,site,put,timers}=resolvedIcons()
 const render=siteIcon.renderer(root,new AbortController().signal)
 const images=Array.from({length:14},(_,i)=>put(render,site(i)))
 for(const image of images)render.reuse([{querySelectorAll:()=>[image]}],()=>image.remove())
 await Promise.resolve()
 assert.notEqual(put(render,site(1)),images[1])
 assert.equal(put(render,site(13)),images[13])
 timers.get(15000)()
 assert.notEqual(put(render,site(12)),images[12])
})

test('desktop writers and validators expose the same size boundary',()=>{
 const core=require('../src/core.js')
 assert.equal(core.layoutLimit,1_500_000)
 const profile=core.initial()
 profile.desktopData={tiles:'x'.repeat(core.layoutLimit)}
 assert.equal(core.validate(profile,{}).desktopData.tiles.length,core.layoutLimit)
 profile.desktopData.tiles+='x'
 assert.throws(()=>core.validate(profile,{}))
})
