// Directory entries share the desktop model. Live browser entries stay separate.
const Directory=(()=>{
 const region=$('#directory')
 const {button,show,context,dismiss,newPage,disconnect}=DeskContext
 let dragged,mark
 // Only the edge under the pointer starts a resize. The opposite edge
 // mirrors it, so the panel remains centered below the search box.
 let sizing=null
 const maxWidth=()=>Math.min(32768,innerWidth-24)
 const minWidth=()=>Math.min(320,maxWidth())
 const limitWidth=w=>Math.min(maxWidth(),Math.max(minWidth(),Math.round(w)))
 const actualWidth=()=>Math.round(region.getBoundingClientRect().width)
 const handles=[-1,1].map(side=>{
  const edge=document.createElement('div')
  edge.className='dirResize '+(side<0?'left':'right')
  edge.tabIndex=0
  edge.title='拖动调整宽度，双击恢复默认'
  edge.setAttribute('role','separator')
  edge.setAttribute('aria-orientation','vertical')
  edge.setAttribute('aria-label',(side<0?'左':'右')+'边缘，调整导航宽度')
  edge.onpointerdown=e=>{
   if(!organizing||e.button!==0||!e.isPrimary||dragged||sizing||maxWidth()<=320)return
   e.preventDefault()
   edge.setPointerCapture(e.pointerId)
   sizing={edge,id:e.pointerId,x:e.clientX,start:actualWidth()}
   region.classList.add('resizing')
  }
  edge.onpointermove=e=>{
   if(sizing?.id!==e.pointerId)return
   const width=limitWidth(sizing.start+2*side*(e.clientX-sizing.x))
   if(width!==sizing.width){
    sizing.width=width
    applyWidth(width)
   }
  }
  edge.onpointerup=e=>{
   if(sizing?.id!==e.pointerId)return
   const {width,start}=sizing
   endResize()
   if(width!==undefined&&width!==start)storeWidth(width)
  }
  edge.onpointercancel=edge.onlostpointercapture=e=>{
   if(sizing?.id===e.pointerId)cancelResize()
  }
  edge.ondblclick=()=>storeWidth()
  edge.onkeydown=e=>{
   if(!organizing||sizing||e.altKey||e.ctrlKey||e.metaKey)return
   if(!['ArrowLeft','ArrowRight','Enter'].includes(e.key))return
   e.preventDefault()
   if(e.key==='Enter')storeWidth()
   else if(maxWidth()>320){
    const delta=(e.key==='ArrowRight'?1:-1)*side*(e.shiftKey?64:16)
    const width=limitWidth(actualWidth()+delta)
    if(width!==actualWidth())storeWidth(width)
   }
  }
  return edge
 })
 function applyWidth(width=state.directoryWidth){
  region.style.width=width===undefined?'':width+'px'
  const value=width===undefined?actualWidth():limitWidth(width)
  for(const edge of handles){
   edge.setAttribute('aria-valuemin',minWidth())
   edge.setAttribute('aria-valuemax',maxWidth())
   edge.setAttribute('aria-valuenow',value)
  }
 }
 function storeWidth(width){
  if(!organizing)return
  const previous=state.directoryWidth
  if(width===undefined)delete state.directoryWidth
  else state.directoryWidth=width
  // A resize never needs to rebuild the list or write browser bookmarks.
  if(!save()){
   if(previous===undefined)delete state.directoryWidth
   else state.directoryWidth=previous
  }
  applyWidth()
 }
 function endResize(){
  const {edge,id}=sizing
  sizing=null
  region.classList.remove('resizing')
  if(edge.hasPointerCapture(id))edge.releasePointerCapture(id)
 }
 function cancelResize(){
  if(!sizing)return
  endResize()
  applyWidth()
 }
 window.addEventListener('blur',cancelResize)
 // CSS handles responsive columns. Rebuilding the list would destroy focus,
 // text selection and a context menu opened immediately after the resize.
 window.addEventListener('resize',()=>{
  if(sizing)cancelResize()
  else if(!region.hidden&&region.childElementCount)applyWidth()
 })
 document.addEventListener('keydown',e=>{
  if(sizing&&e.key==='Escape'){
   e.preventDefault();e.stopPropagation()
   cancelResize()
  }
 },true)
 Object.assign(icons,{dirCollapse:'m6 3 6 6 6-6M6 21l6-6 6 6',dirExpand:'m6 9 6-6 6 6M6 15l6 6 6-6'})
 const offsets=new Map()
 const root=()=>activeDeskBar()?.currentFolder()||current()
 function clearMark(){
  if(mark)mark.removeAttribute('data-drop')
  mark=null
 }
 function stopDrag(){
  clearMark()
  dragged?.el.classList.remove('moving')
  dragged=null
 }
 function place(src,dest,before){
  const {x,p}=src
  if(before===x||dest===x)return
  // A visual neighbour may be separated by folders in the browser's raw order.
  if(p===dest&&dest===root()){
   const peers=dest.items.filter(n=>!!n.items===!!x.items&&!Core.tileHidden(n,'directory'))
   const next=before&&dest.items.slice(dest.items.indexOf(before)).find(n=>!!n.items===!!x.items&&!Core.tileHidden(n,'directory'))
   if(next===x||peers[peers.indexOf(x)+1]===next)return
  }
  if(p===dest&&p.items[p.items.indexOf(x)+1]===before)return
  if(repeatBlocked(dest.items,x.url,x))return msg('此位置已有该网址')
  const bar=activeDeskBar()
  if(bar)return bar.move(x,dest,before)
  if(!canPlaceIn(dest,x))return msg('无法移入此文件夹')
  const undo=snapshot()
  removeFrom(p,x)
  if(dest!==p){
   delete x.pos;delete x.anchor
   x.slot=nextSlot(dest)
  }
  dest.items.splice(before?dest.items.indexOf(before):dest.items.length,0,x)
  if(state.pages.includes(dest))state.page=state.pages.indexOf(dest)
  // A reorder within a single row can move the existing link directly.
  const links=p===dest&&src.el.closest('.dirLinks')
  const reorder=()=>{
   const nodes=new Map([...links.children].map(el=>[el.member,el]))
   const next=p.items.slice(p.items.indexOf(x)+1).find(item=>nodes.has(item))
   const moving=[]
   if(motionEnabled()){
    const bounds=links.closest('.dirList').getBoundingClientRect()
    for(const el of nodes.values()){
     const rect=el.getBoundingClientRect()
     if(rect.bottom>bounds.top&&rect.top<bounds.bottom)moving.push({el,rect})
    }
   }
   links.insertBefore(src.el,nodes.get(next)||null)
   const shifts=moving.map(({el,rect})=>({el,...centerDelta(rect,el.getBoundingClientRect())}))
   for(const {el,x,y} of shifts)if(x||y)el.animate([{translate:x+'px '+y+'px'},{translate:'0px 0px'}],
    {duration:160,easing:motionEase})
  }
  if(commitView(links?reorder:paint)){
   LayoutHistory.record(undo)
   reveal(x.uid)
  }
 }
 function draggable(el,p,x){
  const bar=activeDeskBar()
  if(bar&&!bar.writable(x))return
  el.draggable=true
  el.ondragstart=e=>{
   if(choosing){e.preventDefault();return}
   dismiss()
   dragged={el,p,x}
   e.dataTransfer.effectAllowed='move'
   e.dataTransfer.setData('text/plain',x.url||x.name)
   el.classList.add('moving')
  }
  el.ondragend=stopDrag
 }
 function dropTarget(e){
  if(!dragged)return
  const bar=activeDeskBar(),tab=e.target.closest('button[data-page]')
  if(tab&&!bar){
   const dest=state.pages[Number(tab.dataset.page)]
   if(dest&&dest!==dragged.p)return {dest,el:tab,edge:'inside'}
   return
  }
  const row=e.target.closest('.groupLine')
  if(!row)return
  const b=e.target.closest('.siteLink')
  let dest=row.folder,el=row,edge='inside',before
  if(b){
   const x=b.member,r=b.getBoundingClientRect()
   if(x===dragged.x)return
   const header=b.classList.contains('dirHeading')
   const ratio=header?(e.clientY-r.top)/r.height:(e.clientX-r.left)/r.width
   if(x.items&&(header?!dragged.x.items:ratio>.23&&ratio<.77)){
    dest=x;el=b
   }else{
    dest=b.container
    el=header?row:b
    edge=header?(ratio<.5?'top':'bottom'):(ratio<.5?'before':'after')
    before=ratio<.5?x:dest.items[dest.items.indexOf(x)+1]
   }
  }
  if(dest===dragged.x||bar&&!bar.writable(dest))return
  for(let node=dest;node;node=bar?(bar.isRoot(node)?null:bar.parent(node)):parentOf(node)){
   if(node===dragged.x)return
  }
  return {dest,before,el,edge}
 }
 region.ondragover=e=>{
  const target=dropTarget(e)
  clearMark()
  if(!target)return
  e.preventDefault()
  e.dataTransfer.dropEffect='move'
  mark=target.el;mark.dataset.drop=target.edge
 }
 region.ondragleave=e=>{if(!region.contains(e.relatedTarget))clearMark()}
 region.ondrop=e=>{
  e.preventDefault()
  const target=dropTarget(e),src=dragged
  stopDrag()
  if(target)place(src,target.dest,target.before)
 }
 function link(x,p,appendIcon,heading=false){
  const b=document.createElement(x.url?'a':'button')
  b.className='siteLink'+(heading?' dirHeading':'')
  b.container=p
  const bar=activeDeskBar()
  if(bar){
   b.member=x;b.title=x.name;b.nativeEntry=true
   if(x.url){b.href=x.url;b.rel='noreferrer'}
   else b.onclick=()=>bar.browse(x)
  }else{
   configure(b,x)
   b.onclick=e=>activate(e,b,x,p)
  }
  appendIcon(b,x)
  const label=document.createElement('span')
  label.textContent=x.name
  b.append(label)
  b.oncontextmenu=e=>context(e,p,x)
  b.onkeydown=e=>{
   if(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10')context(e,p,x)
  }
  draggable(b,p,x)
  return b
 }
 // The four layouts use the same links and drag targets. Only the panel
 // presentation is saved. Folding and filtering are local to this tab.
 const folded=new Set()
 function applyStyle(){
  region.dataset.style=state.directoryStyle
  const trigger=region.querySelector('.dirStyle')
  if(trigger){
   const name=Object.keys(Core.directoryStyles).find(k=>Core.directoryStyles[k]===state.directoryStyle)
   trigger.title='导航布局 · '+name
   trigger.setAttribute('aria-label',trigger.title)
  }
 }
 function toolsFor(header,body,query){
  const tools=document.createElement('div')
  tools.className='dirControls'
  const find=document.createElement('label')
  find.innerHTML=icon('lens')+'<input type="search" aria-label="筛选本页网站" placeholder="筛选本页网站" autocomplete="off">'
  const field=find.lastElementChild
  field.value=query
  field.oncontextmenu=e=>e.stopPropagation()
  field.onkeydown=e=>{
   if(e.key==='Escape'&&!e.isComposing){
    if(!field.value)return
    e.preventDefault();field.value='';filter()
   }
   e.stopPropagation()
  }
  const layout=button('导航布局','layout',e=>show(e,Object.entries(Core.directoryStyles).map(([label,id])=>
   [label,id===state.directoryStyle?'check':null,()=>{
    if(state.directoryStyle===id)return
    state.directoryStyle=id
    commitView(applyStyle)
   }]
  )))
  layout.className='dirStyle'
  layout.setAttribute('aria-haspopup','menu')
  const toggle=button('折叠全部','dirCollapse',()=>{
   const hide=rows.some(row=>!row.hidden&&!row.toggle.disabled&&!row.links.hidden)
   for(const row of rows)if(!row.hidden&&!row.toggle.disabled)setFold(row,hide)
   update()
  })
  toggle.className='dirFoldAll'
  tools.append(find,toggle,layout)
  header.append(tools)
  applyStyle()
  const rows=Array.from(body.children)
  const empty=document.createElement('p')
  empty.className='dirEmpty'
  empty.setAttribute('role','status')
  empty.textContent='本页没有匹配的网站'
  body.append(empty)
  function update(){
   const available=rows.filter(row=>!row.hidden&&!row.toggle.disabled)
   const expand=available.length>0&&available.every(row=>row.links.hidden)
   toggle.disabled=!available.length
   toggle.title=expand?'展开全部':'折叠全部'
   toggle.setAttribute('aria-label',toggle.title)
   toggle.innerHTML=icon(expand?'dirExpand':'dirCollapse')
  }
  function setFold(row,hide){
   if(!field.value.trim()){
    if(hide)folded.add(row.foldKey)
    else folded.delete(row.foldKey)
   }
   row.links.hidden=hide
   row.toggle.setAttribute('aria-expanded',String(!hide))
   row.toggle.title=(hide?'展开':'折叠')+row.label
   row.toggle.setAttribute('aria-label',row.toggle.title)
  }
  for(const row of rows){
   row.toggle.onclick=()=>{setFold(row,!row.links.hidden);update()}
  }
  function filter(){
   const q=field.value.trim().toLowerCase()
   let first=true,unpaired=null
   for(const row of rows){
    const all=!q||row.label.toLowerCase().includes(q)
    let count=row.links.childElementCount
    if(q||row.filtered){
     for(const link of row.links.children){
      const x=link.member
      const hide=!all&&!x.name.toLowerCase().includes(q)&&!x.url?.toLowerCase().includes(q)
      if(link.hidden!==hide)link.hidden=hide
      if(hide)count--
     }
    }
    row.filtered=!all
    row.hidden=!all&&!count
    if(row.hidden)continue
    // Pair adjacent short folders only. A lone folder uses the whole row.
    const wide=first||count>6
    row.classList.toggle('wideGroup',wide)
    if(wide&&unpaired)unpaired.classList.add('wideGroup')
    unpaired=wide||unpaired?null:row
    first=false
    row.count.textContent=count
    row.toggle.disabled=!count
    setFold(row,!q&&folded.has(row.foldKey))
   }
   unpaired?.classList.add('wideGroup')
   empty.hidden=!first
   update()
   body.scrollTop=0
  }
  field.oninput=filter
  filter()
 }
 function rowFor(p,items,body,top,appendIcon){
  const row=document.createElement('section')
  row.className='groupLine';row.folder=p
  const head=document.createElement('div');head.className='dirLabel'
  if(p===top){
   const label=document.createElement('strong')
   label.innerHTML=icon('star')+'网址'
   head.append(label)
  }else{
   const b=link(p,top,appendIcon,true)
   head.append(b)
  }
  const links=document.createElement('div')
  links.className='dirLinks'
  for(const x of items){
   links.append(link(x,p,appendIcon))
  }
  row.label=p===top?'网址':p.name
  row.foldKey=body.dataset.key+':'+p.uid
  row.links=links
  row.count=document.createElement('small')
  row.toggle=button('折叠','down')
  row.toggle.className='dirFold'
  head.append(row.count,row.toggle)
  row.append(head,links)
  row.oncontextmenu=e=>p===top?context(e,p):context(e,top,p)
  body.append(row)
 }
 function pageMenu(e,p,i){
  const select=fn=>()=>{goPage(i);fn()}
  show(e,[['添加网址','plus',select(()=>editItem(p))],['新建文件夹','folder',select(()=>editItem(p,null,true))],
   ['新建页','newScreen',newPage],i!==homeIndex()&&['设为主屏','home',select(setCurrentHome)],
   pageRemoval(p)&&[pageRemoval(p),'trash',()=>deleteDesktop(p),true]])
 }
 function render(){
  cancelResize();stopDrag();dismiss()
  const bar=deskBar()
  if(bar&&!bar.available())bar.leave()
  const browser=activeDeskBar(),top=browser?.currentFolder()||current(),key=(browser?'bar':'page')+top.uid
  const old=region.querySelector('.dirList')
  const query=old?.dataset.key===key?region.querySelector('.dirControls input')?.value||'':''
  if(old)offsets.set(old.dataset.key,old.scrollTop)
  const appendIcon=siteIcon.renderer(region)
  region.replaceChildren(...handles)
  applyWidth()
  const header=document.createElement('header')
  header.className='dirBar'
  const tabs=document.createElement('nav')
  tabs.setAttribute('aria-label','导航页')
  const sources=document.createElement('div')
  sources.className='dirBookmarks'
  if(bar?.available()){
   const tab=button('浏览器收藏夹栏 · 双向同步','book',bar.enter,'收藏夹栏')
   tab.id='dirLive';tab.classList.toggle('active',!!browser)
   tab.oncontextmenu=e=>browser?context(e,top):show(e,[['打开收藏夹栏','book',bar.enter],['断开同步','close',disconnect]])
   sources.append(tab)
  }
  state.pages.forEach((p,i)=>{
   if(browser&&state.barOnly)return
   const tab=button(pageLabel(p),p.toolbar?'folder':'',()=>goPage(i),pageName(p))
   tab.dataset.page=i
   tab.classList.toggle('active',!browser&&state.page===i)
   tab.oncontextmenu=e=>pageMenu(e,p,i)
   if(p.toolbar)sources.append(tab)
   else tabs.append(tab)
  })
  if(sources.childElementCount)header.append(sources)
  header.append(tabs)
  region.append(header)
  if(browser&&!browser.isRoot(top)){
   const path=document.createElement('div')
   path.className='dirPath'
   path.append(button('返回上一级','left',()=>browser.browse(browser.parent(top)),top.name))
   region.append(path)
  }
  const body=document.createElement('div')
  body.className='dirList';body.dataset.key=key
  region.append(body)
  // Group for display only. Never reorder the source tree on read.
  const sites=[],dirs=[]
  for(const x of top.items){
   if(browser?browser.hidden(x):Core.tileHidden(x,'directory'))continue
   if(x.items)dirs.push(x)
   else sites.push(x)
  }
  if(sites.length||!dirs.length)rowFor(top,sites,body,top,appendIcon)
  for(const p of dirs)rowFor(p,p.items.filter(child=>browser?!browser.hidden(child):!Core.tileHidden(child,'directory')),body,top,appendIcon)
  toolsFor(header,body,query)
  body.scrollTop=offsets.get(key)||0
  header.querySelector('.active')?.setAttribute('aria-current','page')
  const active=tabs.querySelector('.active')
  if(active)tabs.scrollLeft=active.offsetLeft-(tabs.clientWidth-active.clientWidth)/2
  tabs.onwheel=e=>{
   if(tabs.scrollWidth<=tabs.clientWidth||!e.deltaY||e.ctrlKey)return
   e.preventDefault();tabs.scrollLeft+=e.deltaY
  }
  region.oncontextmenu=e=>context(e,top)
  region.onkeydown=e=>{
   if(e.defaultPrevented)return
   if(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10'){
    e.preventDefault()
    e.target.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))
    return
   }
   if(e.key==='Escape'&&browser&&!browser.isRoot(top)){e.preventDefault();browser.browse(browser.parent(top))}
  }
 }
 function reveal(uid){
  const match=[...region.querySelectorAll('.siteLink')].find(b=>b.member?.uid===uid)
  match?.scrollIntoView({block:'nearest',inline:'nearest'})
 }
 function stepPage(delta){
  const tabs=[...region.querySelectorAll('.dirBar :is(nav,.dirBookmarks) button')]
  const index=tabs.findIndex(b=>b.classList.contains('active'))
  if(index>=0)tabs[index+delta]?.click()
 }
 return {render,applyStyle,applyWidth,maxWidth,minWidth,reveal,stepPage,cancelResize}
})()
function renderDirectory(){Directory.render()}
function renderNavigation(){renderDirectory()}
