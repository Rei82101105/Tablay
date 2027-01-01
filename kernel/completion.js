// Permission and consent are separate. Neither a backup nor another origin can grant consent.
const Completion=(()=>{
 const labels={bing:'Bing',local:'仅本地',baidu:'百度',google:'Google'}
 const endpoints={
  bing:'https://api.bing.com/qsonhs.aspx?mkt=zh-CN&q=',
  baidu:'https://suggestion.baidu.com/su?ie=utf-8&oe=utf-8&action=opensearch&wd=',
  google:'https://suggestqueries.google.com/complete/search?client=firefox&hl=zh-CN&q='
 }
 // A configuration import must not silently enable transmission of typed text.
 const consent='tablay.suggestions.provider'
 const access=id=>({origins:[new URL(endpoints[id]).origin+'/*']})
 // Keep the installation default separate from explicit provider choices.
 // Never infer it from a saved setting, imported backup or broad host grant.
 function firstRun(){
  if(!Platform.extension){state.suggestSource='local';return}
  if(state.suggestSource==='bing')localStorage.setItem(consent,'default:bing')
 }
 function restorePlan(next){
  const id=next.suggestSource
  if(!Platform.extension||!Object.hasOwn(endpoints,id))return
  // No consent prompt for an imported opt-out. The restore transaction
  // also drops its dormant provider, even if this device once allowed it.
  if(!next.basicSuggestions)return {checked:false}
  let previous
  return {label:'将输入的关键词发送给 '+labels[id]+'，获取联想词',access:access(id),checked:source()===id,
   commit(){
    previous=localStorage.getItem(consent)
    localStorage.setItem(consent,id)
   },
   undo(){
    if(previous===undefined||localStorage.getItem(consent)!==id)return
    if(previous===null)localStorage.removeItem(consent)
    else localStorage.setItem(consent,previous)
   }}
 }
 function configured(){
  const id=state.suggestSource
  if(!Platform.extension||!Object.hasOwn(endpoints,id))return 'local'
  try{
   const grant=localStorage.getItem(consent)
   return grant===id||id==='bing'&&grant==='default:bing'?id:'local'
  }catch{return 'local'}
 }
 // Check the same preference before scheduling, after permission lookup,
 // and before displaying any late results.
 const source=()=>ready&&state.basicSuggestions?configured():'local'
 function description(){
  const id=configured()
  if(!state.basicSuggestions)return '已关闭，输入时不发送关键词。'+
   (id==='local'?'开启后仅使用本地联想。':'开启后会将关键词发送给 '+labels[id]+'。')
  return id==='local'?'仅本地联想，输入时不发送关键词。':'输入时会将关键词发送给 '+labels[id]+' 获取联想。'
 }
 function refreshDescription(){
  for(const note of document.querySelectorAll('.suggestionStatus'))note.textContent=description()
 }
 function setEnabled(on){
  state.basicSuggestions=on
  if(!on)cancel()
  refreshDescription()
 }
 function preferences(showSource=true,localMatches=false){
  return '<div class="sectionTitle">搜索面板</div><div class="surface">'+
   row('搜索联想','<span class="suggestionStatus">'+description()+'</span>'+
    (localMatches?'关闭后仍可查找本地网站和书签。':''),toggle('basicSuggestions','搜索联想'))+
   (showSource?row('联想词来源',Platform.extension?'选「仅本地」可保留词语补全。在线来源不可用时自动使用本地联想。':'仅使用本地联想。安装浏览器扩展后可选择在线来源。',
    '<select id="suggestSource" aria-label="联想词来源">'+Object.entries(labels).map(([id,name])=>
     '<option value="'+id+'" '+(!Platform.extension&&endpoints[id]?'disabled':'')+'>'+name+(endpoints[id]?' · 在线':'')+'</option>').join('')+'</select>'):'')+
   row('面板高度','',
    '<select id="suggestRows" aria-label="面板高度"><option value="auto">自适应</option><option value="4">最多 4 行</option><option value="6">最多 6 行</option><option value="8">最多 8 行</option></select>')+'</div>'
 }
 function bindPreferences(){
  const field=$('#suggestSource'),rows=$('#suggestRows')
  const height=()=>state.fitSuggestions?'auto':state.suggestRows
  rows.value=height()
  rows.onchange=()=>{
   const previous={suggestRows:state.suggestRows,fitSuggestions:state.fitSuggestions}
   state.fitSuggestions=rows.value==='auto'
   if(!state.fitSuggestions)state.suggestRows=Number(rows.value)
   if(!save()){Object.assign(state,previous);rows.value=height()}
  }
  if(!field)return
  field.value=configured()
  field.onchange=async()=>{
   const owner=state
   const id=field.value
   field.disabled=true
   try{
    if(endpoints[id]&&!await Platform.api.permissions.request(access(id))){
     statusText('未授权，保留原来的联想设置',true)
     return
    }
    if(!field.isConnected||owner!==state)return
    cancel()
    const previous=state.suggestSource
    const grant=localStorage.getItem(consent)
    if(endpoints[id])localStorage.setItem(consent,id)
    else localStorage.removeItem(consent)
    state.suggestSource=id
    if(!save()){
     state.suggestSource=previous
     if(grant===null)localStorage.removeItem(consent)
     else localStorage.setItem(consent,grant)
    }
   }catch{statusText('无法启用在线联想，请检查网站权限',true)}
   finally{field.disabled=false;field.value=configured();refreshDescription()}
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
  [/^(?:github|gitlab)\b/i,'官网 登录 仓库 开源项目 使用教程 下载 文档 代码搜索','编程|开发|开源|代码'],
  [/^ff14\b/i,'官网 攻略 职业 副本 下载 版本更新 配装 地图','游戏|视频'],
  [/^fflogs\b/i,'官网 中文版 上传教程 排名 查询 注册 使用方法 下载','游戏|视频'],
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
  // Keep distinct completions for ambiguous prefixes. Don't fill the whole
  // panel with the first dictionary hit or repeat a suffix already typed.
  const topic=text=>subjects.find(([pattern])=>pattern.test(text))
  const exact=topic(word)
  const heads=!exact&&key.length>1&&list.size?[...list.values()]:[word]
  const standard='是什么 官网 最新消息 百科 相关视频 图片 英文 相关资料 介绍 教程'
  const topics=heads.map(head=>{
   const category=exact||topic(head)
   const phrases=((category?.[1]||'')+' '+standard).trim().split(' ')
   return {head,category,phrases:phrases.filter(phrase=>!head.toLowerCase().endsWith(phrase.toLowerCase()))}
  })
  const cap=Math.max(8,Math.min(12,list.size+8))
  for(let i=0;i<topics[0].phrases.length&&list.size<cap;i++){
   for(const {head,phrases} of topics){
    if(phrases[i])add(head+' '+phrases[i])
    if(list.size>=cap)break
   }
  }
  const category=topics[0].category
  return {values:[...list.values()],match:category&&new RegExp(category[2])}
 }
 let timer,request
 function cancel(){
  clearTimeout(timer)
  request?.abort()
  request=null
 }
 async function remote(id,text,update){
  const permissions=Platform.api?.permissions
  if(!permissions)return
  const controller=new AbortController()
  request=controller
  const current=()=>request===controller&&!controller.signal.aborted&&source()===id&&
   q.value.trim()===text&&document.activeElement===q
  // A pending contains() can still return the grant it saw before removal.
  // Invalidate this lookup only, including a response held under the pointer.
  const revoked=({origins})=>{
   if(!origins?.length)return
   const host=new URL(endpoints[id]).hostname
   if(origins.some(pattern=>{
    if(pattern==='<all_urls>')return true
    const name=/^(?:https|\*):\/\/([^/]+)/.exec(pattern)?.[1]
    return name==='*'||name===host||name?.startsWith('*.')&&
     (host===name.slice(2)||host.endsWith(name.slice(1)))
   }))controller.abort()
  }
  const stop=setTimeout(()=>controller.abort(),2200)
  function finish(){
   clearTimeout(stop)
   if(request===controller)request=null
   permissions.onRemoved?.removeListener(revoked)
  }
  // A stalled permission lookup or response may never reach finally.
  controller.signal.onabort=finish
  try{
   permissions.onRemoved?.addListener(revoked)
   if(!await permissions.contains(access(id))||!current())return
   const response=await fetch(endpoints[id]+encodeURIComponent(text),{
    credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',signal:controller.signal
   })
   if(!response.ok)throw Error()
   const data=await response.json()
   // Bing's OpenSearch endpoint can return 204 in Edge. Its JSON endpoint
   // separates suggestions into groups. Use only their text, never the URLs.
   const words=id==='bing'?data?.AS?.Results?.flatMap(group=>
    Array.isArray(group?.Suggests)?group.Suggests.map(hit=>hit?.Txt):[]):data?.[1]
   if(!Array.isArray(words))return
   const hits=[],seen=new Set([text.toLowerCase()])
   for(const value of words){
    if(typeof value!=='string')continue
    const hit=value.trim(),key=hit.toLowerCase()
    if(!hit||hit.length>q.maxLength||seen.has(key))continue
    hits.push(hit)
    seen.add(key)
    if(hits.length===12)break
   }
   if(hits.length&&current()){
    clearTimeout(stop)
    await update(hits,current)
   }
  }catch{/* Keep the already rendered local completions. */}
  finally{if(!controller.signal.aborted)finish()}
 }
 function schedule(text,update){
  cancel()
  const id=source()
  // Do not send pasted URLs, e-mail addresses or long passages for completion.
  if(Platform.extension&&endpoints[id]&&text.length<=120&&!/[:/\\@]/.test(text)){
   timer=setTimeout(()=>remote(id,text,update),220)
  }
 }
 return {local,cancel,schedule,preferences,bindPreferences,description,setEnabled,restorePlan,firstRun}
})()
