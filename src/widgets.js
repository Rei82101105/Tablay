// A plugin supplies a widget. Its presence on a layout is a separate preference.
const Widgets=(()=>{
 const entries=new Map()
 const key=id=>currentStyleId()+'.'+id
 const hidden=id=>state.hiddenWidgets.includes(key(id))
 const visible=id=>!!entries.get(id)?.available()&&(!Core.lite&&DesktopWidgets.active()&&DesktopWidgets.supports(id)?
  state.placements?.some(row=>row.type===id):!hidden(id))
 function register({id,name,symbol,selector,available=()=>true,apply}){
  if(!/^[a-z][a-z0-9-]{0,47}$/.test(id)||entries.has(id)||!name||!selector)throw Error('Invalid widget '+id)
  entries.set(id,{id,name,symbol,selector,available,apply})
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
 register({id:'clock',name:'时钟与日期',symbol:'time',selector:'#clock',available:()=>enabled('clock')})
 register({id:'search',name:'搜索框',symbol:'lens',selector:'main form'})
 register({id:'brand',name:'品牌标志',symbol:'globe',selector:'#brand',
  available:()=>!state.full||['tablet','directory'].includes(state.layout),apply:()=>Brand.render()})
 if(!Core.via)register({id:'music',name:'音乐播放器',symbol:'music',selector:'#nowPlaying',
  available:()=>enabled('music'),apply:on=>document.body.classList.toggle('hidePlayer',!on)})
 function change(id,on,mode){
  if(!Core.lite&&DesktopWidgets.active()&&DesktopWidgets.supports(id))return DesktopWidgets.add({type:id,mode})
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
  const native=LiveBar.active()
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
  if(Core.lite||!state.full||!['tablet','directory'].includes(state.layout))return false
  if(LiveBar.active())return !!missingIcons().length
  return state.pages.some(page=>hasHiddenItem(page,state.layout))
 }
 function restoreIcons(){
  if(!hasMissingIcons())return
  const owner=state,layout=state.layout,native=LiveBar.active()
  const icons=missingIcons()
  const all=!native&&(icons.length>1||icons.some(({item})=>item.items&&hasHiddenItem(item,layout)))
  pop('恢复隐藏图标','<div class="shelf" id="restoreList"></div>'+
   (all?'<button class="btn primary wide" id="restoreEveryIcon">全部恢复</button>':''))
  const list=$('#restoreList')
  function restore(entry){
   if(owner!==state||layout!==state.layout||native!==LiveBar.active())return dlg.close()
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
 function actions(target,add,x,y){
  const tablet=!Core.lite&&DesktopWidgets.active()
  const placement=tablet&&DesktopWidgets.item(target)
  if(tablet)DeskClipboard.actions(target,add,x,y)
  const entry=[...entries.values()].find(w=>w.available()&&target?.closest(w.selector))
  const link=target?.closest('.launch,.siteLink')
  const item=link?.member||target?.closest('.app')?.item
  function marks(){
   const mode=placement?.mode||Brand.config().mode
   for(const [value,name] of Object.entries(Brand.choices)){
    if(value==='hidden')continue
    add(name,'globe',()=>placement?DesktopWidgets.mark(placement,value):change('brand',true,value),{mark:value,checked:tablet?!!placement&&value===mode:!hidden('brand')&&value===mode})
   }
  }
  if(item){
   add('从桌面移除','trash',()=>changeIcon(item,true,!!link?.nativeEntry),{remove:'icon'})
  }else if(placement){
   if(placement.type==='brand')add('更换标志','globe',marks,{next:true})
   add('从桌面移除','trash',()=>DesktopWidgets.remove(placement),{remove:placement.type})
  }else if(entry){
   if(entry.id==='brand')add('更换标志','globe',marks,{next:true})
   add('从桌面移除','trash',()=>change(entry.id,false),{remove:entry.id})
  }else{
   for(const w of entries.values()){
    if(!w.available())continue
    const brand=w.id==='brand'
    const on=!tablet&&visible(w.id)&&(!brand||Brand.visible())
    add(w.name,w.symbol,brand?marks:()=>change(w.id,!on),{widget:w.id,checked:tablet?undefined:on,next:brand})
   }
   if(LayoutHistory.canRestore())add('恢复编辑前的布局','restore',LayoutHistory.restoreSession)
   const empty=!Core.lite&&editableEmptyPage()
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
 return {register,visible,hidden,setVisible,sync,actions,change,hasMissingIcons,restoreIcons,
  available:()=>[...entries.values()].filter(entry=>entry.available())}
})()
