icons.desktopLayout=symbol20('M3.5 2.5h13A2 2 0 0 1 18.5 4.5v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2ZM7.5 17.5h5M10 14.5v3M7.5 2.5v12M7.5 8.5h11',1.5)
function gridSetting(){
 const toggleRow=choiceRow('snapGrid','桌面风格',{'Windows 桌面':false,手机桌面:true},
  '把网站拖到另一网站正中松手，Windows 桌面交换位置，手机桌面合并为文件夹。'+
  (state.snapGrid?'按屏翻页。':'拖动空白处可框选。'))
 if(!state.snapGrid){
  const page=current()
  const style=toggleRow+choiceRow('iconSpacing','图标间距',{紧凑:'compact',适中:'balanced',宽松:'wide'})
  if(state.layout!=='tablet'||!page)return style
  const hint=page.autoArrange?'关闭可恢复原布局。拖动图标后改为手动排列。':'仅当前桌面。从左上角向下排列，自动绕开小组件。'
  return style+row('自动排列图标',hint,
   toggle('autoArrange','自动排列图标',!!page?.autoArrange).replace('data-toggle','data-page-setting'))
 }
 function dimension(id,label,min,max){
  const choices=Array.from({length:max-min+1},(_,i)=>'<option value="'+(i+min)+'">'+(i+min)+'</option>')
  return '<label>'+label+'<select id="'+id+'" aria-label="网格'+label+'" aria-describedby="gridSummary">'+
   '<option value="0">自动</option>'+choices.join('')+'</select></label>'
 }
 return toggleRow+'<details id="gridControls">'+
  '<summary class="prefRow"><b>行列与间距</b><span id="gridSummary"></span><span id="gridSpacing"></span>'+icon('right')+'</summary>'+
  '<div class="gridSetup"><div class="gridInfo"><div class="gridScreen" aria-hidden="true"><div id="gridDiagram"></div></div>'+
  '<p id="gridCapacity" role="status"></p><p id="gridLimit" hidden></p></div>'+
  '<div class="gridDimensions"><label>图标间距<select id="iconSpacing" aria-label="图标间距">'+
  '<option value="compact">紧凑</option><option value="balanced">适中</option><option value="wide">宽松</option></select></label>'+
  dimension('gridColumns','列数',4,16)+dimension('gridRows','行数',3,10)+'</div></div></details>'
}
function refreshGridSummary(){
 const diagram=content.querySelector('#gridDiagram')
 if(!diagram)return
 const grid=desktopGrid()
 const {cols,rows}=grid
 const {capacity,blocked}=DeskGrid.forPart(grid,currentPart())
 const summary=content.querySelector('#gridSummary')
 summary.textContent=cols+' × '+rows
 const spacing=content.querySelector('#iconSpacing').selectedOptions[0]?.textContent
 content.querySelector('#gridSpacing').textContent=spacing?' · '+spacing:''
 content.querySelector('#gridCapacity').textContent=cols+' 列 × '+rows+' 行'+(blocked.size?' · 组件占用 '+blocked.size+' 格':'')
 const note=content.querySelector('#gridLimit')
 note.hidden=capacity>0&&!(state.gridColumns>cols||state.gridRows>rows)
 note.textContent=note.hidden?'':capacity?'窗口较小，已暂时减少行列。':'没有空位，请放大窗口或移开组件。'
 diagram.style.setProperty('--inset',Math.max(0,50-50*grid.width/innerWidth)+'%')
 diagram.style.gridTemplateColumns='repeat('+cols+',1fr)'
 diagram.innerHTML=Array.from({length:cols*rows},(_,i)=>blocked.has(i)?'<i class="reserved"></i>':'<i></i>').join('')
}
window.addEventListener('resize',refreshGridSummary)
function shortcutPage(el){
 el.innerHTML='<h3 class="sectionTitle">桌面布局</h3><div class="surface" role="group" aria-label="桌面布局">'+
 gridSetting()+(state.snapGrid?choiceRow('horizontal','翻页方向',{左右翻页:true,上下翻页:false})+
 (state.horizontal?'':choiceRow('dotsLeft','分页圆点位置',{左侧:true,右侧:false})):'')+'</div>'+
 '<h3 class="sectionTitle">图标</h3><div class="surface" role="group" aria-label="图标">'+
 (state.snapGrid?choiceRow('iconStyle','图标风格',Core.iconStyles):flagRow('desktopIconsVisible','显示桌面图标'))+
 flagRow('showLabels','显示图标名称')+
 (state.snapGrid?choiceRow('large','图标大小',{标准:false,放大:true}):choiceRow('desktopIconSize','图标大小',WindowsDesk.sizes))+
 hiddenControls()+(privateHost?flagRow('allowRepeats','允许重复网址'):'')+'</div>'
 const auto=el.querySelector('[data-page-setting="autoArrange"]')
 if(auto)auto.onchange=()=>{
  if(!setFreeAuto(auto.checked))auto.checked=!!current()?.autoArrange
 }
 if(!privateHost){
  el.insertAdjacentHTML('beforeend','<div class="surface privateAction">'+
   '<button type="button" id="openPrivateSpace" class="prefRow" aria-label="打开隐私空间" aria-describedby="privateHint">'+
   '<span><b>隐私空间</b><small id="privateHint">用密码打开独立桌面，内容仅保存在本机。</small></span>'+icon('right')+'</button></div>')
  el.querySelector('#openPrivateSpace').onclick=()=>PrivacySpace.request()
 }
 hiddenManager('tablet')
}
registerPlugin('full',{settings:shortcutPage,render:renderPhone,
 paths:[['图标间距','#iconSpacing,[name=iconSpacing]','紧凑 适中 宽松'],['网格列数','#gridColumns','行列'],['网格行数','#gridRows'],['桌面风格','[name=snapGrid]','Windows 桌面 手机桌面 图标排列 自由摆放 网格 交换 容量'],['自动排列图标','[data-page-setting=autoArrange]','Windows 桌面 整理 图标间距 框选 小组件 排序'],['翻页方向','[name=horizontal]','左右翻页 上下翻页 横向 纵向 滑动'],['分页圆点位置','[name=dotsLeft]','分页圆点靠左 左侧 右侧 底部'],['图标风格','[name=iconStyle]','柔和 磁贴 玻璃 原生'],['图标名称','[data-toggle=showLabels]'],['图标大小','[name=large],[name=desktopIconSize]','放大桌面图标 标准 大图标 小图标 中等图标'],['显示桌面图标','[data-toggle=desktopIconsVisible]','隐藏桌面图标 隐藏图标 显示图标'],['恢复隐藏项','#unhide'],...(privateHost?[]:[['隐私空间','#openPrivateSpace','解锁 密码 暗号']]),...(privateHost?[['允许重复网址','[data-toggle=allowRepeats]','桌面 导航 收藏']]:[])]
})
