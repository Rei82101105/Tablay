'use strict'
// Only local, explicitly allowlisted code is ever packaged. A backup cannot
// add a desktop renderer or modify the source directory.
const fs=require('node:fs')
const path=require('node:path')
const {Script}=require('node:vm')
const {profileGroup}=require('./src/plugins.js')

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
    profileGroup(id)||['home','minimal','search','plugins','data','desktop','tablet','clock','brand','style','settings','constructor','prototype'].includes(id))throw Error('Invalid desktop manifest: '+id)
  return {requires:[],...spec,community:true,layout:id,defaults:{['addon'+id]:false}}
 }
 let brands
 function palette(){
  if(!brands)brands=JSON.parse(read('tiles','brands.json'))
  return brands
 }
 function workshop(){
  const {icons,hosts}=palette()
  const db=JSON.stringify({hosts,icons})
  return "function tileWorkshop(TileArt){\n'use strict'\n"+
   'const db=JSON.parse('+JSON.stringify(db)+')\n'+
   'const sheet='+JSON.stringify(require('./kernel/build.cjs').fieldsSource(read('tiles','workshop.css')))+'\n'+
   ['imagetracer.js','trace.js','assets.js','workshop.js'].map(file=>read('tiles',file)).join('\n;\n')+
   '\nreturn openWorkshop\n}'
 }
 function editors(){
  const source='function tileEditors(){\n'+
   ['media-editor.js','live-editor.js'].map(file=>read('tiles',file)).join('\n;\n')+
   '\nreturn {picture:pictureEditor,group:openLiveEditor,sheet:'+JSON.stringify(read('tiles','media.css'))+'}\n}'
  new Script(source,{filename:'tiles/editors.js'})
  return source
 }
 function renderer(id,via=false){
  let source=read(id,'desktop.js')
  if(id==='tiles'){
   const {icons,hosts}=palette()
   // Only explicit host mappings are needed for automatic tiles at startup.
   const minimal=Object.fromEntries([...new Set(Object.values(hosts))].map(k=>[k,icons[k]]))
   // Opening a desktop or playing media never needs editor code. Via embeds
   // the same local factories to keep its standalone HTML self-contained.
   const modules=['art.js','media.js','pictures.js','live-groups.js','layout.js','widgets.js','model.js','viewport.js',
    'catalog.js','catalog-view.js','side-list.js','pages.js','menus.js','motion.js','drop-target.js','drag.js','settings.js','bridge.js']
   source=['function tilePalette(){return '+JSON.stringify({hosts,icons:minimal})+'}',
    ...modules.map(file=>read(id,file)),...(via?[workshop(),editors()]:[]),source].join('\n;\n')
  }
  if(!/function\s+render\s*\(/.test(source))throw Error('Missing render: '+id)
  const css=[...(id==='tiles'?['materials.css']:[]),'desktop.css',...(id==='tiles'?['live-groups.css']:[])]
   .filter(file=>fs.existsSync(path.join(base,id,file)))
   .map(file=>read(id,file)).join('\n')
  const code="(()=>{ 'use strict';\n"+source+"\nregisterDesktop("+JSON.stringify(id)+",render,"+JSON.stringify(css)+")\n})();"
  new Script(code,{filename:id+'/desktop.js'})
  return code
 }
 return {ids,manifest,renderer,workshop,editors,licenses:()=>read('tiles','tile-licenses.txt')}
}
module.exports=community
