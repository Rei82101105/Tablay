// Only the bundled renderer needs access to draft merge, optional network
// enrichment and the Start overlay. Do not move these capabilities to the
// generic desktop API: a community view gets immutable links and callbacks.
render.bridge=({id,dataKey,data,readTree})=>{
 // The offline viewer and the private desktop never offer network enrichment.
 const descriptions=!privateHost&&Platform.extension&&
  Platform.api.runtime.getManifest().optional_host_permissions?.includes('https://*/*')?
  {layoutLimit:Core.layoutLimit,api:{permissions:Platform.api.permissions,scripting:Platform.api.scripting,
    tabs:Platform.api.tabs?.query?{query:filter=>Platform.api.tabs.query(filter)}:null},
   win:()=>!!state.windowsSettings}:null
 function settingsLibrary(key){
  let source=Core.siteLibrary(state,key)
  // An unopened local desktop has not been seeded yet. Preview its defaults
  // without creating a desktop, changing UIDs or repopulating a cleared one.
  if(key==='local'&&source&&!source.initialized&&!source.pages.some(page=>page.items.length)){
   source={pages:[{items:[]}]}
   Core.seed(source,byId,groups)
  }
  return source
 }
 function localTitles(imported,items){
  return imported.length?null:(row,index)=>Core.starterTitle(row.map(x=>items.get(x.uid)),index,groups)
 }
 async function previewGroups(){
  await ensureCatalog()
  const key=Core.siteSource(state,id)
  let source=settingsLibrary(key)
  if(!source)return []
  // Start uses the tablet tree, even while the directory is in front.
  if(source.layout==='directory'&&source.otherDesktop?.layout==='tablet'){
   const {layout,pages,otherDesktop}=source
   source=structuredClone({layout,pages,otherDesktop})
   Core.switchLayout(source,id)
  }
  const {tree,items,imported,fromFile}=readTree(source)
  const starterTitle=localTitles(imported,items)
  return restoreTileModel({tree,imported,fromFile,data:data(),starterTitle,normalizePicture:TilePictures.normalize}).model.groups
 }
 // Keep Studio mounted with its drafts and search position. A temporary
 // Start visit must not select Tiles as home, even in pinned mode.
 async function editOnBoard(kind,index,current){
  if(!studio.open||section!==id||current()==null||!enabled(id))return false
  const owner=state,{full,layout}=owner,visit=currentStyleId()!==id
  if(visit)tileSettingsOverlay=owner
  try{
   if(visit&&!await view(true,id))return false
   if(!studio.open||section!==id||current()==null||owner!==state||currentStyleId()!==id)return false
   studio.classList.add('wallPeeking')
   return await activeTileSettings?.edit(kind,index)
  }finally{
   try{
    if(visit&&state===owner&&currentStyleId()===id&&requestedStyleId()===id)
     await view(full,layout)
   }finally{
    if(tileSettingsOverlay===owner)tileSettingsOverlay=undefined
    studio.classList.remove('wallPeeking')
   }
  }
 }
 async function workshopOptions(){
  await ensureCatalog()
  const key=Core.siteSource(state,id)
  // Settings can edit Tiles while another desktop is visible. Explicit null
  // keeps a non-file source out of the foreground desktop's book cache.
  const bookId=state.fileSources?.[key]?.id??null
  const source=settingsLibrary(key)
  const sites=[]
  function add(item){
   if(item.hidden===true)return
   if(item.items){item.items.forEach(add);return}
   const {uid,name,url}=item
    if(Core.web(url))sites.push(Object.freeze({uid,name,url,description:item.description,bitmap:()=>siteIcon.local(item,bookId)}))
  }
  source?.pages?.forEach(add)
  const slot=dataKey(),initial=data()
  // Edits from other tabs may change unrelated preferences or the layout.
  // Rebase only the domain artwork. The normal, uncontested save still
  // goes through the owning renderer and its per-source undo stack.
  async function mergeLatest(combine,active){
   if(privateHost)return false
   const raw=readDesktop()
   if(raw===saved)return false
   const stale='其他标签页已切换来源或配置，请先导出草稿，再重新打开工坊。'
   if(!ready||!raw||PluginLifecycle.pending||slot!==dataKey()||initial!==data())throw Error(stale)
   let config,layout,snapshot
   try{
    snapshot=await configRepository.open(raw)
    if(!active()||!ready||PluginLifecycle.pending||slot!==dataKey()||initial!==data())throw Error(stale)
    config=snapshot.data
    const checked=Core.validate(config,TARGET_INDEX)
    if(!RuntimeProfile.matches(checked)||!Core.installed(checked,id)||Core.siteSource(checked,id)!==key)throw Error()
    layout=JSON.parse(checked.desktopData?.[slot]||'{}')
    if(!layout||typeof layout!=='object'||Array.isArray(layout))throw Error()
   }catch{throw Error(stale)}
   layout.art=combine(layout.art)
   const updated=JSON.stringify(layout)
   if(updated.length>Core.layoutLimit)throw Error('图标数据过大，请减少选择或降低描摹精度。')
   if(readDesktop()!==raw)throw Error('其他标签页正在保存，请稍后再试。')
   if(updated!==config.desktopData?.[slot]){
    const before=config.desktopData
    config.desktopData={...before,[slot]:updated}
    let after
    try{
     after=configRepository.commit(raw,()=>orderedConfig(config),{before,after:config.desktopData},snapshot)
     if(!after)throw Error()
    }
    catch{throw Error('保存失败，请检查存储空间后重试。')}
    if(currentStyleId()===id)LayoutHistory.mergedDesktop(slot,before,after)
   }
   return true
  }
  return {layoutLimit:Core.layoutLimit,sites:Object.freeze(sites),win:!!state.windowsSettings,bindSwitches,paintRange,mergeLatest}
 }
 return {
  initialLayout:JSON.stringify({starter:true,bookCorners:'large'}),
  configuration:!privateHost&&render.pictureBackup?{
   tileMediaSync:()=>render.pictureBackup.sync,
   previewConfig:render.pictureBackup.previewConfig,
   exportAssets:render.pictureBackup.exportAssets,restoreSettings:render.pictureBackup.restoreSettings
  }:undefined,
  tools:{workshopOptions,descriptions,previewGroups,editOnBoard,
   // Only the home appearance page changes the global material.
   showMaterial:()=>locateSetting('home','[name=windowsSettings]'),
   showPinned(){
    if(!studio.open||section!==id||currentStyleId()!==id||!activeTileSettings?.catalog)return
    closeStudio()
    if(!studio.open)activeTileSettings?.showPinned?.()
   }},
  paths:descriptions?render.paths:render.paths?.filter(([label])=>label!=='补全书签简介'),
  reuseIcons:true,
  // Imported separator links stay in the library, never in the icon queue.
  allow:item=>item.hidden!==true&&!!(item.items||!Core.bookDivider?.(item)),
  afterOpen:()=>closeTileMenu(),
  draft:{
   active:()=>!!$('dialog[open]:is(.tileWorkshop,.t-live-editor,.t-picture-editor)'),
   closed:target=>target.matches?.('dialog:is(.tileWorkshop,.t-live-editor,.t-picture-editor)')
  },
  shortcuts:{
   blocked:()=>!!$('.t-menu:not([hidden]),.tileHome.editing,.t-moving'),
   search:field=>field.matches('.t-query input,.t-tools input')
  },
  startMode:()=>({
     disabled:privateHost||!enabled(id),
     menuOnly:tileMenuOnly(),
     set(value){
      if(value)delete state.tileDesktopPinned
      else state.tileDesktopPinned=true
      return commitView(syncTileStart)
     }
  }),
  mount({imported,items,urls,ownsSource}){
   if(!privateHost)render.pictureBackup?.sweep(async()=>{
    const head=readDesktop(),backup=configStore.previous()
    const layouts=await Promise.all([configRepository.layouts(head),configRepository.layouts(backup)])
    return ()=>head===readDesktop()&&backup===configStore.previous()?layouts:null
   })
   return {
     starterTitle:localTitles(imported,items),
     pictureKey:privateHost?null:dataKey(),
     editSite:uid=>{
      if(!ownsSource()||organizing||!urls.has(uid))return
      const site=items.get(uid),parent=parentOf(site)
      if(parent)editItem(parent,site)
     },
     openPicture:!privateHost?url=>{
      if(!ownsSource()||organizing||!Core.web(url))return
      location.assign(url)
      closeTileMenu()
     }:null,
     closeMenu:()=>closeTileMenu(),
   }
  }
 }
}
