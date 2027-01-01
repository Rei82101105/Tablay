// The original browser tree is independent of either desktop. Desktop links
// only appear when there is an installed and enabled destination.
function bookmarkPage(el){
 const active=extensionMode&&enabled('bookmarks')
 const sync=RuntimeProfile.needs('bar')&&enabled('directory')?
  '<button class="barCopy soft" title="在网页导航中管理原件，编辑和删除会同步到浏览器">'+icon('book')+'在网页导航编辑原件</button>':''
 const tools=sync?'<div class="barWelcome surface">'+sync+'</div>':''
 const prefs=(extensionMode?row('自动补全网站图标','向网站请求缺少的图标，只发送域名。',toggle('onlineIcons','自动补全网站图标',state.onlineIcons&&Platform.icons.allowed)):'')+
  (active?row('批量补全图标','<span id="siteArtNote"></span>','<button class="soft" id="siteArt">补全图标</button>'):'')+
  flagRow('enhanceIcons','增强低清图标','实验性功能。增强后的图标缓存在本机，关闭后清除。')+(extensionMode?flagRow('bookmarkRepeats','允许重复书签'):'')
 el.innerHTML='<div class="bookmarkWorkspace"></div><aside class="bookmarkOptions" aria-label="书签设置">'+
  tools+'<div class="surface">'+prefs+'</div></aside>'
 const workspace=el.querySelector('.bookmarkWorkspace')
 BookmarkArtwork.attach(el)
 const desktops=BookmarkFiles.desks()
 const nav=document.createElement('div')
 nav.id='originalList';nav.className='bookSections'
 nav.innerHTML=(active?'<button id="browserOriginal" title="修改会直接写入浏览器收藏">浏览器原件</button>':'')+
   '<button id="bookFiles" data-setting-tab>本机书签库</button>'+
   '<button id="'+(desktops.length?'htmlCopy':'archiveImport')+'" class="soft" title="HTML、JSON、CSV、Markdown 或文本">'+icon('downfile')+'导入文件</button>'
 workspace.append(nav)
 function library(files,pick=false){
  nav.querySelector('#browserOriginal')?.setAttribute('aria-pressed',String(!files))
  nav.querySelector('#bookFiles').setAttribute('aria-pressed',String(files))
  const panel=document.createElement('div')
  panel.id='bookmarkPanel';panel.className='surface'
  workspace.querySelector('#bookmarkPanel')?.remove()
  workspace.append(panel)
  // The tree is above the options in narrow windows. Let the finder reveal
  // an option immediately and check its position again once the tree exists.
  el.layoutReady=files?null:openLibrary(false,panel)
  if(files)return BookmarkFiles.show(panel,{pick})
  return el.layoutReady
 }
 if(active)nav.querySelector('#browserOriginal').onclick=()=>library(false)
 nav.querySelector('#bookFiles').onclick=()=>library(true)
 nav.querySelector('.soft').onclick=()=>library(true,true)
 workspace.ondragover=e=>{
  if(e.dataTransfer?.types.includes('Files')){e.preventDefault();e.stopPropagation();workspace.classList.add('bookDragging')}
 }
 workspace.ondragleave=e=>{if(!workspace.contains(e.relatedTarget))workspace.classList.remove('bookDragging')}
 workspace.ondrop=e=>{
  if(!e.dataTransfer?.files?.length)return
  e.preventDefault();e.stopPropagation()
  workspace.classList.remove('bookDragging')
  library(true).accept(Array.from(e.dataTransfer.files))
 }
 library(!active)
}
