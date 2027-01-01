// Each option is a local search destination, independent of the decoration.
const Engines=(()=>{
 let decorateManager,placements
 function manageWith(decorate){decorateManager=decorate}
 const resolve=item=>item==='browser'?{id:'browser',name:'浏览器默认搜索'}:
  typeof item==='string'?byId[item]:{...item,icon:builtin[item.logoId]?.icon}
 const list=()=>state.engineOptions.map(resolve)
 function find(id){
  const item=state.engineOptions.find(e=>(e.id||e)===id)
  if(item)return resolve(item)
 }
 // A missing choice follows the global default, including after an engine
 // was removed on another device. Never send a query to a retired URL.
 const current=(owner=placements?.searchOwner())=>owner?.engine&&find(owner.engine)?owner.engine:state.engine
 function symbol(key){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  const path=document.createElementNS(svg.namespaceURI,'path')
  const {box,d,weight}=iconSpec(key)
  svg.setAttribute('viewBox','0 0 '+box+' '+box)
  svg.setAttribute('class','uiIcon')
  svg.setAttribute('stroke','currentColor')
  svg.setAttribute('stroke-linecap','round')
  svg.setAttribute('stroke-linejoin','round')
  svg.setAttribute('stroke-width',weight)
  svg.setAttribute('aria-hidden','true')
  path.setAttribute('d',d)
  path.setAttribute('fill','none')
  svg.append(path)
  return svg
 }
 function labelParts(name,logo){
  const text=document.createElement('span')
  text.textContent=name
  if(!logo)return [symbol('globe'),text]
  const image=new Image()
  image.className='mini';image.alt='';image.draggable=false
  image.src=logo
  return [image,text]
 }
 // Keep the arrow mounted while the panel retracts. Replacing it along
 // with the logo jumps straight from the open rotation to the closed one.
 function renderButton(button=engineButton,input=q,owner=placements?.searchOwner()){
  const engine=find(current(owner))
  const logo=labelParts('',engine?.icon)[0]
  if(button.firstElementChild)button.firstElementChild.replaceWith(logo)
  else button.append(logo,symbol('down'))
  button.title=(owner?'切换此搜索框的引擎 · ':'切换默认搜索引擎 · ')+engine.name
  button.setAttribute('aria-label',button.title)
  input.placeholder=engine.id==='browser'?'输入搜索内容':engine.name
 }
 function closeEngines(){
  if(engineRow.hidden)return
  engineRow.hidden=true
  engineRow.parentElement.inert=true
  engineButton.setAttribute('aria-expanded','false')
  // Keep the committed choice painted through the exit. A reopened
  // picker owns its new buttons and must not be cleared by the old exit.
  UIMotion.afterClose(engineRow,()=>engineRow.replaceChildren())
 }
 function positionEngines(){
  if(engineRow.hidden)return
  const bar=q.form.getBoundingClientRect()
  const panel=$('#engineBar')
  panel.classList.toggle('up',bar.bottom+panel.offsetHeight+16>innerHeight)
 }
 function picker(){
  if(!engineRow.hidden)return closeEngines()
  Suggestions.close()
  engineRow.replaceChildren()
  const owner=placements?.searchOwner()||state,selected=current(owner)
  for(const {id,name,icon:logo} of list()){
   const b=document.createElement('button')
   b.type='button'
   b.dataset.engine=id
   b.title=name
   b.setAttribute('aria-label',b.title)
   b.setAttribute('aria-pressed',String(selected===id))
   b.append(...labelParts(id==='browser'?'默认':name,logo))
   b.onclick=()=>{
    if((placements?.searchOwner()||state)!==owner||!find(id))return closeEngines()
    const previous=owner.engine
    owner.engine=id
    if(!save()){
     if(previous===undefined)delete owner.engine
     else owner.engine=previous
    }
    // The row remains painted during its exit. Show the committed choice.
    if(current(owner)!==selected){
     engineRow.querySelector('[aria-pressed=true]').setAttribute('aria-pressed','false')
     b.setAttribute('aria-pressed','true')
    }
    renderEngine()
    q.focus({preventScroll:true})
    closeEngines()
   }
   b.oncontextmenu=e=>{
    e.preventDefault()
    quick(id)
   }
   engineRow.append(b)
  }
  engineRow.parentElement.inert=false
  engineRow.hidden=false
  engineButton.setAttribute('aria-expanded','true')
  positionEngines()
  engineRow.querySelector('[aria-pressed=true]').scrollIntoView({block:'nearest',inline:'nearest'})
 }
 function scrollEngines(e){
  if(e.ctrlKey||e.metaKey)return
  const delta=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY
  if(!delta||engineRow.scrollWidth<=engineRow.clientWidth)return
  e.preventDefault()
  const unit=e.deltaMode===1?16:e.deltaMode===2?engineRow.clientWidth:1
  engineRow.scrollLeft+=delta*unit
 }
 function setupPicker(host){
  placements=host
  engineButton.onclick=picker
  engineButton.oncontextmenu=e=>{
   e.preventDefault()
   quick(current())
  }
  const manage=$('#manageEngines')
  manage.append(symbol('edit'),document.createTextNode('管理'))
  manage.onclick=()=>quick()
  engineRow.addEventListener('wheel',scrollEngines,{passive:false})
  engineButton.onkeydown=e=>{
   if(e.key!=='ArrowDown')return
   e.preventDefault()
   if(engineRow.hidden)picker()
   engineRow.querySelector('[aria-pressed=true]').focus()
  }
  engineRow.onkeydown=e=>{
   if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return
   e.preventDefault()
   const items=[...engineRow.children],i=items.indexOf(e.target)
   const next=e.key==='Home'?0:e.key==='End'?items.length-1:i+(e.key==='ArrowLeft'? -1:1)
   items[(next+items.length)%items.length].focus()
  }
  window.addEventListener('resize',positionEngines)
 }
 // Studio keeps its draft across renders. Each quick popup owns a fresh one.
 let draft=null
 const active=owner=>!owner||dlg.open&&owner()
 const dirty=()=>!!draft&&active(draft.owner)&&(draft.name!==(draft.initial?.name||'')||draft.url!==(draft.initial?.url||''))
 function syncDraft(){
  const link=$('#studioNav [data-section="search"]')
  if(!link)return
  const pending=dirty()&&!draft.owner
  if(pending===link.hasAttribute('data-draft'))return
  if(pending)link.dataset.draft='true'
  else delete link.dataset.draft
  link.title=link.textContent+(pending?'，备选引擎尚未保存':'')
  link.setAttribute('aria-label',link.title)
 }
 function discard(){draft=null;syncDraft()}
 function quick(id){
  if(organizing||dlg.open||studio.open)return
  const index=list().findIndex(item=>item.id===id&&id!=='browser')
  engineButton.focus({preventScroll:true})
  pop('备选引擎','<div id="quickEngines"></div>')
  const owner=pop.owner(),events=new AbortController(),{signal}=events
  function protect(e){
   if(draft?.owner===owner&&dirty()&&!window.confirm('放弃尚未保存的备选引擎修改？')){
    e.preventDefault()
    e.stopImmediatePropagation()
   }
  }
  dlg.addEventListener('cancel',protect,{signal})
  $('#close').addEventListener('click',protect,{capture:true,signal})
  dlg.addEventListener('close',()=>{
   // A previous close can arrive after this dialog has already reopened.
   if(active(owner))return
   events.abort()
   if(draft?.owner===owner)discard()
  },{signal})
  settings($('#quickEngines'),index,owner)
 }
 function settings(host,shortcut,owner){
  if(draft&&draft.owner!==owner)discard()
  const compact=shortcut!==undefined
  function heading(text){
   const title=host.firstElementChild
   if(compact){
    dlg.querySelector('h2').textContent=text
    title.hidden=true
   }else title.textContent=text
  }
  function finishEdit(){
   discard()
   if(shortcut>=0)dlg.close()
   else view(true)
  }
  function button(parent,text,click,label=text){
   const el=document.createElement('button')
   el.type='button';el.textContent=text;el.title=label
   el.setAttribute('aria-label',label)
   el.onclick=click
   parent.append(el)
   return el
  }
  function commit(options,active=state.engine,from,to){
   if(options.length>1000)return statusText('最多保留 1000 个备选引擎',true)
   const old=state.engineOptions,previous=state.engine
   const undo=from&&from!==to&&placements?.remapEngine(from,to)
   state.engineOptions=options;state.engine=active
   if(!save()){state.engineOptions=old;state.engine=previous;if(undo)undo();return false}
   renderEngine()
   return true
  }
  function view(manage=false){
   host.innerHTML='<div class="sectionTitle engineHead">回车搜索<span class="spacer"></span></div><div class="surface"></div>'
   const head=host.firstElementChild,body=host.lastElementChild
   if(compact){dlg.querySelector('h2').textContent='备选引擎';head.replaceChildren()}
   if(manage){
    button(head,'添加引擎',()=>editor(null)).className='soft'
    decorateManager?.({head,host,button,heading,commit,list,view,labelParts})
   }
   if(!compact)button(head,manage?'完成':'管理',()=>view(!manage),'管理备选引擎'+(manage?'完成':'')).className='soft'
   const options=state.engineOptions
   if(!manage){
    body.classList.add('engineList')
    for(const e of list()){
     const b=button(body,e.name,()=>{if(commit(options,e.id))view()})
     b.dataset.id=e.id
     b.setAttribute('aria-pressed',String(e.id===state.engine))
     b.replaceChildren(...labelParts(e.name,e.icon),symbol('check'))
    }
    return
   }
   head.classList.add('managingEngines')
   body.classList.add('engineManager')
   for(const [i,e] of list().entries()){
    const line=document.createElement('div')
    line.className='optionLine'
    line.append(...labelParts(e.name,e.icon))
    if(e.id===state.engine)line.appendChild(document.createElement('small')).textContent='当前'
    body.append(line)
    function move(to){
     const next=options.slice()
     next.splice(to,0,next.splice(i,1)[0])
     const y=body.scrollTop
     if(commit(next)){
      view(true)
      host.lastElementChild.scrollTop=y
      host.lastElementChild.children[to].scrollIntoView({block:'nearest'})
     }
    }
    button(line,'↑',()=>move(i-1),'上移'+e.name).disabled=i===0
    button(line,'↓',()=>move(i+1),'下移'+e.name).disabled=i===options.length-1
    if(e.id==='browser')continue
    button(line,'编辑',()=>editor(i),'编辑'+e.name)
    const remove=button(line,'移除',null,'移除'+e.name)
    actionButton(remove,'确认移除','从备选栏移除'+e.name,()=>{
     if(commit(options.filter((_,index)=>index!==i),e.id===state.engine?'browser':state.engine,e.id))view(true)
    })
   }
   const removed=BASIC.filter(e=>!list().some(existing=>existing.url===e.url))
   if(removed.length){
    const line=document.createElement('div')
    line.className='engineHead'
    line.textContent='可恢复'
    for(const e of removed)button(line,e.name,()=>{if(commit([...options,e.id]))view(true)})
    body.append(line)
   }
  }
  function editor(index){
   const initial=index==null?null:resolve(state.engineOptions[index])
   const edit=draft??={owner,initial,name:initial?.name||'',url:initial?.url||'',error:''}
   const e=edit.initial
   host.innerHTML='<div class="sectionTitle"></div>'+
    '<form class="surface engineEditor"><label>名称<input maxlength="80" required placeholder="例如 维基百科"></label>'+
    '<label>搜索网址<input maxlength="8192" required placeholder="https://example.org/search?q=%s"></label>'+
    '<p>用 %s 代替搜索词。</p>'+
    '<p role="alert"></p><div class="engineHead"><button class="soft">保存</button></div></form>'
   heading((e?'编辑':'添加')+'备选引擎')
   const form=host.querySelector('form'),[name,url]=form.querySelectorAll('input')
   const error=form.querySelector('[role=alert]')
   name.value=edit.name;url.value=edit.url;error.textContent=edit.error
   const warn=message=>{edit.error=message;error.textContent=message}
   form.oninput=()=>{edit.name=name.value;edit.url=url.value;warn('');syncDraft()}
   if(index!==undefined)name.focus()
   button(form.lastElementChild,'取消',finishEdit)
   form.onsubmit=event=>{
    event.preventDefault()
    if(draft!==edit||!host.isConnected||!active(owner))return
    const text=url.value.trim(),title=name.value.trim()
    const options=state.engineOptions
    // An external update may have moved or removed the original option.
    const index=e?list().findIndex(item=>item.id===e.id):options.length
    const old=options[index]
    if(e&&(index<0||resolve(old).url!==e.url||resolve(old).name!==e.name))
     return warn('原引擎已更改或移除，请复制修改后的内容，取消后重新编辑。')
    if(!title)return name.focus()
    if(!Core.template(text)){warn('请填写包含 %s 的 HTTP 或 HTTPS 搜索网址。');return url.focus()}
    if(list().some((item,i)=>i!==index&&item.url===text))return warn('此网址已在备选列表中。')
    const next=options.slice()
    const entry={id:old?.id||'option-'+Core.uid(),name:title,url:text}
    const logoId=e&&new URL(e.url).hostname===new URL(text).hostname?e.logoId||e.id:Core.identify(text)
    if(builtin[logoId])entry.logoId=logoId
    next[index]=entry
    if(commit(next,e&&state.engine===e.id?entry.id:state.engine,e?.id,entry.id)){
     finishEdit()
     if(!owner)statusText('已保存')
    }
   }
  }
  if(shortcut>=0)editor(shortcut)
  else if(draft)editor()
  else view(compact)
 }
 return {settings,quick,list,find,current,labelParts,symbol,dirty,discard,syncDraft,manageWith,
  setupPicker,renderButton,picker,closeEngines}
})()
