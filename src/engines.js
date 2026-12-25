// Enter-key choices are local snapshots. Editing one never edits a site or an OmniSearch group.
const Engines=(()=>{
 const resolve=item=>item==='browser'?{id:'browser',name:'浏览器默认搜索'}:
  typeof item==='string'?byId[item]:{...item,icon:builtin[item.logoId]?.icon}
 const list=()=>state.engineOptions.map(resolve)
 const find=id=>list().find(e=>e.id===id)
 function symbol(key){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  const path=document.createElementNS(svg.namespaceURI,'path')
  svg.setAttribute('viewBox','0 0 24 24')
  svg.setAttribute('aria-hidden','true')
  path.setAttribute('d',icons[key])
  path.setAttribute('fill','none')
  path.setAttribute('stroke','currentColor')
  path.setAttribute('stroke-width','1.8')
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
 // Drafts live for one settings session, outside the serialized configuration.
 let draft=null
 const dirty=()=>!!draft&&(draft.name!==(draft.initial?.name||'')||draft.url!==(draft.initial?.url||''))
 function discard(){draft=null}
 function quick(id){
  if(organizing||dlg.open||studio.open)return
  const index=list().findIndex(item=>item.id===id&&id!=='browser')
  engineButton.focus({preventScroll:true})
  pop('备选引擎','<div id="quickEngines"></div>')
  const host=$('#quickEngines')
  dlg.addEventListener('close',()=>{discard();host.remove()},{once:true})
  settings(host,index)
 }
 function settings(host,shortcut){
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
  function commit(options,active=state.engine){
   if(options.length>1000)return statusText('最多保留 1000 个备选引擎',true)
   const old=state.engineOptions,previous=state.engine
   state.engineOptions=options;state.engine=active
   if(!save()){state.engineOptions=old;state.engine=previous;return false}
   renderEngine()
   return true
  }
  function view(manage=false){
   host.innerHTML='<div class="sectionTitle engineHead">回车搜索<span class="spacer"></span></div><div class="surface"></div>'
   const head=host.firstElementChild,body=host.lastElementChild
   if(compact){dlg.querySelector('h2').textContent='备选引擎';head.replaceChildren()}
   if(manage){
    button(head,'添加引擎',()=>editor(null)).className='soft'
    if(state.omni)button(head,'从 OmniSearch 导入',()=>importList()).className='soft'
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
     if(commit(options.filter((_,index)=>index!==i),e.id===state.engine?'browser':state.engine))view(true)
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
   const edit=draft??={initial,name:initial?.name||'',url:initial?.url||'',error:''}
   const e=edit.initial
   host.innerHTML='<div class="sectionTitle"></div>'+
    '<form class="surface engineEditor"><label>名称<input maxlength="80" required placeholder="例如 维基百科"></label>'+
    '<label>搜索网址<input maxlength="8192" required placeholder="https://example.org/search?q=%s"></label>'+
    '<p>用 %s 代替网址中的搜索词。保存只会更新这里的备选项。</p>'+
    '<p role="alert"></p><div class="engineHead"><button class="soft">保存</button></div></form>'
   heading((e?'编辑':'添加')+'备选引擎')
   if(compact)host.querySelector('p').textContent='用 %s 代替搜索词。'
   const form=host.querySelector('form'),[name,url]=form.querySelectorAll('input')
   const error=form.querySelector('[role=alert]')
   name.value=edit.name;url.value=edit.url;error.textContent=edit.error
   const warn=message=>{edit.error=message;error.textContent=message}
   form.oninput=()=>{edit.name=name.value;edit.url=url.value;warn('')}
   if(index!==undefined)name.focus()
   button(form.lastElementChild,'取消',finishEdit)
   form.onsubmit=event=>{
    event.preventDefault()
    if(draft!==edit||!host.isConnected)return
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
    if(commit(next,e&&state.engine===e.id?entry.id:state.engine))finishEdit()
   }
  }
  async function importList(){
   host.innerHTML='<div class="sectionTitle">从 OmniSearch 导入</div><div class="surface engineEditor">'+
    '<input type="search" aria-label="查找备选引擎" placeholder="查找常用引擎或平台">'+
    '<div class="optionsImport">正在读取…</div><div class="engineHead"></div></div>'
   heading('从 OmniSearch 导入')
   const field=host.querySelector('input'),rows=host.querySelector('.optionsImport')
   const selected=new Map(),existing=new Set(list().map(e=>e.url))
   const ok=button(host.lastElementChild.lastElementChild,'添加备选',()=>{
    const next=state.engineOptions.slice()
    for(const e of selected.values()){
     const item={id:'option-'+Core.uid(),name:e.name,url:e.url}
     if(builtin[e.id])item.logoId=e.id
     next.push(item)
    }
    if(commit(next))view(true)
   })
   ok.className='soft';ok.disabled=true
   button(ok.parentElement,'取消',()=>view(true))
   field.focus()
   try{
    const [data]=await Promise.all([TablayOmni.get(),ensureCatalog()])
    if(!data||!state.omni||!rows.isConnected)return
    const entries=new Map()
    for(const e of [...data.engines,...data.allEngines]){
     if(e&&Core.template(e.url)&&!entries.has(e.url))entries.set(e.url,e)
    }
    const favorites=new Set(data.engines.map(e=>e.url))
    function filter(){
     rows.replaceChildren()
     const key=field.value.trim().toLowerCase()
     for(const e of entries.values()){
      const domain=new URL(e.url).hostname
      if(!(e.name+' '+domain).toLowerCase().includes(key))continue
      const label=document.createElement('label')
      const box=document.createElement('input'),note=document.createElement('small')
      box.type='checkbox'
      note.textContent=existing.has(e.url)?'已添加':favorites.has(e.url)?'常用':domain
      label.append(box,...labelParts(e.name,builtin[e.id]?.icon),note)
      box.disabled=existing.has(e.url)
      box.checked=selected.has(e.url)
      box.onchange=()=>{
       if(box.checked)selected.set(e.url,e)
       else selected.delete(e.url)
       ok.textContent='添加备选 ('+selected.size+')';ok.disabled=!selected.size
      }
      rows.append(label)
     }
     if(!rows.childElementCount)rows.textContent='没有匹配的引擎'
    }
    field.oninput=filter;filter()
   }catch{rows.textContent='读取失败，请重新打开导入列表。'}
  }
  if(shortcut>=0)editor(shortcut)
  else if(draft)editor()
  else view(compact)
 }
 return {settings,quick,list,find,labelParts,symbol,dirty,discard}
})()
