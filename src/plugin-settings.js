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
 omni:{settings:omniPage,sync:syncOmni},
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
 el.innerHTML='<div class="sectionTitle">时间显示</div><div class="surface">'+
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
 const toggleRow=choiceRow('limitWidth','图标区域宽度',{居中限宽:true,适应屏幕:false})+
  choiceRow('snapGrid','图标排列',{对齐网格:true,自由摆放:false})
 if(!state.snapGrid)return toggleRow
 function dimension(id,label,min,max){
  const choices=Array.from({length:max-min+1},(_,i)=>'<option value="'+(i+min)+'">'+(i+min)+'</option>')
  return '<label>'+label+'<select id="'+id+'" aria-label="网格'+label+'" aria-describedby="gridSummary">'+
   '<option value="0">自动</option>'+choices.join('')+'</select></label>'
 }
 return toggleRow+'<div id="gridControls">'+
  '<div class="gridInfo"><div class="gridScreen" aria-hidden="true"><div id="gridDiagram"></div></div>'+
  '<div id="gridSummary" role="status"><b></b><p></p><p id="gridLimit" hidden></p></div></div>'+
  '<div class="gridDimensions"><label>图标间距<select id="iconSpacing" aria-label="图标间距">'+
  '<option value="compact">紧凑</option><option value="balanced">适中</option><option value="wide">宽松</option></select></label>'+
  dimension('gridColumns','列数',4,16)+dimension('gridRows','行数',3,10)+'</div></div>'
}
function refreshGridSummary(){
 const diagram=content.querySelector('#gridDiagram')
 if(!diagram)return
 const grid=desktopGrid()
 const {cols,rows}=grid
 const sheets=DeskGrid.partition(grid,current().items.filter(item=>!Core.tileHidden(item,'tablet')))
 const part=currentPart()
 const index=Math.max(0,sheets.findIndex(sheet=>sheet.part===part))
 const {capacity,blocked}=sheets[index]||grid
 const used=sheets[index]?.items.length||0
 const summary=content.querySelector('#gridSummary')
 summary.querySelector('b').textContent=(state.full&&state.layout==='tablet'?'当前':'手机桌面')+' '+cols+' 列 × '+rows+' 行'+
  (sheets.length>1?' · 第 '+(index+1)+' / '+sheets.length+' 屏':'')
 summary.querySelector('p').textContent='图标 '+used+' 格'+(blocked.size?' · 组件 '+blocked.size+' 格':'')+
  ' · 剩余 '+(capacity-used)+' 格'
 const note=summary.querySelector('#gridLimit')
 note.hidden=capacity>0&&!(state.gridColumns>cols||state.gridRows>rows)
 note.textContent=capacity?'当前区域放不下所选行列，已临时缩减。':'窗口过小，请放大窗口或移开桌面组件。'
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
  state.pages.forEach(page=>collect(page,pageLabel(page)))
  trigger.textContent='查看隐藏项 ('+entries.length+')'
  trigger.disabled=!entries.length&&!revert
  all.disabled=!entries.length
  undo.hidden=!revert
  if(!panel.hidden)show()
 }
 function restore(items){
  const before=snapshot()
  restoreTiles(items,layout)
  if(draw()){revert=before;refreshGridSummary()}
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
const repeatOption=()=>flagRow('allowRepeats','允许重复收藏')
function hiddenControls(){
 return row('恢复隐藏项','','<button id="unhide" class="soft" aria-expanded="false" aria-controls="hiddenPanel"></button>')+
 '<div id="hiddenPanel" hidden><div class="line"><input id="hiddenFilter" type="search" aria-label="查找隐藏项" placeholder="搜索名称或文件夹">'+
 '<button id="undoRestore" class="soft" hidden>撤销恢复</button><button id="restoreAll" class="soft">全部恢复</button></div><div id="hiddenItems"></div></div>'
}
function scopeRow(id,title){
 const target=state.widgetPages?.[id]
 const key=id+'Everywhere'
 if(!target)return choiceRow(key,title,{仅主屏:false,所有桌面:true})
 const page=state.pages.find(p=>p.uid===target.uid)
 const label=pageName(page)+(target.part&&state.snapGrid?' · '+(target.part+1):'')
 return choiceRow(key,title,{仅主屏:false,[label]:2,所有桌面:true},'',2)
}
function shortcutPage(el){
 el.innerHTML='<div class="sectionTitle">翻页与组件</div><div class="surface">'+
 choiceRow('horizontal','翻页方向',{左右翻页:true,上下翻页:false})+
 (state.horizontal?'':choiceRow('dotsLeft','分页圆点位置',{左侧:true,右侧:false}))+
 (installed('clock')?scopeRow('clock','时钟显示范围'):'')+
 scopeRow('search','搜索框显示范围')+(state.tabletBrand.mode!=='hidden'?scopeRow('brand','标志显示范围'):'')+'</div>'+
 '<div class="sectionTitle">图标与网格</div><div class="surface">'+gridSetting()+
 choiceRow('large','图标大小',{标准:false,放大:true})+hiddenControls()+repeatOption()+'</div>'
 hiddenManager('tablet')
}
function directoryPage(el){
 el.innerHTML='<div class="sectionTitle">导航面板</div><div class="surface">'+
 row('导航宽度','', '<input type="range" id="navWidth" aria-label="导航宽度" min="320" max="'+Math.max(320,innerWidth-32)+'" value="'+(state.directoryWidth||1050)+'"><output id="navWidthValue"></output><button class="soft" id="resetNavWidth">重置</button>')+
 hiddenControls()+repeatOption()+'</div>'+
 (installed('bookmarks')?'<div class="sectionTitle">收藏夹栏</div><div class="surface">'+row('书签管理','','<button data-plugin="bookmarks" class="soft">设置'+icon('right')+'</button>')+'</div>':'')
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
function sidebarSetting(){
 return '<div class="prefRow"><div><b>在其他网站显示 OmniSearch 侧栏</b><p id="sidebarNote"></p></div>'+
  '<input type="checkbox" role="switch" aria-label="网页侧栏" id="omniSidebar" disabled></div>'
}
async function omniPage(el,target,keyword){
 try{
  await TablayOmni.mount(el,target,keyword)
  const host=el.querySelector('#tablay-omnisearch')
  if(!host||host.querySelector('#omniSidebar'))return
  host.innerHTML=sidebarSetting()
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
 $('#sidebarNote').textContent=!TablayOmni.canSidebar?'本地预览和 Firefox 仅支持新标签页内的搜索功能。':
  state.omni?'默认仅在新标签页使用。开启需授权访问网站，显示范围可在 OmniSearch 的外观与交互中调整。':'请先启用 OmniSearch。'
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
window.addEventListener('tablay-omni-change',refreshOmni)
let clockTimer
function syncClock(on){
 if(on&&!clockTimer){
  clockTimer=setInterval(()=>{
   if(!tick())return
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
