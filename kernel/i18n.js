// Interface localization. Source strings stay in the language they are authored
// in; this module resolves the user's language and localizes rendered UI only.
// Business data, user content and stored configuration are never rewritten.
const I18n=(()=>{
 const supported=['zh','en']
 const preferences=['system','zh','en']
 const scoped=typeof TABLAY_I18N_SCOPED!=='undefined'&&TABLAY_I18N_SCOPED
 const tables={en:typeof TABLAY_EN==='object'?TABLAY_EN:Object.create(null)}
 const attributes=['aria-label','title','placeholder','alt']
 const dates={
  zh:{months:null,weekdays:['星期日','星期一','星期二','星期三','星期四','星期五','星期六'],shortWeekdays:['日','一','二','三','四','五','六']},
  en:{months:['January','February','March','April','May','June','July','August','September','October','November','December'],
   shortMonths:['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],
   weekdays:['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'],
   shortWeekdays:['Sun','Mon','Tue','Wed','Thu','Fri','Sat']}
 }
 // Counting phrases are assembled from translated fragments in the UI source.
 // Keep the common ones grammatical without translating arbitrary user text.
 const patterns=[
  [/^第 (\d+) 页$/,'Page $1'],[/^第 (\d+) 屏$/,'Screen $1'],[/^第 (\d+) 组$/,'Group $1'],
  [/^第 (\d+) 项$/,'Item $1'],[/^第 (\d+) 块$/,'Tile $1'],[/^第 (\d+) 个$/,'#$1'],
  [/^已选 (\d+) (?:项|枚|个)$/,'$1 selected'],[/^已隐藏 (\d+) 项$/,'$1 hidden'],
  [/^已移除 (\d+) 项$/,'$1 removed'],[/^已复制 (\d+) 项$/,'$1 copied'],
  [/^已粘贴 (\d+) 项$/,'$1 pasted'],[/^已移动 (\d+) 项$/,'$1 moved'],
  [/^已整理 (\d+) 项$/,'$1 arranged'],[/^已描摹 (\d+) 枚$/,'$1 traced'],
  [/^已缓存 (\d+) 个$/,'$1 cached'],[/^已添加到 (\d+) 个文件夹$/,'Added to $1 folders'],
  [/^已找到 (\d+) 条$/,'$1 found'],[/^搜索这 (\d+) 个网站$/,'Search these $1 sites'],
  [/^搜索 (\d+) 个平台$/,'Search $1 sites'],[/^仅重试失败的 (\d+) 项$/,'Retry $1 failed'],
  [/^共 (\d+) 个项目$/,'$1 items'],[/^(\d+) \/ (\d+) 个项目$/,'$1 / $2 items'],
  [/^(\d+) 个网站$/,'$1 sites'],[/^(\d+) 个文件夹$/,'$1 folders'],[/^(\d+) 个组件$/,'$1 widgets'],
  [/^(\d+) 个网址$/,'$1 URLs'],[/^(\d+) 个项目$/,'$1 items'],[/^(\d+) 个组$/,'$1 groups'],
  [/^(\d+) 个平台$/,'$1 sites'],[/^(\d+) 项$/,'$1 items'],[/^(\d+) 枚$/,'$1'],
  [/^找到 (\d+) 项$/,'$1 found'],[/^加载更多 · 还剩 (\d+) 项$/,'Load more · $1 remaining'],
  [/^保留原有 (\d+) 项$/,'Kept $1 existing'],[/^已是最新 · 收藏夹栏共 (\d+) 项$/,'Up to date · $1 bookmarks'],
  [/^副本变化，共 (\d+) 项$/,'Copy changes · $1 items'],[/^(\d+) 列 × (\d+) 行$/,'$1 columns × $2 rows'],
  [/^(\d+) 列 × (\d+) 行 · 组件占用 (\d+) 格$/,'$1 columns × $2 rows · $3 cells used by widgets'],
  [/^切换默认搜索引擎 · (.+)$/,(_,name)=>'Switch default search engine · '+translate(name)],
  [/^松开 (.+?) 即可切换。若系统占用此组合，可改用 Ctrl \+ Shift \+ 空格。$/,
   (_,keys)=>'Release '+keys+' to switch. If that shortcut is taken, try Ctrl + Shift + Space.'],
  [/^松开 (.+?) 即可切换。$/,(_,keys)=>'Release '+keys+' to switch.'],
  [/^桌面遮罩恢复为 (\d+)%$/,'Desktop dim restored to $1%'],
  [/^当前(.+) · (\d+) 项$/,(_,style,count)=>'Current '+translate(style)+' · '+count+' items'],
  [/^已启用 (\d+) 个插件$/,'$1 plugins enabled'],[/^已停用 (\d+) 个插件$/,'$1 plugins disabled'],
  [/^停用(.+)$/,(_,name)=>'Disable '+translate(name)],[/^启用(.+)$/,(_,name)=>'Enable '+translate(name)],
  [/^切换到(.+)$/,(_,name)=>'Switch to '+translate(name)],[/^切回(.+)$/,(_,name)=>'Back to '+translate(name)],
  [/^折叠(.+)$/,(_,name)=>'Collapse '+name],[/^导航布局 · (.+)$/,(_,name)=>'Navigation layout · '+translate(name)],
  [/^桌面 (\d+) · 主桌面\n右键管理桌面 · 拖入图标可移动到此处$/,
   (_,n)=>'Desktop '+n+' · Home\nRight-click to manage desktops · Drop icons here to move them'],
  [/^桌面 (\d+)\n右键管理桌面 · 拖入图标可移动到此处$/,
   (_,n)=>'Desktop '+n+'\nRight-click to manage desktops · Drop icons here to move them'],
  [/^桌面 (\d+) · 主桌面$/,'Desktop $1 · Home'],[/^桌面 (\d+)，主屏$/,'Desktop $1, home screen'],
  [/^桌面 (\d+)$/,'Desktop $1'],[/^第 (\d+) 页 · 主屏$/,'Page $1 · Home'],
  [/^(.+) · (\d+) 个项目$/,(_,name,count)=>name+' · '+count+' items'],
  [/^补全为 (.+)$/,(_,text)=>'Complete to '+text],
  [/^使用(.+)搜索$/,(_,name)=>'Search with '+translate(name)],
  [/^定位(.+)$/,(_,name)=>'Locate '+translate(name)],
  [/^编辑搜索组「(.+)」$/,(_,name)=>'Edit search group “'+name+'”'],
  [/^搜索组「(.+)」$/,(_,name)=>'Search group “'+name+'”'],
  [/^删除已添加的搜索组「(.+)」，可撤销$/,(_,name)=>'Remove search group “'+name+'” (undo available)'],
  [/^删除搜索组「(.+)」？组内平台仍会保留。$/,(_,name)=>'Delete search group “'+name+'”? Its sites will remain.'],
  [/^定位到方案中的「(.+)」$/,(_,name)=>'Locate “'+name+'” in the setup'],
  [/^(.+) 设置$/,(_,name)=>translate(name)+' settings'],
  [/^(.+)更多操作$/,(_,name)=>translate(name)+' more actions'],
  [/^(.+)网站来源$/,(_,name)=>translate(name)+' site source'],
  [/^把网站拖到另一网站正中松手，Windows 桌面交换位置，手机桌面合并为文件夹。拖动空白处可框选。$/,
   'Drag a site onto the center of another site and release. Windows desktop swaps them; Phone desktop merges them into a folder. Drag empty space to select.'],
  [/^极简模式、桌面、网页导航将沿用当前桌面的样式，位置不变。$/,
   'Minimal mode, Desktop, and Web navigation keep the current desktop styles and positions.'],
  [/^JSON 保存设置、网址和桌面布局及书签副本。空间足够时也会保存磁贴素材。壁纸只保留匹配信息，原文件需另存。$/,
   'JSON stores settings, sites, desktop layouts, and bookmark copies. Tile media is included when space allows. Wallpapers keep only match information; save the original files separately.'],
  [/^独立书签库请在「本机书签库」中逐份导出 HTML。导入时按需申请权限。请妥善保管备份。$/,
   'Export each independent bookmark library separately as HTML from the local bookmark library. Permissions are requested as needed during import. Keep backups safe.']
 ]
 // User-authored names and editor surfaces must stay exactly as entered.
 const skip='script,style,noscript,textarea,code,pre,[contenteditable="true"],[translate="no"],.notranslate,.caption,.siteLink,.name,.weTitle'
 const observerOptions={subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:attributes}
 const textStates=new WeakMap(),attributeStates=new WeakMap()
 const scopes=new Set()
 if(typeof document!=='undefined'&&!scoped)scopes.add(document.documentElement)
 let preference='system',language='zh',observer,processing=false,published

 function resolve(value='system'){
  if(supported.includes(value))return value
  if(typeof navigator==='undefined')return 'zh'
  const languages=[navigator.language,...(Array.isArray(navigator.languages)?navigator.languages:[])]
  const preferred=languages.find(item=>typeof item==='string')
  return /^zh(?:-|$)/i.test(preferred||'')?'zh':'en'
 }

 function translate(value){
  if(language!=='en'||typeof value!=='string'||!/[\u4e00-\u9fff]/.test(value))return value
  const match=/^(\s*)([\s\S]*?)(\s*)$/.exec(value)
  if(!match)return value
  const entry=Object.hasOwn(tables.en,match[2])?tables.en[match[2]]:undefined
  if(typeof entry==='string')return match[1]+entry+match[3]
  for(const [pattern,replacement] of patterns)if(pattern.test(match[2]))
   return match[1]+match[2].replace(pattern,replacement)+match[3]
  return value
 }

 function month(index,short=false){
  if(language==='en')return (short?dates.en.shortMonths:dates.en.months)[index]
  return (index+1)+'月'
 }

 function publish(value){
  try{
   const area=globalThis.chrome?.storage?.local||globalThis.browser?.storage?.local
   if(area)Promise.resolve(area.set({['tablay.language']:value})).catch(()=>{})
  }catch{}
 }

 function weekday(index,short=false){
  if(language==='en')return (short?dates.en.shortWeekdays:dates.en.weekdays)[index]
  return short?dates.zh.shortWeekdays[index]:dates.zh.weekdays[index]
 }

 function skipped(node){
  const element=node?.nodeType===1?node:node?.parentElement
  return !element||!!element.closest(skip)
 }

 function syncText(node){
  if(skipped(node))return
  const value=node.nodeValue,state=textStates.get(node)
  if(state&&state.output===value)return
  const output=translate(value)
  textStates.set(node,{source:value,output})
  if(output!==value)node.nodeValue=output
 }

 function syncAttribute(element,name){
  if(!element.hasAttribute?.(name)||skipped(element))return
  const value=element.getAttribute(name)
  let states=attributeStates.get(element)
  if(!states)attributeStates.set(element,states=new Map())
  const state=states.get(name)
  if(state&&state.output===value)return
  const output=translate(value)
  states.set(name,{source:value,output})
  if(output!==value)element.setAttribute(name,output)
 }

 function localize(root){
  if(root.nodeType===3){syncText(root);return}
  if(![1,9,11].includes(root.nodeType))return
  if(root.nodeType===1){
   if(skipped(root))return
   for(const name of attributes)syncAttribute(root,name)
   if(root.shadowRoot)bind(root.shadowRoot)
  }
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT,{
   acceptNode(node){
    return node.nodeType===1&&node.matches(skip)?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT
   }
  })
  for(let node=walker.nextNode();node;node=walker.nextNode()){
   if(node.nodeType===3)syncText(node)
   else{
    for(const name of attributes)syncAttribute(node,name)
    if(node.shadowRoot)bind(node.shadowRoot)
   }
  }
 }

 // Shadow roots are separate trees: the main observer cannot see them.
 // Plugins bind their own root here without exposing user content globally.
 function bind(root){
  if(!root||scopes.has(root))return
  scopes.add(root)
  if(typeof document==='undefined'||language!=='en')return
  processing=true
  try{localize(root)}finally{processing=false}
  if(observer)observer.observe(root,observerOptions)
 }

 function restore(root){
  if(root.nodeType===3){
   const state=textStates.get(root)
   if(state&&root.nodeValue===state.output)root.nodeValue=state.source
   return
  }
  if(![1,9,11].includes(root.nodeType))return
  if(root.nodeType===1){
   const states=attributeStates.get(root)
   if(states)for(const [name,state] of states){
    if(root.getAttribute(name)===state.output)root.setAttribute(name,state.source)
   }
  }
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT)
  for(let node=walker.nextNode();node;node=walker.nextNode()){
   if(node.nodeType===3){
    const state=textStates.get(node)
    if(state&&node.nodeValue===state.output)node.nodeValue=state.source
   }else{
    const states=attributeStates.get(node)
    if(states)for(const [name,state] of states){
     if(node.getAttribute(name)===state.output)node.setAttribute(name,state.source)
    }
   }
  }
 }

 function disconnect(){
  observer?.disconnect()
  observer=null
 }

 function observe(){
  if(observer||typeof MutationObserver==='undefined'||typeof document==='undefined')return
  observer=new MutationObserver(records=>{
   if(language!=='en'||processing)return
   processing=true
   try{
    for(const record of records){
     if(record.type==='childList')for(const node of record.addedNodes)localize(node)
     else if(record.type==='characterData')syncText(record.target)
     else if(record.type==='attributes')syncAttribute(record.target,record.attributeName)
    }
   }finally{
    // Discard records produced by this pass, including our own text writes.
    observer?.takeRecords()
    processing=false
   }
  })
  for(const scope of scopes)observer.observe(scope,observerOptions)
 }

 function apply(value='system'){
  const nextPreference=preferences.includes(value)?value:'system'
  const nextLanguage=resolve(nextPreference)
  preference=nextPreference
  if(typeof document==='undefined'){
   language=nextLanguage
   return language
  }
  if(!scoped){
   document.documentElement.lang=nextLanguage==='zh'?'zh-CN':'en'
   document.documentElement.dataset.language=nextLanguage
  }
  if(!scoped&&published!==preference){published=preference;publish(preference)}
  if(nextLanguage===language&&(nextLanguage==='zh'||observer))return language
  if(!scopes.size&&!scoped)scopes.add(document.documentElement)
  const changed=nextLanguage!==language
  disconnect()
  language=nextLanguage
  processing=true
  try{
   if(language==='en')for(const scope of [...scopes])localize(scope)
   else for(const scope of [...scopes])restore(scope)
  }finally{
   processing=false
  }
  if(language==='en')observe()
  if(changed&&typeof window!=='undefined')window.dispatchEvent(new Event('tablay:language'))
  return language
 }

 if(typeof window!=='undefined')window.addEventListener('languagechange',()=>{
  if(preference==='system')apply('system')
 })

 return {apply,bind,resolve,text:translate,month,weekday,preferences,supported,
  get language(){return language},get preference(){return preference}}
})()
