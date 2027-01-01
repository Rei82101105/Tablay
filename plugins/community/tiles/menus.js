// Placement is pure so it can be checked against compact viewports without
// mounting a menu or forcing a second DOM measurement.
function fitTileMenu({anchor,point,width,height,screen,batch,hover}){
 if(batch){
  if(hover&&anchor.right+width>screen.width-4)return null
  const left=Math.max(4,Math.min(anchor.right,screen.width-width-4))
  // Leave space for the Undo target after consecutive changes.
  const bottom=left+width>screen.width/2-205?108:4
  const top=Math.max(4,Math.min(anchor.top+(anchor.height-height)/2,screen.height-height-bottom))
  return {left,top,x:anchor.right,y:anchor.top+anchor.height/2}
 }
 const pointer=point&&(point.clientX||point.clientY)
 const x=pointer?point.clientX:anchor.left,y=pointer?point.clientY:anchor.bottom
 const left=x+width<=screen.width-4?x:x-width
 const below=y+height<=screen.height-4
 const from=below||pointer?y:anchor.top
 const top=below?from:from-height
 return {left:Math.max(4,Math.min(left,screen.width-width-4)),
  top:Math.max(4,Math.min(top,screen.height-height-4)),x,y:from}
}

// Keep a small overlap with the parent while crossing the seam. If a
// narrow window forces a cover, the user must explicitly enter that level.
function fitTileFlyout({parent,row,width,height,screen,hover}){
 const right=parent.right-3,left=parent.left+3,y=row.top+row.height/2
 if(right+width<=screen.width-4)return {left:right,top:row.top,x:right,y}
 if(left-width>=4)return {left:left-width,top:row.top,x:left,y}
 const x=(parent.left+parent.right)/2
 if(parent.bottom+height<=screen.height-4)return {left:parent.left,top:parent.bottom-1,x,y}
 if(parent.top-height>=4)return {left:parent.left,top:parent.top-height+1,x,y}
 return hover?null:{left:parent.left,top:parent.top,x,y,cover:true}
}

// The rail and Settings operate on exactly the same top-level pins.
function tileBatchPlan(groups){
 const pins=groups.flatMap(g=>Array.isArray(g?.pins)?g.pins.filter(p=>p?.uid&&!p.card):[])
 return {count:pins.length,pins,
  choices:Object.entries(bulkSizes).map(([size,label])=>({size,label,disabled:pins.every(p=>p.size===size)}))}
}
function batchIcon(path){
 return '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="'+path+'"/></svg>'
}
function tileBatchButtons(parent,plan,apply,menu=false){
 const examples={
  m:'M2 2h6v6H2zM12 2h6v6h-6zM2 12h6v6H2zM12 12h6v6h-6z',
  strip:'M2 3h2v2H2zM8 4h10M2 9h2v2H2zM8 10h10M2 15h2v2H2zM8 16h10',
  full:'M2 3h16v14H2zM5.5 8h9M5.5 12h5'
 }
 for(const {size,label,disabled} of plan.choices){
  const cmd=button(parent,'全部改为'+label,()=>apply(size,label))
  cmd.removeAttribute('title')
  if(menu)cmd.setAttribute('role','menuitem')
  cmd.dataset.size=size
  cmd.disabled=disabled
  make('i','',cmd).innerHTML=batchIcon(examples[size])
  make('span','',cmd).textContent=label
 }
}

// One menu session per mount. Commands are supplied by the board. This
// session owns the anchor, timers, popup hierarchy and keyboard navigation.
function createTileMenus({root,scroller,icon,signal}){
 const pop=make('div','t-menu uiMenu',root)
 pop.setAttribute('role','menu')
 pop.tabIndex=-1
 pop.oncontextmenu=e=>e.preventDefault()
 let menuOwner,menuTop,flyout,branch,hoverTimer,closing,hoverOpen=false
 UIMotion.dismiss(pop)
 let batch,batchTimer,batchHover=false
 function action(parent,name,symbol,run){
  const inMenu=parent===pop||parent===flyout
  const b=button(parent,name,()=>{dismiss(inMenu);run()})
  const glyph=make('i','',b)
  if(inMenu){
   b.setAttribute('role','menuitem')
   b.removeAttribute('title')
  }
  glyph.innerHTML=icon(symbol)
  make('span','',b).textContent=name
  return b
 }
 function attachBatch(rail,{enabled,commands}){
  batch=button(rail,'批量调整磁贴',()=>openBatch(false),'t-batch')
  batch.setAttribute('aria-haspopup','menu')
  batch.setAttribute('aria-expanded','false')
  make('i','',batch).innerHTML=batchIcon('M2 2h6v6H2zM12 2h6v6h-6zM2 12h16v6H2z')
  make('span','',batch).textContent=batch.title
  function openBatch(hover){
   clearTimeout(batchTimer)
   if(batch.hidden||signal.aborted||!enabled())return
   if(menuOwner===batch){
    if(hover)return
    if(!batchHover)return dismiss(true)
    batchHover=false
    pop.querySelector('button:enabled').focus({preventScroll:true})
    return
   }
   if(hover&&(!pop.hidden||root.querySelector('input:focus')||document.querySelector('dialog[open],#deskMenu:not([hidden])')))return
   begin()
   const plan=commands()
   if(!plan)return
   batchHover=hover
   pop.classList.add('t-batch-menu')
   const heading=make('div','t-batch-count',pop)
   heading.textContent='全部改为'
   make('span','',heading).textContent=plan.count+' 项'
   heading.title='当前所有分组中已固定的网站和文件夹'
   tileBatchButtons(pop,plan,(size,label)=>{dismiss(true);plan.apply(size,label)},true)
   if(plan.describe)action(pop,'补全书签简介','book',plan.describe).className='t-book-action'
   present(batch,null,hover)
  }
  // A mouse can go straight from the rail to a command. Touch and keyboard
  // open the same menu explicitly. Hover never takes focus away from a field.
  // Expanding the rail places this button under the stationary pointer
  // that clicked More. Only an actual move should start the hover timer.
  batch.onpointerenter=()=>clearTimeout(batchTimer)
  batch.onpointermove=e=>{
   if(e.pointerType!=='mouse'||e.buttons||!pop.hidden)return
   clearTimeout(batchTimer)
   batchTimer=setTimeout(()=>openBatch(true),UIMotion.time.exit)
  }
  batch.onpointerleave=pop.onpointerleave=()=>{
   clearTimeout(batchTimer)
   if(menuOwner===batch&&batchHover)
    batchTimer=setTimeout(()=>dismiss(),UIMotion.time.exit)
  }
  pop.onpointerenter=()=>clearTimeout(batchTimer)
  return batch
 }
 function clearCommands(){
  pop.classList.remove('t-batch-menu')
  pop.replaceChildren()
 }
 function begin(){
  dismiss()
  // A second command can arrive during the exit. Reuse the surface, never
  // the old command list or a still-painted sibling flyout.
  closing?.remove()
  if(pop.firstChild)clearCommands()
 }
 function dismiss(restore=false){
  clearTimeout(batchTimer)
  if(pop.hidden)return
  closeFlyout()
  UIMotion.dismiss(pop)
  if(menuOwner===batch){
   batchHover=false
   batch.title=batch.getAttribute('aria-label')
   batch.setAttribute('aria-expanded','false')
  }
  if(menuOwner?.classList.contains('t-row'))menuOwner.removeAttribute('aria-expanded')
  if(restore)menuOwner?.focus({preventScroll:true})
  menuOwner=null
  UIMotion.afterClose(pop,clearCommands)
 }
 function present(b,e,hover=false){
  menuOwner=b
  menuTop=scroller.scrollTop
  if(b.classList.contains('t-row'))b.setAttribute('aria-expanded','true')
  pop.setAttribute('aria-label',b.getAttribute('aria-label'))
  UIMotion.reveal(pop)
  const pos=fitTileMenu({anchor:b.getBoundingClientRect(),point:e,width:pop.offsetWidth,height:pop.offsetHeight,
   screen:{width:innerWidth,height:innerHeight},batch:b===batch,hover})
  if(!pos)return dismiss()
  pop.style.left=pos.left+'px'
  pop.style.top=pos.top+'px'
  UIMotion.anchor(pop,pos.x,pos.y)
  if(b===batch){
   batch.removeAttribute('title')
   batch.setAttribute('aria-expanded','true')
   if(!hover)pop.querySelector('button:enabled').focus({preventScroll:true})
   return
  }
  const focus=e&&(e.clientX||e.clientY)?pop:pop.querySelector('button')
  focus.focus({preventScroll:true})
 }
 // A sibling menu can extend past the parent's scrolling edge.
 function closeFlyout(restore=false){
  clearTimeout(hoverTimer)
  if(!flyout)return
  branch.setAttribute('aria-expanded','false')
  const panel=closing=flyout
  UIMotion.dismiss(panel)
  UIMotion.afterClose(panel,()=>{
   panel.remove()
   if(closing===panel)closing=null
  })
  pop.inert=false
  hoverOpen=false
  if(restore)branch.focus({preventScroll:true})
  flyout=branch=null
 }
 function leaveHover(e){
  clearTimeout(hoverTimer)
  if(e.pointerType!=='mouse'||!hoverOpen||e.buttons||flyout.contains(document.activeElement))return
  if(e.relatedTarget instanceof Node&&(branch.contains(e.relatedTarget)||flyout.contains(e.relatedTarget)))return
  hoverTimer=setTimeout(()=>closeFlyout(),UIMotion.time.exit)
 }
 function submenu(name,fill){
  const trigger=button(pop,name,e=>reveal(e.detail===0),'t-branch')
  trigger.removeAttribute('title')
  trigger.setAttribute('role','menuitem')
  trigger.setAttribute('aria-haspopup','menu')
  trigger.setAttribute('aria-expanded','false')
  trigger.append(name)
  make('i','',trigger).innerHTML=icon('right')
  function reveal(keyboard=false,hover=false){
   clearTimeout(hoverTimer)
   if(trigger!==branch){
    closeFlyout()
    closing?.remove()
    branch=trigger
    hoverOpen=hover
    trigger.setAttribute('aria-expanded','true')
    flyout=make('div','t-menu t-flyout uiMenu',root)
    flyout.setAttribute('role','menu')
    flyout.setAttribute('aria-label',name)
    flyout.oncontextmenu=pop.oncontextmenu
    flyout.onkeydown=menuKey
    flyout.onpointerenter=()=>clearTimeout(hoverTimer)
    flyout.onpointerleave=leaveHover
    fill(flyout)
    // A keyboard command can arrive before the parent has finished scaling.
    // Use its resting coordinates, including any scroll within the menu.
    const left=pop.offsetLeft,top=pop.offsetTop
    const pos=fitTileFlyout({
     parent:{left,top,right:left+pop.offsetWidth,bottom:top+pop.offsetHeight},
     row:{top:top+pop.clientTop+trigger.offsetTop-pop.scrollTop,height:trigger.offsetHeight},
     width:flyout.offsetWidth,height:flyout.offsetHeight,screen:{width:innerWidth,height:innerHeight},hover
    })
    if(!pos){closeFlyout();closing?.remove();return}
    if(pos.cover){
     pop.inert=true
     flyout.classList.add('t-cover')
     const back=action(flyout,'返回','left',()=>{})
     back.onclick=()=>closeFlyout(true)
     flyout.prepend(back)
    }
    const flyoutTop=Math.max(4,Math.min(pos.top,innerHeight-flyout.offsetHeight-4))
    const start=document.getElementById('tileStart')?.getBoundingClientRect()
    if(start&&flyoutTop+flyout.offsetHeight>start.top&&pos.left<start.right&&start.right+flyout.offsetWidth+8<=innerWidth)
     pos.left=start.right+4
    flyout.style.left=pos.left+'px'
    flyout.style.top=flyoutTop+'px'
    UIMotion.anchor(flyout,pos.x,pos.y)
    if(pop.inert&&!keyboard){flyout.tabIndex=-1;flyout.focus({preventScroll:true})}
   }
   if(!hover)hoverOpen=false
   if(keyboard)(flyout.querySelector('[aria-checked=true]')||flyout.firstElementChild).focus()
  }
  trigger.onpointerenter=e=>{
   if(e.pointerType!=='mouse'||e.buttons||flyout?.contains(document.activeElement))return
   clearTimeout(hoverTimer)
   hoverTimer=setTimeout(()=>reveal(false,true),UIMotion.time.tint)
  }
  trigger.onpointerleave=leaveHover
 }
 pop.onpointerover=e=>{
  if(e.pointerType==='mouse'&&branch&&e.target.closest('button:not(.t-branch)')){
   clearTimeout(hoverTimer)
   if(!flyout.contains(document.activeElement))hoverTimer=setTimeout(()=>closeFlyout(),UIMotion.time.exit)
  }
 }
 pop.onscroll=()=>closeFlyout()
 pop.onkeydown=menuKey
 function menuKey(e){
  const parent=e.currentTarget
  if(e.key==='ArrowLeft'&&flyout){e.preventDefault();closeFlyout(true);return}
  if(e.key==='ArrowRight'&&e.target.matches('.t-branch')){e.preventDefault();e.target.click();return}
  const buttons=[...parent.querySelectorAll('button:enabled')]
  const i=buttons.indexOf(e.target)
  const next={ArrowDown:i+1,ArrowUp:i<0?-1:i-1,Home:0,End:-1}
  if(e.key==='Tab'){dismiss(true);return}
  if(!Object.hasOwn(next,e.key))return
  e.preventDefault()
  if(parent===pop)closeFlyout()
  buttons[(next[e.key]+buttons.length)%buttons.length].focus()
 }
 function offerSizes(title,choices,selected,choose){
  submenu(title,panel=>{
   panel.classList.add('t-sizes')
   for(const [size,label] of Object.entries(choices)){
    const s=button(panel,label,()=>{
     dismiss(true)
     if(selected!==size)choose(size)
    })
    s.removeAttribute('title')
    s.setAttribute('role','menuitemradio')
    s.setAttribute('aria-checked',String(size===selected))
    s.dataset.size=size
    s.innerHTML=icon('check')
    make('i','t-size-icon',s)
    s.append(label)
   }
  })
 }
 function outside(target){
  if(!pop.contains(target)&&!flyout?.contains(target)&&!(menuOwner===batch&&batch?.contains(target)))dismiss()
 }
 function scroll(){
  // A delayed scroll event can follow bringing a keyboard anchor into view.
  // Preserve the anchor even if the browser clamped before a resize.
  if(menuTop!==scroller.scrollTop)dismiss(document.activeElement?.closest('.t-menu'))
 }
 function escape(){
  if(flyout)closeFlyout(true)
  else dismiss(true)
 }
 signal.addEventListener('abort',()=>{clearTimeout(batchTimer);clearTimeout(hoverTimer)},{once:true})
 return {pop,action,attachBatch,begin,dismiss,present,submenu,offerSizes,outside,scroll,escape,
  get owner(){return menuOwner}}
}
