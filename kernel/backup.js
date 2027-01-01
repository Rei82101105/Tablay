// Shared by every edition. Only the host and its shipped components build
// requests. Fields from the selected file are never permission descriptors.
const ConfigBackup=(()=>{
 function permissions(){
  const choices=[]
  function add(id,label,scope,checked=true,requires){
   choices.push({id,label,scope,checked,requires})
  }
  async function has(scope){
   if(!scope)return true
   try{return await Platform.api.permissions.contains(scope)}catch{return false}
  }
  async function preview(){
   if(!choices.length)return ''
   await Promise.all(choices.map(async item=>{item.ready=await has(item.scope)}))
   const prompt=choices.some(item=>!item.ready)
   return '<fieldset class="restoreChoices"><legend>同时恢复</legend>'+
    choices.map(({id,label,checked,ready,scope})=>'<label><input type="checkbox" data-restore="'+id+'" '+
     (checked?'checked':'')+'><span>'+esc(label)+'</span>'+(scope?'<em>'+(ready?'已授权':'需授权')+'</em>':'')+'</label>').join('')+
    '</fieldset>'+(prompt?'<small>确认后申请所选权限。拒绝不影响其他设置。撤销配置不会撤销浏览器授权。</small>':'')
  }
  const control=id=>box.querySelector('[data-restore="'+id+'"]')
  function sync(){
   for(const {id,requires} of choices){
    if(requires)control(id).disabled=!control(requires).checked
   }
  }
  // The call to request must stay in the original confirmation click.
  async function request(waiting){
   const specs={},selected=new Set(),allowed=new Set()
   for(const {id,scope,ready} of choices){
    if(!control(id).checked||control(id).disabled)continue
    selected.add(id)
    if(ready)continue
    for(const key of ['permissions','origins','data_collection']){
     if(scope[key])specs[key]=[...new Set([...(specs[key]||[]),...scope[key]])]
    }
   }
   let granted=false
   if(Object.keys(specs).length){
    waiting()
    try{granted=await Platform.api.permissions.request(specs)}catch{}
   }
   // A combined request can be refused while another part was already
   // granted. Recheck the latter in case it was revoked during the preview.
   for(const {id,scope,ready} of choices){
    if(selected.has(id)&&(granted&&!ready||await has(scope)))allowed.add(id)
   }
   // A dependent option cannot survive the refusal of its prerequisite,
   // even if that option itself needs no browser-level permission.
   for(const {id,requires} of choices)if(requires&&!allowed.has(requires))allowed.delete(id)
   return {allowed,selected}
  }
  // Background restores can use existing grants only. A permission prompt
  // or a new outgoing integration needs a deliberate click in the preview.
  async function silent(){
   const allowed=new Set(),selected=new Set()
   for(const {id,scope,checked,requires} of choices){
    if(!checked||requires&&!allowed.has(requires))continue
    if(!await has(scope))return null
    selected.add(id)
    allowed.add(id)
   }
   return {allowed,selected}
  }
  return {add,preview,request,sync,silent}
 }

 // Hash bounded chunks, including the length, so even a large video need
 // never be read into one buffer. No local key, file name, path or bytes
 // leave this profile. Only its current, already selected file can match.
 async function fingerprint(blob){
  if(!blob?.size||!crypto.subtle)return
  const chunks=[String(blob.size)],size=4*1024*1024
  const hex=bytes=>Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('')
  const hash=async value=>hex(await crypto.subtle.digest('SHA-256',value))
  for(let i=0;i<blob.size;i+=size){
   chunks.push(await hash(await blob.slice(i,i+size).arrayBuffer()))
  }
  return hash(new TextEncoder().encode(chunks.join(':')))
 }
 async function currentFile(source){
  if(TablayBase.localFile(source.wall))return paperStorage('get',source.wall)
  if(source.bg)return {blob:new Blob([source.bg])}
 }
 async function describePaper(source,describe){
  const paper={version:1,kind:'preset'}
  if(!TablayBase.localFile(source.wall)&&!source.bg)return paper
  paper.kind='local'
  if(source.wallPaused)paper.paused=true
  try{
   const item=await currentFile(source)
   const extra=await describe?.(item)
   if(extra)return {...paper,...extra}
   if(item&&!item.project&&!item.daily)paper.digest=await fingerprint(item.blob)
  }catch{} // Keep a missing-file marker and the rest of the backup.
  return paper
 }
 function paperDescription(data){
  const value=data?.paperBackup
  if(value?.version===1&&['preset','local','daily','project'].includes(value.kind))return value
 }
 async function restorePaper(paper,data,plan,tx){
  if(!paper)return // Legacy backups intentionally keep the current file.
  const {next,source}=tx
  delete next.bg;delete next.wall;delete next.wallPaused
  if(paper.kind==='preset'){
   TablayBase.restoreMedia(data,next,false)
   return
  }
  let reason='未找到备份中的壁纸文件。',entry
  try{
   if(paper.kind==='local'){
    if(typeof paper.digest==='string'&&/^[a-f0-9]{64}$/.test(paper.digest)){
     const item=await currentFile(source)
     if(item&&!item.project&&!item.daily&&await fingerprint(item.blob)===paper.digest){
      if(source.wall)next.wall=source.wall
      else next.bg=source.bg
     }
    }
   }else if(plan.media){
    entry=await plan.media(tx)
    if(entry?.ok&&tx.current()){
     const stored=await PaperMedia.stageRestore(entry.data,tx.current,tx.trackMedia)
     tx.effects.push(entry,stored)
     next.wall=stored.id
    }else{
     entry?.cancel?.()
     if(entry?.error)reason=entry.error
    }
   }else reason='当前版本无法恢复此壁纸。'
  }catch(error){
   entry?.cancel?.()
   reason=error.name==='QuotaExceededError'?'空间不足，无法保存壁纸。':'无法读取或播放原壁纸。'
  }
  if(next.wall||next.bg){
   if(paper.paused===true)next.wallPaused=true
  }else{
   next.mode=Core.defaultWallpaper
   tx.warn(reason+'已改用默认壁纸「'+Core.palettes.get(next.mode).name+'」。')
  }
 }

 function result(tx,options){
  // A newer action owns the feedback and can never be undone by this import.
  const current=()=>state===tx.next&&saved===tx.revision&&options.read()===tx.revision
  if(!current())return
  const toast=$('#msg')
  msg('已导入')
  if(tx.notes.length||tx.warnings.length){
   const info=document.createElement('span')
   info.textContent='已导入。'+[...tx.warnings,...tx.notes].join('')
   if(tx.warnings.length){info.className='restoreWarning';info.setAttribute('role','alert')}
   toast.replaceChildren(info)
  }
  const undo=document.createElement('button')
  undo.textContent='撤销'
  undo.onclick=async()=>{
   if(!current())return msg('配置已更改，无法撤销旧操作')
   if(undo.disabled)return
   undo.disabled=true
   const jobs=[]
   try{
    const restored=await options.prepare(tx.revision,tx.source,prepared=>{
     if(!current())throw Error('配置已更改，无法撤销旧操作')
     state=tx.source
     return commitView(()=>{
      // Restore overlapping settings (e.g. the rotation timer) in reverse order.
      for(const action of [...tx.effects].reverse())if(action.undo)jobs.push((async()=>action.undo())())
      options.changed?.()
      paint()
     },undefined,prepared)
    })
    if(!restored)return
   }catch(error){return msg(error.message||'撤销失败，当前配置已保留。')}
   finally{undo.disabled=false}
   toast.hidden=true
   const results=await Promise.allSettled(jobs)
   if(results.some(r=>r.status==='rejected'))msg('已撤销配置，部分附加设置未能恢复。')
  }
  toast.append(undo)
  clearTimeout(notice)
  notice=setTimeout(()=>{toast.hidden=true;undo.remove()},tx.warnings.length||tx.notes.length?16000:6500)
 }
 // File import and WebDAV use the same revision check, commit, rollback
 // effects and permission downgrade. Resource staging is transport-specific.
 async function apply({options,tx,plan,version,stale,data,paper,provider}){
  tx.next=plan.fresh?plan.fresh():structuredClone(plan.next)
  await plan.restore?.(tx)
  if(!tx.current())throw Error(stale)
  if(provider){
   if(tx.allowed.has('suggestions'))tx.effects.push(provider)
   else{
    tx.next.suggestSource='local'
    if(tx.selected.has('suggestions'))tx.warn('未获在线联想授权，已改用本地联想。')
   }
  }
  if(!plan.legacy)await (options.media||restorePaper)(paper,data,plan,tx)
  if(!tx.current())throw Error(stale)
  const applied=await options.prepare(version,tx.next,prepared=>{
   if(!tx.current())throw Error(stale)
   state=tx.next
   const ok=commitView(()=>{
    tx.written=true
    // The preview may close while add-ons finish. Pin the version
    // already saved by commitView, before any subsequent in-place edits.
    tx.revision=saved
    for(const action of tx.effects){
     try{tx.warn(action.commit?.())}catch{tx.warn('部分附加设置未能保存。')}
    }
    options.changed?.()
    paint()
   },undefined,prepared)
   if(!ok)state=tx.source
   return ok
  })
  if(!applied)return false
  try{await plan.after?.(tx)}catch{tx.warn('部分附加设置未能恢复。')}
  return true
 }
 function bind(options){
  const picker=$('#backup'),download=$('#export'),upload=$('#import')
  function busy(button,text){
   const caption=button.lastChild
   const title=caption.textContent
   button.setAttribute('aria-busy','true')
   caption.textContent=text
   return ()=>{
    button.removeAttribute('aria-busy')
    caption.textContent=title
   }
  }
  download.onclick=async()=>{
   if(!ready)return statusText('配置未能读取，无法导出。原数据已保留。',true)
   if(download.disabled)return
   download.disabled=true
   const done=busy(download,'正在生成备份…')
   try{
    const {wall,bg,wallPaused}=state,warnings=[]
    const data=await options.exportConfig(state,warnings)
    data.paperBackup=await describePaper({wall,bg,wallPaused},options.describe)
    const text=await ConfigEnvelope.backup(data,Core.backupText,options.partition)
    if(!download.isConnected||!studio.open)return
    const a=document.createElement('a')
    a.download='Tablay.json';a.href=URL.createObjectURL(new Blob([text],{type:'application/json'}))
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)
    if(warnings.length)statusText(warnings.join(''),true)
    else statusText('已生成 Tablay.json，可在浏览器下载记录中查看。')
   }catch(error){
    if(download.isConnected&&studio.open)statusText(error.message||'导出失败，请稍后重试。',true)
   }finally{download.disabled=false;done()}
  }
  upload.onclick=()=>picker.click()
  let request=0
  let finishReading
  picker.onchange=async()=>{
   const file=picker.files[0];if(!file)return
   picker.value=''
   const token=++request
   finishReading?.()
   finishReading=busy(upload,'正在读取配置…')
   const active=()=>token===request&&picker.isConnected&&studio.open&&section==='data'
   try{
    if(!Core.canImport(file.size))throw Error('配置文件超过 8 MB')
    const raw=await file.text()
    if(!active())return
    let data
    try{data=JSON.parse(raw)}catch{throw Error('无法读取 JSON 内容。请检查文件是否完整，或重新导出配置。')}
    const source=state,version=saved
    // Metadata is descriptive only. Never feed it to a provider, retain it
    // as an unknown Lite setting, or use the index to grant permissions.
    const status=await ConfigEnvelope.inspect(data)
    data=ConfigEnvelope.content(data)
    if(!active())return
    const indexNote=status==='mismatch'?'文件内容与导出记录不一致，请核对来源和改动。':
     status==='unsupported'?'无法识别此文件的校验信息。':status==='unavailable'?'当前环境无法校验导出记录。':''
    const access=permissions(),paper=paperDescription(data)
    const plan=await options.preview(data,file.size,access.add,paper)
    const provider=!plan.legacy&&Completion.restorePlan(plan.next)
    if(provider?.access)access.add('suggestions',provider.label,provider.access,provider.checked)
    const choices=await access.preview()
    if(!active())return
    const note=paper&&paper.kind!=='preset'?'找不到原壁纸时会使用默认壁纸「青岚」。':''
    const current=()=>state===source&&saved===version&&options.read()===version
    const stale='配置已变化，请重新选择备份文件。'
    if(!current())throw Error(stale)
    pop('导入预览','<small class="restoreFile" dir="auto">'+esc(file.name)+'</small>'+
     '<p class="restoreSummary">'+esc(plan.summary)+'</p>'+
     (indexNote?'<p class="restoreIndexNote" role="status">'+esc(indexNote)+'</p>':'')+
     '<small>'+esc((plan.note||'')+note)+'导入后可撤销。</small>'+choices+
     '<button id="apply" class="btn primary wide">确认导入</button>')
     box.querySelector('.restoreFile').title=file.name
     const button=$('#apply'),inputs=box.querySelectorAll('[data-restore]')
    for(const input of inputs)input.onchange=access.sync
    access.sync()
    const visible=()=>active()&&dlg.open&&button.isConnected
    button.onclick=async()=>{
     if(!visible()||button.disabled)return
     if(!current())return reportSaveError(stale)
     const tx={source,current:()=>visible()&&current(),effects:[],warnings:[],notes:[],
      warn(text){if(text)this.warnings.push(text)}}
     try{
      button.disabled=true;button.textContent='正在导入…'
      const grants=access.request(()=>{button.textContent='等待浏览器授权…'})
      for(const input of inputs)input.disabled=true
      Object.assign(tx,await grants)
      if(!tx.current())throw Error(stale)
      button.textContent='正在导入…'
      if(!await apply({options,tx,plan,version,stale,data,paper,provider}))return
      if(visible()){closeAfterApply();dlg.close()}
      result(tx,options)
     }catch(error){
      if(tx.written){tx.warn('部分设置未能恢复。');result(tx,options)}
      else if(visible())reportSaveError(error.message||'导入失败，原配置未改变。')
     }finally{
      if(tx.written){
       button.onclick=null
       tx.current=null
      }else{
       for(const action of tx.effects)action.cancel?.()
       if(visible()){
        button.disabled=false;button.textContent='确认导入'
        for(const input of inputs)input.disabled=false
        access.sync()
       }
      }
     }
    }
   }catch(error){
    if(!active())return
    pop('无法导入','<p>'+esc(error.message)+'</p><small>原配置未改变。</small>'+
     '<button id="retryFile" class="btn primary wide">重新选择文件</button>')
    $('#retryFile').onclick=()=>{dlg.close();if(active())picker.click()}
   }finally{
    if(token===request){finishReading();finishReading=null}
   }
  }
 }
 return {bind,permissions,apply,result,describePaper,paperDescription,restorePaper,currentFile,fingerprint}
})()
