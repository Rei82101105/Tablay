// Each entry owns its preview, appearance choices and optional live updates.
// Only the two original widgets are seeded on an existing desktop.
const widgets={
 timeCard:{name:'时间磁贴',title:'时间',about:'右键可单独选择时区，显示当地时间和日期',seed:true,
  styles:[['轻透','classic'],['日历','calendar'],['夜色','night']],draw:timeCard},
 searchCard:{name:'搜索磁贴',title:'网页搜索',about:'右键可切换搜索引擎',seed:true,interactive:true,
  styles:[['轻透','classic'],['简线','calendar'],['夜色','night']],draw:(row,style,ctx,p)=>ctx.searchCard(row,style,p)},
 weatherCard:{name:'天气磁贴',title:'天气',about:'点击选择城市，每块磁贴可设置不同地点',keywords:'天气 温度 气温 城市 地区',
  styles:[['轻透','classic'],['夜色','night']],draw(row,style,ctx,p){
   const el=make('span','t-weather',row)
   el.dataset.skin=style
   WeatherWidget.render(el,p?.weather,{preview:!p})
  }},
 wordCard:{name:'词条磁贴',title:'每日一词',about:'每日更新，点击翻看下一个词',keywords:'英语 单词 词条 词汇',
  styles:[['松绿','jade'],['纸白','classic'],['夜色','night']],draw:wordCard,daily:true,
  activate:el=>el.nextWord()},
 weekCard:{name:'周历磁贴',title:'本周日历',about:'查看本周日期，突出显示今天',keywords:'周历 星期',
  styles:[['晴蓝','sky'],['轻透','classic'],['夜色','night']],draw:weekCard,daily:true}
}
const stylesFor=key=>widgets[key].styles
function cardStyle(key,value){
 return stylesFor(key).some(([,id])=>id===value)?value:stylesFor(key)[0][1]
}

function restoreWidget(model,p){
 const size=typeof p.size==='string'&&Object.hasOwn(cardSizes,p.size)?p.size:'w'
 const widget={card:p.card,size,style:cardStyle(p.card,p.style??model[p.card])}
 if(p.card==='searchCard')widget.engine=typeof p.engine==='string'?p.engine:model.searchEngine
 if(p.card==='timeCard'&&p.timeZone)widget.timeZone=TablayBase.timeZone(p.timeZone)
 if(p.card==='weatherCard'&&p.weather)widget.weather=TablayBase.normalizeWeather(p.weather)
 return restoreCell(widget,p)
}
function addCard(groups,model,key,style){
 if(!groups.length)groups.push({name:'',pins:[]})
 const size=key==='timeCard'&&model.columns===3?'m':'w'
 const widget={card:key,size,style}
 if(key==='searchCard')widget.engine=model.searchEngine
 groups[0].pins.unshift(widget)
}

const words=[
 ['serene','宁静的'],['glimpse','一瞥'],['ripple','涟漪'],['meadow','草地'],['breeze','微风'],['harbor','港湾'],
 ['dawn','黎明'],['glow','微光'],['roam','漫游'],['crisp','清爽的'],['bloom','开花'],['horizon','地平线'],
 ['coast','海岸'],['spark','火花'],['drift','漂流'],['lunar','月亮的'],['mist','薄雾'],['dusk','黄昏'],
 ['canopy','树冠'],['pebble','鹅卵石'],['echo','回声'],['swift','迅速的'],['haven','避风港'],['tide','潮汐'],
 ['wander','漫步'],['grove','小树林'],['glide','滑行'],['fluent','流利的'],['summit','山顶'],['ray','光线'],['vivid','生动的']
]
function wordCard(row,style){
 const box=make('span','t-word',row)
 box.dataset.skin=style
 const word=make('span','',box),meaning=make('small','',box)
 const now=new Date()
 let i=Date.UTC(now.getFullYear(),now.getMonth(),now.getDate())/86400000
 function display(){
  const [term,translation]=words[i%words.length]
  word.textContent=term
  meaning.textContent=translation
  if(row.matches('button'))row.setAttribute('aria-label',term+'，'+translation+'，下一个词')
 }
 row.nextWord=()=>{i++;display()}
 display()
}
function weekCard(row,style){
 const box=make('span','t-week',row)
 box.dataset.skin=style
 const date=new Date(),today=(date.getDay()+6)%7
 const english=I18n.language==='en'
 const title=english?I18n.month(date.getMonth(),true)+' '+date.getDate()+', '+I18n.weekday(date.getDay(),true):
  (date.getMonth()+1)+'月'+date.getDate()+'日 '+I18n.weekday(date.getDay())
 if(row.matches('button'))row.setAttribute('aria-label',title+(english?', week style':'，周历样式'))
 date.setDate(date.getDate()-today)
 for(const [i,label] of Array.from({length:7},(_,i)=>I18n.weekday((i+1)%7,true)).entries()){
  const day=make('span','',box)
  if(i===today)day.setAttribute('aria-current','date')
  make('small','',day).textContent=label
  make('span','',day).textContent=date.getDate()
  date.setDate(date.getDate()+1)
 }
}
function editTileZone(anchor,current,apply){
 const dialog=make('dialog','uiSheet zoneDialog',document.body)
 dialog.setAttribute('aria-label','选择时区')
 make('h2','',dialog).textContent='选择时区'
 const select=make('select','',dialog)
 select.setAttribute('aria-label','时区')
 for(const [id,name] of TablayBase.timeZones(current))select.add(new Option(name,id))
 select.value=current||''
 const actions=make('div','weatherActions',dialog)
 button(actions,'取消',()=>dialog.close()).textContent='取消'
 button(actions,'保存',()=>{
  if(!anchor.isConnected||apply(select.value||undefined))dialog.close()
 },'weatherSave').textContent='保存'
 dialog.onkeydown=e=>e.stopPropagation()
 dialog.onclose=()=>{
  UIMotion.afterClose(dialog,()=>dialog.remove())
  if(anchor.isConnected)anchor.focus({preventScroll:true})
 }
 UIMotion.show(dialog,anchor)
 select.focus()
}
function timeCard(row,style,{clock},p){
 const el=make('span','t-timecard',row)
 el.dataset.skin=style
 if(style==='calendar'){
  const page=make('span','t-page',el)
  make('span','t-month',page)
  make('span','t-num',page)
 }
 if(style==='night'){
  const dial=make('span','t-dial',el)
  for(const hand of ['hour','minute',...(clock.seconds?['second']:[])])make('i','t-'+hand,dial)
 }
 const face=make('span','t-face',el)
 if(p?.timeZone){
  el.dataset.zone=p.timeZone
  make('span','t-zone',face).textContent=TablayBase.zoneLabel(p.timeZone)
 }
 const digits=make('span','t-readout',face)
 make('span','t-digits',digits)
 if(clock.seconds)make('span','t-secs',digits)
 const calendar=make('span','t-dayline',face)
 if(!clock.use24)make('span','t-period',calendar)
 if(style!=='calendar')make('span','t-date',calendar)
 make('span','t-day',calendar)
}
// The gallery only reads the live groups and delegates edits to its owner.
// Timers belong to one mount. Only the transient same-source view may carry
// search text across mounts. It never belongs in a pin or saved layout.
function desktopCards({board,groups,groupKey,clock,webSearch,icon,apply,signal,motion}){
 const gallery=make('dialog','t-gallery uiSheet',board.parentElement.parentElement)
 gallery.setAttribute('aria-label','卡片样式')
 const sheet=make('div','t-sheet',gallery)
 const heading=make('div','t-caption',sheet)
 const caption=make('span','',heading)
 button(heading,'关闭预览',()=>gallery.close()).innerHTML=icon('close')
 gallery.onclick=e=>{if(e.target===gallery)gallery.close()}
 gallery.onkeydown=e=>e.stopPropagation()
 gallery.onclose=()=>UIMotion.afterClose(gallery,()=>{sheet.replaceChildren(heading);tick()})
 const drafts=new WeakMap()
 // Search cards have no durable ID. Never guess between identical cards,
 // even if a later refresh removes all but one of them.
 function searchTargets(localEdit){
  const byGroup=new Map()
  for(const tile of board.querySelectorAll('.t-widget[data-card=searchCard]')){
   const {group,entry:p}=tile
   if(!byGroup.has(group))byGroup.set(group,new Map())
   const fields=byGroup.get(group)
   const key=JSON.stringify([p.size,p.style,p.engine,p.x,p.y])
   fields.set(key,fields.has(key)?null:tile)
  }
  // A manual group key can include thousands of site IDs. Share it.
  const targets=new Map(),aliases=new Map()
  for(const [group,fields] of byGroup){
   const key=groupKey(group)
   // Only a same-source site edit can drop a pin without editing the
   // cards. A manual group must be unambiguous before and after the edit.
   const alias=localEdit&&!group.sourceFolder&&JSON.stringify([
    group.name,group.lane,group.pins.filter(p=>p.card).map(p=>p.media||p.card)])
   if(alias)aliases.set(alias,aliases.has(alias)?null:key)
   targets.set(key,targets.has(key)?null:{fields,alias})
  }
  return {targets,aliases}
 }
 function captureSearch(active,localEdit){
  if(!active?.matches('.t-query input')&&!board.querySelector('.t-query input:not(:placeholder-shown)'))return
  const saved=[],{targets,aliases}=searchTargets(localEdit)
  for(const [group,target] of targets)for(const [key,tile] of target?.fields||[]){
   const input=tile?.querySelector('input')
   if(!input||!input.value&&input!==active)continue
   const selection=input===active&&[input.selectionStart,input.selectionEnd,input.selectionDirection]
   const alias=aliases.get(target.alias)===group?target.alias:undefined
   saved.push({group,key,value:input.value,selection,alias})
  }
  return saved
 }
 function restoreSearch(saved){
  if(!saved?.length)return
  const {targets,aliases}=searchTargets(saved.some(s=>s.alias))
  for(const {group,key,value,selection,alias} of saved){
   const target=targets.get(targets.has(group)?group:aliases.get(alias))
   const tile=target?.fields.get(key)
   if(!tile)continue
   const input=tile.querySelector('input')
   drafts.set(tile.entry,value)
   input.value=value
   if(selection){
    input.focus({preventScroll:true})
    input.setSelectionRange(...selection)
   }
  }
 }
 let timer
 function tick(){
  clearTimeout(timer)
  if(document.hidden||signal.aborted)return
  const now=new Date(),zones=new Map()
  const pad=n=>String(n).padStart(2,'0')
  const area=gallery.open?sheet:board
  const today=now.toDateString()
  if(area.dataset.today!==today){
   area.dataset.today=today
   for(const el of area.querySelectorAll('[data-daily]'))el.refreshDay()
  }
  for(const el of area.querySelectorAll('.t-timecard')){
   const zone=el.dataset.zone
   if(!zones.has(zone))zones.set(zone,TablayBase.zoneParts(now,zone))
   const {hour:h,minute:m,second:s,month,day:dateOfMonth,weekday}=zones.get(zone)
   const time=pad(clock.use24?h:h%12||12)+':'+pad(m)
   const english=I18n.language==='en'
   const date=english?I18n.month(month-1,true)+' '+dateOfMonth:month+'月'+dateOfMonth+'日'
   const day=I18n.weekday(weekday)
   const set=(selector,text)=>{
    const node=el.querySelector(selector)
    if(node&&node.textContent!==text)node.textContent=text
   }
   const label=(zone?TablayBase.zoneLabel(zone)+' ':'')+time+(clock.seconds?':'+pad(s):'')+' '+date+' '+day+
    (english?', switch card style':'，切换卡片样式')
   if(el.parentElement.matches('button')&&el.parentElement.getAttribute('aria-label')!==label)el.parentElement.setAttribute('aria-label',label)
   set('.t-digits',time)
   set('.t-secs',pad(s))
   set('.t-period',english?(h<12?'AM':'PM'):(h<12?'上午':'下午'))
   set('.t-day',day)
   set('.t-date',date)
   set('.t-month',I18n.month(month-1,true))
   set('.t-num',String(dateOfMonth))
   const dial=el.querySelector('.t-dial')
   if(dial){
    dial.style.setProperty('--hour',((h%12+m/60)*30)+'deg')
    dial.style.setProperty('--minute',(m*6)+'deg')
    if(clock.seconds)dial.style.setProperty('--second',(s*6)+'deg')
   }
  }
  const interval=clock.seconds?1000:60000
  if(area.querySelector('.t-timecard'))timer=setTimeout(tick,interval-now.getTime()%interval+12)
  else if(area.querySelector('[data-daily]'))timer=setTimeout(tick,60000-now.getTime()%60000+12)
 }
 document.addEventListener('visibilitychange',tick,{signal})
 window.addEventListener('tablay:language',tick,{signal})
 signal.addEventListener('abort',()=>clearTimeout(timer),{once:true})
 function searchCard(row,style,p){
  const preview=!p
  const el=make('div','t-searchcard',row)
  el.dataset.skin=style
  if(!preview)el.setAttribute('role','search')
  const box=make('div','t-query',el)
  const input=make('input','',box)
  input.type='search'
  input.placeholder=(p?.engine&&webSearch.engines.find(e=>e.id===p.engine)?.name)||'搜索网页'
  input.setAttribute('aria-label',input.placeholder)
  input.enterKeyHint='search'
  input.autocomplete='off'
  input.value=preview?'':drafts.get(p)||''
  function submit(){
   input.focus()
   if(input.value.trim())webSearch.submit(webSearch.engines.find(e=>e.id===p.engine)?.id||webSearch.engine,input.value)
  }
  const glyph=icon('lens')
  button(box,'搜索',submit).innerHTML=glyph
  if(preview)return
  if(row.dataset.card){
   const launch=button(el,'展开搜索',()=>openSearch(p),'t-launch')
   launch.innerHTML=glyph
  }
  input.oninput=()=>{
   drafts.set(p,input.value)
   if(gallery.open){
    const tile=[...board.querySelectorAll('.t-widget')].find(el=>el.entry===p)
    if(tile)tile.querySelector('input').value=input.value
   }
  }
  input.onkeydown=e=>{
   e.stopPropagation()
   if(e.key==='Escape'&&gallery.open&&!e.isComposing){e.preventDefault();gallery.close();return}
   if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229&&!e.repeat){e.preventDefault();submit()}
  }
  return input
 }
 function openSearch(p){
  caption.textContent='搜索网页'
  sheet.replaceChildren(heading)
  const row=make('div','t-expanded-search',sheet)
  gallery.setAttribute('aria-label','搜索网页')
  const input=searchCard(row,p.style,p)
  UIMotion.show(gallery)
  input.focus()
 }
 function previewStyles(p){
  if(gallery.open)return
  sheet.replaceChildren(heading)
  gallery.setAttribute('aria-label','卡片样式')
  caption.textContent=widgets[p.card].title+' · 卡片样式'
  const samples=make('div','t-samples',sheet)
  for(const [name,style] of stylesFor(p.card)){
   const sample=make('div','t-sample',samples)
   preview(sample,p.card,style)
   const select=button(sample,'使用'+name+widgets[p.card].name,()=>{
    if(apply('edit',p,style))gallery.close()
   })
   select.textContent=name
   select.setAttribute('aria-pressed',String(p.style===style))
   if(p.style===style)select.insertAdjacentHTML('beforeend',icon('check'))
  }
  UIMotion.show(gallery)
  tick()
 }
 function preview(parent,key,style){
  const el=make('div','t-preview',parent)
  el.inert=true
  draw(el,key,style)
  return el
 }
 function market(){
  if(gallery.open)return
  sheet.replaceChildren(heading)
  gallery.setAttribute('aria-label','小组件市场')
  caption.textContent='小组件市场'
  const tools=make('div','t-market-tools',sheet)
  const all=button(tools,'全部组件',()=>switchTab(false))
  all.textContent='全部组件'
  const mine=button(tools,'已添加',()=>switchTab(true))
  const field=make('input','',tools)
  field.type='search'
  field.placeholder='查找小组件'
  field.setAttribute('aria-label',field.placeholder)
  const list=make('div','t-market-list',sheet)
  const status=make('div','t-market-status',sheet)
  status.setAttribute('role','status')
  let installed=false
  const choices=new Map()
  const pins=()=>groups.flatMap(g=>g.pins.filter(p=>Object.hasOwn(widgets,p.card)))
  function counts(){
   const active=pins()
   mine.textContent='已添加 ('+active.length+')'
   for(const node of list.querySelectorAll('.t-added')){
    const n=active.filter(p=>p.card===node.dataset.type).length
    node.textContent=n?'已添加 '+n+' 个':''
   }
  }
  function switchTab(on){
   installed=on
   all.setAttribute('aria-pressed',String(!on))
   mine.setAttribute('aria-pressed',String(on))
   field.value=''
   list.scrollTop=0
   display()
  }
  function display(){
   const q=field.value.trim().toLowerCase()
   status.textContent=''
   list.replaceChildren()
   const entries=installed?pins():Object.keys(widgets).map(card=>({card}))
   const locations=new Map()
   if(installed)groups.forEach((group,i)=>group.pins.forEach((p,j)=>{
    if(p.card)locations.set(p,(group.name||'第 '+(i+1)+' 组')+' · 第 '+(j+1)+' 块')
   }))
   for(const entry of entries){
    const key=entry.card,spec=widgets[key]
    if(![spec.title,spec.name,spec.keywords,spec.about,...spec.styles.map(([name])=>name)].join(' ').toLowerCase().includes(q))continue
    const item=make('section','t-offer',list)
    item.dataset.type=key
    const head=make('div','t-offer-head',item)
    make('strong','',head).textContent=spec.title
    if(installed){
     const location=locations.get(entry)+' · '+cardSizes[entry.size]
     const locate=button(head,'定位'+spec.title+'，'+location,()=>{
      const tile=[...board.querySelectorAll('.t-widget')].find(el=>el.entry===entry)
      if(!tile)return
      gallery.close()
      tile.scrollIntoView({block:'center'})
      tile.focus({preventScroll:true})
      if(motion())
       tile.animate([{outline:'3px solid var(--tile-accent)'},{outline:'3px solid transparent'}],{duration:1100})
     },'t-locate')
     make('span','',locate).textContent=location
     locate.insertAdjacentHTML('beforeend',icon('right'))
    }else make('small','t-added',head).dataset.type=key
    let skin=entry.style||choices.get(key)||spec.styles[0][1]
    const sample=preview(item,key,skin)
    const foot=make('div','t-offer-foot',item)
    const tabs=make('div','t-swatches',foot)
    function select(style){
     if(installed&&!apply('edit',entry,style))return display()
     if(!installed)choices.set(key,style)
     skin=style
     sample.replaceChildren()
     draw(sample,key,skin)
     for(const tab of tabs.children)tab.setAttribute('aria-pressed',String(tab.dataset.style===skin))
     tick()
    }
    for(const [name,style] of spec.styles){
     const tab=button(tabs,spec.title+' · '+name,()=>select(style))
     tab.textContent=name
     tab.dataset.style=style
     tab.setAttribute('aria-pressed',String(skin===style))
    }
    const verb=installed?'移除':'添加'
    const act=button(foot,verb+spec.title,()=>{
     if(!apply(installed?'remove':'add',entry,skin))return display()
     if(installed)display()
     else counts()
     status.textContent='已'+verb+'「'+spec.title+'」'
    },installed?'t-remove':'t-add')
    if(!installed)act.innerHTML=icon('plus')
    act.append(verb)
    const engine=webSearch.engines.find(e=>e.id===entry.engine)
    make('div','t-about',item).textContent=installed&&key==='searchCard'?'搜索引擎 · '+(engine?.name||'跟随默认设置'):spec.about
   }
   if(!list.childElementCount)make('div','t-no-widgets',list).textContent=q?'没有找到匹配的小组件':'还没有添加小组件'
   counts()
   tick()
  }
  field.oninput=()=>{list.scrollTop=0;display()}
  UIMotion.show(gallery)
  switchTab(false)
 }
 const context={clock,searchCard}
 function draw(el,key,style,p){
  const spec=widgets[key]
  spec.draw(el,style,context,p)
  if(spec.daily){
   el.dataset.daily=key
   el.refreshDay=()=>{el.replaceChildren();spec.draw(el,style,context,p)}
  }
 }
 function fill(tile,p){
  tile.dataset.card=p.card
  draw(tile,p.card,p.style,p)
 }
 return {fill,tick,previewStyles,market,openSearch,captureSearch,restoreSearch}
}
