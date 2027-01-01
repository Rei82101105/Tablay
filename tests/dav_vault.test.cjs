const test=require('node:test')
const assert=require('node:assert/strict')
const createVault=require('../src/webdav-vault.js')
const profile={id:'device1',username:'alpha',url:'https://disk.example/base/',remember:false}
function mock(){
 const memory={},records=new Map()
 const session={async set(items){Object.assign(memory,items)},async get(key){return {[key]:memory[key]}},async remove(key){delete memory[key]}}
 const storage=async(id,value)=>value===undefined?records.get(id):value===null?records.delete(id):records.set(id,structuredClone(value))
 return {session,storage,memory,records,vault:createVault(session,storage)}
}
test('by default keep credentials only in this browser session, scoped to the exact collection and username',async()=>{
 const {vault,records,session,storage,memory}=mock()
 await vault.put(profile,'test-only')
 assert.equal(records.size,0)
 assert.equal(await createVault(session,storage).read(profile),'test-only')
 for(const patch of [{url:profile.url+'other/'},{username:'bob'},{id:'wrong'},{remember:true}])
  await assert.rejects(vault.read({...profile,...patch}),/密码/)
 await vault.clear(profile)
 assert.deepEqual(memory,{})
 await assert.rejects(vault.read(profile),/密码/)
})
test('remembered secrets are sealed with a non-extractable local key and authenticated collection, login and id',async()=>{
 const {vault,memory,records,storage}=mock()
 const p={...profile,remember:true}
 await vault.put(p,'not-clear-text')
 assert.deepEqual(memory,{})
 const record=records.get(p.id)
 assert.equal(record.key.extractable,false)
 assert.ok(!JSON.stringify(record).includes('not-clear-text'))
 assert.equal(await createVault(undefined,storage).read(p),'not-clear-text')
 await assert.rejects(vault.read({...p,url:'https://example.org/'}),/密码/)
 await assert.rejects(vault.read({...p,username:'other'}),/密码/)
 records.set('other',record)
 await assert.rejects(vault.read({...p,id:'other'}),/密码/)
 await vault.clear(p)
 assert.equal(records.has(p.id),false)
})
test('no session store never silently turns on saving, or reuses another account',async()=>{
 const {storage,records}=mock()
 await assert.rejects(createVault(undefined,storage).put(profile,'secret'),/会话/)
 assert.equal(records.size,0)
})
