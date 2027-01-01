const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const source=readFileSync(require.resolve('../plugins/community/tiles/pictures.js'),'utf8')
const a='a'.repeat(32),b='b'.repeat(32)

test('the bridge snapshots the source at mount and keeps private frames out of the handoff',()=>{
 const bridge=readFileSync(require.resolve('../plugins/community/tiles/bridge.js'),'utf8')
 function init(privateHost,dataKey){
  const render={}
  runInNewContext(bridge,{render,privateHost,Platform:{extension:false}})
  const api=render.bridge({dataKey})
  return ()=>api.mount({imported:['file']})
 }
 let source='tiles-auto'
 const mount=init(false,()=>source),old=mount()
 source='tiles-file-'+a
 assert.equal(old.pictureKey,'tiles-auto')
 assert.equal(mount().pictureKey,source)
 const hidden=init(true,()=>assert.fail('private frame read the public source'))()
 assert.equal(hidden.pictureKey,null)
 assert.equal(hidden.openPicture,null)
})

// Simulate a host replacing its desktop synchronously. Each surface gets
// fresh buttons and a fresh signal. Only a decoded image may cross mounts.
function fixture(){
 const reads=[],released=[],document={hidden:false}
 function make(tag,cls,parent){
  const el={style:{},dataset:{},setAttribute(){},classList:{add(){el.missing=true}},
   append(child){child.parentElement=this;if(child.tag==='img')this.image=child},
   remove(){this.parentElement=null},
   removeAttribute(key){delete this[key]},tag}
  parent.append(el)
  return el
 }
 const URL={createObjectURL:id=>'blob:'+id,revokeObjectURL:url=>released.push(url)}
 const {pictureSurface,TilePictures}=runInNewContext(source+'\n;({pictureSurface,TilePictures})',
  {URL,make,queueMicrotask,document})
 TilePictures.read=media=>new Promise((ok,fail)=>reads.push({media,ok,fail}))
 function mount(pictureKey,bindPin=(button,group,pin)=>{button.entry=pin}){
  const controller=new AbortController()
  const board={append(el){el.parentElement=this},contains:img=>img.parentElement?.parentElement===board}
  const surface=pictureSurface({pictureKey,board,root:{addEventListener(){}},signal:controller.signal,bindPin})
  return {
   tile:(media=a,fit='contain')=>surface.tile(board,{}, {card:'imageCard',media,fit,fx:10,fy:80}),
   close(){controller.abort();surface.dispose()},
   sleep(){surface.release(true)}
  }
 }
 async function ready(...buttons){
  for(const [i,request] of reads.entries())request.ok(i)
  await Promise.resolve()
  for(const el of buttons)Object.assign(el.image,{complete:true,naturalWidth:900})
 }
 return {mount,ready,reads,released,document}
}

test('synchronous history remount moves only decoded pixels and adopts their lifetime',async()=>{
 const {mount,ready,reads,released}=fixture()
 const first=mount('tiles'),old=first.tile(),img=old.image
 await ready(old)
 const oldError=img.onerror
 first.close()
 const second=mount('tiles'),next=second.tile(a,'cover')
 assert.notEqual(next,old)
 assert.equal(next.image,img)
 assert.equal(img.src,'blob:0')
 assert.equal(img.style.objectPosition,'10% 80%')
 assert.notEqual(img.onerror,oldError)
 oldError()
 assert.ok(!next.missing&&!old.missing)
 second.close()
 const third=mount('tiles'),again=third.tile()
 await Promise.resolve()
 assert.equal(again.image,img)
 assert.equal(img.style.objectPosition,'center')
 assert.equal(reads.length,1)
 assert.deepEqual(released,[])
 third.sleep()
 assert.deepEqual(released,['blob:0'])
 assert.equal(img.src,undefined)
 third.close()
 await Promise.resolve()
 assert.deepEqual(released,['blob:0'])
})

test('duplicate media use distinct images and unclaimed URLs expire in the same turn',async()=>{
 const {mount,ready,reads,released}=fixture()
 const first=mount('tiles-auto'),one=first.tile(),two=first.tile(),removed=first.tile(b)
 await ready(one,two,removed)
 const decoded=new Set([one.image,two.image])
 first.close()
 const second=mount('tiles-auto'),oneMore=second.tile(),twoMore=second.tile()
 assert.ok(decoded.delete(oneMore.image)&&decoded.delete(twoMore.image))
 await Promise.resolve()
 assert.deepEqual(released,['blob:2'])
 assert.equal(removed.image.src,undefined)
 assert.equal(removed.image.onerror,null)
 assert.notEqual(second.tile(b).image,removed.image)
 assert.equal(reads.length,4)
 second.close()
 await Promise.resolve()
 assert.deepEqual(released.sort(),['blob:0','blob:1','blob:2'])
})

test('an interrupted mount cannot strand a blob URL outside both lifetimes',async()=>{
 const {mount,ready,released}=fixture()
 const first=mount('tiles'),old=first.tile()
 await ready(old)
 first.close()
 const broken=mount('tiles',()=>{throw Error('mount failed')})
 assert.throws(()=>broken.tile(),/mount failed/)
 broken.close()
 await Promise.resolve()
 assert.deepEqual(released,['blob:0'])
 assert.equal(old.image.src,undefined)
})

test('other sources, absent keys, hidden pages and undecoded images never borrow a frame',async()=>{
 for(const mode of ['source','unknown','hidden','pending','broken','media','later']){
  const {mount,ready,reads,released,document}=fixture()
  const key=mode==='unknown'?undefined:'tiles'
  const first=mount(key),old=first.tile()
  await ready(old)
  if(mode==='hidden')document.hidden=true
  if(mode==='pending')old.image.complete=false
  if(mode==='broken')old.image.naturalWidth=0
  first.close()
  if(mode==='later')await Promise.resolve()
  document.hidden=false
  const next=mount(mode==='source'?'tiles-auto':key).tile(mode==='media'?b:a)
  assert.notEqual(next.image,old.image,mode)
  assert.equal(reads.length,2,mode)
  await Promise.resolve()
  assert.deepEqual(released,['blob:0'],mode)
  assert.equal(old.image.src,undefined)
 }
})
