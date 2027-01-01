// Only inspect this extension's own top-level pages. Ordinary tab metadata
// supplies their current order and window, even without the tabs permission.
;(()=>{
 const api=globalThis.browser||globalThis.chrome
 const home=api.runtime.getURL('index.html')
 const isHome=url=>typeof url==='string'&&url.split(/[?#]/,1)[0]===home
 let running=false,opening
 async function homes(){
  const ids=new Set()
  if(api.runtime.getContexts)try{
   const contexts=await api.runtime.getContexts({contextTypes:['TAB']})
   for(const c of contexts)if(c.frameId===0&&isHome(c.documentUrl))ids.add(c.tabId)
   return ids
  }catch{} // Older background pages may only support extension views.
  if(api.extension?.getViews){
   const views=api.extension.getViews({type:'tab'})
   await Promise.all(views.map(async view=>{
    try{
     if(view!==view.top||!isHome(view.location.href))return
     const tab=await (view.browser||view.chrome).tabs.getCurrent()
     if(tab)ids.add(tab.id)
    }catch{} // A view can disappear before getCurrent resolves.
   }))
  }
  return ids
 }
 async function activate(origin){
  if(origin?.windowId==null)
   [origin]=await api.tabs.query({active:true,lastFocusedWindow:true})
  if(!origin)return
  const [ids,tabs]=await Promise.all([homes(),api.tabs.query({windowType:'normal'})])
  const same=tabs.filter(t=>t.incognito===origin.incognito&&t.id>=0)
  const here=same.find(t=>t.windowId===origin.windowId&&t.active)
  if(!here||ids.has(here.id))return
  // tabs.create can resolve before the new document has a runtime context.
  if(opening&&opening.id===here.id&&Date.now()<opening.until)return
  const targets=same.filter(t=>ids.has(t.id)).sort((a,b)=>
   Number(b.windowId===here.windowId)-Number(a.windowId===here.windowId)||a.index-b.index)
  for(const t of targets){
   try{
    if(!t.active)await api.tabs.update(t.id,{active:true})
    if(t.windowId!==here.windowId)await api.windows.update(t.windowId,{focused:true})
    return
   }catch{} // The tab or its window closed. Try the next live candidate.
  }
  const tab=await api.tabs.create({active:true,windowId:here.windowId})
  opening={id:tab.id,until:Date.now()+1500}
 }
 api.commands.onCommand.addListener(async(command,tab)=>{
  if(command!=='return-to-tablay'||running)return
  running=true
  try{await activate(tab)}catch{ /* The originating window may also close. */ }
  finally{running=false}
 })
})()
