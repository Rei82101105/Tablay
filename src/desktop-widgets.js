// A placement belongs to a desktop, never to "Home". The hosting plugin
// supplies behavior, but each placement owns its own identity and geometry.
const DesktopWidgets=(()=>{
 const roots={clock:$('#clock'),search:q.form,brand:Brand.widget}
 if(!Core.via)roots.music=null
 const supports=type=>Object.hasOwn(roots,type)
 const active=()=>!Core.lite&&state.full&&state.layout==='tablet'
 const nodes=new Map(),records=new Map(),queries=new Map()
 let regions=[],selection,searchId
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
 function mutate(fn){
  const undo=LayoutHistory.capture()
  fn()
  if(draw())LayoutHistory.record(undo)
 }
 function remove(row){
  if(!state.placements.includes(row))return
  mutate(()=>{state.placements=state.placements.filter(p=>p!==row)})
 }
 function mark(row,mode){
  if(state.placements.includes(row))mutate(()=>{row.mode=mode})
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
  searchId=row.uid
  syncPageWidgets()
 }
 function focusLocal(){
  const pair=pageWidgets.find(([id])=>records.get(id).type==='search'&&widgetScreen(id)===pages.children[sheetIndex])
  if(pair)activate(records.get(pair[0]))
  return widgetScreen(searchId)
 }
 function mirrorEngine(el){
  const button=el.querySelector('.engineCopy')
  button.innerHTML=engineButton.innerHTML
  button.title=engineButton.title
  el.querySelector('input').placeholder=q.placeholder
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
  }else if(type==='music'){
   el.className='miniPlayer'
   el.innerHTML='<button type="button" aria-label="音乐播放器">'+icon('music')+'</button>'
   el.onclick=e=>{
    if(organizing)return
    const action=e.target.closest('[data-bgm]')?.dataset.bgm||'display'
    $('#nowPlaying .bgm-pill [data-bgm="'+action+'"]')?.click()
    const panel=$('#nowPlaying .bgm-panel')
    if(panel){
     const r=el.getBoundingClientRect()
     panel.style.left=clamp(r.left,10,innerWidth-panel.offsetWidth-10)+'px'
     panel.style.top=clamp(r.top>panel.offsetHeight+18?r.top-panel.offsetHeight-8:r.bottom+8,10,innerHeight-panel.offsetHeight-10)+'px'
    }
   }
  }else{
   el.className=type==='clock'?'miniClock':'miniBrand'
   el.innerHTML=type==='clock'?'<time></time><div class="dateCopy"></div>':'<span></span>'
   el.onclick=()=>roots[type].click()
   el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();el.click()}}
  }
  Minimal.bindWidget(el,type)
  $('#extras').before(el)
  return el
 }
 function detach(el){
  delete el.dataset.placement
  delete el.dataset.type
  el.style.translate=''
  el.inert=false
  if(!Object.values(roots).includes(el))el.remove()
 }
 function sync(){
  document.body.classList.toggle('placedDesktop',active())
  if(searchId)queries.set(searchId,q.value)
  const rows=active()?Core.placements(state).filter(p=>p.type==='clock'?enabled('clock'):p.type==='music'?enabled('music'):true):[]
  records.clear()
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
   if(type==='search'&&el!==q.form){
    mirrorEngine(el)
    el.querySelector('input').value=queries.get(uid)||''
   }
   if(type==='clock'||type==='brand'){
    el.setAttribute('role','button')
    el.tabIndex=organizing?-1:0
    el.title=organizing?'':'切换极简与桌面 · Alt + M'
   }
  }
  clocks()
  players()
 }
 function players(){
  const root=$('#nowPlaying'),pill=root.querySelector('.bgm-pill')
  if(!pill||!active())return
  for(const [id,el] of nodes)if(records.get(id).type==='music'){
   el.classList.toggle('bgm-running',root.classList.contains('bgm-running'))
   el.classList.toggle('bgm-compact',root.classList.contains('bgm-compact'))
   if(el.firstElementChild?.outerHTML!==pill.outerHTML)el.replaceChildren(pill.cloneNode(true))
  }
 }
 function clocks(){
  for(const [id,el] of nodes){
   if(records.get(id).type!=='clock'||el===roots.clock)continue
   const time=el.querySelector('time'),date=el.querySelector('.dateCopy')
   if(time.innerHTML!==$('time').innerHTML)time.innerHTML=$('time').innerHTML
   if(date.textContent!==$('#date').textContent)date.textContent=$('#date').textContent
   time.hidden=!state.clock
   date.hidden=!state.date
  }
 }
 const clamp=(n,a,b)=>Math.max(a,Math.min(n,b))
 function measure(row,el){
  const {type}=row,s={...state.desktopStyle,...row}
  const w=innerWidth,h=innerHeight
  if(type==='clock'){
   const ref=el||roots.clock
   const width=ref.offsetWidth||roots.clock.offsetWidth||s.timeSize*3
   const height=ref.offsetHeight||roots.clock.offsetHeight||s.timeSize+s.dateSize*2
   const scale=Math.min(1,(w-32)/width,(h-88)/height)
   return {width:width*scale,height:height*scale,scale}
  }
  if(type==='search')return {width:Math.min(w-2*Math.min(16,w*.035),s.searchWidth),height:Math.min(s.searchHeight,Math.max(38,h*.25))}
  if(type==='brand')return Brand.dimensions(s.size||72,row.mode)
  return {width:innerWidth>1130&&!$('#nowPlaying').classList.contains('bgm-compact')?268:46,height:48}
 }
 // Fit copies beside the source, then above or below. A full desktop
 // overflows into a new desktop rather than burying earlier copies.
 function fit(row,size,blocks){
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
 // Follow the same edge dwell as an icon. The original page and the two
 // add-page cards stay untouched until the pointer is released.
 function hover(d,e){
  const r=d.bounds
  const edge=state.horizontal?
   (e.clientX>r.right-24?1:e.clientX<r.left+24?-1:0):
   (e.clientY>r.bottom-24?1:e.clientY<r.top+24?-1:0)
  if(d.edge===edge)return
  clearTimeout(d.timer)
  d.edge=edge
  if(!edge||pages.children[sheetIndex]?.page==null)return
  const next=sheetIndex+edge
  if(!pages.children[next])return
  d.timer=setTimeout(()=>{
   if(!organizing||!d.widget.isConnected||!d.handle.hasPointerCapture(d.id))return
   d.target=pages.children[next]
   goPage(next)
  },380)
 }
 function settle(d,commit){
  clearTimeout(d.timer)
  const row=item(d.widget),target=d.target
  if(!commit||!row||!d.draft||!state.placements.includes(row)||target&&!target.isConnected){
   if(target&&d.startSheet.isConnected)goPage([...pages.children].indexOf(d.startSheet),false)
   return false
  }
  const next={...row,...d.draft}
  const create=target&&target.page==null
  const sheet=target||d.startSheet
  // Use the same order as arrange(). Later neighbours reflow around the
  // drop without rewriting their stored coordinates.
  const blocks=regions.slice(0,regions.findIndex(r=>r.uid===row.uid)).filter(r=>widgetScreen(r.uid)===sheet)
  const box=fit(next,measure(next,d.widget),blocks)
  if(!box){
   msg('这里放不下，请换个位置')
   goPage([...pages.children].indexOf(d.startSheet),false)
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
  Object.assign(row,d.draft)
  if(d.moving){
   row.x=clamp(box.x*100/innerWidth,0,100)
   row.y=clamp(box.y*100/innerHeight,0,100)
  }
  if(draw())LayoutHistory.record(undo)
  return true
 }
 function add(source,x,y){
  if(!active()||!organizing||!supports(source.type)||pages.children[sheetIndex]?.page==null)return
  if(['music','clock'].includes(source.type)&&!enabled(source.type))return msg('请先启用对应插件')
  if(state.placements.length>=10000)return msg('组件数量已达上限')
  const {type}=source
  const row={x:50,y:type==='clock'?14:type==='search'?24:type==='music'?94:20,...source,uid:Core.uid(),page:current().uid,part:currentPart()}
  if(type!=='brand')delete row.mode
  if(Number.isFinite(x)&&Number.isFinite(y)){
   const sheet=pages.children[sheetIndex].getBoundingClientRect()
   row.x=clamp((x-sheet.left)*100/sheet.width,0,100)
   row.y=clamp((y-sheet.top)*100/sheet.height,0,100)
  }
  const blocks=regions.filter(r=>widgetScreen(r.uid)===pages.children[sheetIndex])
  snapshotSize(row)
  let spot=fit(row,measure(row,nodes.get(source.uid)),blocks)
  // Keep a usable drop cell for existing icons when a screen fills up.
  if(spot&&state.snapGrid&&current().items.length&&!desktopGrid([...blocks,spot]).capacity)spot=null
  if(!spot&&state.pages.length>=250)return msg('当前桌面空间不足')
  const undo=LayoutHistory.capture(spot?'widgets':'session',state.page,null,currentPart())
  if(spot){
   row.x=clamp(spot.x*100/innerWidth,0,100)
   row.y=clamp(spot.y*100/innerHeight,0,100)
  }else{
   const page={uid:Core.uid(),items:[]}
   state.page=state.pages.push(page)-1
   row.page=page.uid
   row.part=0
  }
  state.placements.push(row)
  if(draw()){
   selection=row.uid
   Minimal.focusEdit(nodes.get(selection))
   LayoutHistory.record(undo)
  }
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
  }
 }
 function arrange(gesture,typography){
  const moving=gesture?.widget&&item(gesture.widget)
  const rows=moving?[moving]:[...records.values()]
  const groups=new Map()
  for(const row of rows)if(row.type==='clock'){
   const s={...state.desktopStyle,...row,...gesture?.draft}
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
 return {active,hover,settle,players,supports,prepare,sync,engines,clocks,arrange,item,selected,add,remove,mark,count,focusLocal,regions:()=>regions}
})()
