async function openOmni(key){
 try{await TablayOmni.open(key,q.value)}
 catch{statusText('OmniSearch 加载失败，请刷新重试',true)}
}
function drawOmniTabs(){
  function button(parent,style,html,click,label){
   const b=document.createElement('button')
   b.className=style;b.type='button'
   b.innerHTML=html;b.onclick=click;b.setAttribute('aria-label',label)
   parent.append(b)
   return b
  }
  const titles={words:'搜索联想',engines:'常用引擎',groups:'搜索组'}
  const root=$('#suggestTabs')
  let dragging
  root.replaceChildren()
  function reorder(id,to,direction){
   const from=state.suggestTabs.indexOf(id)
   if(from<0||from===to||to<0||to>=state.suggestTabs.length)return
   state.suggestTabs.splice(from,1)
   state.suggestTabs.splice(to,0,id)
   save();drawOmniTabs()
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
   control.checked=Suggestions.tabVisible(id)
   control.onchange=()=>{
    state.hiddenTabs=state.hiddenTabs.filter(key=>key!==id)
    if(!control.checked)state.hiddenTabs.push(id)
    else if(id==='words')state.basicSuggestions=true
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
function sidebarSetting(){
 return '<label class="prefRow"><span><b>在网页上显示侧栏</b><small id="sidebarNote"></small></span>'+
  '<input type="checkbox" role="switch" aria-label="在网页上显示侧栏" aria-describedby="sidebarNote" id="omniSidebar" disabled></label>'
}
async function omniPage(el,target,keyword){
 try{
  await TablayOmni.mount(el,target,keyword)
  const host=el.querySelector('#tablay-omnisearch')
  if(!host||host.querySelector('#omniSidebar'))return
  host.innerHTML=sidebarSetting()+
   (hasDesktop()?choiceRow('desktopSearch','输入关键词后点击图标',{照常打开:false,站内搜索:true}):'')+
   '<div class="tabIntro"><b>标签顺序</b></div><div id="suggestTabs"></div>'
  drawOmniTabs()
  for(const input of host.querySelectorAll('[name=desktopSearch]'))input.onchange=()=>{
   state.desktopSearch=input.value==='1'
   if(!applyPreference('desktopSearch'))renderStudio()
  }
  updateSidebar()
 }catch{
  el.textContent='OmniSearch 加载失败，请刷新重试。'
 }
}
function updateSidebar(){
 const control=$('#omniSidebar')
 if(!control)return
 control.disabled=true
 control.checked=false
 $('#sidebarNote').textContent=!TablayOmni.canSidebar?'此版本仅支持在新标签页中搜索。':
  state.omni?'显示侧栏需要你允许扩展访问网站。':'请先启用 OmniSearch。'
 if(TablayOmni.canSidebar&&state.omni){
  TablayOmni.sidebar().then(on=>{if(state.omni){control.checked=on;control.disabled=false}}).catch(()=>statusText('读取侧栏状态失败',true))
  control.onchange=async()=>{
   const focused=document.activeElement===control
   control.disabled=true
   const wanted=control.checked
   try{
    control.checked=await TablayOmni.setSidebar(wanted)
    if(wanted!==control.checked)statusText('未获授权，网页侧栏仍已关闭',true)
    else statusText('已保存')
   }catch{control.checked=!wanted;statusText('未能修改侧栏设置',true)}
   control.disabled=false
   if(focused&&document.activeElement===document.body&&control.isConnected)control.focus({preventScroll:true})
  }
 }
}
async function refreshOmni(){
 if(!state.omni)return
 try{
  const data=await TablayOmni.get()
  if(!state.omni||!data)return
  omniData=data
  if(!sug.hidden)Suggestions.refreshOmni()
 }catch{statusText('无法读取增强搜索设置',true)}
}
if(!Core.via)window.addEventListener('tablay-omni-change',refreshOmni)
function syncOmni(on,present){
 if(!on)omniData=null
 return TablayOmni.enable(on,present).then(refreshOmni).catch(()=>statusText('未能加载增强搜索',true))
}
registerPlugin('omni',{settings:omniPage,sync:syncOmni,target:'preferences',paths:[['标签顺序','#suggestTabs input'],['网页侧栏','#omniSidebar'],['输入关键词后点击图标','[name=desktopSearch]','用桌面图标搜索 站内搜索 打开网站']]})
