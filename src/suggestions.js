// Suggestions have no dependency on the OmniSearch manager or browsing history.
const Suggestions=(()=>{
 const labels={local:'本地',bing:'必应',baidu:'百度',google:'Google'}
 const endpoints={
  bing:'https://api.bing.com/osjson.aspx?market=zh-CN&query=',
  baidu:'https://suggestion.baidu.com/su?ie=utf-8&oe=utf-8&action=opensearch&wd=',
  google:'https://suggestqueries.google.com/complete/search?client=firefox&hl=zh-CN&q='
 }
 // A configuration import must not silently enable transmission of typed text.
 const consent='tablay.suggestions.provider'
 const access=id=>({origins:[new URL(endpoints[id]).origin+'/*']})
 const source=()=>endpoints[state.suggestSource]&&localStorage.getItem(consent)!==state.suggestSource?'local':state.suggestSource
 const titles={words:'搜索联想',engines:'常用引擎',groups:'搜索组'}
 function available(){
  if(!state.omni)return state.basicSuggestions?['words']:[]
  return state.suggestTabs.filter(id=>!state.hiddenTabs.includes(id))
 }
 function preferences(){
  return '<div class="sectionTitle">搜索面板</div><div class="surface">'+
   (state.omni?'<div class="tabIntro"><b>标签顺序</b></div>'+
   '<div id="suggestTabs"></div>':flagRow('basicSuggestions','搜索联想'))+
   row('联想词来源','默认在本机生成，不记录搜索历史。选择在线来源后，输入中的关键词会发送给该服务。'+(!Platform.extension?' 在线来源需要安装扩展。':''),
    '<select id="suggestSource" aria-label="联想词来源">'+Object.entries(labels).map(([id,name])=>
     '<option value="'+id+'" '+(!Platform.extension&&endpoints[id]?'disabled':'')+'>'+name+(endpoints[id]?' · 在线':'')+'</option>').join('')+'</select>')+
   row('面板高度','',
    '<select id="suggestRows" aria-label="面板高度"><option value="4">紧凑 · 4 行</option><option value="6">适中 · 6 行</option><option value="8">宽松 · 8 行</option></select>')+'</div>'
 }
 function drawTabs(){
  const root=$('#suggestTabs')
  let dragging
  root.replaceChildren()
  function reorder(id,to,direction){
   const from=state.suggestTabs.indexOf(id)
   if(from<0||from===to||to<0||to>=state.suggestTabs.length)return
   state.suggestTabs.splice(from,1)
   state.suggestTabs.splice(to,0,id)
   save();drawTabs()
   if(direction){
    const el=root.children[to]
    el.querySelector('.'+direction+':enabled, input').focus({preventScroll:true})
   }
  }
  for(const [i,id] of state.suggestTabs.entries()){
   const item=document.createElement('div')
   item.dataset.id=id
   item.draggable=true
   item.innerHTML=icon('grip')+'<span>'+titles[id]+'</span>'
   const up=button(item,'up',icon('right'),()=>reorder(id,i-1,'up'),'上移'+titles[id])
   const down=button(item,'down',icon('right'),()=>reorder(id,i+1,'down'),'下移'+titles[id])
   up.disabled=i===0;down.disabled=i===state.suggestTabs.length-1
   const control=document.createElement('input')
   control.type='checkbox';control.setAttribute('role','switch')
   control.setAttribute('aria-label','显示'+titles[id])
   control.checked=!state.hiddenTabs.includes(id)
   control.onchange=()=>{
    state.hiddenTabs=state.hiddenTabs.filter(key=>key!==id)
    if(!control.checked)state.hiddenTabs.push(id)
    save()
   }
   item.append(control)
   item.ondragstart=e=>{
    dragging=id
    e.dataTransfer.setData('text/plain',id)
    e.dataTransfer.effectAllowed='move'
    item.classList.add('sorting')
   }
   item.ondragover=e=>{
    if(!dragging)return
    e.preventDefault()
    item.classList.toggle('over',id!==dragging)
   }
   item.ondragleave=e=>{if(!item.contains(e.relatedTarget))item.classList.remove('over')}
   item.ondrop=e=>{
    if(!dragging)return
    e.preventDefault()
    reorder(dragging,i)
   }
   item.ondragend=()=>{dragging=null;for(const el of root.children)el.classList.remove('over','sorting')}
   root.append(item)
  }
 }
 function bindPreferences(){
  if(state.omni)drawTabs()
  const field=$('#suggestSource'),rows=$('#suggestRows')
  field.value=source()
  rows.value=state.suggestRows
  rows.onchange=()=>{state.suggestRows=Number(rows.value);save()}
  field.onchange=async()=>{
   const id=field.value
   field.disabled=true
   try{
    if(endpoints[id]&&!await Platform.api.permissions.request(access(id))){
     statusText('未授权，保留原来的联想设置',true)
     return
    }
    if(!field.isConnected)return
    if(endpoints[id])localStorage.setItem(consent,id)
    else localStorage.removeItem(consent)
    state.suggestSource=id
    save()
   }catch{statusText('无法启用在线联想，请检查网站权限',true)}
   finally{field.disabled=false;field.value=source()}
  }
 }
 const completions=[
  'FFmpeg','FF14','FFlogs','Firefox','Figma','GitHub','GitLab','Google 学术','Google 翻译',
  'Python','PyTorch','Pandas','NumPy','OpenCV','OpenAI','ChatGPT','DeepSeek','Hugging Face',
  'Visual Studio Code','Windows 11','JavaScript','TypeScript','Rust','C++','CMake','React','Vue',
  'Obsidian','Zotero','LaTeX','Overleaf','arXiv','PubMed','Semantic Scholar','Stack Overflow',
  '中国知网','中国国家图书馆','百度学术','学术搜索','论文查重','机器学习','深度学习','神经网络',
  '城市热岛效应','人工智能','天气预报','在线翻译','哔哩哔哩','小红书','高德地图','网易云音乐'
 ]
 const subjects=[
  [/热岛|遥感|地表温度/,'研究进展 影响因素 遥感监测 数据集 城市绿地 计算方法 文献综述 空间分布','学术|地球|数据集|论文'],
  [/机器学习|神经网络|深度学习|大模型|transformer/i,'论文综述 开源代码 数据集 入门教程 模型训练 原理 评测 参考书','学术|模型|数据集|编程'],
  [/科研|学术|研究|论文|文献|数据集|效应|实验/,'综述 研究方法 参考文献 数据集 研究进展 英文 期刊 论文','学术|论文|文献|数据集'],
  [/ffmpeg|python|pytorch|numpy|react|vue|javascript|css|c\+\+|编程|编译|算法|代码|github|rust|cmake/i,'官方文档 下载 安装教程 示例代码 GitHub 常见报错 中文教程 使用方法','编程|开发|开源|代码'],
  [/耳机|键盘|鼠标|相机|电脑|手机|iphone|平板/i,'评测 价格 参数对比 选购指南 使用说明 拆解 续航 配件','购物|比价|评测'],
  [/翻译|英语|单词|发音/,'英文 例句 发音 近义词 中文意思 用法 词典 语法','英汉|翻译|词典'],
  [/电影|动画|动漫|番剧|电视剧|游戏/,'原作 评分 简介 角色 原声 上映时间 预告 评价','影视|动漫|游戏|视频']
 ]
 function local(word){
  const key=word.toLowerCase()
  const list=new Map()
  const add=text=>{
   const normalized=text.toLowerCase()
   if(normalized!==key&&!list.has(normalized)&&text.length<=q.maxLength)list.set(normalized,text)
  }
  for(const name of completions)if(name.toLowerCase().startsWith(key))add(name)
  const head=key.length>1&&list.size?list.values().next().value:word
  const category=subjects.find(([pattern])=>pattern.test(head))
  const phrases=category?.[1]||'是什么 官网 最新消息 百科 相关视频 图片 英文 相关资料'
  for(const phrase of phrases.split(' '))add(head+' '+phrase)
  return {values:[...list.values()],match:category&&new RegExp(category[2])}
 }
 let tab='',values=[],word='',timer,request,credit='',match
 function cancel(){
  clearTimeout(timer)
  request?.abort()
  request=null
 }
 function close({keepTab=false}={}){
  cancel()
  sug.hidden=true
  sug.replaceChildren()
  q.setAttribute('aria-expanded','false')
  word=''
  if(!keepTab)tab=''
 }
 async function remote(id,text){
  const controller=new AbortController()
  request=controller
  const stop=setTimeout(()=>controller.abort(),2200)
  try{
   if(!await Platform.api.permissions.contains(access(id))||controller.signal.aborted||source()!==id)return
   const response=await fetch(endpoints[id]+encodeURIComponent(text),{
    credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',signal:controller.signal
   })
   if(!response.ok)throw Error()
   const data=await response.json()
   if(!Array.isArray(data?.[1]))throw Error()
   const hits=[...new Set(data[1].filter(t=>typeof t==='string'&&t.trim()&&t.length<=q.maxLength&&t!==text))].slice(0,12)
   if(request===controller&&source()===id&&hits.length&&word===text&&document.activeElement===q){
    values=hits
    credit=labels[id]
    renderWords()
   }
  }catch{/* Keep the already rendered local completions. */}
  finally{
   clearTimeout(stop)
   if(request===controller)request=null
  }
 }
 function show(){
  if(Suggestions.composing)return
  const text=q.value.trim(),enabled=available()
  if(!text||!enabled.length)return close()
  if(!sug.hidden&&word===text)return
  cancel()
  word=text
  if(!enabled.includes(tab))tab=enabled[0]
  const offline=local(text)
  values=offline.values;match=offline.match;credit='本地'
  render()
  schedule()
 }
 function schedule(){
  const id=source(),text=word
  if(tab!=='words'||credit!=='本地')return
  // Do not send pasted URLs, e-mail addresses or long passages for completion.
  if(Platform.extension&&endpoints[id]&&text.length<=120&&!/[:/\\@]/.test(text)){
   timer=setTimeout(()=>remote(id,text),220)
  }
 }
 function button(parent,style,html,click,label){
  const b=document.createElement('button')
  b.className=style;b.type='button'
  b.innerHTML=html
  b.onclick=click
  if(label)b.setAttribute('aria-label',label)
  parent.append(b)
  return b
 }
 function fill(text){
  q.value=text
  q.focus({preventScroll:true})
  q.setSelectionRange(text.length,text.length)
  suggest()
 }
 function highlight(text){
  const i=text.toLowerCase().indexOf(word.toLowerCase())
  if(i<0)return esc(text)
  return esc(text.slice(0,i))+'<b>'+esc(text.slice(i,i+word.length))+'</b>'+esc(text.slice(i+word.length))
 }
 // Local matches live only as long as this panel. Never feed their labels or URLs
 // into the completion provider, the search input or a favicon request.
 async function localResults(col,text){
  const key=text.toLowerCase(),hits=[],blockedUrls=new Set(),excluded=new Set()
  const current=()=>col.isConnected&&word===text&&!col.scrollTop&&!col.matches(':focus-within,:active')
  function rank(name,url){
   const title=name.toLowerCase()
   if(title===key)return 0
   if(title.startsWith(key))return 1
   if(title.includes(key))return 2
   const address=key.includes('://')?url:url?.replace(/^https?:\/\//i,'')
   return address?.toLowerCase().includes(key)?3:4
  }
  const eligible=score=>score<4&&(hits.length<3||score<hits[2].score)
  function add(name,url,kind,folder,path,score=rank(name,url)){
   if(!eligible(score))return
   if(!folder){
    if(!Core.web(url))return
    url=new URL(url).href
    const duplicate=hits.findIndex(hit=>hit.url===url)
    if(duplicate>=0){
     if(hits[duplicate].score<=score)return
     hits.splice(duplicate,1)
    }
   }
   hits.push({name,url,kind,folder,path,score})
   hits.sort((a,b)=>a.score-b.score)
   if(hits.length>3)hits.pop()
  }
  const profile=localStorage.getItem(storeKey+'.bookmarkSource')
  const sameProfile=item=>!item.bookmarkSource||item.bookmarkSource===profile
  const layout=state.layout
  if(Core.canView(state,layout)){
   // Yield during large imports. A newer query replaces the list and cancels this walk.
   const stack=state.pages.map(page=>({items:page.items,hidden:false,path:pageName(page)})).reverse()
   let count=0,start=performance.now()
   while(stack.length){
    const parent=stack.pop()
    for(const item of parent.items){
     const hidden=parent.hidden||Core.tileHidden(item,layout)
     if(item.items)stack.push({items:item.items,hidden,path:parent.path+' / '+item.name})
     if(hidden){
      if(item.bookmarkId&&sameProfile(item))excluded.add(item.bookmarkId)
      if(item.url)blockedUrls.add(new URL(item.url).href)
     }else if(item.items)add(item.name,null,'folder',item,parent.path)
     else add(item.name,item.url,'globe')
     if(++count%200===0&&performance.now()-start>3){
      await new Promise(resolve=>setTimeout(resolve,0))
      if(!current())return
      start=performance.now()
     }
    }
   }
  }
  function paint(){
   const rows=document.createDocumentFragment()
   for(const hit of hits){
    const {name,url,kind,folder,path}=hit
    const source=kind==='book'?'书签':Core.desktopFor(layout).name
    const host=url?new URL(url).host:''
    const label=name||host
    const detail=folder?path:host!==label?host:''
    const html=icon(folder?'folder':kind)+'<span>'+highlight(label)+'</span>'+
     (detail?'<small>'+highlight(detail)+'</small>':'')+'<em>'+source+'</em>'
    button(rows,'result localHit',html,()=>{
     hidePanel()
     if(!folder)location.assign(url)
     else if(kind==='book')openLibrary(false,null,folder.id)
     else locateDesktopFolder(folder,layout)
    }).title=folder?'打开文件夹 · '+[path,name].filter(Boolean).join(' / '):url
   }
   col.querySelectorAll('.localHit').forEach(row=>row.remove())
   col.prepend(rows)
  }
  if(hits.length)paint()
  if(!Platform.extension||!Core.active(state,'bookmarks')||!eligible(0))return
  // Search only after a short pause and only with an existing grant.
  await new Promise(resolve=>setTimeout(resolve,130))
  const api=Platform.api
  const valid=()=>current()&&Core.active(state,'bookmarks')
  try{
   if(!valid()||!await api.permissions.contains({permissions:['bookmarks']})||!valid())return
   const matches=await api.bookmarks.search(text)
   if(!valid())return
   for(const id of JSON.parse(localStorage.getItem(storeKey+'.hiddenBar')||'[]'))excluded.add(id)
   const parents=new Map()
   let count=0,start=performance.now()
   for(const node of matches){
    if(++count%200===0&&performance.now()-start>3){
     await new Promise(resolve=>setTimeout(resolve,0))
     if(!valid())return
     start=performance.now()
    }
    const folder=!node.url&&(!node.type||node.type==='folder')
    if(blockedUrls.has(node.url)||excluded.has(node.id))continue
    if(folder&&hits.some(hit=>hit.kind==='folder'&&sameProfile(hit.folder)&&
     hit.folder.bookmarkId===node.id&&hit.name===node.title))continue
    const score=rank(node.title,node.url)
    if(!eligible(score))continue
    // Resolve only matching folder paths, or ancestors needed to exclude hidden rows.
    const path=[]
    let parent=node.parentId
    while(parent&&(folder||excluded.size)&&!excluded.has(parent)){
     if(!parents.has(parent)){
      const [p]=await api.bookmarks.get(parent)
      if(!valid())return
      parents.set(parent,p)
     }
     const ancestor=parents.get(parent)
     if(folder&&ancestor.title)path.unshift(ancestor.title)
     parent=ancestor.parentId
    }
    if(excluded.has(parent))continue
    add(node.title,node.url,'book',folder?node:null,path.join(' / '),score)
    if(!eligible(0))break
   }
   if(hits.some(hit=>hit.kind==='book')&&valid())paint()
  }catch{/* Permission revoked or bookmark removed mid-query. */}
 }
 function renderWords(){
  const col=sug.querySelector('.wordList')
  if(!col)return
  col.replaceChildren(...col.querySelectorAll('.localHit'))
  if(!values.length){
   const note=document.createElement('p')
   note.textContent='没有更多联想，按回车直接搜索。'
   col.append(note)
  }
  for(const text of values){
   const line=document.createElement('div')
   line.className='wordLine'
   button(line,'result',icon('lens')+'<span>'+highlight(text)+'</span>',()=>{
    q.value=text;if(state.full)refreshActions();search()
   }).title=text
   button(line,'complete',icon('complete'),()=>fill(text),'补全为 '+text).title='填入搜索框'
   col.append(line)
  }
  sug.querySelector('.provider').textContent=credit+'联想'
 }
 function engines(list){
  for(const e of [{name:'浏览器默认搜索',id:'browser'},...(omniData?.engines||BASIC)]){
   button(list,'result',img(e)+'<span>'+esc(e.name)+'</span>',async()=>{
    if(e.id==='browser')return search('browser')
    const url=Core.query(e.url,word)
    if(!url)return msg('该入口的搜索模板不可用')
    hidePanel()
    if(omniData?.newTab)await Platform.open(url).catch(()=>msg('未能打开标签页'))
    else location.assign(url)
   })
  }
 }
 function groups(list){
  const targets=Object.fromEntries((omniData?.allEngines||[]).map(e=>[e.id,e]))
  const starter=omniData?.starterGroups?.length>0
  if(starter)list.setAttribute('aria-label','推荐搜索组')
  const defaults=['papers','research','coding','shopping','video','translate','datasets','git']
  const ranked=(starter?omniData.starterGroups:omniData?.groups||[]).map(group=>{
   const members=group.ids.map(id=>targets[id]||{id,name:id})
   const haystack=[group.name,...members.map(e=>e.name)].join(' ').toLowerCase()
   const priority=defaults.indexOf(group.id)
   const score=(word.length>=2&&haystack.includes(word.toLowerCase())?20:match?.test(haystack)?10:0)
    +(starter&&priority>=0?defaults.length-priority:0)
   return {group,members,score}
  }).sort((a,b)=>b.score-a.score)
  if(starter)ranked.length=Math.min(ranked.length,8)
  for(const {group,members} of ranked){
   const logos=members.slice(0,4).map(img).join('')
   const row=button(list,'result groupHit',icon(['book','globe','shopping','code','video','data','image'].includes(group.icon)&&Object.hasOwn(icons,group.icon)?group.icon:'group')+'<span>'+esc(group.name)+'</span><i>'+logos+'</i>',
    ()=>preview(group.name,members,targets))
   row.title=members.map(e=>e.name).join('、')
   if(starter)row.querySelector('span').insertAdjacentHTML('afterend','<small>预设</small>')
  }
  if(!ranked.length){
   const note=document.createElement('p')
   note.textContent=omniData?'还没有启用的搜索组。':'正在读取搜索组…'
   list.append(note)
  }
 }
 function change(id){
  if(tab!==id){
   cancel()
   tab=id
   render()
   schedule()
  }
  q.focus({preventScroll:true})
 }
 function render(){
  if(!available().includes(tab))return close()
  sug.innerHTML='<div class="choices"><div class="panelHead" role="group" aria-label="面板内容"></div><div class="resultList"></div><div class="panelFoot"></div></div>'
  const left=sug.firstElementChild,head=left.firstElementChild,foot=left.lastElementChild
  const list=left.querySelector('.resultList')
  for(const id of available()){
   const b=button(head,'tab',titles[id],()=>change(id))
   b.setAttribute('aria-pressed',String(tab===id))
   b.dataset.tab=id
  }
  button(head,'panelSettings',icon('sliders'),()=>settings('search'),'设置面板标签和高度').title='调整顺序、显示内容与高度'
  if(tab==='words'){
   list.classList.add('wordList')
   button(foot,'provider','',()=>settings('search')).title='更换联想来源或面板高度'
   renderWords()
   if(!Core.lite)localResults(list,word)
  }else if(tab==='engines'){
   engines(list)
   button(foot,'','管理引擎',()=>openOmni('favorites'))
  }else{
   groups(list)
   button(foot,'','管理搜索组',()=>openOmni('groups'))
   button(foot,'','浏览预设',()=>openOmni('presets'))
  }
  button(foot,'dismiss','收起 <kbd>Esc</kbd>',()=>{q.focus();close()})
  sug.hidden=false
  q.setAttribute('aria-expanded','true')
  fit()
 }
 function fit(){
  const bar=q.form.getBoundingClientRect()
  const needed=state.suggestRows*46+96
  const down=innerHeight-bar.bottom-21,up=bar.top-21
  const above=down<needed&&up>down
  sug.classList.toggle('up',above)
  sug.style.height=Math.max(0,Math.min(needed,above?up:down))+'px'
 }
 function keydown(e){
  if(e.altKey||e.metaKey||e.ctrlKey)return
  const input=e.target===q,cell=e.target.closest('.result'),label=e.target.closest('.tab')
  if(!input&&!cell&&!label)return
  const items=[...sug.querySelectorAll('.result')]
  const i=items.indexOf(cell)
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
   e.preventDefault()
   const index=!cell&&e.key==='ArrowUp'?items.length-1:i+(e.key==='ArrowDown'?1:-1)
   ;(items[index]||q).focus()
  }else if(!input&&['ArrowLeft','ArrowRight'].includes(e.key)){
   const ids=available()
   e.preventDefault()
   change(ids[(ids.indexOf(tab)+(e.key==='ArrowRight'?1:-1)+ids.length)%ids.length])
   sug.querySelector(label?'.tab[aria-pressed=true]':'.result')?.focus()
  }else if(cell&&e.key==='Tab'&&!e.shiftKey&&cell.nextElementSibling?.classList.contains('complete')){
   e.preventDefault()
   cell.nextElementSibling.click()
  }
 }
 Object.assign(icons,{
  grip:'M9 5h.1M15 5h.1M9 12h.1M15 12h.1M9 19h.1M15 19h.1',
  code:'m7 6-6 6 6 6m10-12 6 6-6 6M14 3l-4 18',
  shopping:'M4 7h16l1 14H3Zm4 2V6a4 4 0 1 1 8 0v3',
  video:'M3 5h18v14H3ZM10 9l5 3-5 3Z',
  data:'M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0'
 })
 icons.complete='M18 18 6 6m0 10V6h10'
 window.addEventListener('resize',()=>{if(!sug.hidden)fit()})
 return {show,close,keydown,preferences,bindPreferences,composing:false,
  refreshOmni(){if(!sug.hidden&&state.omni&&tab!=='words'&&!sug.contains(document.activeElement))render()}}
})()
