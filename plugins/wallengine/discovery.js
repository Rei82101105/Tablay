// Optional, read-only discovery of Steam on Windows or Wallpaper Machine on macOS.
const SteamWallpapers=(()=>{
 const permission={origins:['file:///*']},cache='tablay.wallpaper.steam.v1'
 const api=()=>Platform.api
 const mac=/Macintosh/i.test(navigator.userAgent)
 const provider=mac?'Wallpaper Machine':'Steam'
 const supported=()=>Platform.extension&&!Platform.firefox&&!Core.via&&!privateHost&&
  (mac||/Windows/i.test(navigator.userAgent))&&!!api()?.extension?.isAllowedFileSchemeAccess
 async function access(){
  if(!supported())return 'unsupported'
  try{
   if(!await api().extension.isAllowedFileSchemeAccess())return 'details'
   return await api().permissions.contains(permission)?'allowed':'prompt'
  }catch{return 'unsupported'}
 }
 function request(){return api().permissions.request(permission)}
 function details(){
  const browser=/Edg\//.test(navigator.userAgent)?'edge':'chrome'
  return api().tabs.create({url:browser+'://extensions/?id='+api().runtime.id})
 }
 function forget(){try{localStorage.removeItem(cache)}catch{}}
 // Handles belong to a single grant, including those held by a pending
 // export or a decoder. A later grant must not reactivate old handles.
 let grant
 function revoke(){
  grant?.abort()
  grant=null
  forget()
 }
 async function remove(){
  if(!await api().permissions.remove(permission)&&await access()==='allowed')throw Error('未能撤销文件权限。')
  revoke()
 }
 // Never turn project metadata, imported settings or a directory page into
 // executable code, absolute file names, network shares or device paths.
 function part(s){
  return !!s&&s.length<=255&&!/[\\/:?*"<>\x00-\x1f|]|[. ]$/.test(s)&&
   !/^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(s)
 }
 function path(value){
  const p=value.replace(/\\/g,'/').replace(/\/$/,'')
  if(!/^[a-z]:\//i.test(p)||p.length>1024||!p.slice(3).split('/').every(part))return ''
  return p[0].toUpperCase()+p.slice(1)
 }
 const fileURL=p=>'file:///'+p.slice(0,3)+p.slice(3).split('/').map(encodeURIComponent).join('/')
 const MB=1024*1024
 async function read(url,limit,signal,range){
  signal.throwIfAborted()
  const timeout=AbortSignal.timeout(range?12000:5000)
  // Edge internally redirects a file: directory to its generated listing.
  // Files never need redirects. Construct every URL from validated segments.
  const response=await fetch(url,{cache:'no-store',redirect:url.endsWith('/')?'follow':'error',credentials:'omit',
   signal:AbortSignal.any?.([signal,timeout])||timeout,headers:range?{Range:range}:{}})
  // A Chromium directory listing is a readable local response with status 0.
  if(!response.body||response.status>=400||response.url&&!response.url.startsWith('file:///'))throw Error('无法读取本地文件。')
  const reader=response.body.getReader(),parts=[]
  let size=0
  try{
   for(;;){
    const {value,done}=await reader.read()
    signal.throwIfAborted()
    if(done)break
    size+=value.byteLength
    if(size>limit)throw Error('文件大小超出限制。')
    parts.push(value)
   }
  }finally{reader.cancel().catch(()=>{})}
  return new Blob(parts)
 }
 function localFile(url,name,size,lastModified,signal){
  const limit=/^project\.json$/i.test(name)?2*MB:/\.pkg$/i.test(name)?512*MB:128*MB
  async function readRange(start,length){
   if(!Number.isSafeInteger(start)||!Number.isSafeInteger(length)||start<0||length<1||length>16*MB||start+length>size)
    throw Error('无效的读取范围。')
   const blob=await read(url,length,signal,'bytes='+start+'-'+(start+length-1))
   if(blob.size!==length)throw Error('文件已变更，请重新扫描。')
   return new Uint8Array(await blob.arrayBuffer())
  }
  const getFile=async()=>{
   if(size>limit)throw Error('大文件请用「选择壁纸目录」直接读取。')
   return new File([await read(url,limit,signal)],name,{lastModified})
  }
  return {name,kind:'file',size,lastModified,readRange,getFile}
 }
 function directory(url,name,signal){
  let entries
  async function list(){
   const rows=new Map()
   const html=await (await read(url,8*MB,signal)).text()
   // Chromium emits addRow(displayName, encodedName, directory, bytes, ...).
   // Parse as data only. Deliberately ignore the supplied href.
   for(const line of html.split('\n')){
    const match=/^\s*<script>addRow\((.*)\);?<\/script>\s*$/.exec(line)
    if(!match)continue
    let values
    try{values=JSON.parse('['+match[1]+']')}catch{continue}
    const [child,,folder,bytes,,time]=values
    if(typeof child!=='string'||!part(child)||![true,false,1,0].includes(folder))continue
    if(!Number.isSafeInteger(bytes)||bytes<0)continue
    const src=url+encodeURIComponent(child)
    rows.set(child.toLowerCase(),folder?directory(src+'/',child,signal):localFile(src,child,bytes,(Number(time)||0)*1000,signal))
   }
   return rows
  }
  const children=()=>entries??=list()
  async function get(child,kind){
   const handle=(await children()).get(child.toLowerCase())
   if(!handle||handle.kind!==kind)throw Error('项目已移动。')
   return handle
  }
  return {name,kind:'directory',async *values(){yield* (await children()).values()},
   getDirectoryHandle:child=>get(child,'directory'),getFileHandle:child=>get(child,'file')}
 }
 // An explicit Steam library on another drive does not need a registry entry.
 // The cached values are indexes into this list, never user paths or URLs.
 const drives='CDEFGHIJKLMNOPQRSTUVWXYZ'.split('')
 const probes=['C:/Program Files (x86)/Steam','C:/Program Files/Steam',
  ...drives.flatMap(d=>['Steam','SteamLibrary','Games/Steam','Game Client/Steam','Game/Steam',
   'Program Files (x86)/Steam','Program Files/Steam'].map(f=>d+':/'+f))]
 const candidates=[...new Set(probes)]
 const suffixes=['workshop/content/431960','common/wallpaper_engine/projects']
 async function libraries(base,legacy,signal){
  const roots=new Set()
  const name=legacy?'config/libraryfolders.vdf':'steamapps/libraryfolders.vdf'
  try{
   const vdf=await (await read(fileURL(base+'/'+name),4*MB,signal)).text()
   if(!/libraryfolders/i.test(vdf))return roots
   roots.add(base)
   for(const line of vdf.split('\n')){
    const match=/^\s*"(?:path|\d+)"\s+"([^"]+)"/i.exec(line)
    if(!match)continue
    const root=path(match[1].replaceAll('\\\\','\\'))
    if(root)roots.add(root)
    if(roots.size>=64)break
   }
  }catch{}
  return roots
 }
 async function pool(values,count,valid,run){
  let i=0
  await Promise.all(Array.from({length:Math.min(values.length,count)},async()=>{
   while(i<values.length&&valid())await run(values[i++])
  }))
 }
 // Keep the existing opaque root namespace for permission revocation and
 // playback after a reload. Never persist an account name or absolute path.
 async function rootId(path){
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(path))
  return 'steam:'+Array.from(new Uint8Array(hash,0,16),b=>b.toString(16).padStart(2,'0')).join('')
 }
 async function machineLibraries(valid,signal){
  // file: URLs do not expand "~". Read only the top-level list of names.
  // If there are several possible homes, leave the choice to the picker.
  const users=directory('file:///Users/','Users',signal)
  let home
  try{
   for await(const entry of users.values()){
    if(!valid())return []
    if(entry.kind!=='directory'||/^(?:\.|Shared$|Guest$|Deleted Users$)/i.test(entry.name))continue
    if(home)return []
    home=entry.name
   }
  }catch{return []}
  if(!home||!valid())return []
  const url='file:///Users/'+encodeURIComponent(home)+'/Library/Application%20Support/WallpaperMachine/Library/'
  return [{id:await rootId(url),handle:directory(url,'Library',signal),machine:true}]
 }
 async function discover(valid,signal,refresh=false){
  if(mac)return {records:await machineLibraries(valid,signal)}
  const roots=new Map(),hits=new Set()
  const add=base=>{if(!roots.has(base.toLowerCase()))roots.set(base.toLowerCase(),base)}
  let known=[]
  try{
   const saved=JSON.parse(localStorage.getItem(cache))
   if(Array.isArray(saved))known=saved.filter(i=>Number.isInteger(i)&&candidates[i])
  }catch{}
  const indexes=candidates.map((_,i)=>i)
  const cached=!refresh&&known.length>0
  async function probe(i,legacy=false){
   const found=await libraries(candidates[i],legacy,signal)
   if(found.size)hits.add(i)
   for(const entry of found)add(entry)
  }
  if(cached){
   await pool([...new Set(known)],6,valid,async i=>{
    await probe(i)
    if(valid()&&!hits.has(i))await probe(i,true)
    add(candidates[i])
   })
  }else{
   // A Steam client lists the other libraries. Prioritize the usual locations,
   // then try legacy configs. Never enumerate a drive, even on a manual rescan.
   for(const group of [indexes.slice(0,35),indexes.slice(35)]){
    await pool(group,8,valid,probe)
    if(roots.size||!valid())break
   }
   if(!roots.size&&valid()){
    const legacy=indexes.filter(i=>i<35||/:\/Steam$/i.test(candidates[i]))
    await pool(legacy,8,valid,i=>probe(i,true))
   }
   // Standalone SteamLibrary folders can survive a move or reinstall.
   if(!roots.size||refresh){
    for(const base of candidates)if(/:\/Steam(?:Library)?$/.test(base))add(base)
   }
  }
  const records=[]
  for(const base of roots.values()){
   for(const suffix of suffixes){
    if(!valid())return {records:[],hits}
    const dir=base+'/steamapps/'+suffix
    const id=await rootId(dir.toLowerCase())
    const handle=directory(fileURL(dir)+'/',suffix.split('/').at(-1),signal)
    records.push({id,handle,index:candidates.indexOf(base)})
   }
  }
  return {records,hits,cached}
 }
 async function scan(current=()=>true,refresh=false){
  const items=[]
  let skipped=0
  if(await access()!=='allowed'||!current())return {items,skipped}
  const signal=(grant??=new AbortController()).signal
  const valid=()=>!signal.aborted&&current()
  const {records,hits,cached}=await discover(valid,signal,refresh)
  if(!valid())return {items,skipped}
  await pool(records,6,valid,async record=>{
   try{
    const result=await WallpaperProjects.directory(record,valid)
    items.push(...result.items)
    skipped+=result.skipped
    if(hits&&result.items.length&&record.index>=0)hits.add(record.index)
   }catch{} // A library can have just Workshop projects, or only built-ins.
  })
  if(valid()&&hits){
   if(!items.length&&cached)return scan(valid,true)
   try{if(items.length)localStorage.setItem(cache,JSON.stringify([...hits]));else forget()}catch{}
  }
  return {items:valid()?items:[],skipped}
 }
 async function restore(ref){
  if(await access()!=='allowed')throw Error('请允许自动查找本地壁纸。')
  const signal=(grant??=new AbortController()).signal
  const {records}=await discover(()=>!signal.aborted,signal)
  signal.throwIfAborted()
  const record=records.find(r=>r.id===ref.root)
  if(!record)throw Error('未找到本机壁纸目录，请重新扫描。')
  return WallpaperProjects.resolve(record,ref.route)
 }
 return {mac,provider,supported,access,request,details,scan,restore,revoke,remove}
})()
