// Permission and consent are separate. Neither a backup nor another origin can grant consent.
const Completion=(()=>{
 const labels={local:'本地',bing:'必应',baidu:'百度',google:'Google'}
 const endpoints={
  bing:'https://api.bing.com/osjson.aspx?market=zh-CN&query=',
  baidu:'https://suggestion.baidu.com/su?ie=utf-8&oe=utf-8&action=opensearch&wd=',
  google:'https://suggestqueries.google.com/complete/search?client=firefox&hl=zh-CN&q='
 }
 // A configuration import must not silently enable transmission of typed text.
 const consent='tablay.suggestions.provider'
 const access=id=>({origins:[new URL(endpoints[id]).origin+'/*']})
 function source(){
  const id=state.suggestSource
  if(!Platform.extension||!Object.hasOwn(endpoints,id))return 'local'
  try{return localStorage.getItem(consent)===id?id:'local'}catch{return 'local'}
 }
 function preferences(enabled=state.basicSuggestions,showSource=true){
  return '<div class="sectionTitle">搜索面板</div><div class="surface">'+
   row('搜索联想','',toggle('basicSuggestions','搜索联想',enabled))+
   (showSource?row('联想词来源',Platform.extension?'选择在线来源后，输入的关键词会发给对应的搜索引擎。':'仅使用本地联想。安装浏览器扩展后可选择在线来源。',
    '<select id="suggestSource" aria-label="联想词来源">'+Object.entries(labels).map(([id,name])=>
     '<option value="'+id+'" '+(!Platform.extension&&endpoints[id]?'disabled':'')+'>'+name+(endpoints[id]?' · 在线':'')+'</option>').join('')+'</select>'):'')+
   row('面板高度','',
    '<select id="suggestRows" aria-label="面板高度"><option value="4">紧凑 · 4 行</option><option value="6">适中 · 6 行</option><option value="8">宽松 · 8 行</option></select>')+'</div>'
 }
 function bindPreferences(){
  const field=$('#suggestSource'),rows=$('#suggestRows')
  rows.value=state.suggestRows
  rows.onchange=()=>{
   const previous=state.suggestRows
   state.suggestRows=Number(rows.value)
   if(!save()){state.suggestRows=previous;rows.value=previous}
  }
  if(!field)return
  field.value=source()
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
 let timer,request
 function cancel(){
  clearTimeout(timer)
  request?.abort()
  request=null
 }
 async function remote(id,text,update){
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
   if(request===controller&&!controller.signal.aborted&&source()===id&&hits.length&&
      q.value.trim()===text&&document.activeElement===q)update(hits,labels[id])
  }catch{/* Keep the already rendered local completions. */}
  finally{
   clearTimeout(stop)
   if(request===controller)request=null
  }
 }
 function schedule(text,update){
  cancel()
  const id=source()
  // Do not send pasted URLs, e-mail addresses or long passages for completion.
  if(Platform.extension&&endpoints[id]&&text.length<=120&&!/[:/\\@]/.test(text)){
   timer=setTimeout(()=>remote(id,text,update),220)
  }
 }
 return {local,cancel,schedule,preferences,bindPreferences}
})()
