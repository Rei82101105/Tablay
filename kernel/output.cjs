'use strict'
// Shared by the standalone builders. Release output is content-checked before
// replacement. Its receipt is never part of the folder loaded in the browser.
const fs=require('node:fs')
const path=require('node:path')
const {createHash}=require('node:crypto')

function retry(action){
 // Windows scanners can hold a new file briefly. Only retry sharing errors,
 // and keep the transaction lock until the operation has succeeded or failed.
 for(let ms=20;;ms*=2){
  try{return action()}
  catch(err){
   if(ms>320||!['EPERM','EBUSY','EACCES'].includes(err.code))throw err
   Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms)
  }
 }
}
const move=(from,to)=>retry(()=>fs.renameSync(from,to))
const stat=file=>fs.lstatSync(file,{throwIfNoEntry:false})
function directory(file){
 const entry=stat(file)
 if(entry&&!entry.isDirectory())throw Error('拒绝异常目录 '+file)
 return !!entry
}
function digest(dir){
 const hash=createHash('sha256')
 function visit(folder){
  for(const name of fs.readdirSync(folder).sort()){
   const file=path.join(folder,name)
   const entry=fs.lstatSync(file)
   if(entry.isDirectory()){
    hash.update(JSON.stringify([name,'dir']))
    visit(file)
    hash.update('end')
   }else if(entry.isFile()&&entry.nlink===1){
    hash.update(JSON.stringify([name,entry.size])).update(fs.readFileSync(file))
   }else throw Error('拒绝链接或异常文件 '+file)
  }
 }
 visit(dir)
 return hash.digest('hex')
}
function publish(root,parts,build,accept=()=>false){
 if(!parts.length||parts.some(s=>!(/^[a-z0-9-]+$/.test(s)))||
    path.relative(root,fs.realpathSync.native(root)))throw Error('无效的构建路径')
 let parent=root
 for(const part of ['dist',...parts.slice(0,-1)]){
  parent=path.join(parent,part)
  if(!directory(parent))fs.mkdirSync(parent)
 }
 const name=parts.at(-1),dir=path.join(parent,name)
 const record=path.join(parent,'.'+name+'.build.sha256')
 const work=path.join(parent,'.'+name+'.building')
 const next=path.join(work,'next'),previous=path.join(work,'previous'),stamp=path.join(work,'stamp')
 fs.mkdirSync(work)
 try{
  const exists=directory(dir)
  const receipt=stat(record)
  if(receipt&&(!receipt.isFile()||receipt.nlink!==1||receipt.size!==64))throw Error('无效的构建记录 '+record)
  const before=exists?digest(dir):null
  if(exists&&receipt&&before!==fs.readFileSync(record,'utf8'))throw Error('输出已被更改，请先备份并核对 '+dir)
  fs.mkdirSync(next)
  build(next)
  if(!fs.readdirSync(next).length)throw Error('构建未生成文件')
  const after=digest(next)
  const archive=exists&&!receipt&&before!==after&&fs.readdirSync(dir).length>0
  if(archive&&!accept(dir))throw Error('无法确认旧目录的归属 '+dir)
  fs.writeFileSync(stamp,after,{flag:'wx'})
  if((directory(dir)?digest(dir):null)!==before)throw Error('构建期间目录已更改 '+dir)
  if(before===after){
   if(!receipt)move(stamp,record)
   return
  }
  if(exists)move(dir,previous)
  let active=false
  try{
   move(next,dir)
   active=true
   move(stamp,record)
  }catch(error){
   if(active)move(dir,next)
   if(exists)move(previous,dir)
   throw error
  }
  if(exists){
   if(archive||digest(previous)!==before){
    const backup=path.join(fs.mkdtempSync(dir+'.before-tablay-'),'original')
    move(previous,backup)
    return backup
   }
   fs.rmSync(previous,{recursive:true,maxRetries:4})
  }
 }finally{
  // In particular, never discard the previous version after a failed rollback.
  if(!stat(previous))fs.rmSync(work,{recursive:true,maxRetries:4})
 }
}
module.exports={publish,move,retry}
