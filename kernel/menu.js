function syncMenu(){
 const toggle=$('#editMode')
 toggle.toggleAttribute('data-menu-off',!state.menuItems.includes('editMode'))
 toggle.setAttribute('aria-pressed',String(organizing))
 toggle.innerHTML=icon(organizing?'check':'edit')+(organizing?'退出编辑模式':'编辑模式')
}
function changeWidget(id,on,mode){
 const undo=LayoutHistory.capture()
 if(mode)state.brand.mode=mode
 const key='minimal.'+id
 state.hiddenWidgets=state.hiddenWidgets.filter(v=>v!==key)
 if(!on)state.hiddenWidgets.push(key)
 if(!draw())return
 LayoutHistory.record(undo)
 if(!on)msg('已从当前布局移除',()=>LayoutHistory.step())
}

function setupMenu(){
 const menu=$('#deskMenu'),actions=$('#layoutActions'),picker=$('#editWidgets')
 const controls=()=>[...menu.querySelectorAll('button')].filter(b=>b.offsetWidth&&!b.disabled)
 const busy=()=>studio.open||dlg.open||Minimal.dragging
 const blank=target=>!target.closest('form,button,a,input,select,textarea,dialog,#deskMenu,#msg')
 function widget(target){
  if(!organizing&&target?.closest('input,textarea,select,[contenteditable=true],#engine,#engineBar,#suggest'))return null
  return target?.closest('.miniSearch,.miniBrand')||null
 }
 let hold,returnTo,start,swallowUntil=0
 $('#editMode').onclick=()=>organize(!organizing)
 $('#doneEditing').onclick=()=>organize(false)
 picker.innerHTML=icon('plus')
 picker.onclick=e=>{
  if(!menu.hidden)return close()
  const r=picker.getBoundingClientRect()
  show(r.right-184,r.bottom+7,e.detail===0)
  UIMotion.anchor(menu,r.x+r.width/2,r.y+r.height/2)
  picker.setAttribute('aria-expanded','true')
 }
 function close(restore=false){
  if(menu.hidden)return
  UIMotion.dismiss(menu)
  picker.setAttribute('aria-expanded','false')
  if(restore&&returnTo?.isConnected)returnTo.focus({preventScroll:true})
 }
 function position(x,y,keyboard,resume){
  UIMotion.reveal(menu)
  menu.scrollTop=0
  menu.style.left=Math.max(8,Math.min(x,innerWidth-menu.offsetWidth-8))+'px'
  menu.style.top=Math.max(8,Math.min(y,innerHeight-menu.offsetHeight-8))+'px'
  UIMotion.anchor(menu,x,y)
  if(keyboard)focusMenuAction(controls(),actions,resume,menu.hasAttribute('data-submenu'))
 }
 function show(x,y,keyboard=false,target=null,resume){
  if(busy())return
  hidePanel()
  const owner=state,editing=organizing
  const el=widget(target)
  const kind=el===Brand.widget?'brand':el?'search':''
  delete menu.dataset.submenu
  if(kind)menu.dataset.widgetKind=kind
  else delete menu.dataset.widgetKind
  menu.setAttribute('aria-label',kind==='brand'?'品牌标志':kind?'搜索框':'桌面操作')
  actions.replaceChildren()
  actions.hidden=!editing&&!el
  function add(label,symbol,run,options={}){
   const b=document.createElement('button')
   for(const key of ['remove','widget','mark'])if(options[key])b.dataset[key]=options[key]
   if(options.checked!=null)b.setAttribute('aria-pressed',String(options.checked))
   if(options.next)b.dataset.next='true'
   b.innerHTML=icon(symbol)+'<span>'+esc(label)+'</span>'+
    (options.next?icon('right'):options.checked?icon('check'):'')
   if(options.mark){
    const logo=new Image()
    logo.className='markPreview'
    logo.alt=label
    logo.src=Brand.source(options.mark)
    b.setAttribute('aria-label',label)
    b.querySelector('span').replaceChildren(logo)
    b.querySelector('svg').remove()
   }
   b.onclick=e=>{
    if(editing!==organizing||owner!==state||el?.hidden)return close()
    if(options.next){
     const left=menu.offsetLeft,top=menu.offsetTop,index=Array.from(actions.children).indexOf(b)
     actions.replaceChildren()
     menu.dataset.submenu=''
     const back=add('返回','left',event=>show(x,y,event.detail===0,el,index))
     back.dataset.back=''
     run()
     position(left,top,e.detail===0)
    }else run()
   }
   actions.append(b)
   return b
  }
  function marks(){
   for(const [mark,label] of Object.entries(Brand.choices)){
    if(mark==='hidden')continue
    add(label,'globe',()=>changeWidget('brand',true,mark),
     {mark,checked:Brand.visible()&&mark===state.brand.mode})
   }
  }
  if(kind){
   if(kind==='brand')add('更换标志','globe',marks,{next:true})
   else{
    if(!editing){
     add('选择搜索引擎','lens',()=>$('#engine').click())
     add('管理备选引擎','globe',()=>Engines.quick())
    }
    add('搜索设置','sliders',()=>settings('search'))
   }
   add('从桌面移除','trash',()=>changeWidget(kind,false),{remove:kind})
  }else if(editing){
   const on=widgetVisible('search')
   add('搜索框','lens',()=>changeWidget('search',!on),{widget:'search',checked:on})
   add('品牌标志','globe',marks,{widget:'brand',checked:Brand.visible(),next:true})
  }
  if(menu.hidden)returnTo=document.activeElement
  syncMenu()
  position(x,y,keyboard,resume)
 }
 menu.addEventListener('click',e=>{
  if(e.target.closest('button:not([data-next],[data-back])'))close(true)
 },true)
 document.addEventListener('contextmenu',e=>{
  if(menu.contains(e.target)){e.preventDefault();return}
  if(e.defaultPrevented||busy())return
  if(!organizing&&e.target.closest('input,textarea,[contenteditable=true]'))return
  e.preventDefault()
  clearTimeout(hold)
  if(e.pointerType==='touch')swallowUntil=performance.now()+750
  show(e.clientX,e.clientY,false,e.target)
 })
 document.addEventListener('keydown',e=>{
  if(busy()||e.isComposing||e.defaultPrevented)return
  if(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10'){
   const el=widget(e.target)
   if(!organizing&&!el&&!blank(e.target))return
   const r=el?.getBoundingClientRect()
   e.preventDefault()
   show(r?r.x+r.width/2:innerWidth/2,r?r.y+r.height/2:innerHeight/2,true,el)
   return
  }
  if(menu.hidden)return
  if((e.key==='ArrowLeft'||e.key==='Escape')&&menu.hasAttribute('data-submenu')){
   e.preventDefault();actions.querySelector('[data-back]').click();return
  }
  if(e.key==='ArrowRight'&&e.target.matches('[data-next]')){
   e.preventDefault();e.target.click();return
  }
  const items=controls(),n=items.indexOf(document.activeElement)
  const next={ArrowDown:n+1,ArrowUp:n<0?items.length-1:n-1,Home:0,End:items.length-1}
  if(Object.hasOwn(next,e.key)){
   e.preventDefault()
   items[(next[e.key]+items.length)%items.length]?.focus()
  }else if(e.key==='Escape'){e.preventDefault();close(true)}
  else if(e.altKey||e.key==='/')close()
 },true)
 document.addEventListener('focusin',e=>{if(!menu.contains(e.target)&&e.target!==picker)close()})
 function cancelHold(){clearTimeout(hold);start=null}
 document.addEventListener('pointerdown',e=>{
  cancelHold()
  if(!menu.contains(e.target)&&!picker.contains(e.target))close()
  if(e.isPrimary&&e.pointerType!=='mouse')swallowUntil=0
  if(!e.isPrimary||e.pointerType==='mouse'||busy()||(!widget(e.target)&&!blank(e.target)))return
  start={x:e.clientX,y:e.clientY}
  hold=setTimeout(()=>{
   swallowUntil=performance.now()+750
   show(start.x+6,start.y+6,false,e.target)
  },500)
 })
 document.addEventListener('pointermove',e=>{
  if(start&&Math.hypot(e.clientX-start.x,e.clientY-start.y)>9)cancelHold()
 })
 for(const name of ['pointerup','pointercancel'])document.addEventListener(name,cancelHold)
 document.addEventListener('click',e=>{
  if(performance.now()<swallowUntil){e.preventDefault();e.stopPropagation()}
  swallowUntil=0
 },true)
 for(const name of ['blur','resize'])window.addEventListener(name,()=>{cancelHold();close()})
 return close
}
