// @ts-check
/** @typedef {import('./webdav-contracts').DavSnapshot} Snapshot */
// Reconcile a pair of snapshots. All decisions happen before any edit and
// every publication is guarded by the source revision on both devices.
/** @param {import('./webdav-contracts').SyncServices & {
 * verifySnapshot?:(doc:Record<string,unknown>,files:Map<string,Blob>)=>Promise<void>
 * verifyRetained?:(doc:Record<string,unknown>,files:Map<string,Blob>,local:Map<string,Blob>,changed:Set<string>)=>Promise<void>
 * }} dependencies */
function createDavSync({engine,snap,local,ui,verifyRetained,verifySnapshot}){
 /** @param {string} code @param {string} message */
 const fail=(code,message)=>Object.assign(Error(message),{code})
 /** @param {string} text */
 const attention=text=>fail('ACTION',text)
 const stale=()=>fail('STALE','本机内容已变化，请重新同步。')
 /** @param {import('./webdav-contracts').SyncOptions & {
  * checkpoint?:(base:import('./webdav-snapshot.js').DavBasis)=>void}} request */
 async function sync({profile,client,mode,active,initial,progress,applied,checkpoint}){
  const auto=mode==='auto',previous=mode==='previous',base=profile.base
  const head=initial===undefined?await client.inspect():initial
  const forked=(head?.branches?.length||0)>1
  if(!active())throw stale()
  if(mode==='verify'){
   if(!head)throw attention('云端还没有可检查的备份。')
   if(forked)throw attention('云端有多个版本，请先确认要保留的版本，再检查完整性。')
   if(!verifySnapshot)throw attention('无法检查配置和附件，请重新加载扩展。')
   progress('正在检查云端备份…')
   const snapshot=/** @type {Snapshot} */(await client.download(head,{verify:true}))
   if(!active())throw stale()
   progress('正在核对配置和附件…')
   await verifySnapshot(await snap.unpack(snapshot),snapshot.assets)
   if(!active())throw stale()
   const end=await client.inspect()
   if(!active())throw stale()
   if(!end||end.revision!==head.revision||end.etag!==head.etag||end.branches?.length||
      end.previous!==head.previous||end.updatedAt!==head.updatedAt||end.count!==head.count||end.bytes!==head.bytes)
    throw fail('CONFLICT','检查期间云端版本已变化，请重新检查。')
   return {message:'云端当前版本的配置和附件已全部通过校验。'}
  }
  if(previous&&!head?.previous&&!forked)throw attention('云端还没有上一版。')
  if(!head&&!profile.writable)throw attention('此连接为只读，云端还没有可恢复的备份。请检查目录的写入权限或重新连接。')
  if(auto&&(!base||!head||forked))throw attention(forked?'云端有多个版本，请确认保留哪一份。':'请先确认同步方向。')
  progress('正在检查本机变更…')
  // A damaged local attachment must not lock its owner out of recovery.
  const recovery=previous||mode==='pull'
  let here=recovery?await local.guard():await local.capture()
  /** @type {Snapshot|undefined} */ let there
  /** @type {Snapshot|undefined} */ let upload
  /** @type {Snapshot|undefined} */ let download
  /** @type {Set<string>|undefined} */ let changes,pending
  function full(){
   if(!here.data)throw stale()
   return here
  }
  const valid=()=>active()&&here.current()
  if(!valid())throw stale()
  const plan=engine.plan({remote:head,base:base?.revision||null,dirty:!base||recovery||!snap.same(base.local,full().data.index)})
  if(plan!=='same'||forked)await here.hydrate?.()
  const needsWrite=()=>{if(!profile.writable)throw attention('此连接为只读，无法上传本机修改。')}
  /** @param {string} [revision] */
  const read=async(revision,older=false)=>{
   if(!head)throw stale()
   const result=await client.download(head,{local:here.assets,revision,previous:older})
   if(!valid())throw stale()
   // The wire protocol is generic JSON. The manifest type is trusted only
   // after our schema, section hashes and byte budget have all passed.
   const snapshot=/** @type {Snapshot} */(result)
   return {snapshot,doc:await snap.unpack(snapshot)}
  }
  if(previous){
   if(!head)throw stale()
   const revision=forked?await ui.branch(head,true):head.revision
   download=(await read(revision,true)).snapshot
  }else if(forked){
   if(!head)throw stale()
   const revision=await ui.branch(head,false,profile.writable&&!recovery)
   if(revision==='local')upload=full()
   else{
    download=(await read(revision)).snapshot
    if(profile.writable&&!recovery)upload=download
   }
  }else if(mode==='pull'){
   if(!head)throw attention('云端还没有备份。')
   download=there=(await read()).snapshot
  }else if(plan==='same'){
   return {base,last:Date.now(),message:'已是最新版本',entries:head?.entries}
  }else if(plan==='choose'||plan==='missing'||plan==='empty'){
   const choice=await ui.direction({plan,head,here:full(),writable:profile.writable})
   if(choice==='local'){needsWrite();upload=full()}
   else if(choice==='remote'&&head)download=there=(await read()).snapshot
   else throw attention('请先确认同步方向。')
  }else if(plan==='push'&&base&&snap.same(base.local,base.remote)){
   needsWrite();upload=full()
  }else{
   if(!base||!head)throw stale()
   const {snapshot,doc}=await read()
   there=snapshot
   const {conflicts,ours,theirs}=snap.resolve(base,full(),there)
   if(conflicts.length){
    if(auto)throw attention('两端都修改了'+ui.names(conflicts)+'，请确认。')
    const win=await ui.conflict({head,conflicts,ours,theirs,writable:profile.writable})
    if(!['local','remote'].includes(win))throw attention('请确认冲突。')
    for(const key of conflicts)(win==='local'?theirs:ours).delete(key)
   }
   if(theirs.size){
    changes=theirs
    // Keep device-specific substitutions in unchanged local sections.
    download=snap.combine(there,full(),theirs)
   }
   if(ours.size){
    const merged=snap.combine(full(),there,ours)
    if(!snap.same(merged.data.index,there.data.index)){
     needsWrite()
     await verifyRetained?.(doc,there.assets,here.assets,new Set([...ours,...theirs]))
     upload=merged;pending=ours
    }
   }
  }
  if(!valid())throw stale()
  let result=head
  if(download){
   const preview=await local.preview(download,here,changes)
   const grants=auto?await preview.access.silent():await ui.review({preview,changes,previous,merge:!!upload,forked})
   if(!grants)throw attention('有需要确认的授权或变更，请手动同步。')
   if(!valid())throw stale()
   const current=await client.inspect()
   if(!head||!current||current.revision!==head.revision||current.etag!==head.etag)
    throw fail('CONFLICT','确认期间云端已更新，请重新同步。')
   if(!valid())throw stale()
   progress('正在应用到本机…')
   const result=await preview.apply(grants,valid)
   applied(result)
   here=await local.capture()
   // A completed restore can differ from the peer due to local permissions.
   // Retain its two-sided baseline even if visibility cancelled the next step.
   if(auto&&base&&there&&checkpoint&&here.current()){
    const resume=snap.checkpoint(head.revision,full(),there,base,pending)
    if(resume)checkpoint(resume)
   }
   if(!valid())throw stale()
  }
  if(upload){
   progress('正在提交变更…')
   result=await client.upload({data:upload.data,assets:upload.assets,expected:head,check:valid,resolve:forked})
   there=upload
  }
  if(!valid())throw stale()
  if(previous)return {base:null,last:Date.now(),auto:false,paused:'已恢复上一版，继续同步前请确认方向。',message:'已在本机恢复上一版，云端未改变。'}
  if(forked&&!upload)return {base:null,last:Date.now(),auto:false,paused:'云端仍有多个版本。',message:'已下载所选版本。'}
  if(!there||!result)throw stale()
  return {base:snap.basis(result.revision,full(),there),last:Date.now(),entries:result.entries,
   message:upload?(download?'已合并两端变更':'已上传本机变更'):download?'已更新本机配置':'已是最新版本'}
 }
 return sync
}
if(typeof module!=='undefined')module.exports=createDavSync
