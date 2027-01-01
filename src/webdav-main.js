// One foreground sync owns the account at a time, including confirmation.
// Never use a cloud-supplied URL, credentials, script or local permission.
function createWebDavService(host){
 const {api}=Platform
 const vault=createDavVault(api.storage?.session)
 const snap=createDavSnapshot(ConfigIndex),local=createDavLocal(snap)
 function scope(profile){
  const {protocol,hostname}=new URL(WebDavEngine.normalize(profile.url))
  const request={origins:[protocol+'//'+hostname+'/*']}
  if(location.protocol==='moz-extension:')request.data_collection=['authenticationInfo','bookmarksInfo','websiteContent']
  return request
 }
 function display(error){
  if(error.code==='RATE_LIMIT')return '已暂停同步，可在 '+new Date(error.retryAt).toLocaleTimeString()+' 后继续。'
  if(error.name==='QuotaExceededError')return '此设备的存储空间不足。'
  if(error.code==='LOGIN'||error.code==='ACTION'||error.code==='STALE'||error.status!==undefined)return error.message
  return typeof error.message==='string'&&/[\u4e00-\u9fff]/.test(error.message)?
    error.message.slice(0,200):'同步未完成，请检查网络、网盘权限和本机存储空间。'
 }
 async function work(mode,controller){
  const {signal}=controller,auto=mode==='auto'
  const ui=createDavUI({signal,scope})
  let p=host.read(),guard=p?.id,gate,applied,checkpoint
  const valid=()=>!signal.aborted&&host.read()?.id===guard&&
   (auto?host.idle():studio.open&&section==='data')
  const progress=text=>{if(!auto)host.progress(text,()=>controller.abort())}
  const onProgress=({phase,done,total})=>progress(phase+(total?' '+done+' / '+total:'')+'…')
  const save=(next,synced=false)=>{
   if(host.read()?.id!==guard)throw Error('另一标签页已更改连接，请重试。')
   host.save(next,synced);p=next;guard=next?.id
  }
  function connect(profile,password){
   gate=WebDavRate.rateGate(profile)
   const {url,username,history}=profile
   const beforeRequest=mode==='verify'?()=>gate.capacity(signal,until=>
    progress('已达本机请求上限，将在 '+new Date(until).toLocaleTimeString()+' 继续检查…')):undefined
   const proofs=Array.isArray(profile.proofs)?profile.proofs:[]
   return WebDavEngine.connect({url,username,password,history,fetch:gate.fetch,signal,onProgress,proofs,beforeRequest})
  }
  const now=Date.now()
  if(auto&&(!WebDavRate.allows(p)||!host.idle()||now-(p.checked||0)<240000||p.retryAt>now))return
  let initial,client,attempted=false
  try{
   if(mode==='settings'&&p){
    const selection=await ui.settings(p)
    if(typeof selection==='object'){
     save({...p,auto:!!(selection.auto&&p.base&&p.writable)})
     if(p.paused)return statusText('同步仍处于暂停状态。'+p.paused,true)
     if(p.retryAt>Date.now())return statusText('已保存，限流结束后可继续同步。')
     return statusText(p.auto?'已开启自动同步':'已使用手动同步')
    }
    if(selection==='disconnect'){
     if(await ui.disconnect()!=='disconnect')return
     await vault.clear(p)
     save(null)
     return statusText('已断开 WebDAV，网盘文件已保留。')
    }
    mode=selection
   }
   if(!p&&mode==='verify')return statusText('请先连接 WebDAV，再检查云端备份。',true)
   if(!p||mode==='connect'){
    const {profile,secret}=await ui.connect(p)
    if(!valid())return
    const same=p?.url===profile.url&&p?.username===profile.username&&p?.history===profile.history
    progress('正在检查连接…')
    client=connect(profile,secret)
    const test=await client.test()
    if(!valid())return
    const next={...(same?p:{}),...profile,id:crypto.randomUUID(),auto:!!(same&&p.auto&&test.writable),
     checked:Date.now(),retryAt:0,writable:test.writable,paused:test.writable?'':test.reason}
    await vault.put(next,secret)
    const previous=p
    try{
     if(!valid())throw Error('连接已取消。')
     save(next)
    }catch(error){await vault.clear(next);throw error}
    if(previous)await vault.clear(previous)
    statusText(test.writable?'已连接 WebDAV。':test.reason,!test.writable)
    if(p.base||!test.writable&&!test.head)return
    initial=test.head
    mode='sync'
   }else{
    attempted=true
    if(!await api.permissions.contains(scope(p)))throw Object.assign(Error('网盘授权已失效，请重新连接。'),{code:'ACTION'})
    client=connect(p,await vault.read(p))
   }
   if(!valid())return
   attempted=true
   progress('正在检查云端版本…')
   const sync=createDavSync({engine:WebDavEngine,snap,local,ui,
    async verifySnapshot(doc,files){
     const tiles=Core.adapters.find(a=>a.tileMediaSync)?.tileMediaSync()
     if(!tiles)throw Error('请先恢复磁贴插件，再检查云端素材。')
     // No local originals can satisfy this check. Validate every library
     // and referenced tile or paper in memory, with no restore or grants.
     const resources=createDavResources({Core,tiles,backup:ConfigBackup,media:PaperMedia,books:{originals:()=>[]}})
     await resources.prepare(doc,files,new Map())
    },
    verifyRetained(...args){
     const tiles=Core.adapters.find(a=>a.tileMediaSync)?.tileMediaSync()
     return createDavResources({Core,tiles,backup:ConfigBackup}).verifyRetained(...args)
    }})
   const {message,...result}=await sync({profile:p,client,mode,active:valid,initial,progress,
    applied:value=>{applied=value},checkpoint:base=>{checkpoint=base}})
   if(mode==='verify')return statusText(message)
   save({...p,checked:result.last,retryAt:0,paused:'',...result,proofs:client.proofs()},true)
   if(!auto)statusText(message)
  }catch(error){
   if(error.retryAt)gate?.pause(error.retryAt)
   const cancelled=signal.aborted||error.code==='CANCEL'||error.code==='ABORTED'
   if(checkpoint&&host.read()?.id===guard){
    // Keep the pending marker and check time until the entire sync succeeds.
    p={...p,base:checkpoint}
    if(cancelled)save(p)
   }
   if(cancelled)return
   const text=display(error)
   if(mode==='verify'){
    if(error.retryAt&&p&&host.read()?.id===guard)save({...p,retryAt:error.retryAt})
    return statusText('云端检查未完成。'+text,true)
   }
   if(attempted&&p&&host.read()?.id===guard){
    const retryAt=error.retryAt||0
    const transient=retryAt||['NETWORK','TIMEOUT','UNAVAILABLE','STALE','ABORTED'].includes(error.code)
    save({...p,checked:Date.now(),retryAt,paused:transient?'':text})
   }
   if(!auto)statusText(text,true)
  }finally{
   if(applied){
    if(!auto&&studio.open&&section==='data')renderStudio()
    applied.show()
   }
  }
 }
 async function run(action){
  if(!navigator.locks?.request)throw Error('此浏览器不支持跨标签同步锁。')
  return navigator.locks.request(host.key,{ifAvailable:true},async lock=>{
   if(!lock){
    if(action!=='auto')statusText('另一标签页正在处理同步，请稍后再试。',true)
    return
   }
   const ctl=new AbortController()
   const abort=()=>ctl.abort()
   window.addEventListener('pagehide',abort,{signal:ctl.signal})
   if(action!=='auto')studio.addEventListener('close',abort,{signal:ctl.signal})
   else document.addEventListener('visibilitychange',()=>{if(document.hidden)abort()},{signal:ctl.signal})
   try{await work(action,ctl)}finally{ctl.abort()}
  })
 }
 return {run}
}
