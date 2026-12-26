// A fresh document is the disposal boundary for classic scripts. New pages
// do not even request the removed assets. A separate, offline installer
// replaces the extension directory and its manifest when physical removal is desired.
const PluginLifecycle=(()=>{
 const resumeKey='tablay.install.return.v1'
 let pending=false
 function remember(change){
  if(!change)return
  try{
   const {id,present}=change
   sessionStorage.setItem(resumeKey,JSON.stringify({
    id,present,tab:studio.dataset.tab,filter:studio.dataset.filter,
    y:content.scrollTop,time:Date.now()
   }))
  }catch{} // Storage may be disabled in a local preview.
 }
 function resume(){
  if(privateHost)return
  try{
   const value=sessionStorage.getItem(resumeKey)
   if(!value)return
   sessionStorage.removeItem(resumeKey)
   const {id,present,tab,filter,y,time}=JSON.parse(value)
   const m=moduleFor(id)
   if(!m||installed(id)!==present||!(Math.abs(Date.now()-time)<60000))return
   studio.dataset.filter=typeof filter==='string'?filter:''
   studio.dataset.tab=['全部','已启用','已停用','已移除'].includes(tab)?tab:'全部'
   settings('plugins')
   content.scrollTop=Number(y)||0
   const focus=content.querySelector('[data-module="'+id+'"]:not([hidden]) '+(present?'input':'[data-install]'))
   ;(focus||$('#segments [aria-pressed=true]'))?.focus({preventScroll:true})
   statusText(m.name+(present?' 已恢复，可打开开关启用':' 已移除，个人数据已保留'))
  }catch{}
 }
 async function restart(next,change){
  if(pending||privateHost)return
  pending=true
  ++viewRequest
  requestedFull=undefined
  remember(change)
  // Save first, then stop external work (including the sidebar in other tabs)
  // before navigating. No callbacks/undo records from this document survive.
  const jobs=modules.filter(m=>feature(m.id)&&!Core.installed(next,m.id)).map(async m=>{
   await m.sync?.(false,false)
   await m.remove?.()
  })
  if(jobs.length)await Promise.allSettled(jobs)
  location.reload()
 }
 function change(id,present){
  if(pending||privateHost||!moduleFor(id)||installed(id)===present)return
  const before=state
  state=structuredClone(before)
  if(!Core.setInstalled(state,id,present)||!save()){
   state=before
   return
  }
  restart(state,{id,present})
 }
 function download(){
  const plugins=modules.filter(m=>installed(m.id)).map(m=>m.id)
  const selection={format:'tablay-plugin-selection',version:1,plugins}
  const link=document.createElement('a')
  const url=URL.createObjectURL(new Blob([JSON.stringify(selection,null,2)],{type:'application/json'}))
  link.href=url
  link.download='Tablay-plugins.json'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url),2000)
 }
 return {resume,change,restart,download,get pending(){return pending}}
})()
