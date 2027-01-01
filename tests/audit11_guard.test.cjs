const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const {createConfigStore} = require('../kernel/config-store.js')
const ConfigBlocks = require('../kernel/config-blocks.js')

const key = 'tablay.config.v1', backup = key+'.previous'
const current = '{"schemaVersion":1,"shade":23}'
const next = '{"schemaVersion":1,"shade":24}'
const last = '{"schemaVersion":1,"shade":25}'
const marker = key+'.bookCatalog.append', token = '7'.repeat(32)
const guard = marker+'.'+token+'.pending'
const intent = token+'.'+'8'.repeat(64)

function fixture(){
 const values = new Map([[key,current]])
 const writes = []
 const storage = {
  getItem(k){return values.get(k) ?? null},
  setItem(k,v){writes.push(k);values.set(k,v)},
  removeItem(k){writes.push(k);values.delete(k)}
 }
 const events = {addEventListener(){}}
 const source = fs.readFileSync(require.resolve('../plugins/bookmarks/file-store.js'),'utf8')
 const books = vm.runInNewContext(source+'\nBookStore', {
  ConfigBlocks,storeKey:key,localStorage:storage,window:events,document:events
 })
 const store = createConfigStore(()=>storage, undefined, books.beforePublish)
 return {values,writes,storage,store}
}

test('publication preparation runs only for a changed, current head and precedes both writes',()=>{
 const {values,storage,writes} = fixture()
 const store = createConfigStore(()=>storage, undefined, (old,raw,previous)=>{
  assert.deepEqual([old,raw,previous],[current,next,null])
  throw Error('cannot reserve guard')
 })
 assert.equal(store.publish(last,next),false)
 assert.equal(store.publish(current,current),true)
 assert.throws(()=>store.publish(current,next),/cannot reserve guard/)
 assert.deepEqual(writes,[])
 assert.equal(values.get(key),current)
})

test('ordinary edits and legacy or mismatched markers do not touch a pending receipt',()=>{
 for(const value of [null,token,intent,intent+'.preparing',intent+'.wrong',intent+'.30-123-456']){
  const {values,store,writes} = fixture()
  if(value)values.set(marker,value)
  values.set(guard,'1')
  assert.equal(store.publish(current,next),true)
  assert.equal(store.publish(next,last),true)
  assert.deepEqual(writes,[backup,key,backup,key])
  assert.equal(values.get(guard),'1')
 }
})

test('a copy already in the recovery slot cannot stand in for publishing the target',()=>{
 const {values,store,writes} = fixture()
 const stamp = [last.length,ConfigBlocks.checksum(token,last),ConfigBlocks.checksum(last,token)].join('-')
 values.set(marker,intent+'.'+stamp)
 values.set(guard,'current')
 values.set(backup,last)
 assert.equal(store.publish(current,next),true)
 assert.equal(store.publish(next,current),true)
 assert.equal(values.get(guard),'current')
 assert.deepEqual(writes,[backup,key,backup,key])
})

test('an ordinary inline edit can reproduce an uncommitted target byte for byte',()=>{
 const {values,store} = fixture()
 const stamp = [next.length,ConfigBlocks.checksum(token,next),ConfigBlocks.checksum(next,token)].join('-')
 values.set(marker,intent+'.'+stamp)
 values.set(guard,'1')
 assert.equal(store.publish(current,next),true)
 assert.equal(values.get(key),next)
 assert.equal(values.get(guard),'0')
 assert.equal(store.publish(next,last),true)
 assert.equal(values.get(guard),'0')
 assert.equal(values.get(key),last)
})

test('returning to a witnessed version cannot cancel that publication or another owner',()=>{
 const {values,storage,store} = fixture()
 const stamp = [current.length,ConfigBlocks.checksum(token,current),ConfigBlocks.checksum(current,token)].join('-')
 const receipt = intent+'.'+stamp
 values.set(marker,receipt)
 values.set(guard,'1')
 assert.equal(store.publish(current,next),true)
 assert.equal(values.has(guard),false)
 assert.equal(store.publish(next,current),true)
 assert.equal(values.has(guard),false)
 assert.equal(values.get(marker),receipt)
 assert.equal(store.publish(current,next),true)
 values.set(guard,'current')
 const read = storage.getItem
 storage.getItem=k=>{
  if(k===guard)values.set(marker,'other')
  return read(k)
 }
 assert.equal(store.publish(next,current),true)
 assert.equal(values.get(marker),'other')
 assert.equal(values.get(guard),'current')
})

test('a failed observation never blocks an edit and the previous head can still confirm it',()=>{
 const {values,storage,store,writes} = fixture()
 const stamp = [current.length,ConfigBlocks.checksum(token,current),ConfigBlocks.checksum(current,token)].join('-')
 values.set(marker,intent+'.'+stamp)
 values.set(guard,'1')
 const remove = storage.removeItem
 storage.removeItem=()=>{throw Error('unavailable')}
 assert.equal(store.publish(current,next),true)
 assert.equal(values.get(guard),'1')
 storage.removeItem=remove
 assert.equal(store.publish(next,last),true)
 assert.equal(values.has(guard),false)
 assert.deepEqual(writes,[backup,key,guard,backup,key])
})
