icons.phone=symbol20('M7 1.6h6A2.2 2.2 0 0 1 15.2 3.8v12.4A2.2 2.2 0 0 1 13 18.4H7a2.2 2.2 0 0 1-2.2-2.2V3.8A2.2 2.2 0 0 1 7 1.6ZM8.6 15.2h2.8')
function gridSetting(){
 const toggleRow=choiceRow('limitWidth','区域宽度',{居中限宽:true,适应屏幕:false})+
  choiceRow('snapGrid','排列方式',{对齐网格:true,自由摆放:false})
 if(!state.snapGrid)return toggleRow
 function dimension(id,label,min,max){
  const choices=Array.from({length:max-min+1},(_,i)=>'<option value="'+(i+min)+'">'+(i+min)+'</option>')
  return '<label>'+label+'<select id="'+id+'" aria-label="网格'+label+'" aria-describedby="gridSummary">'+
   '<option value="0">自动</option>'+choices.join('')+'</select></label>'
 }
 return toggleRow+'<details id="gridControls">'+
  '<summary class="prefRow"><b>网格与间距</b><span id="gridSummary"></span><span id="gridSpacing"></span>'+icon('right')+'</summary>'+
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
 content.querySelector('#gridCapacity').textContent=cols+' 列，'+rows+' 行'+(blocked.size?'。蓝色表示组件占用的位置。':'')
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
 choiceRow('horizontal','翻页方向',{左右翻页:true,上下翻页:false})+
 (state.horizontal?'':choiceRow('dotsLeft','分页圆点位置',{左侧:true,右侧:false}))+gridSetting()+'</div>'+
 '<h3 class="sectionTitle">图标</h3><div class="surface" role="group" aria-label="图标">'+
 choiceRow('iconStyle','图标风格',Core.iconStyles)+
 flagRow('showLabels','显示图标名称')+choiceRow('large','图标大小',{标准:false,放大:true})+hiddenControls()+(privateHost?flagRow('allowRepeats','允许重复网址'):'')+'</div>'
 if(!privateHost){
  el.insertAdjacentHTML('beforeend','<div class="surface privateAction">'+
   '<button type="button" id="openPrivateSpace" class="prefRow" aria-label="打开隐私空间" aria-describedby="privateHint">'+
   '<span><b>隐私空间</b><small id="privateHint">用密码打开独立桌面，内容仅保存在本机。</small></span>'+icon('right')+'</button></div>')
  el.querySelector('#openPrivateSpace').onclick=()=>PrivacySpace.request()
 }
 hiddenManager('tablet')
}
registerPlugin('full',{settings:shortcutPage,render:renderPhone,
 paths:[['图标间距','#iconSpacing','紧凑 适中 宽松'],['网格列数','#gridColumns','行列'],['网格行数','#gridRows'],['图标排列','[name=snapGrid]','对齐网格 网格排列 自由摆放 自由拖动 容量'],['图标区域宽度','[name=limitWidth]','限制图标区域宽度 留白 居中 自适应 宽屏'],['翻页方向','[name=horizontal]','左右翻页 上下翻页 横向 纵向 滑动'],['分页圆点位置','[name=dotsLeft]','分页圆点靠左 左侧 右侧 底部'],['图标风格','[name=iconStyle]','柔和 磁贴 玻璃 原生'],['图标名称','[data-toggle=showLabels]'],['图标大小','[name=large]','放大桌面图标 标准'],['恢复隐藏项','#unhide'],...(privateHost?[]:[['隐私空间','#openPrivateSpace','解锁 密码 暗号']]),...(privateHost?[['允许重复网址','[data-toggle=allowRepeats]','桌面 导航 收藏']]:[])]
})
