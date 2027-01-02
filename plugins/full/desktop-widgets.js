// A placement belongs to a desktop, never to "Home". The hosting plugin
// supplies behavior, but each placement owns its own identity and geometry.
const DesktopWidgets=(()=>{
 const roots={search:q.form,brand:Brand.widget,calendar:null,weather:null}
 if($('#clock')&&typeof paintClock==='function')roots.clock=$('#clock')
 const supports=type=>Object.hasOwn(roots,type)&&(type!=='weather'||typeof WeatherWidget!=='undefined')&&
  (type!=='clock'||typeof feature!=='function'||feature(type))
 const active=()=>state.full&&state.layout==='tablet'
 const nodes=new Map(),records=new Map(),queries=new Map()
 let regions=[],clockRows=[],selection,searchId,searchCount=0
 const item=target=>records.get(target?.closest?.('[data-placement]')?.dataset.placement)
 const selected=()=>records.get(selection)
 const count=page=>state.placements?.filter(p=>p.page===page.uid).length||0
 document.addEventListener('pointerdown',e=>{
  if(organizing&&e.isPrimary&&!e.target.closest('#deskMenu,#phoneTools'))selection=item(e.target)?.uid
 },true)
 function prepare(){
  if(active()&&!state.placements){
   for(const row of Core.placements(state))snapshotSize(row)
  }
  if(!state.placements)return
  const pages=new Set(state.pages.map(page=>page.uid))
  if(state.placements.some(row=>!pages.has(row.page)))state.placements=state.placements.filter(row=>pages.has(row.page))
 }
 function snapshotSize(row){
  const keys=row.type==='clock'?['timeSize','dateSize']:row.type==='search'?['searchWidth','searchHeight']:[]
  for(const key of keys)row[key]??=state.desktopStyle[key]
  if(row.type==='brand')row.size??=72
 }
 function remove(row){
  if(!state.placements.includes(row))return
  const undo=LayoutHistory.capture()
  state.placements=state.placements.filter(p=>p!==row)
  if(draw()){
   if(organizing)LayoutHistory.record(undo)
   else msg('已从桌面移除',undo)
  }
 }
 // Search popovers and the IME stay on one live form. Transfer that form
 // to the selected placement before focusing it. Never clone IDs or dialogs.
 function activate(row){
  if(!row||searchId===row.uid)return
  const a=nodes.get(searchId),b=nodes.get(row.uid)
  if(!a||!b)return
  hidePanel()
  queries.set(searchId,q.value)
  q.value=queries.get(row.uid)||''
  nodes.set(searchId,b)
  nodes.set(row.uid,a)
  b.dataset.placement=searchId
  a.dataset.placement=row.uid
  for(const pair of pageWidgets)pair[1]=nodes.get(pair[0])
  const style=a.style.cssText
  a.style.cssText=b.style.cssText
  b.style.cssText=style
  for(const name of ['compactBar','above']){
   const yes=a.classList.contains(name)
   a.classList.toggle(name,b.classList.contains(name))
   b.classList.toggle(name,yes)
  }
  b.querySelector('input').value=queries.get(searchId)||''
  mirrorEngine(b)
  searchId=row.uid
  Engines.renderButton()
  syncPageWidgets()
 }
 function localSearches(){
  return pageWidgets.filter(([id])=>records.get(id).type==='search'&&widgetScreen(id)===pages.children[sheetIndex])
   .map(([id])=>records.get(id))
 }
 function focusLocal(){
  const [first]=localSearches()
  if(first)activate(first)
  return widgetScreen(searchId)
 }
 // The single unconfigured legacy bar still controls the default. With
 // multiple bars, even the first picker change is local to its placement.
 function searchOwner(){
  const row=records.get(searchId)
  if(row&&(searchCount>1||row.engine))return row
 }
 function remapEngine(from,to){
  const changed=[]
  for(const lib of [state,...Object.values(state.siteLibraries||{})]){
   for(const desktop of [lib,lib.otherDesktop]){
    for(const row of desktop?.placements||[]){
     if(row.type!=='search'||row.engine!==from)continue
     changed.push(row)
     if(to)row.engine=to
     else delete row.engine
    }
   }
  }
  return ()=>{for(const row of changed)row.engine=from}
 }
 function mirrorEngine(el){
  const button=el.querySelector('.engineCopy')
  Engines.renderButton(button,el.querySelector('input'),records.get(el.dataset.placement))
  el.querySelector('.goCopy').innerHTML=$('#go').innerHTML
 }
 function engines(){
  for(const [id,el] of nodes)if(records.get(id)?.type==='search'&&el!==q.form)mirrorEngine(el)
 }
 function make(type){
  const el=document.createElement('div')
  if(type==='search'){
   el.className='miniSearch'
   el.innerHTML='<button class="engineCopy" type="button" tabindex="-1"></button><input type="search" aria-label="搜索" autocomplete="off"><button class="goCopy" aria-label="搜索" tabindex="-1"></button>'
   function enter(e){
    if(organizing||e.button>0)return
    const control=e.target.closest('button')
    // Touch generates a click after pointerup. Moving the real button
    // under the finger on pointerdown would trigger it a second time.
    if(!!control!==(e.type==='click'))return
    e.preventDefault()
    e.stopPropagation()
    activate(item(el))
    if(control?.classList.contains('engineCopy'))engineButton.click()
    else if(control)$('#go').click()
    else q.focus({preventScroll:true})
   }
   el.addEventListener('pointerdown',enter)
   el.addEventListener('focusin',enter)
   el.addEventListener('click',enter)
   el.addEventListener('contextmenu',e=>{
    if(organizing||!e.target.closest('.engineCopy'))return
    e.preventDefault();e.stopPropagation()
    activate(item(el))
    engineButton.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:e.clientX,clientY:e.clientY}))
   })
  }else if(type==='calendar'){
   el.className='miniCalendar'
  }else if(type==='weather'){
   el.className='miniWeather'
   const button=document.createElement('button')
   button.type='button'
   button.inert=organizing
   button.onclick=()=>{
    const row=item(el)
    if(!row||organizing||drag)return
    WeatherWidget.edit(button,row.weather,next=>configure(row,{...row,weather:next}))
   }
   el.append(button)
  }else{
   el.className=type==='clock'?'miniClock':'miniBrand'
   el.innerHTML=type==='clock'?'<time></time><div class="dateCopy"></div>':'<span></span>'
   // Share the input guard, but keep the event on the actual placement.
   el.onclick=roots[type].onclick
   el.onkeydown=roots[type].onkeydown
  }
  Minimal.bindWidget(el,type)
  $('#extras').before(el)
  return el
 }
 const forecasts=new WeakMap()
 function renderWeather(el,row){
  const {name,lat,lon}=row.weather||{}
  const previous=forecasts.get(el)
  if(previous&&previous.name===name&&previous.lat===lat&&previous.lon===lon)return
  previous?.release()
  const button=el.firstElementChild
  button.title=name?'更改天气地点 · '+name:'设置天气地点'
  const release=WeatherWidget.render(button,row.weather,{preview:false})
  forecasts.set(el,{name,lat,lon,release})
 }
 function detach(el){
  forecasts.get(el)?.release()
  forecasts.delete(el)
  delete el.dataset.placement
  delete el.dataset.type
  el.style.translate=''
  el.inert=false
  if(!Object.values(roots).includes(el))el.remove()
 }
 function sync(){
  document.body.classList.toggle('placedDesktop',active())
  if(searchId)queries.set(searchId,q.value)
  const rows=active()?Core.placements(state).filter(({type})=>supports(type)&&
   (type!=='clock'||enabled(type))):[]
  clearTimeout(calendarTimer)
  calendarTimer=null
  records.clear()
  clockRows=rows.filter(row=>row.type==='clock')
  searchCount=rows.filter(row=>row.type==='search').length
  for(const row of rows)records.set(row.uid,row)
  for(const [id,el] of nodes)if(!records.has(id)){
   detach(el)
   nodes.delete(id)
  }
  if(!active()){
   pageWidgets.length=0
   regions=[]
   queries.clear()
   searchId=selection=null
   return
  }
  for(const id of queries.keys())if(!records.has(id))queries.delete(id)
  if(!records.has(searchId)){
   const next=rows.find(p=>p.type==='search')?.uid
   if(searchId)q.value=queries.get(next)||''
   searchId=next
  }
  const first=new Map()
  for(const row of rows)if(!first.has(row.type))first.set(row.type,row.uid)
  first.set('search',searchId)
  for(const [type,el] of Object.entries(roots))if(el)el.hidden=!first.get(type)
  pageWidgets.length=0
  for(const row of rows){
   const {uid,type}=row
   const native=first.get(type)===uid&&roots[type]
   let el=nodes.get(uid)
   if(native&&el!==native){
    if(el)detach(el)
    el=native
   }
   if(!el)el=make(type)
   nodes.set(uid,el)
   pageWidgets.push([uid,el])
   el.dataset.placement=uid
   el.dataset.type=type
   el.hidden=false
   if(type==='brand')Brand.drawLogo(el,row.mode)
   if(type==='weather')renderWeather(el,row)
   if(type==='search'&&el!==q.form){
    mirrorEngine(el)
    el.querySelector('input').value=queries.get(uid)||''
   }
   if(type==='clock'||type==='brand')WidgetSwitch.sync(el)
  }
  clocks()
  if(first.has('calendar'))refreshCalendars()
 }
 // Day arithmetic uses the local calendar. Weeks crossing New Year or a
 // daylight-saving transition must still contain seven consecutive dates.
 function renderCalendar(el,mode,now=new Date(),sundayStart=false){
  const month=mode==='month',year=now.getFullYear(),m=now.getMonth(),today=now.getDate()
  const key=[mode,year,m,today,sundayStart].join('/')
  if(el.dataset.calendarDate===key)return
  el.dataset.calendarDate=key
  const anchor=month?1:today
  const first=anchor-(new Date(year,m,anchor).getDay()+(sundayStart?0:6))%7
  const last=month?new Date(year,m+1,0).getDate():first+6
  const english=I18n.language==='en'
  const weekday=Array.from({length:7},(_,i)=>I18n.weekday(sundayStart?i:(i+1)%7,true))
  const name=I18n.weekday(now.getDay())
  const count=7*Math.ceil((last-first+1)/7)
  let days=weekday.map(c=>'<span>'+c+'</span>').join('')
  for(let i=0;i<count;i++){
   const date=new Date(year,m,first+i)
   const attr=first+i===today?' aria-current="date"':date.getMonth()!==m?' class="outside"':''
   days+='<span'+attr+'>'+date.getDate()+'</span>'
  }
  const monthLabel=I18n.month(m)
  const label=english?
   (month?'Month calendar':'Week calendar')+', today is '+new Intl.DateTimeFormat('en',{dateStyle:'full'}).format(now):
   (month?'月历':'周历')+'，今天是'+year+'年'+(m+1)+'月'+today+'日'+name
  el.innerHTML='<div class="calendarCard" role="img" aria-label="'+label+'">'+
   '<div class="calHead"><strong>'+monthLabel+'</strong><span>'+year+'</span><span>'+name+'</span></div>'+
   '<div class="calDays"'+(sundayStart?' data-sunday-start':'')+'>'+days+'</div></div>'
 }
 let calendarTimer
 function refreshCalendars(){
  clearTimeout(calendarTimer)
  const now=new Date()
 for(const [id,row] of records)if(row.type==='calendar')renderCalendar(nodes.get(id),row.mode,now,row.sundayStart)
  const midnight=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1)
  calendarTimer=setTimeout(refreshCalendars,midnight-now+50)
 }
 if(typeof window!=='undefined')window.addEventListener('tablay:language',()=>{
  for(const [id,row] of records)if(row.type==='calendar')nodes.get(id)?.removeAttribute('data-calendar-date')
  refreshCalendars()
 })
 document.addEventListener('visibilitychange',()=>{
  if(calendarTimer!=null&&!document.hidden)refreshCalendars()
 })
 function renderClock(el,row,now=new Date()){
  return typeof paintClock==='function'&&paintClock(el,clockSettings(row),now)
 }
 // The first placement borrows #clock. Render it just like the other
 // instances so a seconds-enabled copy can tick independently of it.
 function clocks(now=new Date()){
  let changed=false
  for(const row of clockRows)if(renderClock(nodes.get(row.uid),row,now))changed=true
  return changed
 }
 const clamp=(n,a,b)=>Math.max(a,Math.min(n,b))
 const cardSize=(row,scale=1)=>({width:288*scale,height:(row.mode==='month'?272:128)*scale})
 // A copied or edited clock can have different text, visibility and fonts
 // from the live clock. Measure the draft without touching an existing copy.
 function clockProbe(row,style){
  const el=document.createElement('div')
  el.className='miniClock'
  el.style.visibility='hidden'
  el.innerHTML='<time></time><div class="dateCopy"></div>'
  for(const key of ['time','date'])Minimal.typography(el,style,key)
  renderClock(el,row)
  $('main').append(el)
  try{return {width:el.offsetWidth,height:el.offsetHeight}}
  finally{el.remove()}
 }
 function measure(row,el,shared=state.sharedClockStyle){
  const {type}=row,s={...state.desktopStyle,...row,...(type==='clock'&&shared)}
  const w=innerWidth,h=innerHeight
  if(type==='clock'){
   const {width,height}=el?.offsetWidth&&el.offsetHeight?
    {width:el.offsetWidth,height:el.offsetHeight}:clockProbe(row,s)
   const scale=Math.max(.01,Math.min(1,(w-32)/Math.max(1,width),(h-88)/Math.max(1,height)))
   return {width:width*scale,height:height*scale,scale}
  }
  if(type==='search')return {width:Math.min(w-2*Math.min(16,w*.035),s.searchWidth),height:Math.min(s.searchHeight,Math.max(38,h*.25))}
  if(type==='calendar'||type==='weather'){
   const {width,height}=cardSize(row)
   const scale=Math.min(1,(w-2*Math.min(16,w*.035))/width,(h-Math.min(68,h*.1)-20)/height)
   return cardSize(row,Math.max(.01,scale))
  }
  return Brand.dimensions(s.size||72,row.mode)

 }
 // Fit copies beside the source, then above or below. A full desktop
 // overflows into a new desktop rather than burying earlier copies.
 function fit(row,size,blocks){
  const normal=place(row,size,blocks)
  if(normal||!['calendar','weather'].includes(row.type)||!blocks.length)return normal
  // A shorter viewport can turn a previously valid month into an overlap.
  // Try compact sizes before abandoning the placement. Never store this scale.
  for(let i=19;i>=13;i--){
   const compact=cardSize(row,i/20)
   if(compact.width>=size.width)continue
   const box=place(row,compact,blocks)
   if(box)return box
  }
 }
 function place(row,size,blocks){
  const {width:w,height:h}=size
  const pad=Math.min(16,innerWidth*.035)
  const minX=w/2+pad,maxX=innerWidth-minX
  const minY=h/2+Math.min(68,innerHeight*.1),maxY=innerHeight-h/2-20
  const x0=clamp(innerWidth*row.x/100,minX,maxX),y0=clamp(innerHeight*row.y/100,minY,maxY)
  const xs=[x0],ys=[y0],gap=20
  for(const r of blocks){
   xs.push(r.left-w/2-gap,r.right+w/2+gap)
   ys.push(r.top-h/2-gap,r.bottom+h/2+gap)
  }
  let best,distance=Infinity
  for(const y of ys)for(const x of xs){
   if(x<minX-.01||x>maxX+.01||y<minY-.01||y>maxY+.01)continue
   const d=(x-x0)**2+(y-y0)**2
   if(d>=distance)continue
   const left=x-w/2,right=x+w/2,top=y-h/2,bottom=y+h/2
   if(blocks.some(b=>b.right>left-gap+.01&&b.left<right+gap-.01&&b.bottom>top-gap+.01&&b.top<bottom+gap-.01))continue
   best={left,right,top,bottom,x,y};distance=d
   if(d===0)return best
  }
  return best
 }
 // Follow the intended destination even while smooth scrolling passes
 // through an intermediate sheet. End caps stay temporary until release.
 function turn(d,step){
  clearTimeout(d.timer)
  if(!organizing||!d.widget.isConnected||!d.handle.hasPointerCapture(d.id))return
  const from=d.target||d.startSheet
  const to=step>0?from.nextElementSibling:from.previousElementSibling
  if(!to?.isConnected)return
  d.target=to
  goPage([...pages.children].indexOf(to))
 }
 function hover(d,e){
  if(!state.snapGrid)return
  const r=d.bounds
  const edge=state.horizontal?
   (e.clientX>r.right-24?1:e.clientX<r.left+24?-1:0):
   (e.clientY>r.bottom-24?1:e.clientY<r.top+24?-1:0)
  if(d.edge===edge)return
  clearTimeout(d.timer)
  d.edge=edge
  if(edge)d.timer=setTimeout(()=>turn(d,edge),380)
 }
 // Replay arrange() on the affected sheets without its small-viewport
 // overlap fallback. A later calendar can grow when a neighbour moves.
 function previewPlacement(row,next,sheet,size,shared){
  const sheets=new Map([[sheet,[]],[widgetScreen(row.uid),[]]])
  if(shared)for(const clock of clockRows)sheets.set(widgetScreen(clock.uid),[])
  let spot
  for(const peer of records.values()){
   const blocks=sheets.get(peer===row?sheet:widgetScreen(peer.uid))
   if(!blocks)continue
   const node=shared&&peer.type==='clock'?null:nodes.get(peer.uid)
   const box=peer===row?fit(next,size,blocks):fit(peer,measure(peer,node,shared),blocks)
   if(!box)return
   if(peer===row)spot=box
   blocks.push(box)
  }
  if(state.snapGrid)for(const [host,blocks] of sheets){
   const page=state.pages[host?.page]
   if(page?.items.length&&!desktopGrid(blocks,page).capacity)return
  }
  return spot
 }
 function settle(d,commit){
  clearTimeout(d.timer)
  const row=item(d.widget),target=d.target===d.startSheet?null:d.target
  if(!commit||!row||!d.draft||!state.placements.includes(row)||!d.startSheet.isConnected||target&&!target.isConnected){
   if(d.target&&d.startSheet.isConnected)goPage([...pages.children].indexOf(d.startSheet),false)
   return false
  }
  const next={...row,...d.draft}
  const create=target&&target.page==null
  const sheet=target||d.startSheet
  const sizeStyle=!d.moving&&row.type==='clock'&&state.sharedClockStyle
  const shared=sizeStyle?{...sizeStyle,...d.draft}:undefined
  const size=measure(next,d.moving?d.widget:null,shared)
  const box=previewPlacement(row,next,sheet,size,shared)
  if(!box){
   msg('这里放不下，请换个位置')
   if(d.target)goPage([...pages.children].indexOf(d.startSheet),false)
   return false
  }
  const undo=target?LayoutHistory.capture('session',d.startSheet.page,null,d.startSheet.screenPart):LayoutHistory.capture()
  if(create){
   const created={uid:Core.uid(),items:[]}
   if(!target.previousElementSibling){
    state.home??={uid:state.pages[0].uid,part:0}
    state.pages.unshift(created)
    state.page=0
   }else state.page=state.pages.push(created)-1
   delete state.barOnly
  }else if(target){
   state.page=target.page
   parts.set(current(),target.screenPart)
  }
  if(target){
   row.page=current().uid
   row.part=target.screenPart||0
  }
  Object.assign(sizeStyle||row,d.draft)
  if(d.moving)center(row,box)
  if(draw())LayoutHistory.record(undo)
  return true
 }
 // Use the same schema as backup/restore. Discard extra fields, clone
 // per-instance targets, and keep the placement identity out of the editor.
 function validated(draft,{uid,page,part,type,x,y}){
  try{return Core.validatePlacements([{...draft,uid,page,part,type,x,y}],state.pages,new Set())[0]}
  catch{return null}
 }
 function center(row,spot){
  row.x=clamp(spot.x*100/innerWidth,0,100)
  row.y=clamp(spot.y*100/innerHeight,0,100)
 }
 function configure(row,draft,shared){
  if(!active()||drag||!row||row.type!==draft?.type||records.get(row.uid)!==row||
     !state.placements.includes(row))return false
  const sheet=widgetScreen(row.uid),page=state.pages[sheet?.page]
  if(page?.uid!==row.page)return false
  const next=validated(draft,row)
  if(!next)return false
  const before=measure(row,nodes.get(row.uid)),size=measure(next,null,shared)
  if(before.width!==size.width||before.height!==size.height){
   // Reserve every neighbour, even those rendered after this instance.
   const blocks=regions.filter(r=>r.uid!==row.uid&&widgetScreen(r.uid)===sheet)
   const old=regions.find(r=>r.uid===row.uid)
   if(old)center(next,old)
   const spot=fit(next,size,blocks)
   if(!spot)return false
   center(next,spot)
   if(!previewPlacement(row,next,sheet,size,shared))return false
  }
  const undo=LayoutHistory.capture(),previous={...row}
  function apply(data){
   for(const key of Object.keys(row))if(!Object.hasOwn(data,key))delete row[key]
   Object.assign(row,data)
  }
  apply(next)
  if(shared)state.sharedClockStyle=shared
  if(!draw()){apply(previous);return false}
  LayoutHistory.record(undo)
  return true
 }
 function add(source,x,y,shared){
  if(!active()||!organizing||!supports(source?.type)||pages.children[sheetIndex]?.page==null)return false
  if(source.type==='clock'&&!enabled(source.type)){msg('请先启用对应插件');return false}
  if(state.placements.length>=10000){msg('组件数量已达上限');return false}
  const {type}=source
  let row={x:50,y:type==='clock'?14:type==='search'?24:20,...source,uid:Core.uid(),page:current().uid,part:currentPart()}
  if(type==='calendar')row.mode=source.mode==='month'?'month':'week'
  else if(type!=='brand')delete row.mode
  if(Number.isFinite(x)&&Number.isFinite(y)){
   const sheet=pages.children[sheetIndex].getBoundingClientRect()
   row.x=clamp((x-sheet.left)*100/sheet.width,0,100)
   row.y=clamp((y-sheet.top)*100/sheet.height,0,100)
  }
  const blocks=regions.filter(r=>widgetScreen(r.uid)===pages.children[sheetIndex])
  snapshotSize(row)
  row=validated(row,row)
  if(!row)return false
  const size=measure(row,null,shared)
  let spot=fit(row,size,blocks)
  // Keep a usable drop cell for existing icons when a screen fills up.
  if(spot&&state.snapGrid&&current().items.length&&!desktopGrid([...blocks,spot]).capacity)spot=null
  if(!spot&&(state.pages.length>=250||!fit(row,size,[]))){msg('当前桌面空间不足');return false}
  const undo=LayoutHistory.capture(spot?'widgets':'session',state.page,null,currentPart())
  if(spot)center(row,spot)
  else{
   const page={uid:Core.uid(),items:[]}
   state.page=state.pages.push(page)-1
   row.page=page.uid
   row.part=0
  }
  state.placements.push(row)
  if(shared)state.sharedClockStyle=shared
  if(!draw())return false
  selection=row.uid
  Minimal.focusEdit(nodes.get(selection))
  LayoutHistory.record(undo)
  return true
 }
 function paint(el,row,r,size){
  const css=el.style
  const px=(k,v)=>css.setProperty('--'+k,v+'px')
  if(row.type==='clock'){
   px('clock-x',r.x);px('clock-y',r.y)
   css.setProperty('--clock-scale',size.scale)
  }else if(row.type==='brand'){
   px('brand-x',r.x);px('brand-y',r.y)
   px('brand-width',size.width);px('brand-height',size.height)
   css.setProperty('--brand-visible','visible')
  }else if(row.type==='search'){
   px('bar-x',r.x);px('bar-y',r.y)
   px('bar-width',size.width);px('bar-height',size.height)
   px('field-size',clamp(size.height*.31,14,26))
   el.classList.toggle('above',r.y>innerHeight*.5)
   el.classList.toggle('compactBar',size.width<450)
  }else{
   css.left=r.x+'px';css.top=r.y+'px'
   if(row.type==='calendar'||row.type==='weather'){
    css.width=(r.right-r.left)+'px';css.height=(r.bottom-r.top)+'px'
    px('calendar-font',14*(r.right-r.left)/cardSize(row).width)
   }
  }
 }
 function arrange(gesture,typography){
  const moving=gesture?.widget&&item(gesture.widget)
  const rows=moving?[moving]:[...records.values()]
  const groups=new Map()
  for(const row of rows)if(row.type==='clock'){
   const s={...state.desktopStyle,...row,...state.sharedClockStyle,...gesture?.draft}
   for(const part of ['time','date'])typography(nodes.get(row.uid),s,part)
  }
  const measured=rows.map(row=>{
   const instance=moving?{...row,...gesture.draft}:row
   return [instance,measure(instance,nodes.get(row.uid))]
  })
  if(!moving)regions=[]
  for(const [row,size] of measured){
   const key=row.page+'/'+(state.snapGrid?row.part:0)
   if(!groups.has(key))groups.set(key,[])
   const blocks=groups.get(key)
   const box=fit(row,size,blocks)||fit(row,size,[])
   if(!box)continue
   paint(nodes.get(row.uid),row,box,size)
   if(moving)continue
   blocks.push(box)
   regions.push({...box,id:row.type,uid:row.uid,mode:row.mode,target:{uid:row.page,part:row.part}})
  }
 }
 return {active,hover,turn,settle,renderClock,renderCalendar,supports,prepare,sync,engines,searchOwner,remapEngine,clocks,arrange,item,selected,add,configure,remove,count,focusLocal,localSearches,regions:()=>regions}
})()
