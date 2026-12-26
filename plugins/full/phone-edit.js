// Edit live sheets. Exclude the scrollport's preview gutters when converting
// between screen pixels and the launcher's unscaled coordinate system.
const PhoneEdit=(()=>{
 const body=document.body
 const done=$('#doneEditing'),doneLabel=done.textContent
 done.setAttribute('aria-label',doneLabel)
 done.title=doneLabel
 icons.widgetAdd='M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 17.5h7M17.5 14v7'
 icons.palette='M12 21a9 9 0 1 1 9-9c0 2.2-1.8 4-4 4h-2a1.6 1.6 0 0 0-1.4 2.4A1.75 1.75 0 0 1 12 21ZM7 12h.2M9 8h.2M14 7h.2M17 11h.2'
 icons.growFolder='M4 10V4h6M4 4l6 6M20 14v6h-6M20 20l-6-6'
 icons.shrinkFolder='M10 4v6H4M4 4l6 6M14 20v-6h6M20 20l-6-6'
 const sizeButton=document.createElement('button')
 sizeButton.id='folderSize'
 sizeButton.hidden=true
 sizeButton.onclick=()=>{if(opened&&!sizeButton.hidden)resizeFolder(opened)}
 $('#folderTitle').before(sizeButton)
 function folderSize(item,root){
  sizeButton.hidden=!root||currentStyleId()!=='tablet'
  if(sizeButton.hidden)return
  sizeButton.innerHTML=icon(item.largeFolder?'shrinkFolder':'growFolder')
  sizeButton.title=folderSizeLabel(item)
  sizeButton.setAttribute('aria-label',sizeButton.title)
 }
 function folderSelect(tile){
  const button=document.createElement('button')
  button.className='folderSelect'
  button.title='选择文件夹'
  button.setAttribute('aria-label','选择文件夹 · '+tile.item.name)
  button.setAttribute('aria-pressed','false')
  button.innerHTML=icon('check')
  button.onclick=()=>{if(!drag&&!opened)DeskBatch.toggle(tile)}
  tile.append(button)
 }
 const controls=document.createElement('div')
 controls.id='phoneEditor'
 controls.hidden=true
 controls.innerHTML=
  '<div id="phoneTools">'+
  '<button id="phoneWidgets" aria-label="小组件" title="小组件">'+icon('widgetAdd')+'</button>'+
  '<button id="phoneWallpaper" aria-label="壁纸" title="壁纸">'+icon('paint')+'</button>'+
  '<button id="phoneIconStyle" aria-label="切换图标风格">'+icon('palette')+'</button>'+
  '<button id="phoneSettings" aria-label="桌面设置" title="桌面设置">'+icon('settings')+'</button></div>'+
  '<div class="pageTools" id="pageTools"><button id="phoneHome" aria-label="设为主屏" title="设为主屏">'+icon('home')+'</button>'+
  '<button id="phoneDelete" aria-label="删除空白桌面" title="删除空白桌面">'+icon('trash')+'</button></div>'
 body.append(controls)
 const tools=$('#pageTools'),home=$('#phoneHome'),remove=$('#phoneDelete')
 let scale=1,activeSheet,move,landing
 // A scroll event queued by the redraw must not copy the release animation
 // into the permanent widget positions. The sheet and widgets land together.
 function settle(){
  if(!landing)return
  const current=landing
  landing=null
  for(const a of current.animations)a.cancel()
  syncPageWidgets()
 }
 window.addEventListener('pointerdown',settle,true)
 window.addEventListener('wheel',settle,{capture:true,passive:true})
 const previews=new Map()
 function clearPreviews(){
  for(const bar of previews.values())bar.remove()
  previews.clear()
 }
 function rect(el){
  const r=el.getBoundingClientRect()
  if(scale===1)return r
  const x=innerWidth*(1-scale)/2,y=innerHeight*(1-scale)/2-14
  const css=el===pages?getComputedStyle(el):null
  const left=(r.left-x)/scale+(css?parseFloat(css.paddingLeft):0)
  const right=(r.right-x)/scale-(css?parseFloat(css.paddingRight):0)
  const top=(r.top-y)/scale+(css?parseFloat(css.paddingTop):0)
  const bottom=(r.bottom-y)/scale-(css?parseFloat(css.paddingBottom):0)
  return {left,right,top,bottom,width:right-left,height:bottom-top}
 }
 const height=()=>scale===1?pages.clientHeight:Math.round(rect(pages).height)
 function stride(size){
  if(scale===1)return size
  return state.horizontal?size+18:innerHeight+46
 }
 function sync(index=sheetIndex){
  const active=organizing&&currentStyleId()==='tablet'
  if(active===controls.hidden){
   controls.hidden=!active
   body.classList.toggle('phoneEditing',active)
   done.innerHTML=active?icon('check'):doneLabel
  }
  if(!active){
   activeSheet?.classList.remove('editingCurrent')
   activeSheet=null
   clearPreviews()
   if(tools.parentElement!==controls)controls.append(tools)
   scale=1
   return
  }
  scale=Math.max(.46,Math.min(innerWidth>740 ? .84 : .78,1-184/innerHeight))
  body.style.setProperty('--phone-scale',scale)
  body.style.setProperty('--peek',Math.ceil(innerWidth*(1/scale-1)/2+4)+'px')
  const sheet=pages.children[index]
  if(activeSheet!==sheet||[...previews.keys()].some(card=>card!==sheet?.previousElementSibling&&card!==sheet?.nextElementSibling)){
   activeSheet?.classList.remove('editingCurrent')
   clearPreviews()
   activeSheet=sheet
   sheet?.classList.add('editingCurrent')
  }
  tools.hidden=!sheet||sheet.page==null
  $('#phoneWidgets').disabled=tools.hidden
  const host=tools.hidden?controls:sheet
  if(tools.parentElement!==host)host.append(tools)
  const primary=pages.children[homeSheet()]
  home.setAttribute('aria-pressed',String(sheet===primary))
  remove.hidden=!editableEmptyPage()||index!==sheetIndex
  // Keep the neighbouring home badges attached during a swipe, including
  // the frame in which input ownership passes to the incoming sheet.
  for(const card of [sheet?.previousElementSibling,sheet?.nextElementSibling]){
   if(card?.page==null||previews.has(card))continue
   const bar=tools.cloneNode(true)
   bar.hidden=false
   bar.inert=true
   bar.removeAttribute('id')
   for(const button of bar.children)button.removeAttribute('id')
   bar.firstElementChild.setAttribute('aria-pressed',String(card===primary))
   const model=state.pages[card.page]
   bar.lastElementChild.hidden=!model||model.toolbar||model.items.length>0||DesktopWidgets.count(model)>0||state.pages.length<2
   previews.set(card,bar)
   card.append(bar)
  }
 }
 $('#phoneWidgets').onclick=()=>{
  if(pages.children[sheetIndex]?.page==null)return
  WidgetPicker.open()
 }
 $('#phoneWallpaper').onclick=()=>PhoneWallpaper.open()
 const styleButton=$('#phoneIconStyle')
 const styles=Object.entries(Core.iconStyles)
 function syncIconStyle(){
  styleButton.title='图标风格 · '+styles.find(([,id])=>id===state.iconStyle)[0]
  styleButton.setAttribute('aria-label',styleButton.title)
 }
 styleButton.setAttribute('aria-haspopup','dialog')
 styleButton.onclick=()=>{
  if(!organizing||drag||move||dlg.open||currentStyleId()!=='tablet')return
  const owner=state
  pop('图标风格','<div id="phoneStyleSheet">'+styles.map(([name,id])=>
   '<button data-icon-choice="'+id+'" aria-pressed="'+(id===state.iconStyle)+'"><span><i>'+icon('globe')+'</i></span>'+name+icon('check')+'</button>'
  ).join('')+'</div>')
  const sheet=$('#phoneStyleSheet')
  for(const button of sheet.children)button.onclick=()=>{
   if(!organizing||!dlg.open||owner!==state)return
   if(state.iconStyle!==button.dataset.iconChoice){
    const undo=LayoutHistory.capture('iconStyle')
    state.iconStyle=button.dataset.iconChoice
    if(!applyPreference('iconStyle'))return
    LayoutHistory.record(undo)
   }
   dlg.close()
  }
  PhoneWallpaper.dismissible(sheet)
 }
 $('#phoneSettings').onclick=()=>settings('full')
 home.onclick=()=>{if(!drag&&pages.children[sheetIndex]?.page!=null)setCurrentHome()}
 remove.onclick=()=>{const p=editableEmptyPage();if(p)deleteDesktop(p)}
 // The swipe owns pointer capture throughout. A stationary hold transfers
 // just its motion to page ordering, so a short swipe never changes data.
 function lift(sheet){
  if(scale===1||sheet!==activeSheet||sheet?.page==null||state.pages.length<2||
     drag||opened||DeskBatch.active()||dlg.open||studio.open||!$('#deskMenu').hidden)return false
  const cards=[...pages.children]
  const from=sheet.page
  const step=(state.horizontal?innerWidth:innerHeight)*.3
  move={sheet,cards,from,page:current(),owner:state,to:from,step,steps:0,extra:0,offset:0,motion:[]}
  sheet.classList.add('heldPage')
  for(const [id,el] of pageWidgets){
   if(widgetScreen(id)===sheet)el.classList.add('carried')
  }
  move.carried=[...document.querySelectorAll('main .carried')]
  body.classList.add('movingPage')
  return true
 }
 const translation=n=>state.horizontal?n+'px 0':'0 '+n+'px'
 function slide(delta,position){
  const m=move
  if(!m)return
  const dir=Math.sign(delta)
  const distance=Math.abs(delta)
  // A few pixels of finger drift should not toggle the target back and forth.
  const steps=Math.floor(distance/m.step+.42)
  if(steps>=m.steps||distance<(m.steps-.42)*m.step-9)m.steps=steps
  if(!m.steps||dir!==m.dir)m.extra=0
  m.dir=dir
  const to=Math.min(state.pages.length-1,Math.max(0,m.from+dir*(m.steps+m.extra)))
  const edge=dir<0?position<24:position>(state.horizontal?innerWidth:innerHeight)-24
  if(!edge||!m.steps||!state.pages[to+dir]){
   clearTimeout(m.timer)
   m.timer=null
  }else if(!m.timer){
   m.timer=setTimeout(()=>{
    if(move!==m)return
    m.timer=null
    m.extra++
    slide(m.delta,m.position)
   },520)
  }
  m.delta=delta
  m.position=position
  const blocked=dir<0?m.from===0:m.from===state.pages.length-1
  const offset=(blocked?Math.tanh(delta/90)*32:delta)/scale
  m.offset=offset
  const shift=translation(offset)
  m.sheet.style.translate=shift
  for(const widget of m.carried)widget.style.translate=shift
  if(to!==m.to){
   for(const animation of m.motion.splice(0))animation.cancel()
   if(m.preview)m.preview.style.translate=''
   m.to=to
   m.preview=to===m.from?null:m.cards.find(s=>s.page===to)
   if(m.preview){
    mountSheet(m.preview)
    const axis=state.horizontal?'left':'top'
    m.displacement=rect(m.sheet)[axis]-offset-rect(m.preview)[axis]
    m.preview.style.translate=translation(m.displacement)
   }
   updateDock(m.preview?m.cards.indexOf(m.preview):sheetIndex,true)
   syncPageWidgets()
   if(m.preview&&motionEnabled()){
    const dest=m.preview.style.translate
    const travel=-Math.sign(m.displacement)*Math.min(Math.abs(m.displacement),stride(innerWidth))
    m.motion.push(m.preview.animate([{translate:translation(m.displacement+travel)},{translate:dest}],{duration:180,easing:motionEase}))
    for(const [id,el] of pageWidgets){
     if(m.preview===widgetScreen(id)&&!el.inert&&!el.hidden&&!m.carried.includes(el)){
      m.motion.push(el.animate([{translate:translation(travel)},{translate:'0 0'}],{duration:180,easing:motionEase}))
     }
    }
   }
  }
 }
 function finish(commit){
  if(!move)return
  clearTimeout(move.timer)
  const {sheet,preview,offset,page,owner,from,to,carried,motion}=move
  for(const animation of motion)animation.cancel()
  move=null
  body.classList.remove('movingPage')
  sheet.classList.remove('heldPage')
  for(const el of carried)el.classList.remove('carried')
  sheet.style.translate=''
  if(preview)preview.style.translate=''
  if(commit&&from!==to&&state===owner&&state.pages[from]===page&&state.pages[to]){
   reorderDesktop(from,to)
  }
  updateDock()
  syncPageWidgets()
  if(offset&&motionEnabled()&&activeSheet?.isConnected&&organizing){
   const options={duration:190,easing:motionEase}
   const animations=[activeSheet,...carried].filter(el=>el&&!el.inert&&!el.hidden)
    .map(el=>el.animate([{translate:translation(offset)},{translate:'0 0'}],options))
   if(animations.length){
    const current=landing={sheet:activeSheet,animations}
    animations[0].finished.then(()=>{if(landing===current)settle()},()=>{})
   }
  }
 }
 window.addEventListener('resize',()=>sync())
 return {sync,syncIconStyle,folderSelect,folderSize,rect,height,stride,lift,slide,finish,landing:sheet=>!!landing&&landing.sheet===sheet,sorting:()=>!!move,scale:()=>scale}
})()
