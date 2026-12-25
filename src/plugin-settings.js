function tick(){
 const t=new Date(),pad=n=>String(n).padStart(2,'0')
 const digits=[state.use24?t.getHours():t.getHours()%12||12,t.getMinutes()]
 if(state.seconds)digits.push(t.getSeconds())
 const clock=digits.map(pad).join(':')
 const time=$('time')
 const changed=time.dataset.value!==clock||time.dataset.mode!==String(state.use24)
 if(changed){
  time.dataset.value=clock
  time.dataset.mode=state.use24
  time.textContent=clock
  if(!state.use24){
   const am=document.createElement('sup')
   am.textContent=t.getHours()<12?'AM':'PM'
   time.append(am)
  }
 }
 const date=(t.getMonth()+1)+'月'+t.getDate()+'日'+'　星期'+'日一二三四五六'[t.getDay()]
 const newDay=$('#date').textContent!==date
 if(newDay)$('#date').textContent=date
 return changed||newDay
}

const moduleHandlers={
 omni:{settings:omniPage,sync:syncOmni,target:'preferences',paths:[['标签顺序','#suggestTabs input'],['网页侧栏','#omniSidebar'],['输入关键词后点击图标','[name=desktopSearch]:checked','用桌面图标搜索 站内搜索 打开网站']]},
 wallpaper:{settings:wallpaperPage,sync:Wallpaper.sync,paths:Wallpaper.paths},
 music:{settings:musicPage,sync:syncMusic},
 full:{settings:shortcutPage,render:renderPhone},
 directory:{settings:directoryPage,render:renderNavigation},
 bookmarks:{settings:bookmarkPage},
 clock:{settings:clockPage,sync:syncClock}
}
function clockPage(el){
 const style=state.full?state.desktopStyle:state.minimal
 function font(id,label){
  const value=style[id+'Font'],family=style[id+'Family']
  const options=Object.entries(Core.fontNames).map(([key,name])=>'<option value="'+key+'" '+(key===value?'selected':'')+'>'+name+'</option>').join('')
  return row(label+'字体','','<div class="clockFont"><select id="'+id+'Font" aria-label="'+label+'字体">'+options+'</select>'+
   '<input class="field" id="'+id+'Family" maxlength="80" aria-label="'+label+'本机字体名称" placeholder="输入字体名称" value="'+esc(family)+'" '+(value==='custom'?'':'hidden')+'></div>')
 }
 el.innerHTML='<div class="surface">'+
 flagRow('clock','显示时钟').replace('data-toggle','data-only data-toggle')+
 flagRow('date','显示日期')+choiceRow('use24','时间制式',{'12 小时制':false,'24 小时制':true})+flagRow('seconds','显示秒数')+
 font('time','时间')+font('date','日期')+'</div>'
 for(const id of ['time','date']){
  const select=el.querySelector('#'+id+'Font'),field=el.querySelector('#'+id+'Family')
  select.onchange=()=>{
   style[id+'Font']=select.value
   field.hidden=select.value!=='custom'
   if(!draw())renderStudio()
  }
  field.onchange=()=>{
   if(!Core.validFamily(field.value)){
    field.value=style[id+'Family']
    return statusText('请填写字体名称',true)
   }
   style[id+'Family']=field.value
   if(!draw())renderStudio()
  }
 }
}
function gridSetting(){
 const toggleRow=choiceRow('limitWidth','区域宽度',{居中限宽:true,适应屏幕:false})+
  choiceRow('snapGrid','排列方式',{对齐网格:true,自由摆放:false})
 if(!state.snapGrid)return toggleRow
 function dimension(id,label,min,max){
  const choices=Array.from({length:max-min+1},(_,i)=>'<option value="'+(i+min)+'">'+(i+min)+'</option>')
  return '<label>'+label+'<select id="'+id+'" aria-label="网格'+label+'" aria-describedby="gridSummary">'+
   '<option value="0">自动</option>'+choices.join('')+'</select></label>'
 }
 return toggleRow+'<div id="gridControls">'+
  '<div class="gridInfo"><div class="gridScreen" aria-hidden="true"><div id="gridDiagram"></div></div>'+
  '<div id="gridSummary" role="status"><b></b><p id="gridLimit" hidden></p></div></div>'+
  '<div class="gridDimensions"><label>图标间距<select id="iconSpacing" aria-label="图标间距">'+
  '<option value="compact">紧凑</option><option value="balanced">适中</option><option value="wide">宽松</option></select></label>'+
  dimension('gridColumns','列数',4,16)+dimension('gridRows','行数',3,10)+'</div></div>'
}
function refreshGridSummary(){
 const diagram=content.querySelector('#gridDiagram')
 if(!diagram)return
 const grid=desktopGrid()
 const {cols,rows}=grid
 const {capacity,blocked}=DeskGrid.forPart(grid,currentPart())
 const summary=content.querySelector('#gridSummary')
 summary.querySelector('b').textContent=cols+' × '+rows
 const note=summary.querySelector('#gridLimit')
 note.hidden=capacity>0&&!(state.gridColumns>cols||state.gridRows>rows)
 note.textContent=note.hidden?'':capacity?'空间不足，已临时缩减行列。':'空间不足，请放大窗口或移开组件。'
 diagram.style.setProperty('--inset',Math.max(0,50-50*grid.width/innerWidth)+'%')
 diagram.style.gridTemplateColumns='repeat('+cols+',1fr)'
 diagram.innerHTML=Array.from({length:cols*rows},(_,i)=>blocked.has(i)?'<i class="reserved"></i>':'<i></i>').join('')
}
window.addEventListener('resize',refreshGridSummary)
// Reserve the cells users can currently see before removing or inserting a tile.
// Keep manual anchors from other window shapes so resizing back restores them.
function freezeVisibleCells(parent,grid){
 if(!state.snapGrid||!state.pages.includes(parent)||(!grid&&state.layout!=='tablet'))return
 const m=grid||desktopGrid(undefined,parent)
 if(!m.capacity)return
 const visible=parent.items.filter(item=>!Core.tileHidden(item,'tablet'))
 const cells=DeskGrid.partition(m,visible)[0].cells
 for(const [item,n] of cells){
  if(!item.anchor)pinToCell(item,m,n)
  else item.slot=DeskGrid.slotOf(m,n)
 }
 return new Set(cells.values())
}
function restoreTiles(entries,layout=state.layout){
 const grids=new Map(),occupied=new Map()
 for(const {parent,item} of entries){
  if(!state.pages.includes(parent)&&state.snapGrid&&item.slot!=null){
   // A folder has no page breaks. Keep visible siblings in their existing slots.
   if(!occupied.has(parent))occupied.set(parent,new Set(parent.items.filter(x=>!Core.tileHidden(x,layout)).map(x=>x.slot)))
   const used=occupied.get(parent)
   const origin=item.slot
   for(let d=1;used.has(item.slot);d++)item.slot=origin>=d&&!used.has(origin-d)?origin-d:origin+d
   used.add(item.slot)
  }else if(layout==='tablet'&&state.snapGrid&&state.pages.includes(parent)){
   if(!grids.has(parent))grids.set(parent,desktopGrid(undefined,parent))
   const grid=grids.get(parent)
   if(!grid.capacity){Core.setTileHidden(item,layout,false);continue}
   if(!occupied.has(parent))occupied.set(parent,freezeVisibleCells(parent,grid))
   const used=occupied.get(parent)
   const {size,cols,rows}=grid
   const slot=item.slot??0
   const origin=item.anchor?.[0]===cols&&item.anchor[1]===rows?item.anchor[2]:
    DeskGrid.cellAt(grid,slot)
   let base=Math.floor(origin/size)*size
   let best,distance=Infinity
   while(best===undefined){
    for(const n of DeskGrid.forPart(grid,base/size).available){
     if(used.has(base+n))continue
     const d=(n%cols-origin%cols)**2+(Math.floor(n/cols)-Math.floor(origin%size/cols))**2
     if(d<distance){distance=d;best=base+n}
    }
    base+=size
   }
   pinToCell(item,grid,best)
   used.add(best)
  }
  Core.setTileHidden(item,layout,false)
 }
}
function hasHiddenItem(parent,layout){
 return parent.items.some(item=>Core.tileHidden(item,layout)||item.items&&hasHiddenItem(item,layout))
}
function hiddenLayout(layout){
 // The inactive layout has folder metadata but only IDs for leaf nodes.
 // Editing its visibility must not rewrite positions in the active layout.
 if(state.otherDesktop?.layout!==layout)return state.pages
 const sites=new Map()
 function index(x){if(x.items)x.items.forEach(index);else sites.set(x.uid,x)}
 state.pages.forEach(index)
 function materialize(x){
  return x.items?{...x,items:x.items.map(materialize).filter(Boolean)}:sites.get(x.uid)
 }
 return state.otherDesktop.pages.map(materialize)
}
function hiddenManager(layout){
 const trigger=$('#unhide'),panel=$('#hiddenPanel'),filter=$('#hiddenFilter'),list=$('#hiddenItems')
 const all=$('#restoreAll'),undo=$('#undoRestore')
 let entries=[],revert
 function collect(parent,path){
  for(const item of parent.items){
   if(Core.tileHidden(item,layout))entries.push({parent,item,path:path+' · '+(layout==='tablet'?'手机桌面':'网页导航')})
   if(item.items)collect(item,path+' › '+item.name)
  }
 }
 function refresh(){
  entries=[]
  const pages=hiddenLayout(layout)
  let number=0
  for(const page of pages)collect(page,page.toolbar?'收藏夹栏副本':'第 '+(++number)+' 页')
  trigger.textContent='管理 ('+entries.length+')'
  trigger.closest('.prefRow').hidden=!entries.length&&!revert
  all.disabled=!entries.length
  undo.hidden=!revert
  if(!panel.hidden)show()
 }
 function restore(items){
  const before=snapshot()
  const other=state.otherDesktop?.layout===layout
  const backup=other&&structuredClone(state.otherDesktop)
  if(other){
   const ids=new Set(items.map(entry=>entry.item.uid))
   function reveal(node){
    if(ids.has(node.uid))Core.setTileHidden(node,layout,false)
    node.items?.forEach(reveal)
   }
   state.otherDesktop.pages.forEach(reveal)
   for(const {item} of items)if(!item.items)Core.setTileHidden(item,layout,false)
  }else restoreTiles(items,layout)
  if(draw()){
   revert=()=>{before();if(backup)state.otherDesktop=backup}
   refreshGridSummary()
  }
  refresh()
 }
 function show(){
  const word=filter.value.trim().toLowerCase()
  list.replaceChildren()
  for(const entry of entries){
   const {item,path}=entry
   if(!(item.name+' '+path).toLowerCase().includes(word))continue
   const line=document.createElement('div')
   line.className='prefRow'
   line.innerHTML='<div><b>'+esc(item.name)+'</b><p>'+esc(path)+'</p></div><button class="soft">恢复</button>'
   const b=line.querySelector('button')
   b.setAttribute('aria-label','恢复'+item.name)
   b.onclick=()=>restore([entry])
   list.append(line)
  }
  if(!list.childElementCount)list.textContent=entries.length?'没有匹配的隐藏项':'没有隐藏项'
 }
 trigger.onclick=()=>{
  panel.hidden=!panel.hidden
  trigger.setAttribute('aria-expanded',!panel.hidden)
  if(!panel.hidden){show();filter.focus()}
 }
 filter.oninput=show
 all.onclick=()=>restore(entries)
 undo.onclick=()=>{
  revert()
  if(draw()){revert=null;refreshGridSummary()}
  refresh()
 }
 refresh()
}
function hiddenControls(){
 return row('隐藏项','','<button id="unhide" title="管理隐藏项" class="soft" aria-expanded="false" aria-controls="hiddenPanel"></button>')+
 '<div id="hiddenPanel" hidden><div class="line"><input id="hiddenFilter" type="search" aria-label="查找隐藏项" placeholder="搜索名称或文件夹">'+
 '<button id="undoRestore" class="soft" hidden>撤销恢复</button><button id="restoreAll" class="soft">全部恢复</button></div><div id="hiddenItems"></div></div>'
}
function shortcutPage(el){
 el.innerHTML='<div class="surface" role="group" aria-label="桌面翻页">'+
 choiceRow('horizontal','翻页方向',{左右翻页:true,上下翻页:false})+
 (state.horizontal?'':choiceRow('dotsLeft','分页圆点位置',{左侧:true,右侧:false}))+'</div>'+
 '<div class="surface" role="group" aria-label="图标与网格">'+gridSetting()+
 choiceRow('iconStyle','图标风格',Core.iconStyles)+
 flagRow('showLabels','显示图标名称')+choiceRow('large','图标大小',{标准:false,放大:true})+hiddenControls()+(privateHost?flagRow('allowRepeats','允许重复网址'):'')+'</div>'
 if(!privateHost){
  icons.lock??='M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3'
  el.lastElementChild.insertAdjacentHTML('beforeend',row('隐私空间','',
   '<button type="button" id="openPrivateSpace" class="soft" aria-label="打开隐私空间" title="打开隐私空间">'+icon('lock')+'</button>'))
  el.querySelector('#openPrivateSpace').onclick=()=>PrivacySpace.request()
 }
 hiddenManager('tablet')
}
function directoryPage(el){
 el.innerHTML='<div class="surface">'+
 choiceRow('directoryStyle','导航布局',Core.directoryStyles)+
 row('导航宽度','', '<input type="range" id="navWidth" aria-label="导航宽度" min="320" max="'+Math.max(320,innerWidth-32)+'" value="'+(state.directoryWidth||1050)+'"><output id="navWidthValue"></output><button class="soft" id="resetNavWidth">重置</button>')+
 hiddenControls()+'</div>'
 const width=$('#navWidth'),label=$('#navWidthValue')
 label.textContent=state.directoryWidth?width.value+' px':'自动'
 width.oninput=()=>label.textContent=width.value+' px'
 $('#resetNavWidth').disabled=!state.directoryWidth
 width.onchange=()=>{state.directoryWidth=Number(width.value);$('#resetNavWidth').disabled=false;draw()}
 $('#resetNavWidth').onclick=()=>{delete state.directoryWidth;draw();renderStudio()}
 hiddenManager('directory')
}
let playerReady
function loadPlayer(){
 if(!playerReady)playerReady=new Promise((resolve,reject)=>{
  const script=document.createElement('script')
  script.src='music.js'
  script.onload=()=>resolve(window.TablayMusic)
  script.onerror=()=>{playerReady=null;reject(Error('无法加载音乐模块'))}
  document.head.append(script)
 })
 return playerReady
}
async function musicPage(el){
 try{
  const player=await loadPlayer()
  if(el.isConnected)player.settings(el)
 }catch{el.textContent='音乐模块未能加载，请重新打开此页。'}
}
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
 return '<div class="prefRow"><div><b>在网页上显示侧栏</b><p id="sidebarNote"></p></div>'+
  '<input type="checkbox" role="switch" aria-label="网页侧栏" id="omniSidebar" disabled></div>'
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
 $('#sidebarNote').textContent=!TablayOmni.canSidebar?'当前环境仅支持新标签页搜索。':
  state.omni?'开启需授权访问网站。':'请先启用 OmniSearch。'
 if(TablayOmni.canSidebar&&state.omni){
  TablayOmni.sidebar().then(on=>{if(state.omni){control.checked=on;control.disabled=false}}).catch(()=>statusText('读取侧栏状态失败',true))
  control.onchange=async()=>{
   control.disabled=true
   const wanted=control.checked
   try{
    control.checked=await TablayOmni.setSidebar(wanted)
    if(wanted!==control.checked)statusText('未获授权，网页侧栏仍已关闭',true)
    else statusText('已保存')
   }catch{control.checked=!wanted;statusText('未能修改侧栏设置',true)}
   control.disabled=false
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
let clockTimer
function syncClock(on){
 if(on&&!clockTimer){
  clockTimer=setInterval(()=>{
   if(!tick())return
   DesktopWidgets.clocks()
   Minimal.apply()
   if(state.full&&state.snapGrid&&state.layout==='tablet')scheduleDeskLayout()
  },1000)
 }else if(!on&&clockTimer){
  clearInterval(clockTimer)
  clockTimer=null
 }
}
function syncOmni(on,present){
 if(!on)omniData=null
 TablayOmni.enable(on,present).then(refreshOmni).catch(()=>statusText('未能加载增强搜索',true))
}
function syncMusic(on,present){
 if(!present)window.TablayMusic?.dispose()
 else if(on)loadPlayer().then(player=>player.sync(enabled('music'))).catch(()=>statusText('无法加载音乐模块，请刷新重试',true))
 else window.TablayMusic?.sync(false)
}
