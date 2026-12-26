// Minimal and directory have a single logo slot each. Phone placements
// own their bindings, including a separate choice for each mark in the slot.
const WidgetSwitch=(()=>{
 const configurable=()=>!privateHost&&(hasDesktop()||Core.desktops.length>0&&!!state.widgetTargets)
 const source=(layout,widget,owner=state)=>({layout,owner,key:layout==='tablet'?widget:layout+'.'+widget})
 function fromElement(el){
  if(privateHost||!el)return
  const layout=currentStyleId()
  if(layout==='tablet'){
   const row=DesktopWidgets.item(el)
   if(row)return source(layout,row.type==='clock'?'clock':row.mode,row)
  }else if(layout==='minimal'||layout==='directory'){
   const id=el.classList.contains('miniClock')?'clock':Brand.config().mode
   if(id!=='hidden')return source(layout,id)
  }
 }
 // An absent preference keeps the original toggle. False explicitly disables it.
 function target({owner,key,layout}){
  const id=owner.widgetTargets?.[key]??(layout==='minimal'?'':'minimal')
  // Preserve the stored choice for a reinstall, but retire absent destinations.
  return id&&id!=='minimal'&&!Core.desktopFor(id)?false:id
 }
 const available=id=>id==='minimal'||Core.canView(state,id)
 function missing(id){
  const plugin=Core.desktopFor(id)
  return plugin.name+'（'+(!installed(plugin.id)?'已移除':'未启用')+'）'
 }
 function choices(ref){
  const items=styles().filter(item=>item.layout!==ref.layout)
  if(ref.layout==='minimal')items.unshift({layout:'',name:'上次桌面',symbol:'restore'})
  const id=target(ref)
  if(id&&!available(id))items.push({layout:id,name:missing(id),symbol:'plugin',disabled:true})
  items.push({layout:false,name:'不切换',symbol:'close'})
  return items
 }
 function fill(select,ref){
  select.replaceChildren()
  for(const {name,layout,disabled} of choices(ref)){
   const option=new Option(name,layout===false?'-':layout)
   option.disabled=!!disabled
   select.add(option)
   option.selected=layout===target(ref)
  }
 }
 function update(ref,id){
  if(id===target(ref)||!choices(ref).some(o=>o.layout===id&&!o.disabled))return false
  const {owner,key,layout}=ref
  // Copies may initially share this map. Always replace it when editing.
  const next={...owner.widgetTargets}
  if(id===''||id==='minimal'&&layout!=='minimal')delete next[key]
  else next[key]=id
  if(Object.keys(next).length)owner.widgetTargets=next
  else delete owner.widgetTargets
  return true
 }
 function saveTarget(ref,id){
  if(!configurable())return
  const undo=organizing&&(ref.owner===state||state.placements?.includes(ref.owner))&&LayoutHistory.capture()
  if(update(ref,id)&&commitView(syncMenuPlugins)&&undo)LayoutHistory.record(undo)
 }
 function sync(el){
  const ref=!organizing&&fromElement(el)
  const id=ref&&target(ref)
  if(ref&&id!==false&&(id||hasDesktop())){
   el.tabIndex=0
   el.setAttribute('role','button')
   el.title=!id?'切换极简与桌面 · Alt + M':!available(id)?missing(id):
    '切换到'+(id==='minimal'?'极简模式':Core.desktopFor(id).name)
  }else{
   el.title=''
   el.removeAttribute('tabindex')
   el.removeAttribute('role')
  }
 }
 function activate(el){
  const ref=fromElement(el)
  if(!ref||organizing)return
  const id=target(ref)
  if(id===false)return
  if(!id)return hasDesktop()&&switchView()
  if(!available(id))return msg(missing(id))
  return view(id!=='minimal',id)
 }
 function actions(el,add){
  const ref=fromElement(el)
  if(!ref||!configurable())return
  const options=choices(ref)
  const current=options.find(option=>option.layout===target(ref))
  add('点击切换到','group',()=>{
   for(const {name,layout,symbol,disabled} of options){
    const b=add(name,symbol,()=>saveTarget(ref,layout),{checked:target(ref)===layout})
    b.disabled=!!disabled
   }
  },{next:true,value:current?.name})
 }
 return {configurable,source,fill,update,saveTarget,sync,activate,actions}
})()

// A plugin supplies a widget. Its presence on a layout is a separate preference.
const Widgets=(()=>{
 const entries=new Map()
 const key=id=>currentStyleId()+'.'+id
 const hidden=id=>state.hiddenWidgets.includes(key(id))
 const visible=id=>!!entries.get(id)?.available()&&(feature('full')&&DesktopWidgets.active()&&DesktopWidgets.supports(id)?
  state.placements?.some(row=>row.type===id):!hidden(id))
 function register({id,name,symbol,selector,available=()=>true,apply,menu,preview,controls,syncFields}){
  if(!/^[a-z][a-z0-9-]{0,47}$/.test(id)||entries.has(id)||!name||!selector)throw Error('Invalid widget '+id)
  entries.set(id,{id,name,symbol,selector,available,apply,menu,preview,controls,syncFields})
 }
 function setVisible(id,on){
  const k=key(id)
  state.hiddenWidgets=state.hiddenWidgets.filter(v=>v!==k)
  if(!on)state.hiddenWidgets.push(k)
 }
 function sync(){
  for(const entry of entries.values()){
   const on=visible(entry.id)
   if(entry.apply)entry.apply(on)
   else for(const el of document.querySelectorAll(entry.selector))el.hidden=!on
  }
 }
 register({id:'search',name:'搜索框',symbol:'lens',selector:'main form',menu:searchMenu})
 register({id:'brand',name:'品牌标志',symbol:'globe',selector:'#brand',menu:brandMenu,
  available:()=>!state.full||['tablet','directory'].includes(state.layout),apply:()=>Brand.render()})
 function change(id,on,mode){
  if(feature('full')&&DesktopWidgets.active()&&DesktopWidgets.supports(id))return DesktopWidgets.add({type:id,mode})
  const undo=LayoutHistory.capture()
  if(mode)Brand.config().mode=mode
  setVisible(id,on)
  if(draw()){
   if(on)LayoutHistory.record(undo)
   else msg('已从当前布局移除',undo)
  }
 }
 function changeIcon(item,hide,native){
  if(native){
   LiveBar.setHidden(item,hide)
   return
  }
  const parent=parentOf(item)
  if(!parent)return
  const undo=snapshot()
  if(hide){
   freezeVisibleCells(parent)
   Core.setTileHidden(item,state.layout,true)
  }else restoreTiles([{parent,item}])
  if(draw()){
   if(hide)msg('已从当前布局移除',undo)
   else LayoutHistory.record(undo)
  }
 }
 function missingIcons(deep=false){
  if(!state.full||!['tablet','directory'].includes(state.layout))return []
  const native=RuntimeProfile.needs('bar')&&LiveBar.active()
  const items=[]
  function collect(parent,path){
   for(const item of parent.items){
    if(native?LiveBar.hidden(item):Core.tileHidden(item,state.layout)){
     items.push({item,parent,path,native})
     if(!deep)continue
    }
    if(item.items)collect(item,path+' › '+item.name)
   }
  }
  if(native)collect(LiveBar.rootFolder(),'收藏夹栏')
  else for(const page of state.pages)collect(page,pageName(page))
  return items
 }
 function hasMissingIcons(){
  if(!state.full||!['tablet','directory'].includes(state.layout))return false
  if(RuntimeProfile.needs('bar')&&LiveBar.active())return !!missingIcons().length
  return state.pages.some(page=>hasHiddenItem(page,state.layout))
 }
 function restoreIcons(){
  if(!hasMissingIcons())return
  const owner=state,layout=state.layout,native=RuntimeProfile.needs('bar')&&LiveBar.active()
  const icons=missingIcons()
  const all=!native&&(icons.length>1||icons.some(({item})=>item.items&&hasHiddenItem(item,layout)))
  pop('恢复隐藏图标','<div class="shelf" id="restoreList"></div>'+
   (all?'<button class="btn primary wide" id="restoreEveryIcon">全部恢复</button>':''))
  const list=$('#restoreList')
  function restore(entry){
   if(owner!==state||layout!==state.layout||native!==(RuntimeProfile.needs('bar')&&LiveBar.active()))return dlg.close()
   if(native){
    dlg.close()
    changeIcon(entry.item,false,true)
    return
   }
   const undo=snapshot()
   // Restoring a folder alone keeps its independently hidden children private.
   restoreTiles(entry?[entry]:missingIcons(true),layout)
   finish(entry?'已恢复「'+entry.item.name+'」':'已恢复全部图标',undo)
  }
  for(const entry of icons){
   const {item,path}=entry
   const button=document.createElement('button')
   button.className='item'
   button.dataset.restore=item.uid
   button.setAttribute('aria-label','恢复'+item.name)
   button.innerHTML=icon(item.items?'folder':'globe')+'<span>'+esc(item.name)+'<small>'+esc(path)+'</small></span><span class="spacer"></span>'+icon('restore')
   button.onclick=()=>restore(entry)
   list.append(button)
  }
  if(all)$('#restoreEveryIcon').onclick=()=>restore()
  dlg.addEventListener('close',()=>{if(list.isConnected)box.replaceChildren()},{once:true})
 }
 // Context actions belong to the registered provider. Only a real desktop
 // element may acquire a menu, never a preview, input or search suggestion.
 function context(target){
  if(!target?.closest||!organizing&&target.closest('input,textarea,select,[contenteditable=true],#engine,.engineCopy,#engineBar,#suggest'))return
  const row=feature('full')&&DesktopWidgets.item(target)
  if(row){
   const entry=entries.get(row.type)
   if(entry?.available())return {entry,row,el:target.closest('[data-placement]')}
   return
  }
  const pill=target.closest('#nowPlaying .bgm-pill')
  if(!pill&&!target.closest('main'))return
  for(const entry of entries.values()){
   const el=target.closest(entry.selector)
   if(el&&visible(entry.id))return {entry,el:pill||el}
  }
 }
 function searchMenu({el,add,edit}){
  add('搜索框设置','sliders',edit)
  if(!organizing&&!privateHost){
   add('选择搜索引擎','lens',()=>el.querySelector('#engine,.engineCopy').click())
   add('管理备选引擎','globe',()=>Engines.quick())
  }
 }
 function brandMenu({el,add,marks,edit}){
  add('标志设置','sliders',edit)
  add('更换标志','globe',marks,{next:true})
  WidgetSwitch.actions(el,add)
 }
 function actions(target,add,x,y,widget){
  const tablet=feature('full')&&DesktopWidgets.active()
  const {entry,row:placement}=widget||{}
  if(tablet&&!entry)DeskClipboard.actions(target,add,x,y)
  function configure(changes){
   if(!DesktopWidgets.configure(placement,{...placement,...changes}))msg('空间不足，请缩小组件或腾出位置')
  }
  const link=target?.closest('.launch,.siteLink')
  const item=link?.member||target?.closest('.app')?.item
  function marks(){
   const mode=placement?.mode||Brand.config().mode
   for(const [value,name] of Object.entries(Brand.choices)){
    if(value==='hidden')continue
    add(name,'globe',()=>placement?configure({mode:value}):change('brand',true,value),{mark:value,checked:tablet?!!placement&&value===mode:!hidden('brand')&&value===mode})
   }
  }
  if(item){
   if(tablet&&item.items&&current().items.includes(item))add(folderSizeLabel(item),'grid',()=>resizeFolder(item))
   add('从桌面移除','trash',()=>changeIcon(item,true,!!link?.nativeEntry),{remove:'icon'})
  }else if(entry){
   const edit=()=>WidgetEditor.inspect(entry,placement)
   entry.menu?.({...widget,add,configure,edit,marks})
   if(placement&&organizing){
    DeskClipboard.actions(target,add,x,y)
    add('管理小组件','edit',()=>WidgetPicker.open(placement))
   }
   add('从桌面移除','trash',()=>placement?DesktopWidgets.remove(placement):change(entry.id,false),{remove:entry.id})
  }else{
   if(tablet)add('小组件市场','gallery',()=>WidgetPicker.open())
   for(const w of entries.values()){
    if(!w.available())continue
    const brand=w.id==='brand'
    const on=!tablet&&visible(w.id)&&(!brand||Brand.visible())
    add(w.name,w.symbol,brand?marks:()=>change(w.id,!on),{widget:w.id,checked:tablet?undefined:on,next:brand})
   }
   if(LayoutHistory.canRestore())add('恢复编辑前的布局','restore',LayoutHistory.restoreSession)
   const empty=feature('full')&&editableEmptyPage()
   if(empty)add('删除空白桌面','trash',()=>{
    if(editableEmptyPage()===empty)deleteDesktop(empty)
   },{remove:'emptyPage'})
   const icons=missingIcons()
   if(icons.length)add('恢复图标（'+icons.length+'）','restore',()=>{
    for(const {item,path,native} of icons){
     const b=add(item.name,item.items?'folder':'globe',()=>changeIcon(item,false,native),{restore:item.uid})
     b.title=path+' › '+item.name
    }
   },{next:true})
  }
 }
 return {register,visible,hidden,setVisible,sync,context,actions,change,hasMissingIcons,restoreIcons,
  available:()=>[...entries.values()].filter(entry=>entry.available()).sort((a,b)=>{
   const order=['clock','calendar','search','brand','music']
   return order.indexOf(a.id)-order.indexOf(b.id)
  })}
})()
