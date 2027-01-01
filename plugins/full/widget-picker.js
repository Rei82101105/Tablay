// The catalog belongs to the providers. Each configured copy belongs to its
// own desktop, including the settings changed before its first placement.
const WidgetPicker=(()=>{
 const aliases={clock:'时间 日期 时区 城市 date time',search:'搜索 引擎',weather:'地点 气温 城市',brand:'标志 logo'}
 const match=(text,query)=>text.toLowerCase().includes(query)
 const {preview,showError,mountEditor,watch,markNames}=WidgetEditor
 const calendars=[['week','周历'],['month','月历']]
 const labelFor=(entry,row)=>{
  switch(row.type){
   case 'brand':return Brand.choices[row.mode]
   case 'clock':return (clockSettings(row).clock?'时钟':'日期')+(row.timeZone?' · '+TablayBase.zoneLabel(row.timeZone):'')
   case 'weather':return row.weather?.name||entry.name
   case 'calendar':return row.mode==='week'?'周历':'月历'
   case 'search':return row.engine?'搜索 · '+Engines.find(Engines.current(row)).name:'搜索'
   default:return entry.name
  }
 }
 function open(selected){
  if(!organizing||!DesktopWidgets.active()||dlg.open||studio.open||drag||opened)return
  const owner=state,entries=Widgets.available()
  const byId=new Map(entries.map(entry=>[entry.id,entry]))
  const rows=state.placements.filter(row=>byId.has(row.type)&&widgetScreen(row.uid))
  let manage=rows.includes(selected)
  pop('小组件市场','<div class="widgetDialog" id="widgetPicker">'+
   '<div id="widgetBrowse"><div class="widgetToolbar"><div class="widgetTabs" role="tablist" aria-label="小组件">'+
   '<button type="button" id="widgetDiscover" role="tab" aria-controls="widgetResults">发现</button>'+
   '<button type="button" id="widgetAdded" role="tab" aria-controls="widgetResults">已添加 <span>'+rows.length+'</span></button></div>'+
   '<label>'+icon('lens')+'<input type="search" aria-label="搜索小组件" placeholder="搜索小组件" autocomplete="off" maxlength="100"></label></div>'+
   '<div id="widgetResults" role="tabpanel"></div></div>'+
   '<div id="widgetEditor" hidden></div></div>')
  const root=box.firstElementChild,results=$('#widgetResults'),input=root.querySelector('input')
  const browse=$('#widgetBrowse'),editor=$('#widgetEditor'),heading=dlg.querySelector('h2')
  const tabs=[...root.querySelectorAll('[role=tab]')]
  const active=()=>dlg.open&&root.isConnected&&organizing&&state===owner&&DesktopWidgets.active()
  function available(entry,row){
   return active()&&entry.available()&&(!row||state.placements.includes(row))
  }
  function action(parent,attr,symbol,label,run){
   const b=document.createElement('button')
   b.type='button'
   b.dataset[attr]=''
   b.title=label
   b.setAttribute('aria-label',label)
   b.innerHTML=icon(symbol)
   b.onclick=()=>run(b)
   if(attr==='configure')parent.oncontextmenu=event=>{
    if(!event.target.closest('[data-widget],.widgetLocate'))return
    event.preventDefault()
    event.stopPropagation()
    b.click()
   }
   parent.append(b)
   return b
  }
  function card(parent,entry,name,mode){
   const item=document.createElement('div')
   item.className='widgetCard'
   const b=document.createElement('button')
   b.type='button'
   b.dataset.widget=entry.id
   b.title='添加'+name
   b.setAttribute('aria-label',b.title)
   if(entry.id==='brand')b.dataset.mark=mode
   if(entry.id==='calendar')b.dataset.mode=mode
   b.append(preview(entry,{mode}))
   if(entry.id!=='brand'){
    const title=document.createElement('span')
    title.className='widgetLabel'
    if(entry.id==='clock'&&state.clock&&state.date)title.innerHTML='时钟<span>与日期</span>'
    else title.textContent=entry.id==='clock'?labelFor(entry,{type:'clock'}):name
    b.append(title)
   }
   b.insertAdjacentHTML('beforeend',icon('plus'))
   b.onclick=()=>{
    if(!available(entry))return
    if(!DesktopWidgets.supports(entry.id)){
     dlg.close()
     Widgets.change(entry.id,true,mode)
    }else if(DesktopWidgets.add({type:entry.id,mode}))dlg.close()
    else failure()
   }
   item.append(b)
   if(DesktopWidgets.supports(entry.id))action(item,'configure','sliders','设置'+name,btn=>edit(entry,mode,null,btn))
   parent.append(item)
  }
  function discover(query){
   const options=document.createElement('div'),marks=document.createElement('div')
   options.className='widgetOptions'
   marks.className='widgetMarks'
   for(const entry of entries){
    const {id,name}=entry
    const key=id+' '+name+' '+(aliases[id]||'')
    if(id==='brand'){
     for(const [mode,label] of markNames){
      if(match(key+' '+mode+' '+label,query))card(marks,entry,label,mode)
     }
    }else if(id==='calendar'){
     for(const [mode,label] of calendars){
      if(match(key+' '+mode+' '+label,query))card(options,entry,label,mode)
     }
    }else if(match(key,query))card(options,entry,name)
   }
   if(options.childElementCount)results.append(options)
   if(marks.childElementCount){
    const h=document.createElement('h3')
    h.textContent=byId.get('brand').name
    results.append(h,marks)
   }
  }
  function added(query){
   const items=[]
   for(const row of rows){
    const entry=byId.get(row.type),sheet=widgetScreen(row.uid)
    if(!sheet)continue
    const name=labelFor(entry,row)
    const page=pageName(state.pages[sheet.page])+(sheet.screenPart?' · 第 '+(1+sheet.screenPart)+' 屏':'')
    if(!match([row.type,entry.name,aliases[row.type],name,row.mode,row.timeZone,page].join(' '),query))continue
    const item=document.createElement('div')
    item.className='widgetInstance'
    item.dataset.uid=row.uid
    item.classList.toggle('selected',selected===row)
    item.dataset.kind=row.type
    if(row.type==='calendar')item.dataset.mode=row.mode
    const locate=document.createElement('button')
    locate.className='widgetLocate'
    locate.type='button'
    locate.title='定位到'+name
    locate.setAttribute('aria-label',locate.title+'，'+page)
    locate.innerHTML='<span class="widgetLabel">'+esc(name)+'</span>'
    locate.prepend(preview(entry,row))
    locate.onclick=()=>{
     const target=widgetScreen(row.uid)
     if(!target||!available(entry,row))return
     dlg.close()
     goPage([...pages.children].indexOf(target),false)
     Minimal.focusEdit(pageWidgets.find(([id])=>id===row.uid)?.[1])
    }
    item.append(locate)
    action(item,'configure','sliders','设置'+name,btn=>edit(entry,row.mode,row,btn))
    action(item,'copy','copy','添加副本'+name,()=>{
     if(!available(entry,row))return
     if(DesktopWidgets.add(row))dlg.close()
     else failure()
    })
    action(item,'remove','trash','移除'+name,()=>{
     if(!available(entry,row))return
     dlg.close()
     DesktopWidgets.remove(row)
    })
    items.push(item)
   }
   results.append(...items)
  }
  function failure(){
   // Keep a recoverable draft open when the current screen is too crowded.
   if(!active())return dlg.close()
   if(box.querySelector('[data-write-error]'))return
   showError(editor.hidden?browse:editor,state.placements.length>=10000,editor.hidden?results:undefined)
  }
  function edit(entry,mode,row,trigger){
   if(!available(entry,row))return
   // Weather consent and the placement are one action. Do not stage
   // permission in a nested draft that the outer editor could discard.
   if(entry.id==='weather')return WeatherWidget.edit(trigger,row?.weather,weather=>{
    if(!available(entry,row))return false
    const ok=row?DesktopWidgets.configure(row,{...row,weather}):DesktopWidgets.add({type:'weather',weather})
    if(ok)dlg.close()
    return ok
   })
   const scroll=box.scrollTop
   browse.hidden=true
   editor.hidden=false
   heading.textContent=entry.name
   mountEditor(editor,entry,mode,row,()=>{
    editor.replaceChildren()
    editor.hidden=true
    browse.hidden=false
    heading.textContent='小组件市场'
    box.scrollTop=scroll
    trigger?.focus({preventScroll:true})
   },(draft,shared)=>{
    if(!available(entry,row))return dlg.close()
    if(row?DesktopWidgets.configure(row,draft,shared):DesktopWidgets.add(draft,undefined,undefined,shared))dlg.close()
    else failure()
   })
  }
  function render(){
   const query=input.value.trim().toLowerCase()
   browse.querySelector('.widgetError')?.remove()
   results.replaceChildren()
   if(manage)added(query)
   else discover(query)
   if(!results.childElementCount){
    results.innerHTML='<div class="widgetEmpty">'+icon(query?'lens':'grid')+'<span>'+
     (query?'没有找到匹配的小组件':'还没有添加小组件')+'</span><button type="button">'+
     (query?'清空搜索':'浏览小组件')+'</button></div>'
    results.querySelector('button').onclick=()=>{if(query){input.value='';render();input.focus()}else tabs[0].click()}
   }
   box.scrollTop=0
  }
  function switchTab(tab){
   const glide=UIMotion.capture(tab.parentElement,'button[aria-selected=true]')
   manage=tab===tabs[1]
   for(const b of tabs){
    b.tabIndex=b===tab?0:-1
    b.setAttribute('aria-selected',String(b===tab))
   }
   results.setAttribute('aria-labelledby',tab.id)
   input.value=''
   render()
   const direction=glide?.()
   if(direction)UIMotion.shift(results,direction,true)
  }
  for(const tab of tabs){
   tab.onclick=()=>switchTab(tab)
   tab.onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return
    e.preventDefault()
    const target=tabs[e.key==='Home'?0:e.key==='End'?1:1-tabs.indexOf(tab)]
    switchTab(target)
    target.focus()
   }
  }
  input.oninput=render
  switchTab(tabs[Number(manage)])
  results.querySelector('.selected .widgetLocate')?.focus()
  watch(root,active,event=>{
   if(!editor.hidden&&root.isConnected){
    event.preventDefault()
    editor.querySelector('#widgetCancel').click()
   }
  })
 }
 return {open}
})()
