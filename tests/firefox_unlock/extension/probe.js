// Isolated probe. No access to the Tablay desktop, no persistent web storage.
// A local round trip with the PRF is the test, not a server login.
const el=id=>document.getElementById(id)
const extension=location.protocol==='moz-extension:'
const rp=extension?'tablay-probe.test':location.hostname
const local=location.hostname==='localhost'&&location.protocol==='http:'
const go=el('go')
const bytes=n=>crypto.getRandomValues(new Uint8Array(n))
let id,salt,box,busy=false,controller
const status=(row,text,ok='')=>{
 el(row).textContent=text
 el(row).dataset.ok=ok
}
function notice(text,error=false){
 el('notice').setAttribute('role',error?'alert':'status')
 el('notice').textContent=text
}
el('mode').textContent=extension?'Firefox 扩展':'网页对照'
el('env').textContent=(navigator.userAgent.match(/Firefox\/[\d.]+/)?.[0]||'浏览器')+' · '+rp
function stop(text){
 go.disabled=true
 el('hint').textContent='当前环境不可用'
 notice(text,true)
}
if(!extension&&!local)stop('请在电脑启动测试，直接打开 HTML 文件无法验证。')
else if(!isSecureContext||!globalThis.PublicKeyCredential||!navigator.credentials?.get||
 !navigator.credentials.create||!crypto.subtle)stop('此浏览器没有提供通行密钥或加密接口。')
else if(extension){
 go.disabled=true
 browser.permissions.contains({origins:['https://'+rp+'/*']}).then(allowed=>{
  if(!allowed)return stop('请在扩展权限中允许测试域名，然后刷新。')
  go.disabled=false
 }).catch(()=>stop('无法检查测试域名权限。'))
}
function errorText(name){
 return ({
  NotAllowedError:'验证被取消、超时，或系统未允许请求。',
  SecurityError:'浏览器拒绝了该来源或域名。',
  NotSupportedError:'当前系统或凭据提供方不支持此请求。',
  AbortError:'验证已中止。',
  OperationError:'未能解开测试数据。',
  InvalidStateError:'凭据状态异常，请检查系统通行密钥。'
 })[name]||'验证未完成。'
}
async function run(){
 if(busy||go.disabled)return
 busy=go.disabled=true
 controller=new AbortController()
 const signal=controller.signal
 const creating=!id
 let row=creating?'make':'verify'
 status(row,'等待系统')
 if(!creating)status('decrypt',box?'已加密':'待测试')
 go.textContent='等待验证…'
 notice('请按系统提示操作。指纹、面部或锁屏密码由系统决定。')
 try{
  if(creating)salt=bytes(32)
  const base={challenge:bytes(32),timeout:60000,extensions:{prf:{eval:{first:salt}}}}
  const credential=creating
   ?await navigator.credentials.create({signal,publicKey:{...base,
     rp:{id:rp,name:'Tablay 解锁测试'},
     user:{id:bytes(32),name:'Tablay Test',displayName:'Tablay 解锁测试'},
     pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],
     authenticatorSelection:{authenticatorAttachment:'platform',userVerification:'required',residentKey:'preferred'},
     attestation:'none'}})
   :await navigator.credentials.get({signal,publicKey:{...base,rpId:rp,userVerification:'required',
     allowCredentials:[{type:'public-key',id}]}})
  if(signal.aborted)return
  if(!credential)throw new DOMException('','NotAllowedError')
  const result=credential.getClientExtensionResults().prf?.results?.first
  if(creating){
   id=credential.rawId
   status('make','已创建','yes')
   row='decrypt'
  }else{
   const flags=new Uint8Array(credential.response.authenticatorData)[32]
   if(!(flags&4)||credential.rawId.byteLength!==id.byteLength||
    !new Uint8Array(id).every((b,i)=>b===new Uint8Array(credential.rawId)[i]))
    throw new DOMException('','SecurityError')
   status('verify','已通过','yes')
   row='decrypt'
  }
  if(result?.byteLength!==32){
   if(creating)notice('密钥已创建。再次验证以检查是否能取得解密密钥。')
   else{
    status('decrypt','未返回 PRF','no')
    notice('系统验证通过，但没有返回 PRF，无法解密。可重试或换用其他凭据提供方。',true)
   }
   return
  }
  let key
  try{key=await crypto.subtle.importKey('raw',result,'AES-GCM',false,['encrypt','decrypt'])}
  finally{new Uint8Array(result).fill(0)}
  if(!box){
   // Do not retain the key. A separate assertion must recover it.
   const plain=bytes(32),iv=bytes(12)
   try{
    const hash=await crypto.subtle.digest('SHA-256',plain)
    const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,plain)
    if(signal.aborted)return
    box={data,iv,hash}
   }finally{plain.fill(0)}
   status('decrypt','已加密')
   notice('测试数据已锁定。双指张开或点下方按钮，再验证一次。')
  }else{
   const opened=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:box.iv},key,box.data))
   try{
    const check=new Uint8Array(await crypto.subtle.digest('SHA-256',opened))
    if(!check.every((v,i)=>v===new Uint8Array(box.hash)[i]))throw new DOMException('','OperationError')
   }finally{opened.fill(0)}
   status('decrypt','解锁成功','yes')
   notice('已解开本地测试数据。测试结束后可在系统密码管理器删除 Tablay Test。')
  }
 }catch(e){
  if(signal.aborted)return
  status(row,'未通过','no')
  notice(errorText(e.name)+'（'+e.name+'）',true)
 }finally{
  if(!signal.aborted){
   busy=go.disabled=false
   go.textContent=!id?'创建测试密钥':!box?'继续验证':'验证解锁'
  }
 }
}
go.onclick=run
// Keep touch interception inside the illustrated test area.
const points=new Map()
let start
el('pad').onpointerdown=e=>{
 if(e.pointerType!=='touch')return
 e.currentTarget.setPointerCapture(e.pointerId)
 points.set(e.pointerId,[e.clientX,e.clientY])
 start=points.size===2?[...points.values()]:null
}
el('pad').onpointermove=e=>{
 if(points.has(e.pointerId))points.set(e.pointerId,[e.clientX,e.clientY])
}
el('pad').onpointerup=e=>{
 if(!points.has(e.pointerId))return
 const [a,b]=points.values()
 points.delete(e.pointerId)
 if(!start)return
 const [x,y]=start
 start=null
 const dist=(u,v)=>Math.hypot(u[0]-v[0],u[1]-v[1])
 const delta=dist(a,b)-dist(x,y)
 if(delta>48&&dist(a,x)>12&&dist(b,y)>12)run()
}
el('pad').onpointercancel=()=>{points.clear();start=null}
window.addEventListener('pagehide',()=>{controller?.abort();id=salt=box=null})
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
