// No storage value is used as a script path. The bundle is generated locally.
// Decide once for the lifetime of this document, before any addon executes.
const RuntimeProfile=(()=>{
 const {plugins}=TablayPlugins
 const privateFrame=!!window.frameElement?.tablaySession
 function select(data){
  const removed=new Set(Core.removed(data))
  const ids=new Set()
  for(const m of plugins){
   if(privateFrame&&m.id!=='full'&&m.id!=='clock')continue
   if(!removed.has(m.id)&&m.requires.every(dep=>ids.has(dep)))ids.add(m.id)
  }
  return ids
 }
 let data
 try{
  data=privateFrame?JSON.parse(window.frameElement.tablaySession.read()):
   startupPaper?.data??JSON.parse(localStorage.getItem('tablay.config.v1'))
 }catch{} // The application handles unreadable or newer saves without overwriting them.
 const loaded=select(data)
 const has=id=>loaded.has(id)
 const needs=profileFeatures(plugins,has,Core.via)
 const matches=state=>{
  const next=select(state)
  return next.size===loaded.size&&[...next].every(has)
 }
 function prepare(){
  for(const el of document.querySelectorAll('[data-component]')){
   if(!needs(el.dataset.component))el.remove()
   else el.removeAttribute('data-component')
  }
 }
 // A private desktop or an in-browser removal must not even request a
 // combined file that contains an excluded module's code or styles.
 const assets=!privateFrame&&loaded.size===plugins.length&&TablayBundle.launch||TablayBundle
 return Object.freeze({has,needs,matches,prepare,assets})
})()
const feature=RuntimeProfile.has,workspace=RuntimeProfile.needs('workspace')
