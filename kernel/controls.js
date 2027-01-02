function focusMenuAction(items,actions,resume,submenu){
 const origin=actions.children[resume]
 if(items.includes(origin))return origin.focus()
 if(submenu){
  const current=items.find(b=>b.getAttribute('aria-pressed')==='true')
  const first=current||items.find(b=>!b.hasAttribute('data-back'))
  if(first)return first.focus()
 }
 items[0]?.focus()
}

// A storage event can rebuild the pane while the user is typing. Restore
// position, never the field value. The model still owns conflict resolution.
function syncStudioView(){
 if(!studio.open)return
 const page=section,scroll=content.scrollTop,active=document.activeElement
 let selector,range
 if(content.contains(active)&&active!==content){
  if(active.closest('.engineEditor')&&active.matches('input')){
   const fields=content.querySelectorAll('.engineEditor input')
   const index=Array.from(fields).indexOf(active)
   selector=()=>content.querySelectorAll('.engineEditor input')[index]
  }else{
   const name=['id','data-toggle','data-style','data-mode','data-entrance','name','aria-label']
    .find(key=>active.getAttribute(key))
   if(name){
    const value=CSS.escape(active.getAttribute(name))
    const key=active.localName+'['+name+'="'+value+'"]'
    selector=()=>{
     const matches=content.querySelectorAll(key)
     if(matches.length===1)return matches[0]
    }
   }
  }
  if(active.selectionStart!=null)range=[active.selectionStart,active.selectionEnd,active.selectionDirection]
 }
 const resumeFinder=finder.preserve()
 const rendered=renderStudio()
 resumeFinder?.()
 if(section!==page)return
 content.scrollTop=scroll
 if(!selector||active.isConnected)return
 const recover=()=>{
  const next=selector()
  if(!next||next.disabled||!next.offsetWidth)return false
  next.focus({preventScroll:true})
  if(range&&next.value===active.value&&next.selectionStart!=null)next.setSelectionRange(...range)
  return true
 }
 if(recover()||!rendered?.then)return
 const origin=content.firstElementChild,focus=document.activeElement
 rendered.then(()=>{
  if(origin?.isConnected&&studio.open&&section===page&&document.activeElement===focus)recover()
 },()=>{})
}

function bindSettingStatus(dialog,hasDraft=()=>false){
 const hint=dialog.querySelector('#savedHint'),notice=dialog.querySelector('.settingNotice')
 const label=notice.querySelector('#savedLabel'),dismiss=notice.querySelector('button')
 let timer,changedLabel
 // An autosave applies to the control that changed. It doesn't submit an
 // engine form the user left open in another section.
 dialog.addEventListener('change',event=>{
  if(!hasDraft())return
  changedLabel=event.target.getAttribute('aria-label')
  queueMicrotask(()=>{changedLabel=null})
 },true)
 function reset(){
  clearTimeout(timer)
  if(dismiss===document.activeElement)dialog.querySelector('#studioContent').focus({preventScroll:true})
  hint.textContent=label.textContent=''
  notice.hidden=true
 }
 dismiss.innerHTML=icon('close')
 dismiss.onclick=reset
 return function statusText(text,error=false){
  if(!text)return reset()
  if(!dialog.open){if(error)msg(text);return}
  // A routine autosave must not erase a pending warning from an import.
  if(text==='已保存'&&!notice.hidden)return
  reset()
  if(text==='已保存'&&!error){
   hint.textContent=hasDraft()?(changedLabel&&changedLabel.length<=10?changedLabel+'已保存':'引擎草稿未保存'):text
   timer=setTimeout(reset,2200)
   return
  }
  notice.hidden=false
  label.classList.toggle('error',error)
  label.textContent=text
  label.scrollTop=0
  if(!error)timer=setTimeout(reset,Math.max(4500,Math.min(14000,text.length*220)))
 }
}

// A row describes the action, its focus target, optional task phrases and
// (for sections with their own navigation) a destination within the page.
function appearancePaths(corner,imagesOnly=false){
 return [
  ['壁纸','.wallGrid [aria-pressed=true]','换壁纸 更换壁纸 背景图片 背景图 默认壁纸 浅色 深色 明亮 纯色 渐变 无壁纸 '+[...Core.palettes.values()].map(p=>p.name).join(' ')],
  ['壁纸遮罩','#shadeLevel','壁纸暗度 壁纸亮度'],
  [imagesOnly?'本地图片':'图片与视频','#wallPick',imagesOnly?'':'本地 导入 mp4 webm'],
  ['动态壁纸','[data-scene]','渐变 潮汐 晚霞 极光'],
  ['高斯模糊','#wallBlur','壁纸模糊'],
  ['新标签页过渡','#paperEntrance [aria-pressed=true]','壁纸过渡 壁纸 动画 瞬间切换 柔和 流光'],
  ...(corner?[['设置按钮','[name=pinSettings]','显示设置 设置入口 常驻 左下角 自动隐藏 始终显示']]:[]),
  ['主题色','#accentMode','主题颜色 强调色 自定义 取色 跟随浏览器 跟随壁纸 壁纸取色 配色'+(imagesOnly?'':' 视频取色')],
  ['界面风格','[name=windowsSettings]','全局界面风格 设置风格 设置界面 窗口 外观 Tablay WinUI Windows Win 现代 实色 毛玻璃 磨砂 透明 材质'],
  ['界面动效','[data-toggle=motion]','动画 过渡']
 ]
}
function backupPaths(sync=false){
 return [
  ['导出配置','#export','备份 备份桌面 保存配置 备份设置 导出桌面'],
  ['导入配置','#import','恢复 迁移 还原配置 导入桌面'+(sync?'':' 换设备 换电脑 换机')],
  ...(sync?[['WebDAV 同步','#davRun','云同步 网盘 备份 跨设备同步 换设备 换电脑 换机']]:[])
 ]
}
function revealSettingControl(control){
 const details=control.closest('details')
 if(details)details.open=true
 if(control.closest('.wallOptions')){
  const presets=$('#wallPresets')
  if(presets?.offsetWidth&&presets.getAttribute('aria-expanded')==='false')presets.click()
 }
 control.scrollIntoView({block:'center',inline:'nearest'})
 control.focus({preventScroll:true})
 control.classList.add('settingMatch')
 setTimeout(()=>control.classList.remove('settingMatch'),1500)
}
function paperSettingFallback(selector){
 if(selector==='#shadeLevel'){
  PaperMedia.note('当前为纯色背景，选择壁纸后可调节遮罩。')
  return $('.wallGrid [aria-pressed=true]')
 }
 if(selector.startsWith('.wallGrid'))return $('#wallPick')
}
function basicSearchPaths(showSource){
 return [
  ['默认搜索引擎','#engineSettings .engineList [aria-pressed=true]','默认引擎 默认搜索 回车搜索 Google 谷歌 百度 Bing 必应'],
  ['管理备选引擎','#engineSettings [aria-label^="管理备选引擎"]','添加 自定义 备选搜索引擎'],
  ['搜索联想','[data-toggle=basicSuggestions]','搜索面板 搜索建议 关联词 联想词开关 关闭联想 关闭搜索联想'],
  ...(showSource?[['联想词来源','#suggestSource','在线联想 本地联想 搜索建议 关联词来源 仅本地 输入时发送 Bing 必应 百度 Google']]:[]),
  ['面板高度','#suggestRows','联想行数 搜索面板高度 自适应 关联词行数'],
  ['搜索框位置与大小','#editSearch','位置与大小 调整搜索框 移动搜索框 搜索框位置 搜索框 标志 编辑模式']
 ]
}
// Match a pair of Chinese terms even if the user didn't insert a space.
// Require complete words on both sides; e.g. "频磁" must not match "视频 磁贴".
function joinedSettingTerms(key,terms){
 if(key.length<4||key.length>24||!/^\p{Script=Han}+$/u.test(key))return false
 return terms.some(term=>term.length>=2&&term.length<=key.length-2&&
  key.startsWith(term)&&terms.includes(key.slice(term.length)))
}
// Names and whole task aliases beat fragments. A category can qualify an
// explicit target, but a word from "数据与备份" does not describe every row.
function settingMatches(word,label,paths,keywords=''){
 const normalize=s=>s.normalize('NFKC').toLowerCase().trim()
 const parts=normalize(word).split(/[\s+]+/).filter(Boolean)
 if(!parts.length)return []
 const key=parts.join(''),category=normalize(I18n.text(label))
 const keywordText=normalize(I18n.text(keywords))
 const hits=[]
 for(const [title,selector,terms='',target] of paths){
  const name=normalize(I18n.text(title)).replace(/\s/g,''),aliases=normalize(I18n.text(terms)).split(/\s+/)
  const tokens=[name,...aliases]
  const rank=name===key?0:aliases.includes(key)?1:name.includes(key)?2:
   aliases.some(alias=>alias.includes(key))?3:joinedSettingTerms(key,tokens)?4:
   parts.length>1&&parts.some(part=>part!==category)&&
    parts.every(part=>part===category||tokens.some(token=>token.includes(part)))?5:null
  if(rank!==null)hits.push([title,selector,rank,target])
 }
 if(!hits.length&&parts.every(part=>(category+' '+keywordText).includes(part)))hits.push(['',null,category===key?0:6])
 return hits
}
function railEdges(nav){
 const rest=nav.scrollHeight-nav.clientHeight-nav.scrollTop
 nav.classList.toggle('moreAbove',nav.scrollTop>1)
 nav.classList.toggle('moreBelow',rest>1)
}
function bindSectionNavigation(nav){
 const update=()=>railEdges(nav)
 nav.addEventListener('scroll',update,{passive:true})
 if(typeof ResizeObserver!=='undefined')new ResizeObserver(update).observe(nav)
 nav.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.isComposing||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||
     !['ArrowDown','ArrowUp','Home','End'].includes(e.key))return
  const buttons=[...nav.querySelectorAll('button:enabled')]
  const index=buttons.indexOf(e.target)
  if(index<0)return
  e.preventDefault()
  const last=buttons.length-1
  const next=e.key==='Home'?0:e.key==='End'?last:
   e.key==='ArrowDown'?Math.min(index+1,last):Math.max(index-1,0)
  buttons[next].focus({preventScroll:true})
  buttons[next].scrollIntoView({block:'nearest',inline:'nearest'})
 })
}
function highlightSection(nav,id){
 for(const button of nav.querySelectorAll('button')){
  const current=button.dataset.section===id?'page':'false'
  if(button.getAttribute('aria-current')!==current)button.setAttribute('aria-current',current)
 }
 nav.querySelector('[aria-current=page]')?.scrollIntoView({block:'nearest',inline:'nearest'})
 railEdges(nav)
}

// Both editions use one keyboard and pointer model for the settings finder.
// Returning to the field can reopen the same results, clearing it restores
// the section and scroll position recorded by the surrounding settings pane.
function bindSettingFinder(field,rail,compact,refresh,forgetOrigin){
 bindSectionNavigation(rail)
 const side=rail.parentElement,dialog=side.parentElement
 const body=dialog.querySelector('.studioBody')
 const filter=field.parentElement,panel=document.createElement('div'),nav=document.createElement('div')
 panel.className='settingMatches'
 panel.hidden=true
 nav.id='settingResults'
 nav.setAttribute('role','listbox')
 nav.setAttribute('aria-label','匹配的设置')
 const empty=dialog.querySelector('#noSetting')
 panel.append(nav,empty)
 const anchor=dialog.querySelector('#studioPower,#studioClose')
 function place(){
  if(panel.parentElement&&compact.matches===side.contains(field))return
  if(!compact.matches)body.inert=false
  const current=document.activeElement
  const editing=current===field,inside=panel.contains(current)
  const caret=editing&&[field.selectionStart,field.selectionEnd,field.selectionDirection]
  const top=panel.scrollTop
  ;(compact.matches?rail:anchor).before(filter)
  if(compact.matches)filter.after(panel)
  else filter.append(panel)
  if(editing||inside){
   current.focus({preventScroll:true})
   if(editing)field.setSelectionRange(...caret)
   panel.scrollTop=top
  }
 }
 place()
 filter.addEventListener('click',e=>{if(e.target===filter||e.target.closest('svg')?.parentElement===filter)field.focus()})
 let folded=false,active=-1,finderEnter=false,lostSelection=false,reopen
 field.setAttribute('role','combobox')
 field.setAttribute('aria-controls',nav.id)
 field.setAttribute('aria-autocomplete','list')
 field.setAttribute('aria-expanded','false')
 const shield=document.createElement('button')
 shield.type='button'
 shield.tabIndex=-1
 shield.className='dismissFinder'
 shield.setAttribute('aria-label','收起设置搜索')
 side.after(shield)
 // The pointer shield alone cannot prevent keyboard or assistive focus
 // from reaching a covered control. The field moves outside the body on mobile.
 function syncShield(){
  body.inert=compact.matches&&nav.classList.contains('results')
  if(body.inert&&!side.contains(document.activeElement))field.focus({preventScroll:true})
 }
 compact.addEventListener('change',()=>{
  place()
  syncShield()
 })
 const query=()=>folded?'':field.value.trim().toLowerCase()
 function collapse(dismiss=false){
  reopen=dismiss?undefined:preserve(false)
  folded=true
  field.blur()
  if(dismiss){field.value='';forgetOrigin()}
  if(side.matches(':hover'))side.classList.add('picked')
  refresh()
 }
 shield.onclick=()=>collapse(true)
 dialog.addEventListener('pointerdown',e=>{
  if(!compact.matches&&!panel.hidden&&!filter.contains(e.target))collapse()
 },true)
 dialog.addEventListener('focusin',e=>{
  if(!compact.matches&&!panel.hidden&&!filter.contains(e.target))collapse()
 })
 nav.onmousedown=e=>{if(document.activeElement===field)e.preventDefault()}
 side.addEventListener('pointerleave',()=>side.classList.remove('picked'))
 field.addEventListener('focus',()=>{
  if(folded&&field.value.trim()){
   folded=false
   refresh()
   reopen?.()
   reopen=undefined
  }
 })
 field.addEventListener('input',()=>{folded=false;lostSelection=false;reopen=undefined})
 function select(index,reveal=true){
  const items=nav.children
  if(!items.length)return
  lostSelection=false
  if(active>=0)items[active]?.setAttribute('aria-selected','false')
  active=(index+items.length)%items.length
  const item=items[active]
  item.setAttribute('aria-selected','true')
  field.setAttribute('aria-activedescendant',item.id)
  if(reveal)item.scrollIntoView({block:'nearest'})
 }
 // Peers can change which settings are available. Result IDs describe
 // list positions, so only resume the same setting in the same section.
 function preserve(returnFocus=true){
  if(panel.hidden)return
  const word=query(),top=panel.scrollTop,item=nav.children[active]
  // A folded search can outlive its controls. Keep just the identity and
  // scroll position, never the old result buttons or their event handlers.
  const title=item?.title,section=item?.dataset.section,id=item?.id
  const focused=returnFocus&&nav.contains(document.activeElement)
  return ()=>{
   if(panel.hidden||query()!==word)return
   panel.scrollTop=top
   if(!id)return
   const index=Array.from(nav.children).findIndex(next=>
    next.dataset.section===section&&next.title===title)
   if(index<0){
    // Wait for an explicit choice or new input instead of activating #1.
    lostSelection=true
    if(focused)field.focus({preventScroll:true})
    return
   }
   select(index,nav.children[index].id!==id)
   if(focused)nav.children[index].focus({preventScroll:true})
  }
 }
 // The first Enter moves focus out of the finder. Ignore repeats of that
 // same key on the destination, but allow a fresh press to activate it.
 dialog.addEventListener('keydown',e=>{
  if(e.key!=='Enter')return
  if(!e.repeat)finderEnter=false
  else if(finderEnter){e.preventDefault();e.stopPropagation()}
 },true)
 function key(e){
  if(e.isComposing||e.keyCode===229||e.altKey||e.ctrlKey||e.metaKey)return
  if(e.key==='Escape'&&field.value){
   e.preventDefault()
   field.value=''
   field.dispatchEvent(new Event('input'))
   return
  }
  if(!query())return
  if(e.key==='Enter'){
   e.preventDefault()
   if(!e.repeat&&!lostSelection){
    finderEnter=true
    nav.children[Math.max(active,0)]?.click()
   }
  }else if(e.key==='ArrowDown'||e.key==='ArrowUp'){
   e.preventDefault()
   select(e.key==='ArrowDown'?active+1:active<0?-1:active-1)
   if(e.currentTarget===nav)nav.children[active]?.focus({preventScroll:true})
  }else if(e.key==='Tab'&&!e.shiftKey&&e.currentTarget===field&&nav.childElementCount){
   e.preventDefault()
   select(Math.max(active,0))
   nav.children[active].focus({preventScroll:true})
  }else if(e.key==='Tab'&&compact.matches){
   // Wrap at the ends of the overlay. With no matches, keep typing.
   if(e.currentTarget===field){
    e.preventDefault()
    nav.lastElementChild?.focus({preventScroll:true})
   }else if(active===(e.shiftKey?0:nav.childElementCount-1)){
    e.preventDefault()
    nav.children[active].setAttribute('aria-selected','false')
    active=-1
    field.removeAttribute('aria-activedescendant')
    field.focus({preventScroll:true})
   }
  }
 }
 field.addEventListener('keydown',key)
 nav.addEventListener('keydown',key)
 nav.addEventListener('focusin',e=>{
  if(!query())return
  const index=Array.prototype.indexOf.call(nav.children,e.target)
  if(index>=0&&index!==active)select(index)
 })
 function begin(){
  // The first input can arrive before the resize event. Move the field
  // before disabling the content, or the next keystroke loses its target.
  place()
  active=-1
  const word=query()
  if(!field.value.trim())reopen=undefined
  if(!word)lostSelection=false
  field.removeAttribute('aria-activedescendant')
  field.setAttribute('aria-expanded',String(!!word))
  panel.hidden=!word
  nav.replaceChildren()
  nav.classList.toggle('results',!!word)
  syncShield()
  return word
 }
 function add(id,label,title,symbol,rank,pick){
  const item=document.createElement('button')
  item.type='button'
  item.dataset.section=id
  item.rank=rank
  item.title=title?label+' › '+title:label
  item.innerHTML=icon(symbol)+'<span>'+esc(title||label)+'</span>'+(title?'<small>'+esc(label)+'</small>':'')
  item.onclick=()=>{
   select(Array.prototype.indexOf.call(nav.children,item),false)
   collapse()
   pick()
  }
  nav.append(item)
 }
 function results(){
  empty.hidden=!!nav.childElementCount
  nav.replaceChildren(...Array.from(nav.children).sort((a,b)=>a.rank-b.rank))
  panel.scrollTop=0
  let i=0
  for(const item of nav.children){
   item.id='settingResult'+i++
   item.setAttribute('role','option')
   item.setAttribute('aria-selected','false')
  }
 }
 return {begin,add,results,preserve}
}

function toggle(key,title,checked=state[key]){
 return '<input aria-label="'+title+'" type="checkbox" role="switch" data-key="'+key+'" data-toggle="'+key+'" '+(checked?'checked':'')+'>'
}
let preferenceNote=0
function row(title,desc,action){
 // Keep the name stable. Screen readers announce the explanation separately.
 const note=desc?'preference-note-'+(++preferenceNote):''
 if(note&&!action.includes('aria-describedby=')){
  action=action.replace(/^<(input|select|button|div) /,'<$1 aria-describedby="'+note+'" ')
 }
 if(action.startsWith('<input ')&&action.includes('role="switch"')){
  return '<label class="prefRow"><span><b>'+title+'</b>'+(desc?'<small id="'+note+'">'+desc+'</small>':'')+'</span>'+action+'</label>'
 }
 return '<div class="prefRow"><div><b>'+title+'</b>'+(desc?'<p id="'+note+'">'+desc+'</p>':'')+'</div>'+action+'</div>'
}
function flagRow(key,title,desc=''){
 return row(title,desc,toggle(key,title,state[key]))
}
// Choice values are developer-defined, with existing booleans encoded as 0/1.
// Keep the v1 preference key. No layout, wallpaper or content state changes
// when this switch is used. Both editions share one material contract.
function syncMaterial(){
 const ui=state.windowsSettings?'windows':'modern'
 if(document.documentElement.dataset.ui!==ui)document.documentElement.dataset.ui=ui
 studio.classList.toggle('winSettings',state.windowsSettings)
}
function materialRow(link=''){
 return choiceRow('windowsSettings','界面风格',{Tablay:false,WinUI:true},'Tablay 使用实色，WinUI 使用毛玻璃。'+link)
}
function choiceRow(key,title,choices,desc=''){
 const options=Object.entries(choices).map(([text,value])=>
  '<option value="'+(typeof value==='boolean'?Number(value):esc(value))+'"'+(state[key]===value?' selected':'')+'>'+esc(text)+'</option>'
 ).join('')
 return row(title,desc,'<select class="prefSelect" name="'+key+'" aria-label="'+esc(title)+'">'+options+'</select>')
}

// Language names stay in their own language so the picker remains usable
// while the surrounding interface switches.
function languageRow(){
 const option=(value,label,native=false)=>'<option value="'+value+'"'+(native?' translate="no"':'')+
  (state.language===value?' selected':'')+'>'+label+'</option>'
 return row('界面语言','选择设置和主界面使用的语言。',
  '<select class="prefSelect" name="language" aria-label="界面语言">'+option('system','跟随系统')+
  option('zh','简体中文',true)+option('en','English',true)+'</select>')
}

// A click on the text or empty space of a single-choice setting opens the
// same native picker as clicking the value. Never intercept nested controls.
function bindPreferenceRows(panel){
 panel.addEventListener('click',e=>{
  if(e.defaultPrevented||e.target.closest('select,input,button,a,summary,label'))return
  const row=e.target.closest('.prefRow')
  if(!row||row.querySelectorAll('select').length!==1)return
  const select=row.querySelector('select:enabled')
  if(!select||row.querySelector('input:not([hidden]),button:not([data-setting-link])'))return
  select.focus({preventScroll:true})
  try{select.showPicker?.()}catch{} // Some embedded browsers only allow a tap on the select.
 })
 bindSwitches(panel)
 if(panel===studio)bindSwitches(dlg)
}

// Keep the native range input and its keyboard behavior. Repaint after a
// programmatic reset as well as during pointer/keyboard changes.
function paintRange(input){
 const min=Number(input.min)||0,max=input.max===''?100:Number(input.max)
 const ratio=max>min?(input.valueAsNumber-min)/(max-min):0
 input.classList.add('settingRange')
 input.style.setProperty('--range-fill',ratio*100+'%')
}

// CSS pixels inside a scaled settings sheet are different from pointer
// coordinates. Measure once per gesture, leaving step rounding to the input.
function rangePointer(input,rect,scale,x){
 const min=Number(input.min)||0,max=input.max===''?100:Number(input.max)
 const thumb=Number(input.dataset.rangeThumb)||19
 const travel=rect.width/scale-thumb
 if(!(travel>0&&max>min))return
 const rtl=getComputedStyle(input).direction==='rtl'
 const position=x=>(rtl?rect.right-x:x-rect.left)/scale-thumb/2
 const distance=position(x)-(input.valueAsNumber-min)*travel/(max-min)
 // Keep the grab point inside the thumb. A track click goes to that point.
 const grab=Math.abs(distance)<=thumb/2?distance:0
 return x=>{
  const before=input.value
  const ratio=Math.min(1,Math.max(0,(position(x)-grab)/travel))
  input.valueAsNumber=min+ratio*(max-min)
  if(input.value!==before)input.dispatchEvent(new Event('input',{bubbles:true,composed:true}))
 }
}

// Taps and Space still activate native checkboxes. Drag previews are local
// to this panel, and only a completed gesture emits a change.
function bindSwitches(panel){
 const lifetime=new AbortController()
 const on=(type,handle,capture=false)=>panel.addEventListener(type,handle,{capture,signal:lifetime.signal})
 const slider=input=>input.matches('input[type=range]:is(.settingRange,[data-range-thumb]):enabled')
 const step=key=>/^(Arrow(Left|Right|Up|Down)|Home|End|PageUp|PageDown)$/.test(key)
 const commit=input=>input.dispatchEvent(new Event('change',{bubbles:true}))
 let held=null,skip=null,nativeEdit=null
 function clear(){
  const press=held
  held=null
  if(!press)return
  press.input.style.removeProperty('--switch-shift')
  press.input.removeAttribute('data-dragging')
  return press
 }
 function cancel(e){
  const press=clear()
  if(!press)return
  const {input,start,range}=press
  if(!range){skip=input;return}
  if(!input.isConnected)return
  if(input.value!==start){
   input.value=start
   input.dispatchEvent(new Event('input',{bubbles:true,composed:true}))
  }
  // Give controls with their own reset (e.g. automatic width) the same
  // signal on keyboard cancellation as on a native interrupted gesture.
  if(e?.type!=='pointercancel'&&input.onpointercancel)input.dispatchEvent(new PointerEvent('pointercancel'))
 }
 function move(e){
  if(!held||held.id!==e.pointerId)return
  const {input,travel,x,y,start,scale,range}=held
  if(!input.isConnected||input.disabled)return cancel(e)
  if(range)return range(e.clientX)
  const dx=e.clientX-x,dy=e.clientY-y
  if(!held.drag){
   if(Math.max(Math.abs(dx),Math.abs(dy))<Math.min(5,travel*scale/2))return
   if(Math.abs(dy)>Math.abs(dx))return cancel(e)
   held.drag=true
   input.setAttribute('data-dragging','')
  }
  const pos=Math.max(0,Math.min(travel,(start?travel:0)+dx/scale))
  input.style.setProperty('--switch-shift',pos+'px')
  held.next=pos>=travel/2
 }
 on('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0||e.defaultPrevented)return
  cancel()
  skip=null
  const input=e.target
  const isRange=slider(input)
  if(!isRange&&!input.matches('input[role=switch][type=checkbox]:enabled'))return
  const rect=input.getBoundingClientRect(),scale=rect.width/input.offsetWidth
  if(!Number.isFinite(scale)||scale<=0)return
  const range=isRange&&rangePointer(input,rect,scale,e.clientX)
  const travel=input.offsetWidth-input.offsetHeight
  if(isRange ? !range : travel<=0)return
  if(range){
   e.preventDefault()
   input.focus({preventScroll:true})
   if(!input.isConnected||input.disabled)return
  }
  held={input,travel,scale,range,id:e.pointerId,x:e.clientX,y:e.clientY,start:range?input.value:input.checked}
  input.setPointerCapture(e.pointerId)
  if(range){input.setAttribute('data-dragging','');move(e)}
 })
 on('pointermove',move)
 on('pointerup',e=>{
  if(held?.id!==e.pointerId)return
  // A fast reversal can deliver its last coordinate only on pointerup.
  move(e)
  if(!held)return
  const {input,start,drag,next,range}=clear()
  if(range){
   if(input.isConnected&&input.value!==start)commit(input)
  }else if(drag){
   // Suppress the pointer's compatibility click, never a keyboard activation.
   skip=input
   if(start!==next&&input.checked===start)input.click()
  }
 })
 on('click',e=>{
  if(!skip||!e.detail||e.target!==skip&&e.target.closest('label')?.control!==skip)return
  skip=null
  e.preventDefault()
  e.stopImmediatePropagation()
 },true)
 for(const type of ['pointercancel','lostpointercapture']){
  on(type,e=>{if(e.pointerId===held?.id)cancel(e)},true)
 }
 on('focusout',e=>{
  if(e.target===nativeEdit)nativeEdit=null
  if(held?.input===e.target)cancel(e)
 })
 // Firefox can omit change when a key returns a dragged range to its
 // value at focus time. Complete only a native input left uncommitted.
 on('input',e=>{if(e.isTrusted&&slider(e.target))nativeEdit=e.target},true)
 on('change',e=>{if(e.target===nativeEdit)nativeEdit=null},true)
 on('keyup',e=>{
  if(e.target===nativeEdit&&step(e.key)){
   nativeEdit=null
   commit(e.target)
  }
 })
 on('keydown',e=>{
  if(!held)return
  if(e.key==='Escape'){
   e.preventDefault()
   e.stopPropagation()
   cancel(e)
  }else if(e.key==='Tab'||(held.range?step(e.key):e.key===' ')){
   // A keyboard action starts from the committed value. A later pointerup
   // must not overwrite it or turn a single key press into two changes.
   cancel(e)
  }
 },true)
 on('close',cancel)
 for(const event of ['blur','resize'])window.addEventListener(event,cancel,{signal:lifetime.signal})
 return ()=>{cancel();lifetime.abort()}
}
