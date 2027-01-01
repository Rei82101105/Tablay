// Windows owns the desktop commands. The phone layout keeps its own editor,
// folder previews, paging gestures and icon style.
const WindowsDesk=(()=>{
 const sizes={小图标:'small',中等图标:'medium',大图标:'large'}
 const collator=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'})
 const byName=(a,b)=>collator.compare(a.name,b.name)
 const domain=item=>{try{return new URL(item.url).hostname}catch{return ''}}
 const available=()=>windowsDesktop()&&!opened&&!drag&&!choosing&&!dlg.open&&!studio.open&&
  !window.TablayOmni?.active?.()&&!DeskBatch.arrange.visible()&&!$('#deskMenu:not([hidden]),#dirMenu:not([hidden])')
 const plane=()=>pages.children[sheetIndex]?.firstElementChild
 Object.assign(icons,{
  desktopSort:symbol20('M6 3v14m-3-3 3 3 3-3M11 4h7m-7 5h5m-5 5h3'),
  desktopName:symbol20('M3 15l4-10 4 10M4.5 12h5M14 5h3m-3 10h3M15.5 5v10'),
  desktopCut:symbol20('M8 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm0 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM7.5 7.5l9.5 9m-9.5-4L17 3.5')
 })
 function size(value){
  if(state.desktopIconSize===value)return
  state.desktopIconSize=value
  draw()
 }
 function menu(add,x,y){
  add('查看','desktopLayout',()=>{
   for(const [label,value] of Object.entries(sizes).reverse())
    add(label,'desktopLayout',()=>size(value),{checked:state.desktopIconSize===value})
   add('显示桌面图标','grid',()=>{
    DeskBatch.clear()
    state.desktopIconsVisible=!state.desktopIconsVisible
    draw()
   },{checked:state.desktopIconsVisible})
   add('显示图标名称','desktopName',()=>{state.showLabels=!state.showLabels;draw()},{checked:state.showLabels})
  },{next:true})
  add('排序方式','desktopSort',()=>{
   const page=current(),auto=!!page.autoArrange
   if(state.desktopIconsVisible&&page.items.length>1){
    add('名称','desktopName',()=>tidyFreeOnce(byName))
    add('类型','folder',()=>tidyFreeOnce((a,b)=>Number(!!b.items)-Number(!!a.items)||byName(a,b)))
    add('域名','globe',()=>tidyFreeOnce((a,b)=>collator.compare(domain(a),domain(b))||byName(a,b)))
    add('自定义排列…','layout',()=>DeskBatch.arrange.tidy({clientX:x,clientY:y,detail:1}))
   }
   // An empty screen can still opt into automatic placement for new icons.
   if(!auto&&page.items.some(item=>!Core.tileHidden(item,'tablet')))
    add('整理一次','layout',()=>tidyFreeOnce()).id='tidyFree'
   add('自动排列图标','grid',()=>setFreeAuto(!current().autoArrange),{checked:auto}).id='autoFree'
  },{next:true})
  if(DeskClipboard.has())add('粘贴','paste',()=>DeskClipboard.paste(x,y))
 }
 function itemMenu(item){
  return [
   ['剪切','desktopCut',()=>DeskClipboard.cutItems([item])],
   ['复制','copy',()=>DeskClipboard.copyItems([item])],
   item.items&&DeskClipboard.canPasteInto(item)&&['粘贴到此文件夹','paste',()=>DeskClipboard.pasteInto(item)],
   ['重命名','desktopName',()=>rename(item)]
  ]
 }
 function renamePage(page){
  const version=saved,index=state.pages.indexOf(page)
  if(index<0||page.toolbar||dlg.open)return
  pop('重命名桌面','<label>桌面名称<input id="desktopTitle" class="field" maxlength="24"></label>'+
   '<div class="line"><button id="cancelTitle" class="btn">取消</button><button class="btn primary" id="saveTitle">保存</button></div>')
  const field=$('#desktopTitle')
  field.placeholder='桌面 '+(index+1)
  field.value=page.name||''
  field.focus()
  field.select()
  $('#cancelTitle').onclick=()=>dlg.close()
  const save=$('#saveTitle')
  save.onclick=()=>{
   const value=field.value.trim()
   dlg.close()
   if(saved!==version||state.pages[index]!==page)return msg('桌面已变化，请重试')
   if(value===(page.name||''))return
   LayoutHistory.commit('',()=>{if(value)page.name=value;else delete page.name})
  }
  field.onkeydown=e=>{
   if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();save.click()}
  }
 }
 function nameButton(button,page,index){
  const title=page.toolbar?'收藏夹栏副本':page.name
  button.firstElementChild.textContent=title||String(index+1)
  button.classList.toggle('namedDesktop',!!title)
  button.title=(title||'桌面 '+(index+1))+(index===homeIndex()?' · 主桌面':'')+'\n右键管理桌面 · 拖入图标可移动到此处'
 }
 function reveal(target){
  const box=target.getBoundingClientRect(),viewport=pages.getBoundingClientRect()
  const rail=$('#pager').getBoundingClientRect()
  const bottom=rail.width?rail.top:viewport.bottom
  if(box.top<viewport.top+4)pages.scrollTop+=box.top-viewport.top-4
  else if(box.bottom>bottom-4)pages.scrollTop=Math.min(pages.children[sheetIndex].offsetHeight-phoneHeight(),pages.scrollTop+box.bottom-bottom+4)
 }
 const directions={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}
 // Arrow keys follow visual positions, including hand-placed shortcuts.
 // An explicit selection still uses the existing move-by-cell commands.
 function focusNext(tile,[dx,dy]){
  const m=plane()?.metrics,origin=m?.placed?.get(tile.item)
  if(!origin)return
  // A one-cell neighbour is already optimal. Check both axes to avoid
  // wrapping across row boundaries in the linear occupancy index.
  const next=m.atCell.get(m.key(origin)+dx+dy*m.cols),point=m.placed.get(next)
  let target,best=Infinity
  if(point&&point.x===origin.x+dx*m.stepX&&point.y===origin.y+dy*m.pitch)target=m.tileOf.get(next)
  else for(const [item,p] of m.placed){
   const x=(p.x-origin.x)/m.stepX,y=(p.y-origin.y)/m.pitch
   const forward=x*dx+y*dy,side=Math.abs(x*dy-y*dx)
   if(forward<=0||forward+side*2>=best)continue
   target=m.tileOf.get(item)
   best=forward+side*2
  }
  if(!target)return
  target.querySelector('.launch').focus({preventScroll:true})
  reveal(target)
 }
 function rename(item){
  const tile=plane()?.metrics?.tileOf?.get(item)
  if(!tile||!current().items.includes(item)||!state.desktopIconsVisible||tile.querySelector('input'))return
  DeskBatch.clear()
  const field=document.createElement('input'),version=saved
  field.className='desktopRename'
  field.value=item.name
  field.maxLength=80
  field.setAttribute('aria-label','重命名')
  field.spellcheck=false
  tile.append(field)
  field.focus({preventScroll:true})
  reveal(field)
  field.select()
  function finish(save,focus){
   field.onblur=null
   field.remove()
   if(!tile.isConnected||version!==saved||!current().items.includes(item))return
   const name=field.value.trim()
   if(save&&name&&name!==item.name)LayoutHistory.commit('',()=>{item.name=name},()=>{
    // Keep the next pointer target mounted across rename-on-blur.
    const launch=tile.querySelector('.launch')
    configure(launch,item)
    launch.setAttribute('aria-label',name)
    launch.querySelector('.caption').textContent=name
    const letter=Array.from(name)[0],fallback=launch.querySelector('.siteLetter,.pendingIcon')
    if(fallback?.firstChild?.nodeType===Node.TEXT_NODE)fallback.firstChild.data=letter
    const image=launch.querySelector('img[data-letter]')
    if(image)image.dataset.letter=letter
   })
   if(focus)plane()?.metrics?.tileOf?.get(item)?.querySelector('.launch').focus({preventScroll:true})
  }
  field.onblur=()=>finish(true,false)
  field.onkeydown=e=>{
   e.stopPropagation()
   if(e.isComposing||e.keyCode===229||!['Enter','Escape'].includes(e.key))return
   e.preventDefault()
   finish(e.key==='Enter',true)
  }
 }
 // Marquee selection captures the pointer and prevents normal focus changes.
 // Commit the old name before the next click can become a drag or selection.
 document.addEventListener('pointerdown',e=>{
  const field=document.activeElement
  if(field?.classList.contains('desktopRename')&&field!==e.target)field.blur()
 },true)
 // Desktop shortcuts yield to text editing, menus and the search panel.
 window.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.altKey||e.isComposing||e.keyCode===229||!available()||
     !sug.hidden||e.target.closest('input,textarea,select,[contenteditable]'))return
  if(e.key==='Escape'&&DeskClipboard.cancelCut()){e.preventDefault();return}
  const page=e.target.closest('#pager button')
  if(page&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&['ArrowLeft','ArrowRight'].includes(e.key)){
   // Browse long workspace lists without switching until Enter/Space.
   e.preventDefault()
   const next=e.key==='ArrowLeft'?page.previousElementSibling:page.nextElementSibling
   next?.focus()
   return
  }
  if(!state.desktopIconsVisible||DeskBatch.hasWidgets())return
  const tile=e.target.closest('#pages .app')
  const items=DeskBatch.selection()
  const one=items.length===1?items[0]:!items.length?tile?.item:null
  if(e.ctrlKey||e.metaKey){
   if(!e.shiftKey&&e.code==='Space'&&tile){
    e.preventDefault()
    if(!e.repeat)DeskBatch.toggle(tile)
   }
   if(e.shiftKey&&e.code==='KeyN'){
    e.preventDefault()
    if(!e.repeat)editItem(current(),null,true)
   }
   return
  }
  if(tile&&!items.length&&!e.shiftKey&&Object.hasOwn(directions,e.key)){
   e.preventDefault()
   focusNext(tile,directions[e.key])
  }else if(e.key==='F2'&&one){
   e.preventDefault()
   if(!e.repeat)rename(one)
  }else if(e.key==='Delete'&&(items.length||tile)){
   e.preventDefault()
   if(e.repeat)return
   if(!items.length)DeskBatch.toggle(tile)
   DeskBatch.removePicked()
  }else if(e.key==='Enter'&&one&&items.length&&!organizing){
   e.preventDefault()
   if(e.repeat)return
   DeskBatch.clear()
   plane()?.metrics?.tileOf?.get(one)?.querySelector('.launch').click()
  }
 },true)
 // Keep long workspaces reachable without a wheel. Hold the pointer near
 // an edge to scroll faster, but never scroll through the desktop switcher.
 function edgeScroll(refresh){
  const r=pages.getBoundingClientRect(),band=Math.min(44,r.height*.09)
  let frame,speed,last
  function stop(){
   if(frame!=null)cancelAnimationFrame(frame)
   frame=last=speed=null
  }
  function tick(t){
   frame=null
   if(!windowsDesktop()||opened||dlg.open||studio.open)return stop()
   const before=pages.scrollTop,limit=pages.children[sheetIndex].offsetHeight-phoneHeight()
   pages.scrollTop=Math.max(0,Math.min(limit,before+speed*(last?Math.min(t-last,32):16)))
   if(pages.scrollTop===before)return stop()
   last=t
   refresh?.()
   if(speed)frame=requestAnimationFrame(tick)
  }
  function move(x,y){
   const top=y-r.top,bottom=r.bottom-y,distance=Math.min(top,bottom)
   if(x<r.left||x>r.right||distance<0||distance>=band||document.elementFromPoint(x,y)?.closest('#pager'))return stop()
   speed=(top<bottom?-1:1)*(.16+.87*(1-distance/band)**2)
   frame??=requestAnimationFrame(tick)
  }
  return {move,stop}
 }
 let lastWheel=0
 pages.addEventListener('wheel',e=>{
  if(!e.ctrlKey||e.altKey||e.shiftKey||!e.deltaY||e.defaultPrevented||!available())return
  e.preventDefault()
  if(e.timeStamp-lastWheel<95)return
  lastWheel=e.timeStamp
  const list=Object.values(sizes),next=list[list.indexOf(state.desktopIconSize)-Math.sign(e.deltaY)]
  if(next)size(next)
 },{passive:false})
 return {menu,itemMenu,rename,renamePage,nameButton,sizes,edgeScroll}
})()
