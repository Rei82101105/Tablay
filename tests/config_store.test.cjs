const {test}=require('node:test')
const assert=require('node:assert/strict')
const {createConfigStore}=require('../kernel/config-store.js')
const {encodeConfig,editLayouts}=require('../src/config-storage.js')

function fixture(onRetire){
 const primary='tablay.config.v1',previous=primary+'.previous'
 const map=new Map([[primary,'v2'],[previous,'v1']])
 const puts=[]
 const storage={
  getItem:key=>map.get(key)??null,
  setItem(key,value){puts.push(key);map.set(key,value)},
  removeItem:key=>map.delete(key)
 }
 const store=createConfigStore(()=>storage,onRetire)
 return {map,storage,primary,previous,store,puts}
}

test('only committed changes retire a previous record and cleanup cannot reject a saved edit',()=>{
 const retired=[]
 const {storage,store,primary}=fixture(value=>{
  retired.push([value,store.read(),store.previous()])
  throw Error('cleanup unavailable')
 })
 const write=storage.setItem
 storage.setItem=(k,v)=>{if(k===primary)throw Error('full');write(k,v)}
 assert.throws(()=>store.publish('v2','v3'),/full/)
 assert.equal(store.publish('stale','v4'),false)
 assert.equal(store.publish('v2','v2'),true)
 assert.deepEqual(retired,[])
 storage.setItem=write
 assert.equal(store.publish('v2','v3'),true)
 store.forgetPrevious()
 store.forgetPrevious()
 assert.deepEqual(retired,[['v1','v3','v2'],['v2','v3',null]])
})

test('one storage adapter preserves both old editions and detects a stale writer even for a no-op',()=>{
 const {store,puts,primary,previous}=fixture()
 assert.equal(store.key,primary)
 assert.equal(store.read(),'v2')
 assert.equal(store.previous(),'v1')
 assert.equal(store.publish('v1','v1'),false)
 assert.equal(store.publish('v2','v2'),true)
 assert.deepEqual(puts,[])
 assert.equal(store.publish('v2','v3'),true)
 assert.deepEqual(puts,[previous,primary])
 assert.equal(store.publish('v2','v4'),false)
 assert.equal(store.read(),'v3')
 assert.equal(store.previous(),'v2')
 store.forgetPrevious()
 assert.equal(store.previous(),null)
})

test('a failed quota check or primary write preserves the previous generation',()=>{
 for(const failing of ['primary','previous']){
  const f=fixture(),{setItem}=f.storage
  f.storage.setItem=(k,v)=>{if(k===f[failing])throw Error('full');setItem(k,v)}
  assert.throws(()=>f.store.publish('v2','v3'),/full/)
  assert.equal(f.store.read(),'v2')
  assert.equal(f.store.previous(),'v1')
 }
 const f=fixture()
 f.map.delete(f.previous)
 const {setItem}=f.storage
 f.storage.setItem=(k,v)=>{if(k===f.primary)throw Error('full');setItem(k,v)}
 assert.throws(()=>f.store.publish('v2','v3'),/full/)
 assert.equal(f.store.previous(),null)
})

test('a concurrent write during validation or recovery is never undone',()=>{
 const {storage,store,map,primary,previous}=fixture(),{setItem}=storage
 storage.setItem=(key,value)=>{
  setItem(key,value)
  if(key===previous){map.set(primary,'v4');map.set(previous,'v3')}
 }
 assert.equal(store.publish('v2','my edit'),false)
 assert.equal(store.read(),'v4')
 assert.equal(store.previous(),'v3')
 assert.equal(store.recover('v2','v3'),false)
 assert.equal(store.recover('v4','v1'),false)
 assert.equal(store.recover('v4','v3'),true)
 assert.equal(store.read(),'v3')
})

test('two-generation capacity probe leaves no temporary key even on failure',()=>{
 const {store,storage,map}=fixture(),before=new Map(map)
 let bytes
 const {setItem}=storage
 storage.setItem=(k,v)=>{bytes=v.length;setItem(k,v)}
 store.probe(27,'abc')
 assert.equal(bytes,50)
 assert.deepEqual(map,before)
 storage.setItem=(k,v)=>{setItem(k,v);throw Error('full')}
 assert.throws(()=>store.probe(27,'abc'),/full/)
 assert.deepEqual(map,before)
})

test('editing a layout preserves a packed library byte-for-byte, including hostile text',()=>{
 const before={tiles:'{"name":"\\\"𝄞", "value":"desktopData"}',other:'{}'}
 const config={desktopData:before,pages:[{name:'文本 "desktopData":'}],bookRows:[['α','https://site.test/']]}
 const raw=encodeConfig(config)
 const after={...before,tiles:'{"name":"阅读"}'}
 assert.equal(editLayouts(raw,before,after),encodeConfig({...config,desktopData:after}))
 assert.deepEqual(JSON.parse(raw),config)
 assert.equal(editLayouts(raw,after,before),null)
 assert.equal(editLayouts(JSON.stringify(config),before,after),null)
 assert.equal(editLayouts(null,before,after),null)
 assert.equal(editLayouts(encodeConfig({v:1}),undefined,after),null)
 assert.equal(editLayouts(raw,before,{}),encodeConfig({...config,desktopData:{}}))
})
