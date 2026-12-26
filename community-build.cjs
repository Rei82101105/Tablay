'use strict'
// Only local, explicitly allowlisted code is ever packaged. A backup cannot
// add a desktop renderer or modify the source directory.
const fs=require('node:fs')
const path=require('node:path')
const {Script}=require('node:vm')

function community(example=false){
 const base=path.resolve(__dirname,example?'examples':'plugins/community')
 const enabled=path.join(base,'enabled.json')
 const ids=example?['reading']:fs.existsSync(enabled)?JSON.parse(fs.readFileSync(enabled,'utf8')):[]
 if(!Array.isArray(ids)||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||!/^[a-z][a-z0-9]{1,31}$/.test(id)))
  throw Error('Invalid community plugin list')
 function read(id,file){
  if(!ids.includes(id))throw Error('Desktop not in allowlist')
  const name=path.join(base,id,file)
  if(fs.realpathSync(name)!==name)throw Error('Plugin files must be local: '+name)
  return fs.readFileSync(name,'utf8')
 }
 function manifest(id){
  const spec=JSON.parse(read(id,'manifest.json'))
  if(spec.id!==id||spec.type!=='界面'||typeof spec.author!=='string'||!spec.author.trim()||
    !['grid','book','layout','globe','star','folder'].includes(spec.symbol)||
    !['blue','purple','indigo','amber','slate'].includes(spec.tint)||
    Object.keys(spec).some(k=>!['id','apiVersion','version','name','author','type','symbol','tint','about','keywords','removal','requires'].includes(k))||
    ['home','minimal','search','plugins','data','desktop','tablet','clock','brand','style','settings','constructor','prototype','workspace','folders','community','desktops','bar'].includes(id))throw Error('Invalid desktop manifest: '+id)
  return {requires:[],...spec,community:true,layout:id,defaults:{['addon'+id]:false}}
 }
 function renderer(id){
  const source=read(id,'desktop.js')
  if(!/function\s+render\s*\(/.test(source))throw Error('Missing render: '+id)
  const css=fs.existsSync(path.join(base,id,'desktop.css'))?read(id,'desktop.css'):''
  const code="(()=>{ 'use strict';\n"+source+"\nregisterDesktop("+JSON.stringify(id)+",render,"+JSON.stringify(css)+")\n})();"
  new Script(code,{filename:id+'/desktop.js'})
  return code
 }
 return {ids,manifest,renderer}
}
module.exports=community
