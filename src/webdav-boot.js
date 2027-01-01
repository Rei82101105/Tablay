// This lightweight host is the only part on the launch path. Neither the
// sync client nor an animation, credential store or timer is created by a
// disconnected installation. Auto-sync is opt-in and foreground-only.
const WebDavHost=(()=>{
 const available=Platform.extension&&!privateHost&&!Platform.api?.extension?.inIncognitoContext
 const key='tablay.webdav.profile.v1',pending=key+'.pending'
 let profile,loaded,timer,dirty=false,busy=false,started=false,text='',cancel
 function read(){
  const raw=localStorage.getItem(key)
  if(!raw)return null
  try{
   const p=JSON.parse(raw)
   if(!p?.id||typeof p.id!=='string'||typeof p.url!=='string'||typeof p.username!=='string')return null
   const {protocol}=new URL(p.url)
   if(protocol!=='https:'&&protocol!=='http:')return null
   return p
  }catch{return null}
 }
 function save(p,synced=false){
  if(p)localStorage.setItem(key,JSON.stringify(p))
  else localStorage.removeItem(key)
  profile=p
  if(synced||!p?.auto)clearPending()
  redraw()
  arm()
 }
 function idle(){
  return ready&&!document.hidden&&!studio.open&&!dlg.open&&!organizing&&!choosing&&!opened&&!drag&&
   !(typeof desktopSession!=='undefined'&&desktopSession?.busy?.())&&
   !PluginLifecycle.pending&&!q.value&&!document.querySelector('dialog[open], [aria-grabbed=true]')&&
   !document.activeElement?.matches('input,textarea,[contenteditable=true]')
 }
 function arm(){
  clearTimeout(timer)
  if(!started||busy||document.hidden||!WebDavRate.allows(profile))return
  const ms=WebDavRate.schedule(profile,Date.now(),dirty)
  timer=setTimeout(()=>{
   if(!idle())return arm()
   run('auto')
  },Math.min(ms,2_000_000_000))
 }
 function clearPending(){
  dirty=false
  try{localStorage.removeItem(pending)}catch{}
 }
 function changed(){
  if(!started||!profile?.auto)return
  if(!dirty){
   dirty=true
   try{localStorage.setItem(pending,profile.id)}catch{}
  }
  arm()
 }
 function start(){
  if(started||!available)return
  started=true
  try{profile=read();dirty=!!profile&&localStorage.getItem(pending)===profile.id}catch{}
  window.addEventListener('storage',e=>{
   if(e.key===key||e.key===pending||e.key===null){
    try{profile=read();dirty=!!profile&&localStorage.getItem(pending)===profile.id}catch{profile=null}
    redraw();arm()
   }else if(e.key===storeKey||e.key===storeKey+'.bookCatalog')changed()
  })
  if(typeof BookStore!=='undefined')BookStore.listen(changed)
  document.addEventListener('visibilitychange',arm)
  arm()
 }
 function caption(p){
  if(!p)return '同步网站与布局、独立书签库、搜索与偏好、磁贴素材和当前本地壁纸。首次连接后选择上传或恢复。'
  const place=new URL(p.url).hostname
  if(p.paused)return place+' · '+p.paused
  if(p.retryAt>Date.now())return place+' · 暂停至 '+new Date(p.retryAt).toLocaleTimeString()
  return place+' · '+(p.auto?'自动同步':'手动同步')+' · '+
   (p.last?'上次同步 '+new Date(p.last).toLocaleString():'等待首次同步')+(p.writable?'':' · 只读')
 }
 function panel(){
  if(!available)return ''
  const action='<div class="davButtons"><button class="soft" id="davPrefs">管理</button><button class="btn primary" id="davRun"></button></div>'
  return '<div class="sectionTitle">云同步</div><div class="surface" id="davPanel">'+
   row('WebDAV','<span id="davInfo" role="status"></span>',action)+'</div>'
 }
 function redraw(){
  const button=$('#davRun'),prefs=$('#davPrefs')
  if(!button||!prefs)return
  // The full sync client needs these modules installed, even when disabled.
  // Route to the existing restore control before requesting any credentials.
  const missing=['tiles','bookmarks','omni','wallpaper','wallengine'].filter(id=>!installed(id))
  const hint=missing.length?'请先恢复'+missing.map(id=>moduleFor(id)?.name||id).join('、')+'。恢复后可保持停用。':''
  try{$('#davInfo').textContent=text||hint||caption(profile)}catch{$('#davInfo').textContent='请重新连接 WebDAV。'}
  prefs.hidden=!profile||busy
  button.disabled=busy&&!cancel
  button.textContent=busy?(cancel?'取消同步':'请稍候…'):hint?'前往恢复插件':profile?'立即同步':'连接网盘'
  button.onclick=()=>{
   if(busy)return cancel?.()
   if(!missing.length)return run(profile?'sync':'connect')
   const id=missing[0]
   settings(id)
   const control=content.querySelector('[data-install="'+id+'"]')
   control?.scrollIntoView({block:'nearest'})
   control?.focus({preventScroll:true})
  }
  prefs.onclick=()=>run('settings')
 }
 function progress(message='',stop){
  text=message;cancel=stop
  redraw()
 }
 function load(){
  if(loaded)return loaded
  return loaded=new Promise((resolve,reject)=>{
   const script=document.createElement('script')
   const style=document.createElement('link')
   style.rel='stylesheet';style.href='webdav.css'
   script.src='webdav.js'
   let create,styled=false,ready=false
   const finish=()=>{
    if(!styled||!ready)return
    try{resolve(create({read,save,key,idle,progress}))}catch{fail()}
   }
   const fail=()=>{
    script.remove();style.remove();loaded=null
    reject(Error('无法打开同步组件，请重新加载扩展。'))
   }
   // Both resources are local. Show the dialog only when its styles are ready.
   script.connectDav=init=>{create=init}
   script.onload=()=>{
    script.remove()
    if(!create)return fail()
    ready=true;finish()
   }
   style.onload=()=>{styled=true;finish()}
   script.onerror=style.onerror=fail
   document.head.append(style,script)
  })
 }
 async function run(action){
  if(busy||!available)return
  // Progress disables Connect and hides Manage before the dialog opens.
  // Only the final redraw makes the original control focusable again.
  const trigger=action==='auto'?null:$(action==='settings'?'#davPrefs':'#davRun')
  const route=studioRoute
  let cancelled
  const remember=()=>{cancelled=pop.owner()}
  if(trigger)dlg.addEventListener('davcancel',remember)
  busy=true;progress('正在准备…');clearTimeout(timer)
  try{
   const svc=await load()
   if(action==='auto'?!idle():!studio.open||section!=='data')return
   await svc.run(action)
  }catch(error){
   if(action!=='auto')statusText(error?.message||'同步未完成。',true)
  }finally{
   if(trigger)dlg.removeEventListener('davcancel',remember)
   busy=false;progress();arm()
   const active=document.activeElement
   if(cancelled?.()&&!dlg.open&&studio.open&&section==='data'&&studioRoute===route&&
      trigger.isConnected&&!trigger.hidden&&!trigger.disabled&&(active===document.body||dlg.contains(active)))
    trigger.focus({preventScroll:true})
  }
 }
 return {available,panel,redraw,start,changed}
})()
