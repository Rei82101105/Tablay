// Bundled manifests are the only source of plugin IDs and desktop styles.
const TablayPlugins=(()=>{
 const apiVersion=1
 // Shared asset conditions in profile-features.js must never select a
 // removed plugin's own script, even when another desktop is still active.
 const profileGroup=id=>['workspace','catalog','folders','community','desktops','bar'].includes(id)
 function registry(list){
  const ids=new Map(),layouts=new Set(['minimal']),keys=new Set(['full','layout','uninstalled','windowsSettings','uiAccent','installTokens','pages','page','custom','engine','engineOptions','brand','home','mode','minimal','initialized','schemaVersion','desktopStyle','sharedClockStyle','desktopPosition','desktopShortcut','returnLayout','widgetTargets','tileStartModes','tileStartDisabled','tileDesktopPinned','linkedBar','barOnly','clockDisplay','constructor','prototype'])
  for(const m of list){
   const {id,name,about,keywords,removal,symbol,tint,defaults,requires=[],layout}=m
   if(typeof id!=='string'||!/^[a-z][a-z0-9-]{0,47}$/.test(id)||Object.hasOwn(Object.prototype,id)||profileGroup(id)||ids.has(id)||
      ![name,about,keywords,removal,symbol,tint].every(s=>typeof s==='string'&&s.trim())||
      !['功能','界面'].includes(m.type)||![symbol,tint].every(s=>/^[a-z][a-zA-Z0-9-]*$/.test(s))||
      [name,about,keywords,removal].some(s=>s.length>300||/[<>&"]/.test(s))||
      !Array.isArray(requires)||new Set(requires).size!==requires.length||
      !defaults||!Object.keys(defaults).length||m.apiVersion!==apiVersion||
      !/^\d+\.\d+\.\d+$/.test(m.version))throw Error('插件清单无效 '+id)
   if(layout!==undefined){
    if(typeof layout!=='string'||m.type!=='界面'||!/^[a-z][a-z0-9-]*$/.test(layout)||layouts.has(layout))throw Error('桌面标识冲突 '+id)
    layouts.add(layout)
   }
   for(const [key,value] of Object.entries(defaults)){
    if(keys.has(key)||typeof value!=='boolean'||!/^[a-z][A-Za-z0-9]*$/.test(key))throw Error('开关冲突 '+key)
    keys.add(key)
   }
   ids.set(id,Object.freeze({...m,defaults:Object.freeze({...defaults}),requires:Object.freeze([...requires])}))
  }
  const ordered=[],done=new Set(),pending=new Set()
  function visit(id){
   if(done.has(id))return
   if(!ids.has(id)||pending.has(id))throw Error('缺失依赖或循环依赖 '+id)
   pending.add(id)
   const m=ids.get(id)
   m.requires.forEach(visit)
   pending.delete(id);done.add(id);ordered.push(m)
  }
  ids.forEach(m=>visit(m.id))
  return Object.freeze(ordered)
 }
 // The browser receives only the selected descriptors. Node's default
 // registry is lazy so a custom build never reads an omitted manifest.
 if(typeof module!=='undefined'){
  let local
  return Object.freeze({registry,apiVersion,profileGroup,get plugins(){
   return local??=registry(require('../plugins/builtins.json').map(id=>require('../plugins/'+id+'/manifest.json')))
  }})
 }
 return Object.freeze({plugins:registry(TablayBundle.plugins),registry,apiVersion})
})()
if(typeof module!=='undefined')module.exports=TablayPlugins
