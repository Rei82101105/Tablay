// A plugin supplies a widget. Its presence on a layout is a separate preference.
const Widgets=(()=>{
 const entries=new Map()
 const key=id=>currentStyleId()+'.'+id
 const hidden=id=>state.hiddenWidgets.includes(key(id))
 const visible=id=>entries.get(id).available()&&!hidden(id)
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
 register({id:'music',name:'音乐播放器',symbol:'music',selector:'#nowPlaying',
  available:()=>enabled('music'),apply:on=>document.body.classList.toggle('hidePlayer',!on)})
 // An unassigned widget follows Home. A user placement follows the
 // desktop's stable UID, including when that desktop is reordered.
 const scoped=id=>['clock','search','brand'].includes(id)
 function destination(id){
  if(!scoped(id)||state[id+'Everywhere'])return null
  return state.widgetPages?.[id]||{uid:state.pages[homeIndex()].uid,part:state.home?.part||0}
 }
 function together(a,b){
  if(currentStyleId()!=='tablet')return true
  const x=destination(a),y=destination(b)
  return !x||!y||x.uid===y.uid&&(!state.snapGrid||x.part===y.part)
 }
 function here(id){
  return currentStyleId()!=='tablet'||!destination(id)||widgetScreen(id)===pages.children[sheetIndex]
 }
 function resetPage(id){
  if(!state.widgetPages)return
  delete state.widgetPages[id]
  if(!Object.keys(state.widgetPages).length)delete state.widgetPages
 }
 function change(id,on,mode){
  const undo=LayoutHistory.capture(),brand=Brand.config()
  if(on&&currentStyleId()==='tablet'&&destination(id)&&(!here(id)||!visible(id)||id==='brand'&&!Brand.visible())){
   const sheet=pages.children[sheetIndex]
   if(sheet?.page==null)return
   if(isHomeScreen())resetPage(id)
   else (state.widgetPages??={})[id]={uid:current().uid,part:sheet.screenPart}
  }
  if(mode)brand.mode=mode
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
 function missingIcons(){
  if(!state.full||!['tablet','directory'].includes(state.layout))return []
  const native=LiveBar.active()
  const items=[]
  function collect(parent,path){
   for(const item of parent.items){
    if(native?LiveBar.hidden(item):Core.tileHidden(item,state.layout))items.push({item,path,native})
    else if(item.items)collect(item,path+' › '+item.name)
   }
  }
  if(native)collect(LiveBar.rootFolder(),'收藏夹栏')
  else for(const page of state.pages)collect(page,pageName(page))
  return items
 }
 function actions(target,add){
  const entry=[...entries.values()].find(w=>w.available()&&target?.closest(w.selector))
  const link=target?.closest('.launch,.siteLink')
  const item=link?.member||target?.closest('.app')?.item
  function marks(){
   const mode=Brand.config().mode
   for(const [value,name] of Object.entries(Brand.choices)){
    if(value==='hidden')continue
    add(name,'globe',()=>change('brand',true,value),{mark:value,checked:here('brand')&&!hidden('brand')&&value===mode})
   }
  }
  if(item){
   add('从桌面移除','trash',()=>changeIcon(item,true,!!link?.nativeEntry),{remove:'icon'})
  }else if(entry){
   if(entry.id==='brand')add('更换标志','globe',marks,{next:true})
   if(currentStyleId()==='tablet'&&scoped(entry.id)){
    const scope=entry.id+'Everywhere'
    add(state[scope]?'仅在主屏显示':'在所有桌面显示','layout',()=>{
     const undo=LayoutHistory.capture()
     state[scope]=!state[scope]
     resetPage(entry.id)
     if(draw())LayoutHistory.record(undo)
    })
   }
   add('从桌面移除','trash',()=>change(entry.id,false),{remove:entry.id})
  }else{
   for(const w of entries.values()){
    if(!w.available())continue
    const brand=w.id==='brand'
    const on=here(w.id)&&visible(w.id)&&(!brand||Brand.visible())
    add(w.name,w.symbol,brand?marks:()=>change(w.id,!on),{widget:w.id,checked:on,next:brand})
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
 return {register,visible,hidden,setVisible,sync,actions,change,here,together,destination,resetPage,
  available:()=>[...entries.values()].filter(entry=>entry.available())}
})()
