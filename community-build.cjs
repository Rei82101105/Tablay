// Read only the reviewed local allowlist. Entries never come from a user backup.
const fs=require('node:fs')
const path=require('node:path')
const {Script}=require('node:vm')
const {registry,plugins}=require('./src/plugins.js')
module.exports=function community(example,allow){
 const base=path.resolve(__dirname,example?'examples':'plugins/community')
 const ids=example?['reading']:JSON.parse(fs.readFileSync(path.join(base,'enabled.json'),'utf8'))
 if(!Array.isArray(ids)||new Set(ids).size!==ids.length)throw Error('Invalid community plugin list')
 const code=[],manifests=[]
 for(const id of ids){
  if(typeof id!=='string'||!/^[a-z][a-z0-9]{1,31}$/.test(id))throw Error('Invalid plugin folder')
  if(allow&&!allow.includes(id))continue
  const read=file=>{
   const name=path.join(base,id,file)
   if(fs.realpathSync(name)!==name)throw Error('Plugin files must be local: '+name)
   return fs.readFileSync(name,'utf8')
  }
  const spec=JSON.parse(read('manifest.json'))
  if(spec.id!==id||spec.type!=='界面'||typeof spec.author!=='string'||!spec.author.trim()||
    !['grid','book','layout','globe','star','folder'].includes(spec.symbol)||
    !['blue','purple','indigo','amber','slate'].includes(spec.tint)||
    Object.keys(spec).some(k=>!['id','apiVersion','version','name','author','type','symbol','tint','about','keywords','removal','requires'].includes(k))||
    ['home','minimal','search','plugins','data','desktop','tablet','clock','brand','style','settings','constructor','prototype'].includes(id))throw Error('Invalid desktop manifest: '+id)
  manifests.push({...spec,community:true,layout:id,defaults:{['addon'+id]:false}})
  const source=read('desktop.js')
  if(!/function\s+render\s*\(/.test(source))throw Error('Missing render: '+id)
  const css=fs.existsSync(path.join(base,id,'desktop.css'))?read('desktop.css'):''
  const entry="(()=>{ 'use strict';\n"+source+"\nregisterDesktop("+JSON.stringify(id)+",render,"+JSON.stringify(css)+")\n})();"
  new Script(entry,{filename:id+'/desktop.js'})
  code.push(entry)
 }
 return {manifests,plugins:registry([...plugins,...manifests]),code:code.join('\n')}
}
