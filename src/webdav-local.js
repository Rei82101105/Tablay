// Boundary between the sync algorithm and the installed Tablay profile.
// A snapshot carries its own revision guard. No copy of the raw profile is
// persisted in the sync account, and no remote field supplies a permission.
function createDavLocal(snap){
 const stale='本机内容在同步时已变化，请重新同步。'
 const interrupted=()=>Object.assign(Error(stale),{code:'STALE'})
 // PaperMedia allocates a fresh local id for every replacement. Reuse only
 // this tab's last verified digest when checking for changes. Never keep
 // a Blob, a provider's mutable settings or an imported digest here.
 let lastPaper
 async function describePaper(source,describe){
  const id=!source.bg&&TablayBase.localFile(source.wall)?source.wall:null
  if(id&&lastPaper?.id===id){
   const paper={version:1,kind:'local',digest:lastPaper.digest}
   if(source.wallPaused)paper.paused=true
   return paper
  }
  lastPaper=undefined
  const paper=await ConfigBackup.describePaper(source,describe)
  if(id&&paper.version===1&&paper.kind==='local'&&/^[a-f0-9]{64}$/.test(paper.digest))
   lastPaper={id,digest:paper.digest}
  return paper
 }
 function dependencies(){
  if(!ready||privateHost||!saved||PluginLifecycle.pending)throw Error('本机配置尚未就绪，请稍后重试。')
  const tiles=Core.adapters.find(a=>a.tileMediaSync)?.tileMediaSync()
  if(!tiles||typeof BookStore==='undefined'||['omni','bookmarks','wallengine','wallpaper'].some(id=>!installed(id)))
   throw Error('为避免漏同步，请先在插件管理中恢复磁贴、书签、OmniSearch、在线壁纸库和壁纸引擎。可按需关闭它们。')
  return createDavResources({Core,books:BookStore,tiles,backup:ConfigBackup,media:PaperMedia})
 }
 function transfer(include){
  return createConfigTransfer({Core,workspace,current:()=>state,modules,ensureCatalog,builtin,
   targetIndex:TARGET_INDEX,synchronizing:true,include})
 }
 async function guard(){
  dependencies()
  const source=state,version=saved
  // A previously unindexed catalog can announce itself on its first read.
  await BookStore.originals()
  const marker=localStorage.getItem(BookStore.signal)
  const current=()=>ready&&source===state&&saved===version&&readDesktop()===version&&
   localStorage.getItem(BookStore.signal)===marker&&!PluginLifecycle.pending
  if(!current())throw interrupted()
  return {current,assets:new Map(),version}
 }
 async function capture(){
  const media=dependencies(),warnings=[]
  const {current,version}=await guard()
  const model=configRepository.value(version),tools=transfer()
  const doc=await tools.exportConfig(model,warnings)
  if(warnings.length)throw Error('同步已暂停，未能完整读取本机设置。'+warnings.join(''))
  doc.paperBackup=await describePaper(model,tools.describe)
  await media.describe(doc)
  const snapshot=await snap.pack(doc,new Map())
  // A matching index is enough for a no-op sync. Avoid opening every file
  // library, building search indexes and reading movie blobs on each poll.
  async function hydrate(){
   if(!current())throw interrupted()
   let files
   try{files=await media.collect(doc,model)}
   catch(error){
    if(lastPaper?.id===model.wall)lastPaper=undefined
    throw error
   }
   if(!current())throw interrupted()
   for(const [key,blob] of files)snapshot.assets.set(key,blob)
  }
  if(!current())throw interrupted()
  return {...snapshot,current,hydrate}
 }
 async function preview(snapshot,local,changes){
  if(!local.current())throw interrupted()
  const has=key=>!changes||changes.has(key)
  const restoreSites=has('workspace')
  const restoreBooks=has('libraries')
  const restoreWall=has('wallpaper')
  const restoreSearch=has('search')
  const include=id=>id==='omni'?restoreSearch:id==='bookmarks'?restoreSites:
   id==='wallengine'||id==='wallpaper'?restoreWall:true
  const tools=transfer(include),access=ConfigBackup.permissions()
  const data=await snap.unpack(snapshot)
  const resources=await dependencies().prepare(data,snapshot.assets,local.assets)
  const {paper}=resources
  const plan=await tools.preview(data,0,access.add,paper)
  const provider=restoreSearch&&Completion.restorePlan(plan.next)
  if(provider?.access)access.add('suggestions',provider.label,provider.access,provider.checked)
  const choices=await access.preview()
  if(!local.current())throw interrupted()
  const extras=[]
  if(restoreBooks&&data.davBooks.length)extras.push((resources.count?'补入 '+resources.count+' 份独立书签库。':'')+'已有原件的名称和搜索范围保留本机设置。')
  if(restoreSites&&resources.tiles)extras.push('包含 '+resources.tiles+' 份磁贴素材。')
  if(restoreWall&&['daily','project'].includes(paper.kind))extras.push('将尝试在本机匹配原壁纸，找不到时使用默认壁纸。')
  const options={
   read:readDesktop,prepare:withPreparedConfig,
   changed(){if(opened)closeFolder();updateTargets()},
   async media(paper,data,plan,tx){
    if(!restoreWall){
     for(const key of ['wall','wallPaused','bg']){
      if(tx.source[key]===undefined)delete tx.next[key]
      else tx.next[key]=tx.source[key]
     }
    }
    await resources.restore(paper,data,plan,tx,{wall:restoreWall,sites:restoreSites})
   }
  }
  async function apply(grants,active){
   const version=saved
   const tx={source:state,current:()=>active()&&local.current(),effects:[],warnings:[],notes:[],
    warn(note){if(note)this.warnings.push(note)},...grants}
   if(!tx.current())throw interrupted()
   // The catalog stays unpublished while the normal restore pipeline stages
   // media and prepares config blocks. Only arm recovery at the synchronous
   // publication boundary, after checking both the preview and its owner.
   let cancelled
   const cancel=()=>cancelled??=Promise.allSettled(tx.effects.map(async action=>action.cancel?.()))
   // If storage advanced but the render callback did not run, let durable
   // recovery identify the actual revision before retaining any additions.
   const written=()=>tx.written||state===tx.next&&saved!==version?true:readDesktop()===version?false:undefined
   async function desktop(stage){
    if(!tx.current())throw interrupted()
    tx.trackMedia=stage?.track
    const target=stage?{...options,async prepare(expected,next,commit){
     const record=Core.storageRecord({...next,page:homeIndex(next)})
     const {hash}=await ConfigEnvelope.measure('desktop',ConfigEnvelope.canonical(record))
     await stage.check()
     return options.prepare(expected,next,prepared=>{
      if(!tx.current())throw interrupted()
      tx.effects.unshift({commit:stage.published})
      return stage.arm(hash,()=>commit(prepared))
     })
    }}:options
    try{
     const ok=await ConfigBackup.apply({options:target,tx,plan,version,stale,data,paper,provider})
     if(!ok||!tx.written)throw interrupted()
    }catch(error){
     // Release any live decoder locks before the journal checks ownership.
     if(!written())await cancel()
     throw error
    }
   }
   try{
    const books=restoreBooks&&resources.count&&await resources.append(tx,{current:tx.current,desktop,written})
    if(!tx.written)await desktop()
    if(saved!==tx.revision||readDesktop()!==tx.revision||state!==tx.next)throw interrupted()
    const undo=books?.check?{...options,async prepare(...args){
     await books.check()
     return options.prepare(...args)
    }}:options
    return {tx,show:()=>ConfigBackup.result(tx,undo)}
   }finally{tx.current=null}
  }
  return {summary:restoreSites?plan.summary:'保留本机的桌面和网站。',note:[plan.note,...extras].join(''),
   choices,access,apply}
 }
 return {capture,preview,guard}
}
