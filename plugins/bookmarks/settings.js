registerPlugin('bookmarks',{settings:bookmarkPage,
 paths:Core.via?[['打开 Via 书签','#viaOpenBookmarks'],['导入书签 HTML','#viaImport','合并 收藏夹 同步'],['导出书签 HTML','#viaExport','收藏夹 同步']]:
  [...(Platform.extension?[['允许重复书签','[data-toggle=bookmarkRepeats]']]:[]),['自动补全网站图标','[data-toggle=onlineIcons]'],['低清图标增强','[data-toggle=enhanceIcons]'],['导入书签 HTML','#htmlCopy'],['导入收藏夹栏','.copyOnly','网站来源 自动同步 手动副本 增量 检查更新']]
})
