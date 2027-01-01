// One foreground task per tab. Website access is requested only on the
// explicit deep action, never when importing a document or opening a tab.
const BookmarkArtwork=(()=>{
 const canDiscover=()=>Platform.extension&&Platform.api.runtime.getManifest().optional_host_permissions?.includes('https://*/*')
 const number=n=>n.toLocaleString('zh-CN')
 let task,last,display
 function status(){
  const job=task||last
  if(!job)return ''
  if(job.message)return job.message
  if(!job.stats)return '正在检查本地图标…'
  const {done,total,saved,found}=job.stats
  if(!total)return '没有需要补全的网站'
  if(task)return '已检查 '+number(done)+' / '+number(total)+' 个域名 · 已缓存 '+number(saved)
  return (done<total?'已停止 · ':'')+'已缓存 '+number(saved)+' 个'+
   (found>saved?' · 找到但未缓存 '+number(found-saved)+' 个':'')+
   (done>found?' · 未找到 '+number(done-found)+' 个':'')
 }
 function update(){
  const stateText=status()
  const trigger=$('#siteArt')
  if(trigger)trigger.textContent=task?'查看进度':'补全图标'
  const hint=$('#siteArtNote')
  if(hint)hint.textContent=stateText
  display?.(stateText)
 }
 // Never remove pre-existing access, including grants used by OmniSearch.
 // Ask for only this source's origins, not the manifest's entire wildcard.
 function missingAccess(hosts,services,existing){
  const granted=new Set(existing)
  if(['<all_urls>','*://*/*','https://*/*'].some(p=>granted.has(p)))return []
  function covered(origin){
   const parts=new URL(origin).hostname.split('.')
   for(let i=0;i<parts.length-1;i++){
    const pattern=(i?'*.':'')+parts.slice(i).join('.')+'/*'
    for(const scheme of ['https://','*://'])if(granted.has(scheme+pattern)||!i&&granted.has(scheme+'*.'+pattern))return true
   }
   return false
  }
  const origins=new Set(hosts.keys())
  if(services&&origins.size)for(const provider of siteIcon.artProviders)origins.add(provider)
  return [...origins].filter(host=>!covered(host)).map(host=>host+'/*')
 }
 async function release(job){
  if(!job.access)return
  const access=job.access
  job.access=null
  try{if(await Platform.api.permissions.remove(access))return}catch{}
  job.message='补全结束，请到扩展管理页检查网站访问权限。'
 }
 window.addEventListener('pagehide',()=>{
  if(task){task.controller.abort();release(task)}
 })
 async function start(key,{deep=false,services=false,retry=false,items,existing,plan}={}){
  if(task)return
  const pages=Core.siteLibrary(state,key)?.pages
  if(!pages||!siteIcon.canFetch?.())return
  const job=task={controller:new AbortController(),key,deep,services}
  update()
  try{
   const hosts=plan?.hosts||siteIcon.artTargets(items||pages)
   if(deep){
    const origins=missingAccess(hosts,services,existing)
    if(origins.length){
     // Called directly by the button while the user gesture is still valid.
     const granted=await Platform.api.permissions.request({origins})
     if(!granted){
      job.message='未获得网站读取权限。可关闭深度补全后重试。'
      return
     }
     job.access={origins}
    }
   }
   if(job.controller.signal.aborted||!siteIcon.canFetch())return
   let next=0
   job.stats=await siteIcon.complete(items||pages,{
    hosts,total:plan?.total,book:state.fileSources?.[key]?.id,discover:deep,services:deep&&services,
    retry,signal:job.controller.signal,
    progress(stats){
     job.stats=stats
     if(performance.now()<next)return
     next=performance.now()+160
     update()
    }
   })
  }catch{job.message='无法完成图标补全。已保存的图标会继续使用。'}
  finally{
   await release(job)
   last=job;task=null
   update()
   if(job.stats?.found)siteIcon.refreshMissing?.()
  }
 }
 function choices(){
  const available=new Map()
  for(const {layout,name} of BookmarkFiles.desks()){
   const current=Core.siteSource(state,layout)
   for(const key of [current,...Core.fileSources(state,layout).map(b=>b.key)]){
    if(available.has(key)||!Core.siteLibrary(state,key)?.pages?.length)continue
    const source=state.fileSources?.[key]?.name||({local:'本地网站',auto:'自动同步',manual:'手动副本'})[key]
    available.set(key,name+' · '+source)
   }
  }
  return available
 }
 function open(){
  const list=choices(),deep=canDiscover()
  let existing,plan,version=0,preparing=false
  const selected=task?.key||last?.key||Core.siteSource(state,'tiles')
  pop('补全网站图标','<div class="sourcePicker artPicker">'+
   '<label>网站来源<select class="field" id="artSource">'+[...list].map(([value,name])=>
    '<option value="'+esc(value)+'"'+(value===selected?' selected':'')+'>'+esc(name)+'</option>').join('')+'</select></label>'+
   '<small id="artCount"></small>'+
   (deep?'<fieldset aria-label="补全方式">'+
    '<label><input type="checkbox" id="artDeep" aria-describedby="artDeepNote" checked>读取网站声明的图标</label>'+
    '<small id="artDeepNote">访问待补全网站的 HTTPS 首页和图标，结束后释放新增权限。</small>'+
    '<label><input type="checkbox" id="artServices" aria-describedby="artServiceNote">缺图时再试第三方服务</label>'+
    '<small id="artServiceNote">仅向 DuckDuckGo 或 Google 提交公开域名，不发送标题和网址路径。</small></fieldset>':'')+
   '<progress id="artProgress" aria-label="补全进度" hidden></progress><div id="artStatus" role="status"></div>'+
   '<div class="sourceFooter"><button class="btn" id="artClose">关闭</button>'+
   '<button class="btn primary" id="artRun">开始补全</button></div></div>')
  const selector=$('#artSource'),extra=$('#artServices'),check=$('#artDeep')
  const run=$('#artRun'),close=$('#artClose'),message=$('#artStatus'),progress=$('#artProgress')
  const count=$('#artCount')
  if(task&&deep){check.checked=task.deep;extra.checked=task.services}
  async function prepare(){
   const key=selector.value,seq=++version
   const current=()=>seq===version&&message.isConnected&&dlg.open
   preparing=true;plan=null
   if(deep){
    try{
     const grants=await Platform.api.permissions.getAll()
     if(!current())return
     existing=grants.origins||[]
    }catch{
     check.checked=extra.checked=false
     check.closest('fieldset').hidden=true
    }
   }
   const pages=Core.siteLibrary(state,key)?.pages
   if(pages&&siteIcon.canFetch?.()){
    try{
     await ensureCatalog()
     if(!current())return
     const next=await siteIcon.artPlan(pages,state.fileSources?.[key]?.id,current)
     if(current())plan=next
    }catch{} // A missing cache must never prevent the ordinary direct pass.
   }
   if(current()){preparing=false;update()}
  }
  let previous=task
  function render(text){
   if(!message.isConnected||!dlg.open)return
   const ended=previous&&!task
   previous=task
   if(ended)prepare()
   const enabled=!!siteIcon.canFetch?.()
   selector.disabled=!!task
   if(deep){check.disabled=!!task;extra.disabled=!!task||!check.checked}
   const complete=plan&&!plan.hosts.size
   count.textContent=task?'请保持此标签页打开，关闭面板后仍会继续。':
    preparing?'正在检查本机缓存…':complete?'图标已就绪，无需联网。':
    plan?number(plan.hosts.size)+' 个域名待补全或更新，保留自定义图标。':'优先使用本机缓存，保留自定义图标。'
   close.textContent=task?'后台继续':'关闭'
   run.textContent=task?'停止':complete?'已完成':check?.checked?'深度补全':'开始补全'
   run.disabled=task?task.controller.signal.aborted:!enabled||!selector.value||preparing||complete||check?.checked&&!existing
   const show=(task||last)?.key===selector.value
   const stats=show&&(task||last)?.stats
   progress.hidden=!stats?.total
   if(!progress.hidden){progress.max=stats.total;progress.value=stats.done}
   message.textContent=!enabled?(navigator.onLine?'请先打开「自动补全网站图标」。':'当前离线，已缓存的图标仍可使用。'):show?text:''
  }
  // A replacement dialog need not fire close. Detached form controls may
  // outlive their panel, so drop its plan explicitly. A running job already
  // owns the hosts it needs and continues independently.
  const removed=new MutationObserver(()=>{
   if(message.isConnected)return
   removed.disconnect()
   if(display===render)display=null
   plan=existing=null
   run.onclick=close.onclick=selector.onchange=null
   if(check)check.onchange=null
  })
  removed.observe(box,{childList:true})
  display=render
  if(check)check.onchange=()=>{if(!check.checked)extra.checked=false;update()}
  selector.onchange=()=>{prepare();update()}
  close.onclick=()=>dlg.close()
  run.onclick=()=>{
   if(task){task.controller.abort();update();return}
   start(selector.value,{deep:!!check?.checked,services:!!extra?.checked,retry:true,existing,plan})
  }
  if(!task)prepare()
  update()
 }
 function attach(el){
  const trigger=el.querySelector('#siteArt')
  if(trigger){trigger.onclick=open;update()}
 }
 return {start,open,attach}
})()
