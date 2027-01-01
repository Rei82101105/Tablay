// A plan can describe permissions but it never prompts or reads a tree.
// Mirror identities are committed only after the host publishes the revision.
const bookmarkConfiguration=Core.via||privateHost?undefined:{
 async exportConfig(data,warnings,source){
  if(Platform.firefox)data.onlineIcons=!!(source.onlineIcons&&Platform.icons.allowed)
  // Full ships with the manager enabled before its first use. Keep that
  // distinct from a user who already searches browser bookmarks. This
  // preference never substitutes for the target browser's own grant.
  if(Platform.extension&&Core.active(source,'bookmarks')){
   try{data.useBrowserBookmarks=await Platform.api.permissions.contains({permissions:['bookmarks']})}
   catch{data.useBrowserBookmarks=false}
  }
 },
 previewConfig({data,next,source,ask,notes,synchronizing=false}){
  const access=BookmarkSources.restorePlan(next,{synchronizing})
  const useBrowser=access?.toolbar||data.useBrowserBookmarks!==false
  // Automatic sync accepts the default checkboxes. In Firefox a DAV
  // permission must neither enable nor disable a device's icon choice.
  const localIcons=Platform.firefox?!!(source.onlineIcons&&Platform.icons.allowed):source.onlineIcons
  const offerIcons=next.onlineIcons||Platform.firefox&&localIcons
  const consent=access.permission&&offerIcons&&Platform.firefox&&!Platform.icons.allowed?
   Platform.iconConsentEffect():null
  if(access?.permission){
   if(useBrowser)ask('bookmarks',access.toolbar?'启用书签管理，读取本机收藏夹栏并恢复来源':'启用书签管理和搜索，读取本机书签',{permissions:['bookmarks']})
   if(next.linkedBar&&Core.installed(next,'directory'))notes.push('导入不会改动收藏夹。之后在原件视图中的编辑会写回浏览器。')
   if(offerIcons)ask('icons','向网站请求缺失的图标，只发送域名',Platform.firefox?Platform.iconAccess:null,localIcons,useBrowser?'bookmarks':null)
  }else{
   next.onlineIcons=Platform.firefox?localIcons:next.onlineIcons&&source.onlineIcons
  }
  return {
   async restore(tx){
    if(access.permission&&useBrowser&&!tx.selected.has('bookmarks'))Core.setEnabled(tx.next,'bookmarks',false)
    if(access.permission&&offerIcons){
     tx.next.onlineIcons=tx.allowed.has('icons')
     if(tx.next.onlineIcons&&consent)tx.effects.push(consent)
     if(!tx.next.onlineIcons&&tx.selected.has('icons'))tx.warn('未获图标联网授权，仅使用本地图标。')
    }
    if(access.permission&&!useBrowser){
     tx.next=Core.prepareBookmarkRestore(tx.next)
     return
    }
    try{
     const result=await BookmarkSources.restoreConfig(tx.next,tx.allowed.has('bookmarks'),{synchronizing})
     tx.next=result.state
     if(result.commit)tx.effects.push(result)
     if(result.notice){
      if(access.permission&&tx.allowed.has('bookmarks'))tx.notes.push(result.notice)
      else tx.warn(result.notice)
     }
    }catch{
     tx.next.linkedBar=false;delete tx.next.barOnly
     tx.warn('收藏夹栏未能更新，已保留备份中的网站。')
    }
   },
   after(tx){BookmarkSources.afterRestore(tx.next)}
  }
 }
}
registerPlugin('bookmarks',{settings:bookmarkPage,configuration:bookmarkConfiguration,
 paths:Core.via?[['打开 Via 书签','#viaOpenBookmarks'],['本机书签库','#viaBookFiles','导入文件 分享 独立'],['导入书签 HTML','#viaImport','合并 收藏夹 同步'],['导出书签 HTML','#viaExport','收藏夹 同步']]:
  [...(Platform.extension?[
   ['允许重复书签','[data-toggle=bookmarkRepeats]'],['批量补全图标','#siteArt','深度补全 缓存 网站 logo favicon'],
   ['自动补全网站图标','[data-toggle=onlineIcons]'],
   ['导入收藏夹栏','.copyOnly','同步收藏夹 书签同步 书签来源 收藏夹同步 网站来源 导入收藏夹 收藏夹栏 自动同步 跟随浏览器收藏夹更新 手动副本 增量 检查更新'],
   ['在网页导航编辑原件','.barCopy','编辑收藏夹 编辑浏览器书签 修改原件 编辑收藏夹栏']
  ]:[]),['低清图标增强','[data-toggle=enhanceIcons]'],
  ['导入书签文件','#htmlCopy,#archiveImport','导入书签 导入文件 复制书签文件 HTML JSON CSV Markdown 分享 独立 书签库'],
  ['本机书签库','#bookFiles','桌面入口 加入主页搜索 导出书签']]
})
