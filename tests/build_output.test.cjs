'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const {publish,move}=require('../kernel/output.cjs')

function fixture(t) {
 const root=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'tablay-publish-'))
 t.after(()=>{
  if(path.dirname(root)===fs.realpathSync(os.tmpdir()))fs.rmSync(root,{recursive:true,force:true})
 })
 const dir=path.join(root,'dist','lite','edge')
 const save=(data,allow=()=>false)=>publish(root,['lite','edge'],folder=>{
  for(const [name,value] of Object.entries(data))fs.writeFileSync(path.join(folder,name),value)
 },allow)
 return {root,dir,save,files:()=>fs.readdirSync(dir),body:()=>fs.readFileSync(path.join(dir,'index.html'),'utf8')}
}

test('clean builds remove retired files and never overwrite edits or extra files',t=>{
 const {save,dir,body,files}=fixture(t)
 save({'index.html':'v1','retired.css':'css'})
 save({'index.html':'v2'})
 assert.deepEqual(files(),['index.html'])
 assert.equal(body(),'v2')
 fs.writeFileSync(path.join(dir,'notes.txt'),'keep')
 assert.throws(()=>save({'index.html':'v3'}),/更改/)
 assert.equal(body(),'v2')
 assert.equal(fs.readFileSync(path.join(dir,'notes.txt'),'utf8'),'keep')
 fs.unlinkSync(path.join(dir,'notes.txt'))
 fs.writeFileSync(path.join(dir,'index.html'),'edit')
 assert.throws(()=>save({'index.html':'v3'}),/更改/)
 assert.equal(body(),'edit')
})

test('an old output is only adopted after verification and its original is kept separately',t=>{
 const {save,dir,body}=fixture(t)
 fs.mkdirSync(dir,{recursive:true})
 fs.writeFileSync(path.join(dir,'index.html'),'old')
 assert.throws(()=>save({'index.html':'new'}),/确认/)
 assert.equal(body(),'old')
 const stored=save({'index.html':'new'},()=>true)
 assert.equal(fs.readFileSync(path.join(stored,'index.html'),'utf8'),'old')
 assert.equal(body(),'new')
})

test('a busy directory or blocked receipt restores the previous output and permits a later update',t=>{
 const {save,dir,body}=fixture(t)
 save({'index.html':'good'})
 for(const blocked of [dir,path.join(path.dirname(dir),'.edge.build.sha256')]){
  const rename=fs.renameSync
  let attempts=0
  const fault=t.mock.method(fs,'renameSync',(from,to)=>{
   if(to===blocked&&path.basename(from)!=='previous'){
    attempts++
    throw Object.assign(Error('busy'),{code:'EPERM'})
   }
   return rename(from,to)
  })
  assert.throws(()=>save({'index.html':'bad'}),/busy/)
  fault.mock.restore()
  assert.ok(attempts>1&&attempts<=8)
  assert.equal(body(),'good')
 }
 save({'index.html':'updated'})
 assert.equal(body(),'updated')
})

test('a temporary Windows sharing violation retries the rename, other errors surface immediately',t=>{
 const {root}=fixture(t)
 const rename=fs.renameSync
 let count=0
 const from=path.join(root,'tmp'),to=path.join(root,'done')
 fs.writeFileSync(from,'yes')
 t.mock.method(fs,'renameSync',(a,b)=>{
  if(++count<=2)throw Object.assign(Error('scan'),{code:count===1?'EBUSY':'EACCES'})
  return rename(a,b)
 })
 move(from,to)
 assert.equal(fs.readFileSync(to,'utf8'),'yes')
 assert.equal(count,3)
 assert.throws(()=>move(from,to),{code:'ENOENT'})
 assert.equal(count,4)
})

test('dev builds reject links and escaping parents before any files are written',t=>{
 const {root,save}=fixture(t)
 const target=path.join(root,'outside')
 fs.mkdirSync(target)
 fs.symlinkSync(target,path.join(root,'dist'),'junction')
 assert.throws(()=>save({'index.html':'ok'}))
 assert.deepEqual(fs.readdirSync(target),[])
 assert.throws(()=>publish(root,['..'],()=>{}))
})
