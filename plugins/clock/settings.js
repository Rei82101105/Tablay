function tick(){
 const now=new Date()
 const preview=$('#clockPreview')
 if(preview)paintClock(preview,state,now)
 return typeof DesktopWidgets!=='undefined'&&DesktopWidgets.active()?DesktopWidgets.clocks(now):paintClock($('#clock'),state,now)
}
function paintClock(el,{clock,date,use24,seconds,timeZone},t){
 const time=el.querySelector('time')||el.querySelector('.clockDigits'),label=el.querySelector('#date,.dateCopy')
 const zoned=timeZone&&TablayBase.zoneParts(t,timeZone)
 let changed=time.hidden!==!clock||label.hidden!==!date
 if(changed){
  time.hidden=!clock
  label.hidden=!date
 }
 if(el.dataset.timeZone!==timeZone){
  if(timeZone){
   el.dataset.timeZone=timeZone
   el.dataset.clockCity=TablayBase.zoneLabel(timeZone)
  }else{
   delete el.dataset.timeZone
   delete el.dataset.clockCity
  }
  changed=true
 }
 if(clock){
  const pad=n=>String(n).padStart(2,'0'),hours=zoned?.hour??t.getHours()
  const digits=[use24?hours:hours%12||12,zoned?.minute??t.getMinutes()]
  if(seconds)digits.push(zoned?.second??t.getSeconds())
  const value=digits.map(pad).join(':'),suffix=use24?'':hours<12?'AM':'PM'
  if(time.dataset.value!==value||time.dataset.period!==suffix){
   time.dataset.value=value
   time.dataset.mode=use24
   time.dataset.period=suffix
   time.textContent=value
   if(suffix){
    const am=document.createElement('sup')
    am.textContent=suffix
    time.append(am)
   }
   changed=true
  }
 }
 if(date){
  const month=zoned?.month??t.getMonth()+1,day=zoned?.day??t.getDate(),weekday=zoned?.weekday??t.getDay()
  const value=I18n.language==='en'
   ?I18n.month(month-1,true)+' '+day+' · '+I18n.weekday(weekday,true)
   :month+'月'+day+'日'+'　星期'+'日一二三四五六'[weekday]
  if(label.textContent!==value){label.textContent=value;changed=true}
 }
 return changed
}
function clockSettings(row={}){
 const display=row.clockDisplay
 return {
  timeZone:row.timeZone,
  clock:display?display!=='date':state.clock,
  date:display?display!=='clock':state.date,
  use24:row.use24??state.use24,
  seconds:row.seconds??state.seconds
 }
}
// Opening through a particular phone clock adopts that copy's size.
// A normal settings visit uses the first clock on the current sheet.
function clockPage(el,target){
 const layouts=Core.desktops.filter(m=>['tablet','directory'].includes(m.layout)&&installed(m.id))
 const canShare=!privateHost&&(layouts.length>0||!!state.sharedClockStyle)
 const here=currentStyleId(),phone=here==='tablet',local=phone||here==='directory'?state.desktopStyle:state.minimal
 const instance=phone&&(state.placements?.find(item=>item.type==='clock'&&item.uid===target)||
   state.placements?.find(item=>item.type==='clock'&&widgetScreen(item.uid)===pages.children[sheetIndex]))
 const localStyle=()=>Core.clockStyleOf({...local,...instance})
 const style=()=>state.sharedClockStyle||localStyle()
 const scope=['极简模式',...layouts.map(m=>m.name)].join('、')
 function description(){
  if(!layouts.length)return '已保留统一样式，关闭后恢复原来的字号和字体。'
  if(state.sharedClockStyle)return scope+'共用。关闭后恢复各自的样式。'
  return scope+'将沿用'+(here==='tiles'?'极简模式':'当前桌面')+'的样式，位置不变。'
 }
 function controls(id,label){
  const [min,max]=Core.minimalRanges[id+'Size']
  const options=Object.entries(Core.fontNames).map(([key,name])=>'<option value="'+key+'">'+name+'</option>').join('')
  return row(label+'字体','','<div class="clockFont"><select id="'+id+'Font" aria-label="'+label+'字体">'+options+'</select>'+
   '<input class="field" id="'+id+'Family" maxlength="80" aria-label="'+label+'本机字体名称" placeholder="输入本机字体名称" hidden></div>')+
   '<div class="prefRow clockSize"><label for="'+id+'Size">'+label+'字号</label>'+
   '<input id="'+id+'Size" type="range" min="'+min+'" max="'+max+'"><output for="'+id+'Size"></output></div>'
 }
 el.innerHTML='<div id="clockPreview" aria-hidden="true"><span class="clockDigits"></span><span class="dateCopy"></span></div>'+
  '<h3 class="sectionTitle">字号与字体</h3><div class="surface">'+
  (canShare?row('统一字号和字体',description(),'<input id="linkClockStyle" type="checkbox" role="switch" aria-label="统一字号和字体">'):'')+
  controls('time','时间')+controls('date','日期')+'</div>'+
  '<h3 class="sectionTitle">显示</h3><div class="surface">'+
  flagRow('clock','显示时钟').replace('data-toggle','data-only data-toggle')+
  flagRow('date','显示日期')+choiceRow('use24','时间制式',{'12 小时制':false,'24 小时制':true})+flagRow('seconds','显示秒数')+'</div>'
 const preview=el.querySelector('#clockPreview'),link=el.querySelector('#linkClockStyle')
 const parts=['time','date'].map(id=>({
  id,select:el.querySelector('#'+id+'Font'),field:el.querySelector('#'+id+'Family'),size:el.querySelector('#'+id+'Size')
 }))
 function refreshPreview(){
  preview.hidden=!state.clock&&!state.date
  const live={...style()}
  for(const {id,size} of parts){
   live[id+'Size']=size.valueAsNumber
   Minimal.typography(preview,live,id)
  }
  preview.classList.toggle('longTime',state.seconds||!state.use24)
  paintClock(preview,state,new Date())
 }
 function indicate(size){
  paintRange(size)
  size.nextElementSibling.textContent=size.value+' px'
  size.setAttribute('aria-valuetext',size.value+' 像素')
 }
 function refresh(){
  if(link){
   link.checked=!!state.sharedClockStyle
   link.closest('label').querySelector('small').textContent=description()
  }
  const current=style()
  for(const {id,select,field,size} of parts){
   select.value=current[id+'Font']
   field.value=current[id+'Family']
   field.hidden=select.value!=='custom'
   size.value=current[id+'Size']
   indicate(size)
  }
  refreshPreview()
 }
 function commit(){
  if(draw())refresh()
  else renderStudio()
 }
 if(link)link.onchange=()=>{
  if(link.checked)state.sharedClockStyle=localStyle()
  else delete state.sharedClockStyle
  commit()
 }
 for(const {id,select,field,size} of parts){
  select.onchange=()=>{
   const target=state.sharedClockStyle||local
   target[id+'Font']=select.value
   commit()
  }
  field.onchange=()=>{
   const target=state.sharedClockStyle||local
   if(!Core.validFamily(field.value)){
    field.value=target[id+'Family']
    return statusText('请填写有效的字体名称',true)
   }
   target[id+'Family']=field.value.trim()
   commit()
  }
  size.oninput=()=>{indicate(size);refreshPreview()}
  size.onchange=()=>{
   const target=state.sharedClockStyle||instance||local
   target[id+'Size']=size.valueAsNumber
   commit()
  }
 }
 refresh()
 el.addEventListener('change',refreshPreview)
}
let clockTimer,clockEnabled=false
function refreshClock(){
 if(!tick())return
 Minimal.apply()
 if(feature('full')&&state.full&&state.snapGrid&&state.layout==='tablet')scheduleDeskLayout()
}
function syncClock(on){
 clockEnabled=on
 if(on&&!document.hidden){
  if(!clockTimer)clockTimer=setInterval(refreshClock,1000)
 }else if(clockTimer){
  clearInterval(clockTimer)
  clockTimer=null
 }
}
document.addEventListener('visibilitychange',()=>{
 const stopped=!clockTimer
 syncClock(clockEnabled)
 if(stopped&&clockTimer)refreshClock()
})
registerPlugin('clock',{settings:clockPage,sync:syncClock,
 paths:[
  ...(!privateHost&&Core.desktops.some(m=>['tablet','directory'].includes(m.layout))?
    [['统一字号和字体','#linkClockStyle','同步大小 统一大小 字体同步 统一时间 时钟同步 统一字体 统一字号 三个桌面']]:[]),
  ['时间字号','#timeSize','时间大小 时钟大小 时钟字号'],['日期字号','#dateSize','日期大小'],
  ['时间字体','#timeFont'],['日期字体','#dateFont'],['时间制式','[name=use24]','24 小时制 12 小时制 24小时制 12小时制 时间格式'],['显示秒数','[data-toggle=seconds]'],['显示日期','[data-toggle=date]']]
})
