// Edit the actual desktop in place. Convert pointer coordinates back to
// layout pixels, leaving screen-space hit testing and the drag ghost alone.
const PhoneEdit=(()=>{
 const narrow=matchMedia('(max-width:740px) and (min-height:480px)')
 const body=document.body,main=$('main')
 const done=$('#doneEditing'),doneLabel=done.textContent
 done.setAttribute('aria-label',doneLabel)
 done.title=doneLabel
 const controls=document.createElement('div')
 controls.id='phoneEditor'
 controls.hidden=true
 controls.innerHTML=
  '<button class="phonePeek" id="phoneBefore" aria-label="上一屏"></button>'+
  '<button class="phonePeek" id="phoneAfter" aria-label="下一屏"></button>'+
  '<div id="phoneTools">'+
  '<button id="phoneWidgets" aria-label="小组件" title="小组件">'+icon('plugin')+'</button>'+
  '<button id="phoneWallpaper" aria-label="壁纸" title="壁纸">'+icon('paint')+'</button>'+
  '<button id="phoneSettings" aria-label="桌面设置" title="桌面设置">'+icon('settings')+'</button></div>'+
  '<div id="pageTools"><button id="pageGrip" title="拖动调整桌面顺序" aria-label="拖动调整桌面顺序"><i></i></button>'+
  '<button id="phoneHome" aria-label="设为主屏">'+icon('home')+'</button>'+
  '<button id="phoneDelete" aria-label="删除空白桌面">'+icon('trash')+'</button></div>'
 body.append(controls)
 const overview=$('#deskOverview'),grip=$('#pageGrip'),home=$('#phoneHome')
 let scale=1,move
 function rect(el){
  const r=el.getBoundingClientRect()
  if(scale===1)return r
  const x=(innerWidth*(1-scale)/2),y=innerHeight*(1-scale)/2-14
  return {left:(r.left-x)/scale,right:(r.right-x)/scale,top:(r.top-y)/scale,bottom:(r.bottom-y)/scale,
   width:r.width/scale,height:r.height/scale}
 }
 function sync(index=sheetIndex){
  const active=narrow.matches&&organizing&&currentStyleId()==='tablet'
  if(active===controls.hidden){
   controls.hidden=!active
   body.classList.toggle('phoneEditing',active)
   if(active)$('#phoneSettings').before(overview)
   else $('#editWidgets').before(overview)
   overview.setAttribute('aria-label','桌面总览')
   overview.title='桌面总览'
   overview.innerHTML=active?icon('grid'):'总览'
   done.innerHTML=active?icon('check'):doneLabel
  }
  if(!active){finish(false);scale=1;return}
  const zoom=Math.min(.78,1-184/innerHeight)
  if(scale!==zoom){
   scale=zoom
   body.style.setProperty('--phone-scale',scale)
  }
  const sheet=pages.children[index]
  $('#pageTools').hidden=!sheet||sheet.page==null
  home.setAttribute('aria-pressed',String(index===homeSheet()))
  grip.hidden=state.pages.length<2
  $('#phoneBefore').hidden=!state.horizontal||!index
  $('#phoneAfter').hidden=!state.horizontal||index>=pages.childElementCount-1
  $('#phoneDelete').hidden=!editableEmptyPage()||index!==sheetIndex
 }
 $('#phoneBefore').onclick=()=>goPage(sheetIndex-1)
 $('#phoneAfter').onclick=()=>goPage(sheetIndex+1)
 $('#phoneWidgets').onclick=()=>{
  if(!isHomeScreen())goPage(homeSheet(),false)
  WidgetPicker.open()
 }
 $('#phoneWallpaper').onclick=()=>PhoneWallpaper.open()
 $('#phoneSettings').onclick=()=>settings('full')
 home.onclick=()=>{if(!drag&&pages.children[sheetIndex]?.page!=null)setCurrentHome()}
 $('#phoneDelete').onclick=()=>{const p=editableEmptyPage();if(p)deleteDesktop(p)}
 function finish(commit){
  if(!move)return
  const {page,to}=move
  move=null
  main.style.translate=''
  grip.classList.remove('moving')
  const from=state.pages.indexOf(page)
  if(!commit||from<0||from===to||!state.pages[to])return
  LayoutHistory.commit('已调整桌面顺序',()=>{
   state.home??={uid:state.pages[0].uid,part:0}
   state.pages.splice(from,1)
   state.pages.splice(to,0,page)
   state.page=to
  })
 }
 grip.addEventListener('touchmove',e=>{if(move&&e.cancelable)e.preventDefault()},{passive:false})
 grip.onpointerdown=e=>{
  if(!e.isPrimary||e.button||drag||move)return
  delete grip.dataset.target
  grip.setPointerCapture(e.pointerId)
  move={id:e.pointerId,page:current(),x:e.clientX,y:e.clientY,to:state.page}
  grip.classList.add('moving')
 }
 grip.onpointermove=e=>{
  if(move?.id!==e.pointerId)return
  const horizontal=state.horizontal
  const delta=horizontal?e.clientX-move.x:e.clientY-move.y
  const step=Math.round(delta/Math.min(126,(horizontal?innerWidth:innerHeight)*.28))
  move.to=Math.min(state.pages.length-1,Math.max(0,state.page+step))
  const offset=delta*(move.to===state.page ? .35 : .68)+'px'
  main.style.translate=horizontal?offset:'0 '+offset
  grip.dataset.target='第 '+(move.to+1)+' 页'
 }
 grip.onpointerup=e=>{if(move?.id===e.pointerId)finish(true)}
 grip.onpointercancel=grip.onlostpointercapture=()=>finish(false)
 window.addEventListener('resize',()=>{finish(false);sync()})
 window.addEventListener('blur',()=>finish(false))
 return {sync,rect,scale:()=>scale}
})()
