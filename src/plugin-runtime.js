// @ts-check
// Only reviewed, bundled scripts register here. A descriptor or imported
// backup never supplies handlers or decides which providers run.
/**
 * @typedef {Record<string,unknown>} PluginData
 * @typedef {{source:PluginData,next:PluginData,current:()=>boolean,
 *  selected:Set<string>,allowed:Set<string>,effects:unknown[],notes:string[],
 *  warn:(message:string)=>void}} PluginTransfer
 * @typedef {{data:PluginData,source:PluginData,next:PluginData,notes:string[],paper?:PluginData,synchronizing?:boolean,
 *  ask:(key:string,label:string,scope:PluginData|null,checked?:boolean,requires?:string)=>void}} PluginPreview
 * @typedef {{restore?:(tx:PluginTransfer)=>unknown,after?:(tx:PluginTransfer)=>unknown,
 *  media?:(tx:PluginTransfer)=>unknown}} PluginRestore
 * @typedef {{restore?:(data:PluginData,next:PluginData)=>void,
 *  exportConfig?:(data:PluginData,warnings:string[],source:PluginData)=>unknown,
 *  tileMediaSync?:()=>{records:(layouts:Record<string,string>,replace?:Map<string,string>,strict?:boolean)=>Set<string>,
 *    validateTypes:(layouts:Record<string,string>,files:Map<string,Blob>)=>Promise<Set<string>>,
 *    read:(id:string)=>Promise<Blob>, stage:(id:string,blob:Blob)=>Promise<{id:string,cancel:()=>Promise<void>}>},
 *  exportAssets?:(data:PluginData,warnings:string[])=>unknown,
 *  describePaper?:(item:PluginData)=>unknown,
 *  importConfig?:(next:PluginData,data?:PluginData)=>void,
 *  previewConfig?:(preview:PluginPreview)=>PluginRestore|void|Promise<PluginRestore|void>,
 *  restoreSettings?:(data:PluginData,tx:PluginTransfer,paper?:PluginData)=>unknown}} PluginConfiguration
 * @typedef {{settings:(host:HTMLElement,target?:string,keyword?:string)=>void|Promise<void>,render?:()=>unknown,
 *  sync?:(enabled:boolean,installed:boolean)=>unknown,remove?:()=>unknown,
 *  homeTools?:(root:HTMLElement)=>void,paperShortcut?:string,target?:string,
 *  paths?:string[][],settingControl?:(host:HTMLElement,selector:string)=>HTMLElement|null|undefined,
 *  responsive?:boolean,selfManaged?:boolean,initialLayout?:string,
 *  shortcuts?:{blocked:()=>boolean,search:(field:Element)=>boolean},
 *  draft?:{active:()=>boolean,closed:(target:Element)=>boolean}}} PluginHandlers
 */

/** @param {(id:string)=>boolean} has
 * @param {(PluginConfiguration & {id?:string})[]} adapters */
function createPluginRuntime(has,adapters){
 /** @type {Record<string,Readonly<PluginHandlers>>} */
 const handlers=Object.create(null)
 const configHooks=new Set(['restore','exportConfig','exportAssets','describePaper',
  'importConfig','previewConfig','restoreSettings','tileMediaSync'])
 /** @param {string} id @param {PluginHandlers & {configuration?:PluginConfiguration}} entry */
 function register(id,entry){
  if(!has(id)||Object.hasOwn(handlers,id)||!entry||Object.hasOwn(entry,'id'))
   throw Error('无效的插件入口 '+id)
  const {configuration,...actions}=entry
  // Validate the same snapshot Studio will receive, before publishing any hooks.
  const {settings,sync,remove,render,homeTools,settingControl,draft,shortcuts}=actions
  if(typeof settings!=='function'||
    [sync,remove,render,homeTools,settingControl].some(fn=>fn!==undefined&&typeof fn!=='function')||
    (draft!==undefined&&(typeof draft?.active!=='function'||typeof draft.closed!=='function'))||
    (shortcuts!==undefined&&(typeof shortcuts?.blocked!=='function'||typeof shortcuts.search!=='function')))
   throw Error('无效的插件入口 '+id)
  if(configuration!==undefined){
   const hooks=Object.entries(configuration||{})
   if(!hooks.length||hooks.some(([key,fn])=>!configHooks.has(key)||typeof fn!=='function')||
     adapters.some(adapter=>adapter.id===id))throw Error('无效的插件配置接口 '+id)
   // Bind the provider to the installed owner. Its identity cannot be
   // overridden by plugin data or copied into the settings descriptor.
   adapters.push(Object.freeze({id,...configuration}))
  }
  handlers[id]=Object.freeze(actions)
 }
 return {handlers,register}
}

// DOM listeners accept signal directly. Browser extension events need a
// matching removeListener; ignore callbacks queued before disposal as well.
function createPluginScope(){
 const controller=new AbortController()
 const {signal}=controller
 /** @template {unknown[]} Args
  * @param {{addListener:(fn:(...args:Args)=>void)=>void,removeListener:(fn:(...args:Args)=>void)=>void}|undefined} event
  * @param {(...args:Args)=>void} handler */
 function listen(event,handler){
  if(!event||signal.aborted)return
  /** @param {Args} args */
  function active(...args){if(!signal.aborted)handler(...args)}
  event.addListener(active)
  signal.addEventListener('abort',()=>event.removeListener(active),{once:true})
 }
 return {signal,listen,dispose:()=>controller.abort()}
}
if(typeof module!=='undefined')module.exports={createPluginRuntime,createPluginScope}
