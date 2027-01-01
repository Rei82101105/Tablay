// Import and export are host operations. No dialog state, documents or provider
// globals enter this layer. Each installed provider plans its own capabilities.
// Preview is read-only. Staging may allocate resources with cancellation hooks.
// Only after the main revision is committed may a provider publish side effects.
function createConfigTransfer({Core,workspace,current,modules,ensureCatalog,builtin,targetIndex,synchronizing=false,include=()=>true}){
 const adapters=Core.adapters.filter(adapter=>include(adapter.id)&&(!synchronizing||!adapter.tileMediaSync))
 const handles=id=>adapters.some(provider=>provider.id===id)
 // Only authoritative trees contain records. References in the other
 // layout describe a position and must never be counted as another site.
 function websiteSummary(next){
  let count=0
  function visit(items){
   for(const item of items)if(item.items)visit(item.items);else count++
  }
  visit(next.pages)
  for(const library of Object.values(next.siteLibraries||{}))visit(library.pages)
  return '将用备份中的 '+count.toLocaleString('zh-CN')+' 条网站记录、布局和设置替换当前配置。'
 }
 async function exportConfig(source,warnings){
  const {bg,installTokens,...settings}=source
  const data=structuredClone(settings)
  for(const adapter of adapters)await adapter.exportConfig?.(data,warnings,source)
  // Media providers may use the remaining serialized size as their budget.
  for(const adapter of adapters)await adapter.exportAssets?.(data,warnings)
  return data
 }
 async function describe(item){
  for(const adapter of adapters){
   const detail=await adapter.describePaper?.(item)
   if(detail)return detail
  }
 }
 // A minimal-only file may carry extra fields. They cannot be used to
 // request a host permission or change a website collection in this edition.
 const basicKeys=['schemaVersion','kernelVersion','minimal','brand','menuItems','hiddenWidgets','motion','paperEntrance',
  'windowsSettings','uiAccent','pinSettings','engineOptions','engine','basicSuggestions','suggestSource','suggestRows','fitSuggestions',
  'mode','shade','breezeShade','silverShade','wall','wallPaused','wallBlur']
 async function preview(data,size,ask,paper){
  const legacy=data?.schemaVersion===undefined
  if(legacy&&data?.format==='tablay-plugin-selection')
   throw Error('这是插件安装清单，只记录安装了哪些插件。请改选「数据与备份」导出的 Tablay.json。')
  if(legacy&&Core.via)throw Error('请选择 Tablay 导出的配置文件')
  if(legacy&&size>3000000)throw Error('旧版迁移文件超过 3 MB')
  if(legacy&&!workspace)throw Error('请先安装桌面或书签插件，再迁移旧版搜索组')
  const source=current()
  await ensureCatalog()
  const basic=!legacy&&data.kernelVersion===1&&data.pages===undefined
  const input=basic?Object.fromEntries(basicKeys.filter(key=>Object.hasOwn(data,key)).map(key=>[key,data[key]])):data
  // Respect the old opt-out without importing a minimal file's extra tabs.
  if(basic&&Array.isArray(data.hiddenTabs)&&data.hiddenTabs.includes('words'))input.basicSuggestions=false
  const change=legacy?Core.migrate(input,source,builtin):{state:Core.validate(input,targetIndex,source)}
  const next=change.state
  // Stop removed providers through their normal switch. This preserves their
  // preferences for a later reinstall without enabling missing features.
  for(const id of source.uninstalled)if(Core.active(next,id))Core.setEnabled(next,id,false)
  next.uninstalled=[...source.uninstalled]
  Core.enforcePlugins(next)
  if(source.bg)next.bg=source.bg
  for(const adapter of adapters)adapter.importConfig?.(next,!legacy&&paper?input:undefined)
  if(legacy)return {legacy,next,summary:'合并 '+change.added+' 个文件夹，跳过 '+change.skipped.length+
   ' 项。仅迁移自定义入口和搜索组，原侧栏设置不变。'+change.skipped.join('、')}
  const summary=basic?'仅更新基础设置，当前桌面和网站不变。':websiteSummary(next)
  const notes=[Core.via?'不会修改 Via 书签。':'插件安装状态不变。']
  const copies=!basic&&Object.keys(next.fileSources||{}).length
  if(copies&&!synchronizing)notes.push('含 '+copies+' 份可编辑的网站副本，原始书签库需单独保存。')
  const starting=modules.filter(m=>Core.active(next,m.id)&&!Core.active(source,m.id))
  if(starting.length)notes.push('将启用'+starting.map(m=>m.name).join('、')+'。')
  const steps=[]
  if(!basic){
   // Fail closed even when the current build doesn't ship the provider.
   if(include('bookmarks')&&!handles('bookmarks')){
    next.onlineIcons=false
    next.linkedBar=false
    delete next.barOnly
   }
   if(include('omni')&&data.omniBackup!==undefined&&!handles('omni'))notes.push('本机未安装 OmniSearch，将跳过其设置。')
   for(const adapter of adapters){
    const step=await adapter.previewConfig?.({data,source,next,ask,notes,paper,synchronizing})
    if(step)steps.push(step)
   }
  }
  return {next,summary,note:notes.join(''),media:steps.find(step=>step.media)?.media,
   async restore(tx){
    if(basic)return
    for(const adapter of adapters){
     if(!tx.current())return
     await adapter.restoreSettings?.(data,tx,paper)
    }
    for(const step of steps){
     if(!tx.current())return
     await step.restore?.(tx)
    }
   },
   async after(tx){
    for(const step of steps)await step.after?.(tx)
   }}
 }
 return {exportConfig,describe,preview}
}
if(typeof module!=='undefined')module.exports=createConfigTransfer
