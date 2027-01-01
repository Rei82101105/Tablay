// @ts-check
// No credentials enter URLs, exported settings, exceptions or callbacks.
// The only writable namespace under the user-supplied collection is Tablay/.
const WebDavTransport=(()=>{
 class DavFailure extends Error{}
 const messages={
  URL:'请填写 HTTPS WebDAV 目录地址，不能带账号、密码、查询参数或片段。本机测试可使用回环地址。',
  CREDENTIALS:'请检查账号和密码。账号不能含冒号，账号和密码不能含换行。',
  AUTH:'WebDAV 登录失败，请检查账号和应用专用密码。',
  FORBIDDEN:'WebDAV 拒绝了请求，请检查目录权限。',
  UNAVAILABLE:'WebDAV 暂时无法访问此目录，请稍后再试。',
  RATE_LIMIT:'WebDAV 暂停服务或访问过于频繁，已暂停同步，请稍后再试。',
  SPACE:'WebDAV 剩余空间不足，请先在云盘腾出空间。',
  HTTP:'WebDAV 服务器未能完成请求。',
  DIRECTORY:'无法确认 Tablay 文件夹。请检查所填目录是否存在、可写，或有同名文件。',
  HISTORY_DIRECTORY:'无法确认 Tablay/history 文件夹。请检查目录权限和同名文件。',
  PROBE_CONFLICT:'WebDAV 读写检查文件冲突。请核对 Tablay 文件夹的写入权限和版本管理方式。',
  FILE_CONFLICT:'云端文件路径冲突。请检查同步目录和写入权限，保留已有备份。',
  NETWORK:'无法访问 WebDAV。请检查网络、浏览器权限及目录地址，使用无需跳转的最终地址。',
  TIMEOUT:'WebDAV 请求超时，请检查网络后重试。',
  ABORTED:'已取消 WebDAV 同步。',
  UNSAFE:'此服务器不支持可靠的版本检查，已停用上传。已有的云端备份仍可下载。',
  HISTORY_FULL:'同步历史目录接近云盘列表上限。请先下载所需版本，再为后续同步选择新目录。',
  HISTORY_UNAVAILABLE:'无法完整列出 WebDAV 历史目录，请检查目录权限及 PROPFIND 支持。',
  CONFLICT:'云端版本已变化，请重新检查后再选择要保留的内容。',
  STALE:'本机内容在同步时已变化，请重新同步。',
  MISSING:'未找到所需的云端备份或文件，请检查云端目录。',
  LIMIT:'同步文件过大或数量超出限制，请减少资源后重试。',
  INVALID:'WebDAV 同步文件格式无效，请检查目录和文件版本。',
  INTEGRITY:'WebDAV 文件校验失败，请检查备份是否完整。'
 }
 /** @param {keyof messages} code @param {number} [status] */
 function error(code,status=0){
  const detail=status&&(code==='HTTP'||status===409&&code!=='RATE_LIMIT')?'（HTTP '+status+'）':''
  return Object.assign(new DavFailure(messages[code]+detail),{code,status})
 }
 /** @param {number} status */
 function httpError(status){
  if(status===401)return error('AUTH',status)
  if(status===403)return error('FORBIDDEN',status)
  if(status===404)return error('MISSING',status)
  if(status===412)return error('CONFLICT',status)
  if(status===413)return error('LIMIT',status)
  if(status===507)return error('SPACE',status)
  if([408,423,502,504].includes(status))return error('UNAVAILABLE',status)
  return error('HTTP',status)
 }
 /** Retry-After can be a delay in seconds or an HTTP date. Expose an
  * absolute deadline so the scheduler can pause other tabs as well.
  * @param {string|null} value */
 function retryDeadline(value){
  const now=Date.now()
  const target=value&&/^\d+$/.test(value)?now+Number(value)*1000:Date.parse(value||'')
  return Number.isSafeInteger(target)&&target>now?target:now+30*60*1000
 }
 /** @param {string} input */
 function normalize(input){
  const text=typeof input==='string'?input.trim():''
  if(text.length>2048||!/^https?:\/\/[^/]/i.test(text)||/[\u0000-\u001f\u007f\\?#]/.test(text)||
    /^https?:\/\/[^/]*@/i.test(text))throw error('URL')
  try{
   // Validate before URL normalizes dot segments. Accept already-encoded
   // spaces and Unicode directory names without encoding them again.
   for(const part of text.split('/').slice(3)){
    const value=decodeURIComponent(part)
    if(value==='.'||value==='..'||/[\u0000-\u001f\u007f\\/]/.test(value))throw error('URL')
   }
   const target=new URL(text)
   const loopback=/^(localhost|\[::1\]|127(?:\.\d{1,3}){3})$/.test(target.hostname)
   if(!target.hostname||target.username||target.password||target.protocol!=='https:'&&!loopback)throw error('URL')
   if(!target.pathname.endsWith('/'))target.pathname+='/'
   return target.href
  }catch{throw error('URL')}
 }
 /** @param {string} username @param {string} password */
 function basic(username,password){
  if(typeof username!=='string'||typeof password!=='string'||!username&&password||username.includes(':')||
   username.length>4096||password.length>4096||/[\u0000-\u001f\u007f]/.test(username+password))throw error('CREDENTIALS')
  if(!username)return ''
  const bytes=new TextEncoder().encode(username+':'+password)
  return 'Basic '+btoa(String.fromCharCode(...bytes))
 }
 /** @param {Response} response @param {number} limit */
 async function read(response,limit){
  if(Number(response.headers.get('Content-Length'))>limit)throw error('LIMIT')
  if(!response.body)return new Uint8Array()
  const reader=response.body.getReader(),parts=[]
  let length=0
  try{
   while(true){
    const {done,value}=await reader.read()
    if(done)break
    length+=value.byteLength
    if(length>limit)throw error('LIMIT')
    parts.push(value)
   }
  }finally{reader.releaseLock()}
  const bytes=new Uint8Array(length)
  let offset=0
  for(const part of parts){bytes.set(part,offset);offset+=part.length}
  return bytes
 }
 /** @param {string|null} tag */
 const strong=tag=>tag&&tag.length<=512&&/^"[\x21\x23-\x7e]*"$/.test(tag)?tag:null
 /** @typedef {{url:string,username?:string,password?:string,signal?:AbortSignal,timeout?:number,fetch?:typeof fetch,beforeRequest?:()=>Promise<void>}} Options */
 /** @param {Options} options */
 function client({url,username='',password='',signal,timeout,beforeRequest,fetch:send=globalThis.fetch}){
  const root=normalize(url)+'Tablay/'
  const auth=basic(username,password)
  let retryAt=0,rateStatus=0
  function active(){
   if(signal?.aborted)throw error('ABORTED')
   const retryAfterMs=retryAt-Date.now()
   if(retryAfterMs>0)throw Object.assign(error('RATE_LIMIT',rateStatus),{retryAt,retryAfterMs})
  }
  /**
   * All names are fixed or generated from a validated digest. A request
   * deadline covers response consumption, including bodies without a size.
   * @param {string} name
   * @param {{method?:'GET'|'HEAD'|'MKCOL'|'PUT'|'PROPFIND',depth?:0|1,body?:Blob,match?:string,create?:boolean,limit?:number,accept?:number[]}} opts
   */
  async function request(name,{method='GET',depth=1,body,match,create,limit=8192,accept=[]}={}){
   active()
   const folder=(!name||name==='history/')&&(method==='MKCOL'||method==='PROPFIND')
   if(!folder&&!/^[a-z0-9][a-z0-9.-]{0,95}$/.test(name)&&
     !/^history\/commit-[0-9a-f]{64}-[0-9a-z]{1,11}\.[0-9a-z]{1,6}\.[0-9a-z]{1,3}(?:-[0-9a-f]{24}){0,5}\.json$/.test(name))throw error('INVALID')
   if(match!==undefined&&!strong(match))throw error('UNSAFE')
   // A large manual check may span several local rate windows. Waiting
   // for the next slot is cancellable and outside the network timeout.
   if(beforeRequest){await beforeRequest();active()}
   const headers=new Headers()
   if(auth)headers.set('Authorization',auth)
   if(method==='PROPFIND')headers.set('Depth',String(depth))
   if(match)headers.set('If-Match',match)
   if(create)headers.set('If-None-Match','*')
   const controller=new AbortController(),abort=()=>controller.abort()
   signal?.addEventListener('abort',abort,{once:true})
   const timer=setTimeout(abort,timeout??(body&&body.size>65536||limit>65536?180000:20000))
   try{
    const res=await send(root+name,{method,body,headers,signal:controller.signal,
     cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',credentials:'omit'})
    const {status}=res
    if(res.redirected)throw error('NETWORK')
    const retry=res.headers.get('Retry-After')
    if(status===429||status===503||retry&&status>=400&&![401,404,412,507].includes(status)){
     retryAt=retryDeadline(retry)
     rateStatus=status
     active()
    }
    const ok=method==='PROPFIND'?status===207:method==='GET'||method==='HEAD'?status===200:[200,201,204].includes(status)
    if(!ok&&!accept.includes(status)){
     if(status===409){
      if(folder)throw error(name?'HISTORY_DIRECTORY':'DIRECTORY',status)
      if(name==='head.json'&&method==='GET')throw error('DIRECTORY',status)
      throw error(name.endsWith('-check.txt')?'PROBE_CONFLICT':'FILE_CONFLICT',status)
     }
     throw httpError(status)
    }
    // Never follow a remote pagination link with credentials. This protocol
    // requires a complete, bounded, single-directory view for fork detection.
    if(method==='PROPFIND'&&/\brel\s*=\s*["']?next\b/i.test(res.headers.get('Link')||''))throw error('HISTORY_UNAVAILABLE')
    const bytes=ok&&(method==='GET'||method==='PROPFIND')?await read(res,limit):new Uint8Array()
    if(controller.signal.aborted)throw error('TIMEOUT')
    return {bytes,status,etag:strong(res.headers.get('ETag'))}
   }catch(e){
    active()
    if(controller.signal.aborted)throw error('TIMEOUT')
    if(e instanceof DavFailure)throw e
    throw error('NETWORK')
   }finally{
    clearTimeout(timer)
    signal?.removeEventListener('abort',abort)
    // Stop unused success and error bodies without displaying server HTML.
    controller.abort()
   }
  }
  // Check preconditions on a dedicated harmless marker, never on a user's
  // backup. A wrong ETag and an attempt to create an existing file must
  // both fail, even when the server advertises a strong ETag.
  /** @param {null|(()=>Promise<void>)} ensureRoot */
  async function writable(ensureRoot){
   const name='write-check.txt'
   const marker='Tablay conditional write test v1\n',body=new Blob([marker],{type:'text/plain'})
   const read=()=>request(name,{limit:256,accept:[404]})
   let guard=await read()
   if(guard.status===404){
    if(ensureRoot)await ensureRoot()
    await request(name,{method:'PUT',body,create:true,accept:[412]})
    guard=await read()
   }
   if(!guard.etag||new TextDecoder().decode(guard.bytes)!==marker)throw error('UNSAFE')
   const mismatch=guard.etag==='"tablay-check"'?'"tablay-test"':'"tablay-check"'
   for(const condition of [{create:true},{match:mismatch}]){
    const response=await request(name,{method:'PUT',body,...condition,accept:[412]})
    if(response.status!==412)throw error('UNSAFE')
   }
  }
  return {request,active,writable,root}
 }
 return Object.freeze({normalize,client,error})
})()
if(typeof module!=='undefined')module.exports=WebDavTransport
