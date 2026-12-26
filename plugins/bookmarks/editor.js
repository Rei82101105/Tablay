// The original browser tree is independent of either desktop. Desktop links
// only appear when there is an installed and enabled destination.
function bookmarkPage(el){
 const active=extensionMode&&enabled('bookmarks')
 const sync=RuntimeProfile.needs('bar')&&enabled('directory')?
  '<button class="barCopy soft" title="在网页导航中管理原件，编辑和删除会同步到浏览器">'+icon('book')+'在网页导航编辑原件</button>':''
 const copies=extensionMode?
  sync:''
 const tools=hasDesktop()?
  '<div class="barWelcome surface"><b>'+(extensionMode?'书签工具':'导入到桌面')+'</b>'+
  '<button class="soft" id="htmlCopy" title="从本地书签文件导入">导入 HTML</button>'+copies+'</div>':''
 const prefs=(extensionMode?row('自动补全网站图标','向网站请求缺少的图标，只发送域名。',toggle('onlineIcons','自动补全网站图标',state.onlineIcons&&Platform.icons.allowed)):'')+
  flagRow('enhanceIcons','增强低清图标','实验性功能。增强后的图标缓存在本机，关闭后清除。')+(extensionMode?flagRow('bookmarkRepeats','允许重复书签'):'')
 el.innerHTML='<div class="bookmarkWorkspace"></div><aside class="bookmarkOptions" aria-label="书签设置">'+
  tools+'<div class="surface">'+prefs+'</div></aside>'
 const workspace=el.querySelector('.bookmarkWorkspace')
 async function library(copy){
  const panel=document.createElement('div')
  panel.id='bookmarkPanel';panel.className='surface'
  el.querySelector('#bookmarkPanel')?.remove()
  el.querySelector('#originalList')?.remove()
  workspace.append(panel)
  await openLibrary(copy,panel)
  if(!copy&&panel.isConnected){
   const label=document.createElement('div')
   label.id='originalList'
   label.className='sectionTitle'
   label.textContent='浏览器原件 · 修改会直接生效'
   panel.before(label)
  }
  if(!copy||!panel.isConnected)return
  if(active){
   const back=document.createElement('button')
   back.className='soft'
   back.textContent='返回浏览器书签'
   back.onclick=()=>library(false)
   panel.before(back)
   back.id='originalList'
  }
  panel.scrollIntoView({block:'nearest'})
  panel.querySelector('#import')?.click()
 }
 if(active)library(false)
 else if(extensionMode)workspace.innerHTML='<p>启用后可直接管理浏览器书签。</p>'
 else workspace.innerHTML='<p>管理浏览器书签需要扩展版。</p>'
 if($('#htmlCopy'))$('#htmlCopy').onclick=()=>library(true)
}
