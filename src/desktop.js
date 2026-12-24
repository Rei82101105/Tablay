const pages=$('#pages'),layer=$('#folderLayer'),inside=$('#inside')
let opened=null,organizing=false,drag=null,frame,resizeTimer
const current=()=>state.pages[state.page]
const foldersOn=p=>p.items.filter(x=>x.items)
const slots=items=>items.map((x,i)=>({...x,slot:i}))
function metrics(el,container){
 const style=getComputedStyle(document.body)
 const w=parseInt(style.getPropertyValue('--tile'))||108,h=parseInt(style.getPropertyValue('--unit'))||99
 const width=el.clientWidth,inner=el===inside
 const span=Math.min(1036,width),cols=Math.max(1,Math.min(inner?5:7,Math.floor(span/w)))
 const n=container.capacity=Math.max(container.capacity||1,...container.items.map(x=>(x.slot??-1)+1))
 const rows=Math.ceil(n/cols)
 const minHeight=rows*(h+(inner?14:8))+12
 if(inner)el.style.height=Math.max(minHeight,126)+'px'
 else el.parentElement.style.height=Math.max(minHeight,pages.clientHeight)+'px'
 const height=el.clientHeight
 const pitch=inner?h+14:Math.min(148,Math.max(h+8,(height-14)/Math.max(3,rows)))
 return {width,span,height,w,h,cols,pitch,top:inner?8:Math.max(6,(pitch-h)/2)}
}
function point(x,m){
 if(m.placed?.has(x))return m.placed.get(x)
 if(x.pos)return {x:x.pos[0]*(m.width-m.w),y:x.pos[1]*(m.height-m.h)}
 const n=x.slot||0
 return {x:(m.width-m.span)/2+(n%m.cols+.5)*m.span/m.cols-m.w/2,y:m.top+Math.floor(n/m.cols)*m.pitch}
}
// Keep the original coordinates. A smaller window can require a temporary
// offset, which must never be written back as a user's drag.
function adapt(el,container){
 const m=metrics(el,container)
 const occupied=container.items.filter(x=>!x.pos).map(x=>point(x,m))
 const clear=p=>!occupied.some(q=>intersects(p,q,m))
 m.placed=new Map()
 for(const item of container.items.filter(x=>x.pos)){
  let p=point(item,m)
  if(!clear(p)){
   let best=Infinity,free
   for(let y=0;y<=m.height-m.h;y+=8)for(let x=0;x<=m.width-m.w;x+=8){
    const dist=(x-p.x)**2+(y-p.y)**2
    if(dist<best&&clear({x,y})){best=dist;free={x,y}}
   }
   if(!free){
    const y=m.height+4
    m.height+=m.h+10
    const surface=el===inside?el:el.parentElement
    surface.style.height=m.height+'px'
    free={x:p.x,y}
   }
   p=free
  }
  m.placed.set(item,p);occupied.push(p)
 }
 return m
}
function place(el,p){el.style.left=p.x+'px';el.style.top=p.y+'px'}
function iconFor(item){
 const unit=x=>byId[x.id]?.icon?img(byId[x.id]):esc(Array.from(x.name)[0]||'?')
 return item.items?'<b class="glyph stack">'+(item.items.slice(0,4).map(x=>'<i>'+unit(x)+'</i>').join('')||icon('folder'))+'</b>':'<b class="glyph">'+unit(item)+'</b>'
}
function layout(el,container){
 el.replaceChildren()
 const m=adapt(el,container)
 el.model=container;el.metrics=m
 for(const x of container.items){
  if(x.hidden===state.layout)continue
  const tile=document.createElement('div')
  tile.className='app';tile.item=x
  const b=document.createElement(x.url?'a':'button')
  configure(b,x)
  b.draggable=false;b.className='launch'
  b.innerHTML=iconFor(x)+'<span class="caption">'+esc(x.name)+'</span>'
  b.onpointerdown=e=>{if(!choosing)beginDrag(e,tile,el)}
  b.oncontextmenu=e=>{e.preventDefault();if(!drag?.moved){cancelDrag();editItem(container,x)}}
  b.onclick=e=>{
   if(e.detail&&performance.now()<skipClick&&tile===lastDragged){e.preventDefault();return}
   activate(e,b,x,container)
  }
  const edit=document.createElement('button');edit.className='edit';edit.title='编辑 '+x.name
  edit.innerHTML=icon('edit');edit.onclick=()=>editItem(container,x)
  tile.append(b,edit);place(tile,point(x,m));el.append(tile)
 }
}
function openFolder(x){
 hidePanel()
 opened=x;layer.hidden=false;pages.inert=true;$('#dock').inert=true;$('#pager').inert=true
 $('#folderTitle').innerHTML=esc(x.name)+icon('edit')
 layout(inside,x);inside.parentElement.scrollTop=0;$('#folderClose').focus({preventScroll:true})
}
function closeFolder(){
 opened=null;layer.hidden=true;pages.inert=false;$('#dock').inert=false;$('#pager').inert=false
}
function updateDock(){
 $('#pageTitle').innerHTML='<span>'+esc(current().name)+'</span>'+icon('down')
 const rail=$('#pager')
 for(const [i,b] of Array.from(rail.children).entries()){
  b.classList.toggle('current',i===state.page);b.setAttribute('aria-current',String(i===state.page))
 }
}
function goPage(i,smooth=true){
 if(i<0||i>=state.pages.length)return
 closeFolder()
 state.page=i;updateDock()
 if(state.layout==='directory'){renderDirectory();save();return}
 const y=pages.children[i].getBoundingClientRect().top-pages.getBoundingClientRect().top+pages.scrollTop
 pages.scrollTo({top:Math.round(y),behavior:smooth&&!matchMedia('(prefers-reduced-motion: reduce)').matches?'smooth':'instant'})
 if(smooth&&!drag)save()
}
function renderDesk(){
 if(!state.full||!document.body.classList.contains('full'))return
 const directory=state.layout==='directory'
 $('#directory').hidden=!directory;pages.hidden=directory;$('#pager').hidden=directory
 if(directory){renderDirectory();updateDock();return}
 pages.replaceChildren();$('#pager').replaceChildren()
 for(const [i,p] of state.pages.entries()){
  const sheet=document.createElement('section'),plane=document.createElement('div'),nav=document.createElement('button')
  sheet.className='sheet';sheet.setAttribute('aria-label',p.name);plane.className='plane'
  sheet.append(plane);pages.append(sheet);layout(plane,p)
  nav.innerHTML='<b></b>';nav.title=p.name;nav.setAttribute('aria-label',p.name);nav.onclick=()=>goPage(i)
  $('#pager').append(nav)
 }
 const keep=opened
 goPage(state.page,false)
 if(keep&&current().items.includes(keep))openFolder(keep)
}
function nextSlot(container){
 const used=new Set(container.items.map(x=>x.slot))
 let i=0;while(used.has(i))i++
 const el=Array.from(document.querySelectorAll('.plane,#inside')).find(e=>e.model===container&&e.clientWidth)
 if(el){
  const m=el.metrics
  while(used.has(i)||container.items.some(x=>x.pos&&intersects(point(x,m),point({slot:i},m),m)))i++
 }
 return i
}
function insert(container,item){
 delete item.pos
 item.slot=nextSlot(container)
 container.items.push(item)
}
function removeFrom(container,x){
 const n=container.items.indexOf(x)
 if(n>=0)container.items.splice(n,1)
}
function snapshot(before=state.page){
 const pagesBefore=structuredClone(state.pages)
 return ()=>{closeFolder();state.pages=pagesBefore;state.page=before}
}
function finish(text,undo){dlg.close();draw();if(text)msg(text,undo)}
function pageEditor(create){
 const p=current()
 pop(create?'新建桌面':'管理桌面','<label>桌面名称<input class="field" id="title" maxlength="24" value="'+(create?'':esc(p.name))+'"></label><div class="line">'+(!create?'<button class="btn" id="newpage">新建桌面</button>'+(state.pages.length>1&&!p.items.length?'<button class="btn warn" id="delete">删除空桌面</button>':''):'')+'<button class="btn primary" id="ok">保存</button></div>'+(!create?'<small>上下滑动切换桌面。将图标拖到右边的圆点可跨页移动。清空桌面后可删除。</small>':''))
 $('#title').focus();$('#title').select()
 if($('#newpage'))$('#newpage').onclick=()=>pageEditor(true)
 if($('#delete'))$('#delete').onclick=()=>{state.pages.splice(state.page,1);state.page=Math.max(0,state.page-1);finish()}
 $('#ok').onclick=()=>{
  const name=$('#title').value.trim();if(!name)return $('#title').focus()
  if(create)state.page=state.pages.push({uid:Core.uid(),name,items:[]})-1
  else p.name=name
  finish()
 }
}
let skipClick=0,lastDragged=null
function intersects(a,b,m){return Math.abs(a.x-b.x)<m.h*.72&&Math.abs(a.y-b.y)<m.h*.91}
function beginDrag(e,tile,el){
 if(e.button!==0||drag)return
 const r=tile.getBoundingClientRect()
 drag={id:e.pointerId,tile,el,item:tile.item,src:el.model,x:e.clientX,y:e.clientY,dx:e.clientX-r.left,dy:e.clientY-r.top,start:state.page,folder:opened}
 if(e.pointerType==='touch'){
  drag.touch=true
  drag.timer=setTimeout(()=>{if(drag&&!drag.moved){drag.lifted=true;tile.classList.add('lifted')}},260)
 }
}
function clearMark(){
 document.querySelectorAll('.merge,#pager .over').forEach(t=>t.classList.remove('merge','over'))
}
function cancelDrag(revert=true){
 const d=drag;if(!d)return
 drag=null;clearTimeout(d.timer);clearTimeout(d.edge);clearMark();d.tile.classList.remove('lifted')
 if(d.moved){
  lastDragged=d.tile;skipClick=performance.now()+240
  document.body.classList.remove('dragging')
  d.ghost.remove();d.tile.classList.remove('source')
  if(revert){if(d.start!==state.page)goPage(d.start,false);if(d.folder)openFolder(d.folder)}
 }
}
function track(e){
 const d=drag;if(!d||e.pointerId!==d.id)return
 const x=e.clientX,y=e.clientY
 if(!d.moved){
  if(Math.hypot(x-d.x,y-d.y)<6)return
  if(d.touch&&!organizing&&!d.lifted&&!opened&&Math.abs(y-d.y)>Math.abs(x-d.x)){
   e.preventDefault()
   if(Math.abs(y-d.y)>25){
    cancelDrag();lastDragged=d.tile;skipClick=performance.now()+500;goPage(state.page+(y<d.y?1:-1))
   }
   return
  }
  clearTimeout(d.timer);d.moved=true
  d.ghost=d.tile.cloneNode(true);d.ghost.id='dragItem';document.body.append(d.ghost)
  document.body.classList.add('dragging');d.tile.classList.add('source')
  document.body.setPointerCapture(e.pointerId)
 }
 e.preventDefault();clearMark()
 const left=x-d.dx,top=y-d.dy
 place(d.ghost,{x:left,y:top})
 if(opened){
  const r=$('#tray').getBoundingClientRect()
  if(x<r.left||x>r.right||y<r.top||y>r.bottom)closeFolder()
 }
 const dot=document.elementFromPoint(x,y)?.closest('#pager button')
 let next=dot?[...$('#pager').children].indexOf(dot):y>innerHeight-38?state.page+1:y<48?state.page-1:-1
 if(opened||!state.pages[next]||next===state.page)next=-1
 if(d.next!==next){
  clearTimeout(d.edge);d.next=next
  if(next!==-1)d.edge=setTimeout(()=>{goPage(next,false);d.next=-1},460)
 }
 dot?.classList.add('over')
 const el=opened?inside:pages.children[state.page].firstElementChild
 const r=el.getBoundingClientRect(),m=el.metrics
 const pos={x:Math.max(0,Math.min(m.width-m.w,left-r.left)),y:Math.max(0,Math.min(m.height-m.h,top-r.top))}
 const near=Array.from(el.children).filter(t=>t.item!==d.item&&intersects(point(t.item,m),pos,m))
 const other=near[0],pt=other&&point(other.item,m)
 const merge=near.length===1&&!opened&&!d.item.items&&Math.hypot(pos.x-pt.x,pos.y-pt.y)<m.h*.35
 if(merge)other.classList.add('merge')
 const invalid=near.length&&!merge
 d.ghost.classList.toggle('blocked',!!invalid)
 d.drop={other:merge?other.item:null,invalid,target:el.model,coords:[pos.x/(m.width-m.w),pos.y/(m.height-m.h)],page:dot?[...$('#pager').children].indexOf(dot):-1}
}
function release(e){
 const d=drag;if(!d||e.pointerId!==d.id)return
 if(!d.moved){
  cancelDrag()
  if(d.lifted){lastDragged=d.tile;skipClick=performance.now()+500;organize(true)}
  return
 }
 track(e)
 const {other,invalid,target,coords,page}=d.drop
 if(invalid&&page<0){cancelDrag();msg('这里有图标，换个空位或拖到网站正中合并');return}
 const undo=snapshot(d.start),item=d.item
 cancelDrag(false)
 removeFrom(d.src,item)
 if(page>=0){
  state.page=page;insert(current(),item)
 }else if(other){
  if(other.items)insert(other,item)
  else{
   const f={uid:Core.uid(),name:'新文件夹',slot:other.slot,pos:other.pos,items:slots([other,item])}
   for(const x of f.items)delete x.pos
   target.items[target.items.indexOf(other)]=f
  }
 }else{
  delete item.slot;item.pos=coords;target.items.push(item)
 }
 draw()
 if(other||target!==d.src||page>=0)msg(other?(other.items?'已移入「'+other.name+'」':'已创建文件夹，点击名称可改名'):'已移动到「'+(page>=0?current():target).name+'」',undo)
}
function organize(on){
 organizing=on;$('#extras').classList.toggle('managing',on)
 $('#manage').classList.toggle('active',on);$('#manage').innerHTML=icon(on?'check':'edit')+'<span>'+(on?'完成':'整理')+'</span>'
 if(on)msg('拖动摆放，叠放建文件夹，点击小铅笔编辑')
}
function deskKeys(e){
 if(!state.full)return false
 if(e.key==='Escape'){
  if(drag){cancelDrag();return true}
  if(opened){closeFolder();return true}
  if(organizing){organize(false);return true}
 }
 if(e.altKey&&e.code==='KeyM')cancelDrag()
 if(opened||!sug.hidden||e.target===q)return false
 if(['PageUp','PageDown'].includes(e.key)){e.preventDefault();goPage(state.page+(e.key==='PageDown'?1:-1));return true}
 return false
}
function setupDesk(){
 $('#bookmarks').insertAdjacentHTML('afterbegin',icon('book'))
 $('#bookmarks').onclick=openLibrary
 $('#add').onclick=addMenu;$('#pageTitle').onclick=()=>pageEditor(false)
 $('#manage').onclick=()=>{if(choosing)toggleSelect();organize(!organizing)};organize(false)
 $('#folderClose').onclick=closeFolder;layer.onclick=e=>{if(e.target===layer)closeFolder()}
 $('#folderTitle').onclick=()=>editItem(parentOf(opened),opened)
 $('#folderAdd').onclick=()=>editItem(opened)
 pages.onscroll=()=>{
  if(drag)return
  cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{
   if(!state.full||drag||state.layout==='directory')return
   const mid=pages.getBoundingClientRect().top+pages.clientHeight/2
   const i=Array.from(pages.children).findIndex(el=>el.getBoundingClientRect().bottom>mid)
   if(i>=0&&state.page!==i){state.page=i;updateDock();save()}
  })
 }
 window.addEventListener('wheel',e=>{
  if(state.layout==='directory'||!state.full||!sug.hidden||opened||dlg.open||e.ctrlKey||e.target.closest('#pager'))return
  if(drag){e.preventDefault();return}
  if(!pages.contains(e.target)&&Math.abs(e.deltaY)>2){e.preventDefault();pages.scrollBy({top:e.deltaY,behavior:'smooth'})}
 },{passive:false})
 document.addEventListener('pointermove',track,{passive:false})
 document.addEventListener('pointerup',release)
 document.addEventListener('pointercancel',()=>cancelDrag())
 document.addEventListener('dragstart',e=>{if(e.target.closest('.app'))e.preventDefault()})
 window.addEventListener('blur',()=>cancelDrag())
 window.addEventListener('resize',()=>{cancelDrag();clearTimeout(resizeTimer);resizeTimer=setTimeout(renderDesk,100)})
}
