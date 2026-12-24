const test=require('node:test')
const assert=require('node:assert/strict')
const C=require('../src/core.js')

test('export and import share an exact UTF-8 byte limit',()=>{
 const limit=C.backupLimit
 assert.ok(limit>3100000)
 for(const offset of [-1,0,1]){
  const n=limit+offset
  assert.equal(C.canImport(n),offset<=0)
  const text={label:'中文'}
  text.label+='a'.repeat(n-Buffer.byteLength(JSON.stringify(text)))
  if(offset>0)assert.throws(()=>C.backupText(text),/超过/)
  else assert.equal(Buffer.byteLength(C.backupText(text)),n)
 }
 assert.equal(C.canImport(-1),false)
 assert.equal(C.canImport(NaN),false)
})

test('future plugin identifiers are rejected with an actionable explanation',()=>{
 const data=C.initial()
 data.uninstalled=['future-widget']
 assert.throws(()=>C.validate(data,{}),/插件.*更新/)
})
