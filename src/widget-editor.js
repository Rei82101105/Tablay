// Slot editing belongs to the host. Optional providers contribute their own
// preview, controls, and visibility rules; only the phone plugin has a market.
const WidgetEditor=(()=>{
 const markNames=Object.entries(Brand.choices).filter(([key])=>key!=='hidden')
 function preview(entry,row={},large=false,shared=state.sharedClockStyle){
  const el=document.createElement('span')
  el.className='widgetPreview'
  el.dataset.preview=entry.id
  el.setAttribute('aria-hidden','true')
  const sizes={...(state.full?state.desktopStyle:state.minimal),...row,...(entry.id==='clock'&&shared)}
  switch(entry.id){
   case 'search':{
    const field=document.createElement('span')
    field.className='widgetSearch'
    const engine=Engines.find(Engines.current(row))
    field.append(...Engines.labelParts(engine.id==='browser'?'输入搜索内容':engine.name,engine.icon))
    field.insertAdjacentHTML('beforeend',icon('lens'))
    if(large){
     // A logarithmic scale keeps both ends of the 280–2048 px slider visible.
     field.style.width=(60+26*Math.log(sizes.searchWidth/600))+'%'
     field.style.height=(sizes.searchHeight*.82)+'px'
     field.style.fontSize=Math.max(12,Math.min(20,sizes.searchHeight*.27))+'px'
    }
    el.append(field)
    break
   }
   case 'brand':{
    const logo=new Image()
    logo.src=Brand.source(row.mode)
    logo.alt=''
    logo.draggable=false
    if(row.mode==='sogou')el.classList.add('sogouPreview')
    if(large)logo.style.width=(49*((row.size||72)/72)**.58)+'%'
    el.append(logo)
    break
   }
   default:
    if(entry.preview)entry.preview({el,row,sizes,large})
    else el.innerHTML=icon(Object.hasOwn(icons,entry.symbol)?entry.symbol:'grid')
  }
  return el
 }
 // The form only edits its draft. Its caller owns storage, layout checks and navigation.
 function mountEditor(editor,entry,mode,row,cancel,apply){
  const type=entry.id,layout=currentStyleId(),phone=layout==='tablet'
  const style=state.full?state.desktopStyle:state.minimal
  const defaults=()=>{
   const next={type,...(mode?{mode}:{})}
   if(!phone){
    for(const key of sizeKeys[type])next[key]=(key==='size'?Brand.ranges.size:Core.minimalRanges[key])[2]
   }
   if(row?.widgetTargets){
    const ref=WidgetSwitch.source(layout,mode||type,next)
    const targets={...row.widgetTargets}
    delete targets[ref.key]
    if(Object.keys(targets).length)next.widgetTargets=targets
   }
   return next
  }
  let draft=row?structuredClone(row):defaults()
  // Linked size controls edit a draft too. Closing, cancelling, or failing
  // placement must not affect any other clock or overwrite a local override.
  const shared=type==='clock'&&state.sharedClockStyle?{...state.sharedClockStyle}:undefined
  editor.innerHTML='<div class="widgetWork"><div class="widgetStage"></div><div class="widgetFields"></div></div>'+
   '<div class="widgetFooter"><button type="button" id="widgetReset">'+icon('restore')+'恢复默认</button>'+
   '<button type="button" id="widgetCancel">取消</button><button type="button" id="widgetApply" class="primary">'+
   (row?'保存':'添加到桌面')+'</button></div>'
  const fields=editor.querySelector('.widgetFields'),stage=editor.querySelector('.widgetStage')
  const switching=()=>WidgetSwitch.source(layout,type==='clock'?'clock':draft.mode,draft)
  function repaint(){
   editor.querySelector('.widgetError')?.remove()
   stage.replaceChildren(preview(entry,draft,true,shared))
   entry.syncFields?.(fields,draft)
  }
  function field(title,control){
   const label=document.createElement('label')
   label.innerHTML='<span>'+esc(title)+'</span>'
   label.append(control)
   fields.append(label)
   return label
  }
  function select(key,title,values){
   const el=document.createElement('select')
   el.name=key
   if(key==='widgetTarget')WidgetSwitch.fill(el,switching())
   else{
    for(const [value,label] of values)el.add(new Option(label,value))
    el.value=String(typeof draft[key]==='boolean'?Number(draft[key]):draft[key]??(key==='sundayStart'?0:''))
   }
   field(title,el)
   el.onchange=()=>{
    if(key==='widgetTarget')WidgetSwitch.update(switching(),el.value==='-'?false:el.value)
    else if(el.value==='')delete draft[key]
    else if(key==='sundayStart'&&el.value==='0')delete draft[key]
    else draft[key]=['0','1'].includes(el.value)?el.value==='1':el.value
    const target=fields.querySelector('[name=widgetTarget]')
    if(key==='mode'&&target)WidgetSwitch.fill(target,switching())
    repaint()
   }
  }
  function range(key,title){
   const el=document.createElement('input')
   const [min,max,defaultValue]=key==='size'?Brand.ranges.size:Core.minimalRanges[key]
   el.type='range'
   el.dataset.rangeThumb='17'
   el.min=min
   el.max=max
   el.name=key
   const sizes=shared||draft
   el.value=sizes[key]??style[key]??defaultValue
   el.setAttribute('aria-label',title)
   const label=field(title,el)
   label.className='widgetRange'
   const value=document.createElement('output')
   label.append(value)
   function display(){
    value.textContent=el.value+' px'
    el.setAttribute('aria-valuetext',value.textContent)
    el.style.setProperty('--progress',100*(el.value-min)/(max-min)+'%')
   }
   el.oninput=()=>{
    sizes[key]=Number(el.value)
    display()
    repaint()
   }
   display()
  }
  function controls(){
   fields.replaceChildren()
   if(shared){
    const hint=document.createElement('small')
    hint.className='widgetLinkNote'
    hint.textContent='已统一字号和字体，调整字号会应用到其他桌面。'
    fields.append(hint)
   }
   switch(type){
    case 'brand':
     select('mode','标志',markNames)
     range('size','大小')
     break
    case 'search':
     if(phone){
      if(draft.engine&&!Engines.find(draft.engine))delete draft.engine
      select('engine','搜索引擎',[['','跟随默认 · '+Engines.find(state.engine).name],...Engines.list().map(e=>[e.id,e.name])])
     }
     range('searchWidth','宽度')
     range('searchHeight','高度')
     break
    default:entry.controls?.({select,range,phone,draft})
   }
   if(['brand','clock'].includes(type)&&['tablet','minimal','directory'].includes(layout)&&WidgetSwitch.configurable())select('widgetTarget','点击切换到')
   repaint()
  }
  controls()
  box.scrollTop=0
  fields.querySelector('select,input')?.focus({preventScroll:true})
  $('#widgetReset').onclick=()=>{
   draft=defaults()
   if(shared)for(const key of sizeKeys.clock)shared[key]=Core.minimalRanges[key][2]
   controls()
  }
  $('#widgetCancel').onclick=cancel
  $('#widgetApply').onclick=()=>apply(draft,shared)
 }
 const sizeKeys={clock:['timeSize','dateSize'],brand:['size'],search:['searchWidth','searchHeight']}
 // Minimal mode and web navigation have one slot of each kind. Their style
 // and per-logo preferences are never written to a phone placement.
 function slot(type){
  const source=type==='brand'?Brand.config():state.full?state.desktopStyle:state.minimal
  const data={type}
  for(const key of sizeKeys[type])data[key]=source[key]
  if(type==='brand')data.mode=source.mode
  if(type!=='search'&&state.widgetTargets)data.widgetTargets={...state.widgetTargets}
  return data
 }
 function saveSlot(draft,shared){
  const {type,mode,widgetTargets}=draft
  const undo=LayoutHistory.capture()
  const source=type==='brand'?Brand.config():state.full?state.desktopStyle:state.minimal
  if(shared)state.sharedClockStyle=shared
  else for(const key of sizeKeys[type])source[key]=draft[key]
  if(type==='brand')source.mode=mode
  if(type!=='search'){
   if(widgetTargets&&Object.keys(widgetTargets).length)state.widgetTargets=widgetTargets
   else delete state.widgetTargets
  }
  if(draw()){LayoutHistory.record(undo);return true}
  return false
 }
 function inspect(entry,placement,{fromSettings=false}={}){
  if(studio.open&&!(fromSettings&&section==='search'&&entry.id==='search'))return
  if(dlg.open||drag||opened||!entry.available())return
  const owner=state,layout=currentStyleId()
  if((feature('full')&&DesktopWidgets.active())!==!!placement||!placement&&!sizeKeys[entry.id])return
  const row=placement||slot(entry.id)
  pop(entry.name,'<div class="widgetDialog" id="widgetEditor"></div>')
  const editor=$('#widgetEditor')
  const active=()=>dlg.open&&owner===state&&currentStyleId()===layout&&editor.isConnected&&entry.available()&&
   (!placement||state.placements.includes(placement))
  mountEditor(editor,entry,row.mode,row,()=>dlg.close(),(draft,shared)=>{
   if(!active())return dlg.close()
   if(placement?DesktopWidgets.configure(placement,draft,shared):saveSlot(draft,shared))dlg.close()
   else if(!box.querySelector('[data-write-error]'))showError(editor)
  })
  watch(editor,active)
 }
 function showError(panel,atLimit=false,anchor=panel.querySelector('.widgetFooter')){
  const error=document.createElement('div')
  error.className='widgetError'
  error.setAttribute('role','alert')
  error.textContent=atLimit?'组件数量已达上限':'空间不足，请缩小组件或腾出位置'
  panel.querySelector('.widgetError')?.remove()
  anchor.before(error)
  error.scrollIntoView({block:'nearest'})
 }
 function watch(root,active,cancel){
  const timer=setInterval(()=>{
   if(!active()||document.hidden)return
   const now=new Date()
   for(const el of root.querySelectorAll('.widgetPreview')){
    if(el.refresh&&!el.closest('[hidden]'))el.refresh(now)
   }
  },1000)
  function dismiss(event){
   if(event.target!==dlg||!root.isConnected)return
   const rect=dlg.getBoundingClientRect()
   if(event.clientY<rect.top||event.clientY>rect.bottom||event.clientX<rect.left||event.clientX>rect.right)dlg.close()
  }
  dlg.addEventListener('click',dismiss)
  if(cancel)dlg.addEventListener('cancel',cancel)
  dlg.addEventListener('close',()=>{
   clearInterval(timer)
   dlg.removeEventListener('click',dismiss)
   if(cancel)dlg.removeEventListener('cancel',cancel)
   UIMotion.afterClose(dlg,()=>root.remove())
  },{once:true})
 }
 return {inspect,preview,showError,mountEditor,watch,markNames}
})()
