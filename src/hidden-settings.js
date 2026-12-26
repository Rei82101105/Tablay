// Reserve the cells users can currently see before removing or inserting a tile.
// Keep manual anchors from other window shapes so resizing back restores them.
function freezeVisibleCells(parent,grid){
 if(!feature('full')||!state.snapGrid||!state.pages.includes(parent)||(!grid&&state.layout!=='tablet'))return
 const m=grid||desktopGrid(undefined,parent)
 if(!m.capacity)return
 const visible=parent.items.filter(item=>!Core.tileHidden(item,'tablet'))
 const {cells,covered}=DeskGrid.partition(m,visible)[0]
 for(const [item,n] of cells){
  if(!item.anchor)pinToCell(item,m,n)
  else item.slot=DeskGrid.slotOf(m,n)
 }
 return new Set([...cells.values(),...covered.keys()])
}
function restoreTiles(entries,layout=state.layout){
 const grids=new Map(),occupied=new Map()
 for(const {parent,item} of entries){
  if(!state.pages.includes(parent)&&state.snapGrid&&item.slot!=null){
   // A folder has no page breaks. Keep visible siblings in their existing slots.
   if(!occupied.has(parent))occupied.set(parent,new Set(parent.items.filter(x=>!Core.tileHidden(x,layout)).map(x=>x.slot)))
   const used=occupied.get(parent)
   const origin=item.slot
   for(let d=1;used.has(item.slot);d++)item.slot=origin>=d&&!used.has(origin-d)?origin-d:origin+d
   used.add(item.slot)
  }else if(feature('full')&&layout==='tablet'&&state.snapGrid&&state.pages.includes(parent)){
   if(!grids.has(parent))grids.set(parent,desktopGrid(undefined,parent))
   const grid=grids.get(parent)
   if(!grid.capacity){Core.setTileHidden(item,layout,false);continue}
   if(!occupied.has(parent))occupied.set(parent,freezeVisibleCells(parent,grid))
   const used=occupied.get(parent)
   const {size,cols,rows}=grid
   const slot=item.slot??0
   const origin=item.anchor?.[0]===cols&&item.anchor[1]===rows?item.anchor[2]:
    DeskGrid.cellAt(grid,slot)
   let base=Math.floor(origin/size)*size
   let best,distance=Infinity
   while(best===undefined){
    for(const n of DeskGrid.forPart(grid,base/size).available){
     if(used.has(base+n))continue
     const d=(n%cols-origin%cols)**2+(Math.floor(n/cols)-Math.floor(origin%size/cols))**2
     if(d<distance){distance=d;best=base+n}
    }
    base+=size
   }
   pinToCell(item,grid,best)
   used.add(best)
  }
  Core.setTileHidden(item,layout,false)
 }
}
function hasHiddenItem(parent,layout){
 return parent.items.some(item=>Core.tileHidden(item,layout)||item.items&&hasHiddenItem(item,layout))
}
function hiddenLayout(layout){
 // The inactive layout has folder metadata but only IDs for leaf nodes.
 // Editing its visibility must not rewrite positions in the active layout.
 if(state.otherDesktop?.layout!==layout)return state.pages
 const sites=new Map()
 function index(x){if(x.items)x.items.forEach(index);else sites.set(x.uid,x)}
 state.pages.forEach(index)
 function materialize(x){
  return x.items?{...x,items:x.items.map(materialize).filter(Boolean)}:sites.get(x.uid)
 }
 return state.otherDesktop.pages.map(materialize)
}
function hiddenManager(layout){
 const trigger=$('#unhide'),panel=$('#hiddenPanel'),filter=$('#hiddenFilter'),list=$('#hiddenItems')
 const all=$('#restoreAll'),undo=$('#undoRestore')
 let entries=[],revert
 function collect(parent,path){
  for(const item of parent.items){
   if(Core.tileHidden(item,layout))entries.push({parent,item,path:path+' · '+(layout==='tablet'?'手机桌面':'网页导航')})
   if(item.items)collect(item,path+' › '+item.name)
  }
 }
 function refresh(){
  entries=[]
  const pages=hiddenLayout(layout)
  let number=0
  for(const page of pages)collect(page,page.toolbar?'收藏夹栏副本':'第 '+(++number)+' 页')
  trigger.textContent='管理 ('+entries.length+')'
  trigger.closest('.prefRow').hidden=!entries.length&&!revert
  all.disabled=!entries.length
  undo.hidden=!revert
  if(!panel.hidden)show()
 }
 function restore(items){
  const before=snapshot()
  const other=state.otherDesktop?.layout===layout
  const backup=other&&structuredClone(state.otherDesktop)
  if(other){
   const ids=new Set(items.map(entry=>entry.item.uid))
   function reveal(node){
    if(ids.has(node.uid))Core.setTileHidden(node,layout,false)
    node.items?.forEach(reveal)
   }
   state.otherDesktop.pages.forEach(reveal)
   for(const {item} of items)if(!item.items)Core.setTileHidden(item,layout,false)
  }else restoreTiles(items,layout)
  if(draw()){
   revert=()=>{before();if(backup)state.otherDesktop=backup}
   refreshGridSummary()
  }
  refresh()
 }
 function show(){
  const word=filter.value.trim().toLowerCase()
  list.replaceChildren()
  for(const entry of entries){
   const {item,path}=entry
   if(!(item.name+' '+path).toLowerCase().includes(word))continue
   const line=document.createElement('div')
   line.className='prefRow'
   line.innerHTML='<div><b>'+esc(item.name)+'</b><p>'+esc(path)+'</p></div><button class="soft">恢复</button>'
   const b=line.querySelector('button')
   b.setAttribute('aria-label','恢复'+item.name)
   b.onclick=()=>restore([entry])
   list.append(line)
  }
  if(!list.childElementCount)list.textContent=entries.length?'没有匹配的隐藏项':'没有隐藏项'
 }
 trigger.onclick=()=>{
  panel.hidden=!panel.hidden
  trigger.setAttribute('aria-expanded',!panel.hidden)
  if(!panel.hidden){show();filter.focus()}
 }
 filter.oninput=show
 all.onclick=()=>restore(entries)
 undo.onclick=()=>{
  revert()
  if(draw()){revert=null;refreshGridSummary()}
  refresh()
 }
 refresh()
}
function hiddenControls(){
 return row('隐藏项','隐藏只影响这个桌面。删除网站会同时从其他桌面移除。','<button id="unhide" title="管理隐藏项" class="soft" aria-expanded="false" aria-controls="hiddenPanel"></button>')+
 '<div id="hiddenPanel" hidden><div class="line"><input id="hiddenFilter" type="search" aria-label="查找隐藏项" placeholder="搜索名称或文件夹">'+
 '<button id="undoRestore" class="soft" hidden>撤销恢复</button><button id="restoreAll" class="soft">全部恢复</button></div><div id="hiddenItems"></div></div>'
}
