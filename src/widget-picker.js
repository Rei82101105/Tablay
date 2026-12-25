// The desktop owns placement and undo. This sheet only exposes registered
// widgets and the bundled marks, including those hidden on this layout.
const WidgetPicker=(()=>{
 function open(){
  if(!organizing||currentStyleId()!=='tablet'||dlg.open||studio.open||drag||opened)return
  const owner=state
  pop('小组件','<div id="widgetPicker"><div class="widgetOptions"></div></div>')
  const root=box.firstElementChild
  function option(parent,entry,name,mark){
   const active=Widgets.here(entry.id)&&(mark?Brand.visible()&&Brand.config().mode===mark:Widgets.visible(entry.id))
   const moving=!Widgets.here(entry.id)&&Widgets.visible(entry.id)&&(entry.id!=='brand'||Brand.visible())
   const button=document.createElement('button')
   button.type='button'
   button.title=moving?'移到此屏 · '+name:name
   button.dataset.widget=entry.id
   button.setAttribute('aria-pressed',String(active))
   button.setAttribute('aria-label',button.title)
   if(mark){
    button.dataset.mark=mark
    const logo=new Image()
    logo.src=Brand.source(mark)
    logo.alt=name
    logo.draggable=false
    button.append(logo)
   }else{
    const symbol=Object.hasOwn(icons,entry.symbol)?entry.symbol:'grid'
    button.innerHTML=icon(symbol)+'<span>'+esc(name)+'</span>'
   }
   button.insertAdjacentHTML('beforeend',icon(active?'check':moving?'movePage':'plus'))
   button.onclick=()=>{
    dlg.close()
    if(organizing&&state===owner&&currentStyleId()==='tablet'&&entry.available()){
     Widgets.change(entry.id,!active,mark)
    }
   }
   parent.append(button)
  }
  for(const entry of Widgets.available()){
   if(entry.id!=='brand'){
    option(root.firstElementChild,entry,entry.name)
    continue
   }
   const title=document.createElement('h3')
   title.textContent=entry.name
   const marks=document.createElement('div')
   marks.className='widgetMarks'
   marks.setAttribute('role','group')
   marks.setAttribute('aria-label',entry.name)
   for(const [id,name] of Object.entries(Brand.choices)){
    if(id!=='hidden')option(marks,entry,name,id)
   }
   root.append(title,marks)
  }
  function dismiss(event){
   if(event.target!==dlg||!root.isConnected)return
   const rect=dlg.getBoundingClientRect()
   if(event.clientY<rect.top||event.clientX<rect.left||event.clientX>rect.right)dlg.close()
  }
  dlg.addEventListener('click',dismiss)
  dlg.addEventListener('close',()=>{
   dlg.removeEventListener('click',dismiss)
   root.remove()
  },{once:true})
 }
 return {open}
})()
