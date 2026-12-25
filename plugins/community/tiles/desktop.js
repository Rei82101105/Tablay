let previewSetting,availableWidth,updateLimit,planFolderGroups
const defaultShade=80
const sizes={s:'小',m:'中',w:'宽',l:'大'}
const cardSizes={...sizes,full:'整行'}
// Each entry owns its preview, appearance choices and optional live updates.
// Only the two original widgets are seeded on an existing desktop.
const widgets={
 timeCard:{name:'时间磁贴',title:'时间',about:'本地时间、日期和星期',seed:true,
  styles:[['轻透','classic'],['日历','calendar'],['夜色','night']],draw:timeCard},
 searchCard:{name:'搜索磁贴',title:'网页搜索',about:'右键可切换搜索引擎',seed:true,interactive:true,
  styles:[['轻透','classic'],['简线','calendar'],['夜色','night']],draw:(row,style,ctx,p)=>ctx.searchCard(row,style,p)},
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
 const title=(date.getMonth()+1)+'月'+date.getDate()+'日 星期'+'一二三四五六日'[today]
 if(row.matches('button'))row.setAttribute('aria-label',title+'，周历样式')
 date.setDate(date.getDate()-today)
 for(const [i,label] of [...'一二三四五六日'].entries()){
  const day=make('span','',box)
  if(i===today)day.setAttribute('aria-current','date')
  make('small','',day).textContent=label
  make('span','',day).textContent=date.getDate()
  date.setDate(date.getDate()+1)
 }
}
function timeCard(row,style,{clock}){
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
 const digits=make('span','t-readout',face)
 make('span','t-digits',digits)
 if(clock.seconds)make('span','t-secs',digits)
 const calendar=make('span','t-dayline',face)
 if(!clock.use24)make('span','t-period',calendar)
 if(style!=='calendar')make('span','t-date',calendar)
 make('span','t-day',calendar)
}
function desktopCards(board,model,clock,webSearch,icon,apply,signal,motion){
 const gallery=make('dialog','t-gallery',board.parentElement.parentElement)
 gallery.setAttribute('aria-label','卡片样式')
 const sheet=make('div','t-sheet',gallery)
 const heading=make('div','t-caption',sheet)
 const caption=make('span','',heading)
 button(heading,'关闭预览',()=>gallery.close()).innerHTML=icon('close')
 gallery.onclick=e=>{if(e.target===gallery)gallery.close()}
 gallery.onkeydown=e=>e.stopPropagation()
 gallery.onclose=()=>{if(!gallery.open){sheet.replaceChildren(heading);tick()}}
 const drafts=new WeakMap()
 let timer
 function tick(){
  clearTimeout(timer)
  if(document.hidden||signal.aborted)return
  const now=new Date(),h=now.getHours(),m=now.getMinutes(),s=now.getSeconds()
  const pad=n=>String(n).padStart(2,'0')
  const time=pad(clock.use24?h:h%12||12)+':'+pad(m)
  const date=(now.getMonth()+1)+'月'+now.getDate()+'日'
  const day='星期'+'日一二三四五六'[now.getDay()]
  const area=gallery.open?sheet:board
  const today=now.toDateString()
  if(area.dataset.today!==today){
   area.dataset.today=today
   for(const el of area.querySelectorAll('[data-daily]'))el.refreshDay()
  }
  for(const el of area.querySelectorAll('.t-timecard')){
   const set=(selector,text)=>{
    const node=el.querySelector(selector)
    if(node&&node.textContent!==text)node.textContent=text
   }
   const label=time+(clock.seconds?':'+pad(s):'')+' '+date+' '+day+'，切换卡片样式'
   if(el.parentElement.matches('button')&&el.parentElement.getAttribute('aria-label')!==label)el.parentElement.setAttribute('aria-label',label)
   set('.t-digits',time)
   set('.t-secs',pad(s))
   set('.t-period',h<12?'上午':'下午')
   set('.t-day',day)
   set('.t-date',date)
   set('.t-month',(now.getMonth()+1)+'月')
   set('.t-num',String(now.getDate()))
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
 signal.addEventListener('abort',()=>clearTimeout(timer),{once:true})
 function searchCard(row,style,p){
  const preview=!p
  const el=make('div','t-searchcard',row)
  el.dataset.skin=style
  if(!preview)el.setAttribute('role','search')
  const box=make('div','t-query',el)
  const input=make('input','',box)
  input.type='search'
  input.placeholder='搜索网页'
  input.setAttribute('aria-label',input.placeholder)
  input.enterKeyHint='search'
  input.autocomplete='off'
  input.value=preview?'':drafts.get(p)||''
  function submit(){
   input.focus()
   if(input.value.trim())webSearch.submit(webSearch.engines.find(e=>e.id===p.engine)?.id||webSearch.engine,input.value)
  }
  const glyph='<svg viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.6"><circle cx="10" cy="10" r="7"/><path d="M15 15l6 6"/></svg>'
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
  gallery.showModal()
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
  gallery.showModal()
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
  const pins=()=>model.groups.flatMap(g=>g.pins.filter(p=>p.card))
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
   if(installed)model.groups.forEach((group,i)=>group.pins.forEach((p,j)=>{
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
  gallery.showModal()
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
 return {fill,tick,previewStyles,market,openSearch}
}
function readData(raw){
 let saved
 try{saved=JSON.parse(raw)}catch{}
 const groupList=Array.isArray(saved?.groups)?saved.groups:null
 const number=(key,min,max,fallback)=>{
  const n=saved?.[key]
  return Number.isInteger(n)&&n>=min&&n<=max?n:fallback
 }
 const dissolved=Array.isArray(saved?.dissolved)?saved.dissolved.filter(id=>typeof id==='string'):[]
 return {searchEngine:typeof saved?.searchEngine==='string'?saved.searchEngine:'',timeCard:saved?.timeCard==='off'?'off':cardStyle('timeCard',saved?.timeCard),searchCard:saved?.searchCard==='off'?'off':cardStyle('searchCard',saved?.searchCard),dissolved,folders:Array.isArray(saved?.folders)?saved.folders:[],lanes:number('lanes',0,128,0),listColumns:number('listColumns',0,10,0),left:saved?.left===true,
  shade:number('shade',0,100,defaultShade),auto:saved?.auto!==false,
  size:number('size',48,150,100),scale:number('scale',70,160,100),
  // Older saves wrote labels:false even when the user never touched the setting.
  labels:saved?.labelAlign===undefined||saved?.labels!==false,
  labelAlign:saved?.labelAlign==='center'?'center':'left',columns:saved?.columns===3?3:4,groups:groupList}
}
function make(tag,cls,parent){
 const el=document.createElement(tag)
 el.className=cls
 parent.append(el)
 return el
}
function button(parent,name,run,cls=''){
 const b=make('button',cls,parent)
 b.title=name
 b.setAttribute('aria-label',name)
 b.onclick=run
 return b
}
render.selfManaged=true
render.responsive=true
render.settings=(host,{data,active,change,select})=>{
 const model=readData(data)
 const panel=make('div','surface',host)
 function choice(label,key,values,changed,parent=panel){
  const row=make('div','prefRow',parent)
  make('span','',row).textContent=label
  const box=make('div','tabs',row)
  box.setAttribute('role','group')
  box.setAttribute('aria-label',label)
  box.style.margin='0 0 0 auto'
  function refresh(){
   for(const [i,b] of [...box.children].entries()){
    const on=values[i][1]===model[key]
    b.setAttribute('aria-pressed',String(on))
    b.classList.toggle('active',on)
   }
  }
  for(const [text,value] of values){
   button(box,text,()=>{
    const next={...model,[key]:value}
    if(change(JSON.stringify(next),{refresh:!changed})){
     model[key]=value
     changed?.(value)
     if(active&&key==='columns')updateLimit?.()
    }
    refresh()
   }).textContent=text
  }
  refresh()
  return row
 }
 function range(label,key,min,max,unit){
  const row=make('label','prefRow t-range t-'+key,panel)
  make('span','',row).textContent=label
  const slider=make('input','',row)
  slider.type='range'
  slider.min=min
  slider.max=max
  slider.setAttribute('aria-label',label)
  slider.style.cssText='margin-left:auto;accent-color:var(--accent);width:min(44%,210px);height:32px;min-width:0'
  const value=make('output','',row)
  value.style.cssText='width:44px;text-align:right;font-variant-numeric:tabular-nums'
  const display=n=>{
   slider.value=n
   n=slider.valueAsNumber
   value.textContent=n+unit
   slider.setAttribute('aria-valuetext',n+unit)
  }
  if(key==='size'&&active){
   updateLimit=(initial=false)=>{
    if(!initial&&!row.isConnected){updateLimit=null;return}
    slider.max=Math.min(max,Math.max(min,Math.floor(((availableWidth||Infinity)+4)/model.columns-4)))
    display(model.size)
   }
   updateLimit(true)
  }
  display(model[key])
  slider.oninput=()=>{
   const n=slider.valueAsNumber
   display(n)
   if(active)previewSetting?.(key,n)
  }
  slider.onchange=()=>{
   const n=slider.valueAsNumber
   if(change(JSON.stringify({...model,[key]:n}),{refresh:false}))model[key]=n
   display(model[key])
   if(active)previewSetting?.(key,model[key])
  }
  slider.onpointercancel=()=>{
   display(model[key])
   if(active)previewSetting?.(key,model[key])
  }
  return row
 }
 choice('磁贴大小','auto',[['自适应',true],['手动',false]],auto=>{
  sizeRow.hidden=auto
  if(active)updateLimit?.()
  if(active)previewSetting?.('auto',auto)
 })
 const sizeRow=range('磁贴边长','size',48,150,'px')
 sizeRow.hidden=model.auto
 range('图标大小','scale',70,160,'%')
 choice('每组列数','columns',[['3 列',3],['4 列',4]])
 choice('磁贴名称','labels',[['显示',true],['隐藏',false]],value=>{
  alignment.hidden=!value
  if(active)previewSetting?.('labels',value)
 })
 const alignment=choice('名称对齐','labelAlign',[['靠左','left'],['居中','center']],value=>{
  if(active)previewSetting?.('labelAlign',value)
 })
 alignment.hidden=!model.labels
 range('桌面遮罩','shade',0,100,'%')
 for(const [key,label] of [['timeCard','时间卡片'],['searchCard','搜索卡片']]){
  const row=make('label','prefRow',panel)
  make('span','',row).textContent=label
  const picker=make('select','',row)
  picker.setAttribute('aria-label',label)
  for(const [name,id] of [...stylesFor(key),['关闭','off']])picker.add(new Option(name,id))
  picker.value=model[key]
  picker.onchange=()=>{
   const next={...model,[key]:picker.value}
   if(next.groups&&picker.value!=='off')next.groups=next.groups.map(g=>Array.isArray(g?.pins)?
    {...g,pins:g.pins.map(p=>p?.card===key?{...p,style:picker.value}:p)}:g)
   if(change(JSON.stringify(next)))Object.assign(model,next)
   picker.value=model[key]
  }
 }
 if(active&&planFolderGroups){
  const row=make('div','prefRow',panel)
  make('span','',row).textContent='手机桌面文件夹'
  const prompt=make('div','',panel)
  prompt.setAttribute('aria-live','polite')
  function cancel(){prompt.replaceChildren();start.disabled=false}
  const start=button(row,'将文件夹转为分组',()=>{
   prompt.replaceChildren()
   const plan=planFolderGroups()
   const note=make('p','',prompt)
   start.disabled=true
   if(!plan.count){
    note.textContent='没有包含网站的文件夹。'
    button(prompt,'关闭',cancel,'soft').textContent='关闭'
    return
   }
   note.textContent='将 '+plan.total+' 个网站按文件夹名称固定为 '+plan.count+' 个分组，包含子文件夹和未固定的网站。原有磁贴会移入对应组，手机桌面和网页导航保持不变。此操作不可撤销。'
   button(prompt,'确认转换',()=>{
    const next={...model,groups:plan.groups,folders:plan.folders,lanes:0}
    if(!change(JSON.stringify(next)))return
    Object.assign(model,next)
    cancel()
    make('small','',prompt).textContent='已转换为 '+plan.count+' 个分组'
   },'soft').textContent='确认转换'
   button(prompt,'取消',cancel,'soft').textContent='取消'
  },'soft')
  start.textContent='将文件夹转为分组'
 }
 make('h3','sectionTitle',host).textContent='全部网站'
 const options=make('div','surface',host)
 const line=make('label','prefRow',options)
 make('span','',line).textContent='每行网站'
 const columns=make('select','',line)
 columns.setAttribute('aria-label','每行网站')
 for(let i=0;i<=10;i++)columns.add(new Option(i?i+' 个':'自动',i))
 columns.value=model.listColumns
 columns.onchange=()=>{
  const listColumns=Number(columns.value)
  if(change(JSON.stringify({...model,listColumns}),{refresh:false})){
   model.listColumns=listColumns
   if(active)previewSetting?.('listColumns',listColumns)
  }
  columns.value=model.listColumns
 }
 choice('排列方式','left',[['居中',false],['靠左',true]],value=>{
  if(active)previewSetting?.('left',value)
 },options)
 if(!active)button(host,'使用磁贴桌面',select,'soft').textContent='使用磁贴桌面'
}
function render({root,tree,sites,drawIcon,open,change,data,icon,signal,preferences,exit,motion,clock,webSearch}){
 root.classList.add('tileHome')
 const items=new Map()
 function index(item){
  items.set(item.uid,item)
  item.items?.forEach(index)
 }
 tree.forEach(page=>page.items.forEach(index))
 const model=readData(data),groups=[]
 // Pinned folders remember their own membership and order. Resolve every leaf
 // against today's catalog so renames are live and deleted URLs cannot return.
 const seen=new Set()
 function restoreFolder(ref,depth){
  if(typeof ref==='string'){
   const site=items.get(ref)
   if(!site||site.items||seen.has(ref))return
   seen.add(ref)
   return site
  }
  if(depth>=12||!Array.isArray(ref?.items)||typeof ref.name!=='string'||typeof ref.uid!=='string'||
    seen.has(ref.uid)||items.has(ref.uid)&&!items.get(ref.uid).items)return
  seen.add(ref.uid)
  const folder={uid:ref.uid,name:ref.name.slice(0,256),items:ref.items.map(x=>restoreFolder(x,depth+1)).filter(Boolean)}
  items.set(ref.uid,folder)
  return folder
 }
 for(const folder of model.folders)restoreFolder(folder,1)
 function folderRef(item){
  return item.items?{uid:item.uid,name:item.name,items:item.items.map(folderRef)}:item.uid
 }
 function pinnedFolders(list){
  return list.flatMap(g=>g.pins.map(p=>items.get(p.uid)).filter(item=>item?.items).map(folderRef))
 }
 root.style.setProperty('--tile-label-align',model.labelAlign)
 // Nested folders are read-only bookmarks. Only flatten their tile previews and contents.
 const dissolved=new Set(model.dissolved)
 function children(folder){
  if(!dissolved.size)return folder.items
  return folder.items.flatMap(child=>child.items&&dissolved.has(child.uid)?children(child):[child])
 }
 // The catalog and its letter index share one full-viewport reading surface.
 // Only the pinned view fades the wallpaper treatment with the user's slider.
 const tone=make('style','',root)
 function previewShade(n){
  const wash=catalog?defaultShade:n
  root.classList.toggle('is-clear',wash<42)
  root.style.setProperty('--frost','rgb(243 243 243 / '+wash+'%)')
  tone.textContent=wash>=defaultShade?'':'body:has(.tileHome) #shade{opacity:'+wash/defaultShade+'}'
 }
 const pin=uid=>({uid,size:'m'})
 // Only keep local layout references. A group never moves or edits the source items.
 const fixed=new Set(),placed=new Set()
 if(model.groups){
  for(const g of model.groups){
   if(!Array.isArray(g?.pins))continue
   const pins=[]
   for(const p of g.pins){
    if(typeof p?.card==='string'&&Object.hasOwn(widgets,p.card)){
     if(model[p.card]==='off')continue
     const size=typeof p.size==='string'&&Object.hasOwn(cardSizes,p.size)?p.size:'w'
     const widget={card:p.card,size,style:cardStyle(p.card,p.style??model[p.card])}
     if(p.card==='searchCard')widget.engine=typeof p.engine==='string'?p.engine:model.searchEngine
     pins.push(widget)
     placed.add(p.card)
     continue
    }
    if(!items.has(p?.uid)||fixed.has(p.uid))continue
    fixed.add(p.uid)
    pins.push({uid:p.uid,size:typeof p.size==='string'&&Object.hasOwn(sizes,p.size)?p.size:'m'})
   }
   if(pins.length){
    const group={name:typeof g.name==='string'?g.name.slice(0,256):'',pins}
    if(Number.isInteger(g.lane)&&g.lane>=0)group.lane=g.lane
    groups.push(group)
   }
  }
 }else{
  for(const page of tree){
   const max=model.columns*3
   const step=Math.max(1,Math.ceil(page.items.length/Math.max(1,Math.ceil(page.items.length/max))))
   for(let start=0;start<page.items.length;start+=step){
    const pins=page.items.slice(start,start+step).map(item=>pin(item.uid))
    groups.push({name:start?'':page.name||'',pins})
   }
  }
 }
 // Cards are ordinary layout entries, never bookmarks. Only seed a missing
 // card once. An explicit unpin keeps it out of subsequent layout restores.
 function addCard(key,style){
  if(!groups.length)groups.push({name:'',pins:[]})
  const size=key==='timeCard'&&model.columns===3?'m':'w'
  const widget={card:key,size,style}
  if(key==='searchCard')widget.engine=model.searchEngine
  groups[0].pins.unshift(widget)
 }
 for(const key of Object.keys(widgets).reverse()){
  if(widgets[key].seed&&model[key]!=='off'&&!placed.has(key))addCard(key,model[key])
 }
 // Freeze the initial pins before another desktop can reorder its shortcuts.
 const folders=pinnedFolders(groups)
 const changed=model.groups===null?groups.length>0:
  JSON.stringify(model.groups)!==JSON.stringify(groups)||JSON.stringify(model.folders)!==JSON.stringify(folders)
 model.groups=groups
 model.folders=folders
 if(changed)change(JSON.stringify(model))
 planFolderGroups=()=>{
  const pinned=new Map(),moved=new Set(),named=[]
  for(const group of groups)for(const p of group.pins)if(p.uid)pinned.set(p.uid,p)
  let total=0
  function visit(folder){
   const before=total,pins=[]
   for(const site of folder.items)if(!site.items){
    pins.push(pinned.get(site.uid)||pin(site.uid))
    moved.add(site.uid)
   }
   if(pins.length)named.push({name:folder.name,pins})
   total+=pins.length
   for(const child of folder.items)if(child.items)visit(child)
   if(total>before)moved.add(folder.uid)
  }
  for(const page of tree)for(const item of page.items)if(item.items)visit(item)
  const kept=groups.map(g=>({...g,pins:g.pins.filter(p=>!moved.has(p.uid))})).filter(g=>g.pins.length)
  return {groups:kept.concat(named),folders:pinnedFolders(kept),count:named.length,total}
 }
 let committed=JSON.stringify(groups),savedLanes=model.lanes,catalog=false,editing=false,path=[],dragging=null,skip=false
 const rail=make('nav','t-rail',root)
 rail.setAttribute('aria-label','磁贴桌面')
 const scroller=make('div','t-scroll',root)
 const board=make('div','t-board',scroller)
 function widgetChange(operation,p,style){
  const key=p.card
  const group=groups.find(g=>g.pins.includes(p))
  if(!group&&operation!=='add')return false
  const prev=model[key]
  if(operation==='add')addCard(key,style)
  else if(operation==='remove')unpin(group,p)
  else p.style=style
  // Legacy settings describe the first instance. The actual appearance and
  // search engine travel with each individual pin, even across groups.
  if(widgets[key].seed)model[key]=groups.flatMap(g=>g.pins).find(pin=>pin.card===key)?.style||'off'
  if(!save()){
   if(widgets[key].seed)model[key]=prev
   return false
  }
  if(operation==='add')scroller.scrollTop=0
  return true
 }
 const cards=desktopCards(board,model,clock,webSearch,icon,widgetChange,signal,motion)
 const pop=make('div','t-menu',root)
 pop.setAttribute('role','menu')
 pop.tabIndex=-1
 pop.oncontextmenu=e=>e.preventDefault()
 let menuOwner,flyout,branch,hoverTimer
 const library=make('div','t-catalog',scroller)
 const tools=make('div','t-tools',library)
 const search=make('input','',tools)
 search.type='search'
 search.placeholder='查找网站'
 search.setAttribute('aria-label',search.placeholder)
 const alphabet=make('div','t-alphabet',root)
 alphabet.hidden=true
 const keys=make('nav','t-keys',alphabet)
 keys.setAttribute('aria-label','首字母索引')
 const results=make('div','t-results',library)
 pop.hidden=library.hidden=true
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
 const expand=action(rail,'菜单','context',()=>{expand.setAttribute('aria-expanded',String(root.classList.toggle('expanded')))})
 expand.firstChild.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M2 5h20M2 12h20M2 19h20"/></svg>'
 const pinned=action(rail,'已固定','grid',()=>show(false))
 const all=action(rail,'全部网站','context',()=>show(true))
 make('div','spacer',rail)
 const market=action(rail,'小组件市场','grid',()=>{
  root.classList.remove('expanded')
  expand.setAttribute('aria-expanded','false')
  cards.market()
 })
 market.firstChild.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 17.5h7M17.5 14v7"/></svg>'
 const edit=action(rail,'整理磁贴','edit',()=>{
  editing=!editing
  root.classList.toggle('editing',editing)
  edit.firstChild.innerHTML=icon(editing?'check':'edit')
  edit.setAttribute('aria-pressed',String(editing))
  if(catalog)show(false)
  else paint()
 })
 action(rail,'设置','settings',preferences)
 action(rail,'切回极简','mini',exit)
 function dismiss(restore=false){
  if(pop.hidden)return
  closeFlyout()
  pop.hidden=true
  if(menuOwner?.classList.contains('t-row'))menuOwner.removeAttribute('aria-expanded')
  if(restore)menuOwner?.focus({preventScroll:true})
  menuOwner=null
  pop.replaceChildren()
 }
 function present(b,e){
  menuOwner=b
  if(b.classList.contains('t-row'))b.setAttribute('aria-expanded','true')
  pop.setAttribute('aria-label',b.getAttribute('aria-label'))
  pop.hidden=false
  const rect=b.getBoundingClientRect()
  const pointer=e&&(e.clientX||e.clientY)
  const x=pointer?e.clientX:rect.left,y=pointer?e.clientY:rect.bottom
  const w=pop.offsetWidth,h=pop.offsetHeight
  const left=x+w<=innerWidth-4?x:x-w
  const top=y+h<=innerHeight-4?y:(pointer?y:rect.top)-h
  pop.style.left=Math.max(4,Math.min(left,innerWidth-w-4))+'px'
  pop.style.top=Math.max(4,Math.min(top,innerHeight-h-4))+'px'
  const focus=pointer?pop:pop.querySelector('button')
  focus.focus({preventScroll:true})
 }
 // A sibling menu can extend past the parent's scrolling edge.
 function closeFlyout(restore=false){
  clearTimeout(hoverTimer)
  if(!flyout)return
  branch.setAttribute('aria-expanded','false')
  flyout.remove()
  if(restore)branch.focus({preventScroll:true})
  flyout=branch=null
 }
 function submenu(name,fill){
  const trigger=button(pop,name,e=>reveal(e.detail===0),'t-branch')
  trigger.removeAttribute('title')
  trigger.setAttribute('role','menuitem')
  trigger.setAttribute('aria-haspopup','menu')
  trigger.setAttribute('aria-expanded','false')
  trigger.append(name)
  make('i','',trigger).innerHTML=icon('right')
  function reveal(keyboard=false){
   clearTimeout(hoverTimer)
   if(trigger!==branch){
    closeFlyout()
    branch=trigger
    trigger.setAttribute('aria-expanded','true')
    flyout=make('div','t-menu t-flyout',root)
    flyout.setAttribute('role','menu')
    flyout.setAttribute('aria-label',name)
    flyout.oncontextmenu=pop.oncontextmenu
    flyout.onkeydown=menuKey
    flyout.onpointerenter=()=>clearTimeout(hoverTimer)
    fill(flyout)
    const rect=pop.getBoundingClientRect()
    const row=trigger.getBoundingClientRect()
    const w=flyout.offsetWidth
    let x=rect.right-3,y=row.top
    if(x+w>innerWidth-4){
     if(rect.left-w+3>=4)x=rect.left-w+3
     else{
      // On a narrow screen keep the parent accessible by stacking vertically.
      x=rect.left
      const height=flyout.offsetHeight
      if(rect.bottom+height<=innerHeight-4)y=rect.bottom-1
      else if(rect.top-height>=4)y=rect.top-height+1
      else{
       y=rect.top
       const back=action(flyout,'返回','left',()=>{})
       back.onclick=()=>closeFlyout(true)
       flyout.prepend(back)
      }
     }
    }
    flyout.style.left=x+'px'
    flyout.style.top=Math.max(4,Math.min(y,innerHeight-flyout.offsetHeight-4))+'px'
   }
   if(keyboard)(flyout.querySelector('[aria-checked=true]')||flyout.firstElementChild).focus()
  }
  trigger.onpointerenter=e=>{
   if(e.pointerType!=='mouse')return
   clearTimeout(hoverTimer)
   hoverTimer=setTimeout(reveal,160)
  }
  trigger.onpointerleave=()=>clearTimeout(hoverTimer)
 }
 pop.onpointerover=e=>{
  if(e.pointerType==='mouse'&&branch&&e.target.closest('button:not(.t-branch)')){
   clearTimeout(hoverTimer)
   hoverTimer=setTimeout(()=>closeFlyout(),180)
  }
 }
 pop.onscroll=()=>closeFlyout()
 pop.onkeydown=menuKey
 function menuKey(e){
  const parent=e.currentTarget
  if(e.key==='ArrowLeft'&&flyout){e.preventDefault();closeFlyout(true);return}
  if(e.key==='ArrowRight'&&e.target.matches('.t-branch')){e.preventDefault();e.target.click();return}
  const buttons=[...parent.querySelectorAll('button')]
  const i=buttons.indexOf(e.target)
  const next={ArrowDown:i+1,ArrowUp:i<0?-1:i-1,Home:0,End:-1}
  if(e.key==='Tab'){dismiss(true);return}
  if(!Object.hasOwn(next,e.key))return
  e.preventDefault()
  if(parent===pop)closeFlyout()
  buttons[(next[e.key]+buttons.length)%buttons.length].focus()
 }
 scroller.addEventListener('scroll',()=>dismiss())
 window.addEventListener('blur',()=>dismiss(),{signal})
 function show(on){
  if(!alphabet.hidden)closeIndex()
  root.classList.remove('expanded')
  expand.setAttribute('aria-expanded','false')
  catalog=on
  previewShade(model.shade)
  library.hidden=!on;board.hidden=on
  market.hidden=on
  pinned.setAttribute('aria-pressed',String(!on))
  all.setAttribute('aria-pressed',String(on))
  scroller.scrollTop=0
  if(on){
   renderList()
   if(matchMedia('(pointer:fine)').matches)search.focus({preventScroll:true})
  }
  else{headings.clear();results.replaceChildren();paint()}
 }
 function save(){
  if(!groups.length)model.lanes=0
  const folders=pinnedFolders(groups)
  const saved=change(JSON.stringify({...model,folders}))
  if(!saved){
   groups.splice(0,groups.length,...JSON.parse(committed))
   model.lanes=savedLanes
  }else{
   committed=JSON.stringify(groups)
   model.folders=folders
   savedLanes=model.lanes
  }
  path=[]
  dismiss()
  if(!catalog)paint()
  return saved
 }
 function mark(parent,item){
  const el=make('span','t-mark',parent)
  el.setAttribute('aria-hidden','true')
  if(item.items){
   el.classList.add('is-folder')
   for(const child of children(item).slice(0,9)){
    const cell=make('i','',el)
    if(child.items)cell.innerHTML=icon('folder')
    else drawIcon(cell,child.uid)
   }
   if(!el.children.length)el.innerHTML=icon('folder')
  }else drawIcon(el,item.uid)
 }
 function unpin(g,entry){
  g.pins.splice(g.pins.indexOf(entry),1)
  if(!g.pins.length)groups.splice(groups.indexOf(g),1)
 }
 function dissolve(item,g,p){
  if(!p){
   // Preserve the open parent, including its scroll position.
   const next=[...model.dissolved,item.uid]
   if(!change(JSON.stringify({...model,dissolved:next})))return
   model.dissolved=next
   dissolved.add(item.uid)
   committed=JSON.stringify(groups)
   paint()
   return
  }
  const pinned=new Set(groups.flatMap(group=>group.pins.map(entry=>entry.uid)))
  const promoted=children(item).filter(child=>!pinned.has(child.uid)).map(child=>pin(child.uid))
  if(promoted.length)g.pins.splice(g.pins.indexOf(p),1,...promoted)
  else unpin(g,p)
  save()
 }
 // Snapshot the visible lanes before removing the source. Otherwise losing a
 // one-tile group shifts every later group away from the indicated drop point.
 function rememberLanes(){
  model.lanes=board.childElementCount
  for(const [i,col] of [...board.children].entries()){
   for(const section of col.children)section.group.lane=i
  }
 }
 function move(source,entry,dest,before,lane,next){
  if(before===entry)return
  const index=before?dest.pins.indexOf(before):dest?.pins.length||0
  if(source===dest)source.pins.splice(source.pins.indexOf(entry),1)
  else unpin(source,entry)
  if(!dest){
   dest={name:'',pins:[],lane}
   const position=groups.indexOf(next)
   groups.splice(position<0?groups.length:position,0,dest)
  }
  dest.pins.splice(index,0,entry)
  save()
 }
 // The catalog aggregates leaf bookmarks only. Keep original URLs for
 // opening, and page identifiers (paths, queries and fragments) for identity.
 function address(url){
  const u=new URL(url)
  for(const key of [...u.searchParams.keys()]){
   if(/^(utm_.*|fbclid|gclid)$/i.test(key))u.searchParams.delete(key)
  }
  return u.host.replace(/^www\./,'')+u.pathname.replace(/\/$/,'')+u.search+u.hash
 }
 let directory
 const byName=new Intl.Collator('zh-CN-u-co-pinyin',{numeric:true,sensitivity:'base'})
 const initials='ABCDEFGHJKLMNOPQRSTWXYZ'
 const boundaries='阿八嚓搭妸发旮哈讥咔垃妈拿噢啪七然撒他挖夕丫匝'
 function initial(name){
  const first=Array.from((name||'').trim().normalize('NFKD'))[0]||''
  if(/[a-z]/i.test(first))return first.toUpperCase()
  if(/\p{Number}/u.test(first))return '#'
  if(!/\p{Letter}/u.test(first))return '&'
  if(!/\p{Script=Han}/u.test(first))return '🌐'
  for(let i=boundaries.length-1;i>0;i--)if(byName.compare(first,boundaries[i])>=0)return initials[i]
  return 'A'
 }
 function collect(){
  const links=new Map()
  for(const site of sites){
   const key=address(site.url)
   if(!links.has(key))links.set(key,{site,aliases:[]})
   links.get(key).aliases.push((site.name+' '+site.url).toLowerCase())
  }
  return [...links.values()].map(entry=>({...entry,letter:initial(entry.site.name)}))
   .sort((a,b)=>{
    if(a.letter!==b.letter)return order.indexOf(a.letter)-order.indexOf(b.letter)
    const chinese=name=>/^\s*\p{Script=Han}/u.test(name)
    return chinese(a.site.name)-chinese(b.site.name)||byName.compare(a.site.name,b.site.name)
   })
 }
 const order=['◷','&','#',...'ABCDEFGHIJKLMNOPQRSTUVWXYZ','🌐']
 const headings=new Map()
 let fromLetter,fromTop
 function labelKey(b,k){
  if(k==='◷'||k==='🌐'){
   const paths=k==='◷'?'M12 5v7l5 2':'M2 12h20M12 2c-6 4-6 16 0 20 6-4 6-16 0-20'
   b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="12" cy="12" r="10"/><path d="'+paths+'"/></svg>'
  }else b.textContent=k
 }
 function zoom(el,scale){
  if(motion())el.animate([{opacity:.25,transform:'scale('+scale+')'},{opacity:1,transform:'none'}],{duration:165,easing:'ease-out'})
 }
 function openIndex(letter){
  fromLetter=letter
  fromTop=scroller.scrollTop
  keys.replaceChildren()
  let current
  for(const k of order){
   const name=k==='◷'?'最近添加':k==='🌐'?'其他语言':k
   const key=button(keys,name,()=>closeIndex(k))
   key.disabled=!headings.has(k)
   labelKey(key,k)
   if(k===letter)current=key
  }
  scroller.hidden=true
  alphabet.hidden=false
  current.focus({preventScroll:true})
  current.scrollIntoView({block:'nearest'})
  zoom(keys,1.12)
 }
 function closeIndex(k){
  alphabet.hidden=true
  scroller.hidden=false
  layoutList()
  const heading=headings.get(k||fromLetter)
  scroller.scrollTop=fromTop
  if(!heading)return
  heading.focus({preventScroll:true})
  if(k){
   const dest=heading.getBoundingClientRect().top-scroller.getBoundingClientRect().top+scroller.scrollTop
   scroller.scrollTop=Math.max(0,dest-18)
   results.querySelector('.t-chosen')?.classList.remove('t-chosen')
   heading.classList.add('t-chosen')
   heading.onblur=()=>heading.classList.remove('t-chosen')
   if(motion())zoom(heading,1.25)
  }
 }
 alphabet.onclick=e=>{if(!e.target.closest('button'))closeIndex()}
 keys.onkeydown=e=>{
  const jump={ArrowLeft:-1,ArrowRight:1,ArrowUp:-4,ArrowDown:4}[e.key]
  if(!jump||!e.target.matches('button'))return
  e.preventDefault()
  const buttons=[...keys.children]
  for(let i=buttons.indexOf(e.target)+jump;buttons[i];i+=jump){
   if(!buttons[i].disabled){buttons[i].focus();break}
  }
 }
 function layoutList(){
  const width=library.clientWidth
  if(!width)return
  availableWidth=width
  updateLimit?.()
  const indent=width<540?32:64
  const fit=min=>Math.max(1,Math.floor((width-indent)/min))
  const count=model.listColumns?Math.min(model.listColumns,fit(195)):fit(248)
  library.classList.toggle('t-single',count===1)
  results.style.setProperty('--list-cols',count)
  results.style.setProperty('--indent',(count===1?32:indent)+'px')
  results.style.maxWidth=count===1?'var(--single-width)':(count*280+indent)+'px'
  results.style.marginInline=model.left?'0 auto':'auto'
 }
 function renderList(){
  directory??=collect()
  const query=search.value.trim().toLowerCase()
  const rows=document.createDocumentFragment()
  headings.clear()
  let section,previous
  for(const {site,aliases,letter} of directory){
   if(query&&!aliases.some(text=>text.includes(query)))continue
   if(previous!==letter){
    previous=letter
    const group=make('section','t-letter',rows)
    const heading=button(group,letter==='🌐'?'其他语言':letter,()=>openIndex(letter),'t-initial')
    labelKey(heading,letter)
    headings.set(letter,heading)
    section=make('div','t-links',group)
   }
   const b=button(section,site.name,()=>open(site.uid),'t-row')
   b.title=site.name+'\n'+site.url
   mark(b,site)
   make('span','',b).textContent=site.name
   bindItemMenu(b,site)
  }
  results.replaceChildren(rows)
  if(!results.children.length)results.textContent=query?'没有匹配的网站':'暂无网站'
  layoutList()
 }
 search.oninput=()=>{scroller.scrollTop=0;renderList()}
 function rename(g,head){
  if(head.querySelector('input'))return
  const input=make('input','',head)
  input.maxLength=256;input.value=g.name;input.placeholder='分组名称'
  input.setAttribute('aria-label','分组名称')
  head.firstChild.hidden=true
  input.onkeydown=e=>{
   e.stopPropagation()
   if(e.key==='Enter'&&!e.isComposing)input.blur()
   if(e.key==='Escape'){input.value=g.name;input.blur()}
  }
  input.onblur=()=>{
   if(signal.aborted||!input.isConnected)return
   g.name=input.value.trim()
   save()
  }
  input.select()
 }
 const removePin='从“开始”屏幕取消固定'
 function pinAction(pinned,run){
  const item=action(pop,pinned?removePin:'固定到“开始”屏幕','mini',run)
  item.querySelector('path').setAttribute('d',pinned?
   'M2 22l6-6m3 3-7-7 4-2 5-5V2l9 9h-3l-2 2M22 19a4 4 0 1 1-8 0 4 4 0 1 1 8 0M15 16l6 6':
   'M2 12h8m0-6v12l4-3h6l2 2V7l-2 2h-6z')
 }
 function siteMenu(b,site,e){
  dismiss()
  // Resolve matching pins at invocation so aliases and filtered results stay in sync.
  const key=address(site.url),matches=[]
  for(const group of groups)for(const entry of group.pins){
   if(entry.card)continue
   const item=items.get(entry.uid)
   if(!item.items&&address(item.url)===key)matches.push([group,entry])
  }
  pinAction(matches.length,()=>{
   if(matches.length){
    for(const [group,entry] of matches)unpin(group,entry)
   }else{
    if(!groups.length)groups.push({name:'',pins:[]})
    groups.at(-1).pins.push(pin(site.uid))
   }
   save()
  })
  openActions(pop,site)
  present(b,e)
 }
 function openActions(parent,site){
  action(parent,'打开','arrow',()=>open(site.uid))
  action(parent,'在新标签页中打开','newScreen',()=>window.open(site.url,'_blank','noopener'))
 }
 function bindItemMenu(b,site){
  function showItem(e){
   if(!site.items)return siteMenu(b,site,e)
   dismiss()
   action(pop,'解散文件夹','folder',()=>dissolve(site))
   present(b,e)
  }
  b.setAttribute('aria-haspopup','menu')
  b.oncontextmenu=e=>{
   e.preventDefault()
   if(menuOwner!==b)showItem(e)
  }
  // A WebView may omit contextmenu for a touch held on a button.
  let timer
  b.onpointerdown=e=>{
   if(!e.isPrimary||e.pointerType!=='touch')return
   timer=setTimeout(()=>{
    if(!b.isConnected)return
    skip=true
    if(menuOwner!==b)showItem(e)
   },450)
  }
  b.onpointerup=b.onpointercancel=b.onlostpointercapture=()=>clearTimeout(timer)
 }
 function menu(b,g,p,e){
  dismiss()
  pinAction(true,()=>{
   if(p.card)return widgetChange('remove',p)
   unpin(g,p)
   save()
  })
  submenu('调整大小',panel=>{
   panel.classList.add('t-sizes')
   for(const [size,label] of Object.entries(p.card?cardSizes:sizes)){
    const s=button(panel,label,()=>{
     dismiss(true)
     if(p.size===size)return
     p.size=size
     save()
     for(const tile of board.querySelectorAll('.t-pin'))if(tile.entry===p)tile.focus({preventScroll:true})
    })
    s.removeAttribute('title')
    s.setAttribute('role','menuitemradio')
    s.setAttribute('aria-checked',String(size===p.size))
    s.dataset.size=size
    s.innerHTML=icon('check')
    make('i','t-size-icon',s)
    s.append(label)
   }
  })
  const item=items.get(p.uid)
  if(p.card==='searchCard')submenu('搜索引擎',panel=>{
   panel.classList.add('t-enginelist')
   const choices=webSearch.engines
   const selected=choices.some(e=>e.id===p.engine)?p.engine:''
   for(const {id,name} of [{id:'',name:'跟随默认设置'},...choices]){
    const option=button(panel,name,()=>{
     dismiss(true)
     const prior=p.engine
     p.engine=id
     if(change(JSON.stringify(model)))committed=JSON.stringify(groups)
     else p.engine=prior
    })
    option.setAttribute('role','menuitemradio')
    option.setAttribute('aria-checked',String(id===selected))
    option.innerHTML=icon('check')
    make('span','',option).textContent=name
   }
  })
  if(p.card)action(pop,'卡片样式','paint',()=>cards.previewStyles(p))
  else if(item.items)action(pop,'解散文件夹','folder',()=>dissolve(item,g,p))
  else submenu('更多',panel=>openActions(panel,item))
  action(pop,'移到新分组','plus',()=>move(g,p,null))
  present(b,e)
 }
 function bindPin(b,g,p){
  b.dataset.size=p.size
  b.entry=p
  b.setAttribute('aria-haspopup','menu')
  b.oncontextmenu=e=>{
   if(!editing&&e.target.matches('input:not(:placeholder-shown)'))return
   e.preventDefault()
   if(!dragging)menu(b,g,p,e)
  }
  bindDrag(b,g,p)
 }
 function cardTile(grid,g,p){
  const spec=widgets[p.card]
  const b=make(spec.interactive?'div':'button','t-pin t-widget',grid)
  b.tabIndex=0
  b.title=spec.name
  b.setAttribute('aria-label',b.title)
  cards.fill(b,p)
  if(spec.interactive){
   make('i','t-handle',b).setAttribute('aria-hidden','true')
   b.setAttribute('role','group')
   b.onkeydown=e=>{
    if(e.target===b&&e.key==='Enter'){e.preventDefault();b.click()}
   }
  }
  b.onclick=e=>{
   if(editing)return menu(b,g,p)
   if(!spec.interactive)return spec.activate?spec.activate(b):cards.previewStyles(p)
   if(e.target.closest('input,select,button'))return
   const field=b.querySelector('input')
   if(field.offsetWidth)field.focus()
   else cards.openSearch(p)
  }
  bindPin(b,g,p)
 }
 function updateName(b){
  const label=b.querySelector('.t-label')
  if(!model.labels||b.dataset.size==='s'){label?.remove();return}
  const text=label||make('span','t-label',b)
  text.textContent=b.getAttribute('aria-label')
 }
 function tile(grid,item,g,p){
  const folder=!!item.items
  const b=button(grid,item.name,()=>{
   if(editing&&p)return menu(b,g,p)
   if(!folder)return open(item.uid)
   if(p)path=path[0]===item?[]:[item]
   else path.push(item)
   syncFolder(p?b:expanded.trigger)
  },'t-pin')
  mark(b,item)
  if(p)bindPin(b,g,p)
  else bindItemMenu(b,item)
  updateName(b)
  if(folder){
   b.setAttribute('aria-expanded','false')
   if(p)make('span','t-fold',b).setAttribute('aria-hidden','true')
  }
  return b
 }
 let expanded=null,pitch=0
 const settle='cubic-bezier(.12,.74,.18,1)'
 function stopFold(trigger){
  for(const a of trigger.getAnimations({subtree:true}))a.cancel()
 }
 function foldMotion(trigger,panel,opening){
  const preview=trigger.querySelector('.is-folder')
  if(!opening){
   preview.animate([{transform:'translateY(46%)',opacity:0},{transform:'none',opacity:1}],
    {duration:230,easing:settle})
   return
  }
  preview.animate([{transform:'none',opacity:1},{transform:'translateY(120%)',opacity:1}],
   {duration:130,easing:'cubic-bezier(.65,0,.95,.35)'})
  function drop(el,offset,delay,duration){
   el.animate([{transform:'translateY('+offset+')'},{transform:'none'}],
    {duration,delay,fill:'backwards',easing:settle})
  }
  // Each column falls as a unit. Limit the stagger to the first screen
  // so a large bookmark folder never builds a long animation queue.
  const pins=panel.lastElementChild.children
  const cols=model.columns
  const limit=Math.min(pins.length,cols*Math.ceil(scroller.clientHeight/(2*pitch)))
  for(let i=0;i<limit;i++){
   const col=i%cols
   const right=Math.min(cols-1,pins.length-1)
   const delay=120+(right-col)*16
   if(i<cols)drop(pins[i],'calc(-100% - 36px)',delay,215)
   else pins[i].animate([{opacity:0,transform:'translateY(-30%)'},{opacity:1,transform:'none'}],
    {duration:180,delay:delay+45,fill:'backwards',easing:settle})
  }
  drop(panel.firstElementChild,'-100%',255,140)
  drop(trigger.querySelector('.t-fold'),'-120%',290,145)
 }
 function detachFolder(){
  if(!expanded)return
  const {grid,trigger,panel,animation}=expanded
  animation?.cancel()
  if(trigger.getAttribute('aria-expanded')==='true')stopFold(trigger)
  trigger.setAttribute('aria-expanded','false')
  grid.style.gridTemplateRows=''
  panel.remove()
  expanded=null
 }
 function back(){
  path.pop()
  syncFolder(expanded.trigger)
 }
 function syncFolder(trigger,animate=true){
  const top=scroller.scrollTop
  if(expanded&&expanded.trigger!==trigger)detachFolder()
  if(!expanded){
   if(!path.length)return
   const grid=trigger.parentElement
   // Insert a real, auto-height track after the selected row. Preserve
   // anything already spanning the cut, including large and wide tiles.
   const y=trigger.offsetTop
   let edge=y+trigger.offsetHeight
   for(const pin of grid.children){
    if(pin.offsetTop>y)break
    edge=Math.max(edge,pin.offsetTop+pin.offsetHeight)
   }
   const row=Math.max(1,Math.round((edge+gap)/pitch))
   const panel=make('div','t-content',grid)
   grid.style.gridTemplateRows='repeat('+row+',var(--step)) auto'
   panel.style.gridRow=String(row+1)
   trigger.after(panel)
   expanded={grid,trigger,panel}
  }
  const {panel,animation}=expanded
  const before=panel.getBoundingClientRect().height
  animation?.cancel()
  const current=path.at(-1)
  const toggled=(trigger.getAttribute('aria-expanded')==='true')!==!!current
  const moving=animate&&motion()
  if(toggled)stopFold(trigger)
  trigger.setAttribute('aria-expanded',String(!!current))
  if(current){
   panel.replaceChildren()
   const close=button(panel,current.name,back,'t-header')
   if(path.length>1)close.innerHTML=icon('left')
   close.append(current.name)
   const nested=make('div','t-grid',panel)
   for(const child of children(current))tile(nested,child)
  }else{
   trigger.focus({preventScroll:true})
   panel.inert=true
  }
  const after=current?panel.getBoundingClientRect().height:0
  function reveal(){
   const bounds=scroller.getBoundingClientRect()
   const line=trigger.getBoundingClientRect()
   const firstRow=36+Math.min(after-36,2*pitch)
   const delta=Math.max(0,panel.getBoundingClientRect().top+firstRow+8-bounds.bottom)
   if(line.top<bounds.top||delta)scroller.scrollBy({
    top:Math.min(line.top-bounds.top-8,delta),behavior:motion()?'smooth':'instant'
   })
  }
  if(current){
   panel.inert=false
   scroller.scrollTop=top
  }
  if(moving&&toggled)foldMotion(trigger,panel,!!current)
  if(moving&&Math.abs(after-before)>1){
   const tween=expanded.animation=panel.animate(
    [{height:before+'px'},{height:after+'px'}],
    {duration:current?215:105,delay:current&&toggled?85:0,fill:'backwards',easing:settle})
   tween.onfinish=()=>{
    if(expanded?.animation!==tween)return
    if(current)reveal()
    else detachFolder()
   }
  }else if(!current)detachFolder()
  else if(animate)reveal()
 }
 const gap=4
 function iconScale(){
  const scale=model.scale/100
  const side=2*pitch-gap
  root.style.setProperty('--unit-t',Math.round(Math.max(19,side*.32)*scale)+'px')
  root.style.setProperty('--mini-t',(50*scale)+'%')
 }
 // Use the available width of the actual scroll area, including browser
 // zoom and scrollbar space. Opening a folder never feeds back into sizing.
 function measure(){
  const width=board.clientWidth
  availableWidth=width
  const gutter=Math.min(96,Math.max(28,innerWidth*.037))
  const cols=model.columns*2
  const target=model.auto?Math.min(102,Math.max(88,scroller.clientHeight*.105)):model.size
  const lane=n=>model.columns*(n+gap)-gap
  const fit=n=>(width+gutter)/(lane(n)+gutter)
  const compact=16
  const capacity=n=>Math.floor((width+compact)/(lane(n)+compact))
  const lanes=model.lanes||groups.length
  let count=Math.max(1,Math.min(lanes,capacity(target)))
  let w=Math.min(width,lane(target))
  if(model.auto){
   // Prefer another lane to unused margins, but keep targets comfortable.
   count=Math.max(1,Math.min(lanes,Math.round(fit(target)),capacity(78)))
   w=Math.min(lane(114),Math.max(lane(78),(width+gutter)/count-gutter),width)
  }
  board.style.setProperty('--lane-gap',Math.min(gutter,(width-count*w)/Math.max(1,count-1))+'px')
  pitch=(w+gap)/cols
  root.style.setProperty('--gap',gap+'px')
  root.style.setProperty('--cols',cols)
  root.style.setProperty('--step',(pitch-gap)+'px')
  iconScale()
  board.style.gridTemplateColumns='repeat('+count+','+w+'px)'
  return count
 }
 function laneOf(group,index,count){
  return (group.lane??index)%count
 }
 function reflow(){
  if(catalog)return
  const count=measure()
  if(count!==board.childElementCount){
   const sections=new Map(Array.from(board.querySelectorAll('.t-section'),el=>[el.group,el]))
   const columns=Array.from({length:count},()=>make('div','t-column',board))
   groups.forEach((group,i)=>columns[laneOf(group,i,count)].append(sections.get(group)))
   board.replaceChildren(...columns)
  }
  if(expanded){
   expanded.animation?.cancel()
   if(!path.length)detachFolder()
  }
 }
 previewSetting=(key,n)=>{
  if(model[key]===n)return
  model[key]=n
  if(key==='shade')previewShade(n)
  else if(key==='scale')iconScale()
  else if(key==='labelAlign')root.style.setProperty('--tile-label-align',n)
  else if(key==='labels')board.querySelectorAll('.t-pin:not(.t-widget)').forEach(updateName)
  else if(key==='listColumns'||key==='left'){if(catalog)layoutList()}
  else reflow()
 }
 function paint(count=measure()){
  if(catalog)return
  const top=scroller.scrollTop
  detachFolder()
  board.replaceChildren()
  // Stable lanes prevent other groups jumping sideways when a tile changes size.
  const columns=Array.from({length:count},()=>make('div','t-column',board))
  let selected
  for(const [index,g] of groups.entries()){
   const section=make('section','t-section',columns[laneOf(g,index,count)])
   section.group=g
   const head=make('div','t-head',section)
   const title=button(head,g.name||'命名分组',()=>rename(g,head),'t-header')
   make('span','',title).textContent=g.name||(editing?'命名分组':'')
   bindDrag(title,g)
   const grip=button(head,'移动分组',()=>rename(g,head),'t-grip')
   bindDrag(grip,g)
   const grid=make('div','t-grid',section)
   for(const p of g.pins){
    if(p.card){cardTile(grid,g,p);continue}
    const item=items.get(p.uid)
    const b=tile(grid,item,g,p)
    if(path[0]===item)selected=b
   }
  }
  cards.tick()
  if(selected)syncFolder(selected,false)
  if(!groups.length)action(columns[0],'固定网站','plus',()=>show(true)).className='t-new'
  scroller.scrollTop=top
 }
 function bindDrag(el,g,p){
  el.onpointerdown=e=>{
   if(!e.isPrimary||e.button!==0||dragging)return
   // Empty search tiles can be grabbed even in the middle. Keep native
   // selection on populated fields and let the submit button handle clicks.
   if(p?.card&&!editing&&e.target.closest('.t-query button,input:not(:placeholder-shown)'))return
   const touch=e.pointerType==='touch'
   const d=dragging={el,g,p,id:e.pointerId,x:e.clientX,y:e.clientY}
   if(touch&&!editing&&p)d.timer=setTimeout(()=>{
    if(dragging!==d)return
    d.hold=true
    menu(el,g,p)
   },420)
   el.setPointerCapture(d.id)
  }
 }
 function aim(d,x,y){
  d.ghost.style.transform='translate3d('+(x-d.dx)+'px,'+(y-d.dy)+'px,0)'
  const target=document.elementFromPoint(x,y)
  const section=target?.closest('.t-section')
  const tile=target?.closest('.t-pin')
  d.next=null
  d.dest=section?.group
  d.before=tile?.entry
  d.valid=scroller.contains(target)&&!d.source.contains(target)
  d.target?.classList.remove('t-target')
  d.target=d.valid&&d.before&&d.p?tile:null
  d.target?.classList.add('t-target')
  d.bar.hidden=!d.valid
  if(!d.valid){d.ghost.style.translate='';return}
  const columns=[...board.children]
  let lane=section?.parentElement
  if(!lane){
   // No full-width drop zone. Point at the end of the closest lane instead.
   const distance=el=>{
    const rect=el.getBoundingClientRect()
    return Math.abs(x-rect.left-rect.width/2)
   }
   lane=columns.reduce((best,col)=>distance(col)<distance(best)?col:best)
  }
  d.lane=columns.indexOf(lane)
  const box=lane.getBoundingClientRect()
  let top
  if(section)top=section.getBoundingClientRect().top
  else{
   // A gap in the lane inserts above the next group. Below the last group
   // the marker stays anchored to that lane, however far down the pointer goes.
   const next=[...lane.children].find(el=>el.getBoundingClientRect().bottom>y)
   if(next){
    const bounds=next.getBoundingClientRect()
    top=bounds.top
    if(y>=top)d.dest=next.group
    else d.next=next.group
   }else top=lane.childElementCount?box.bottom+parseFloat(getComputedStyle(lane).rowGap):box.top
  }
  d.bar.style.left=box.left+'px'
  d.bar.style.width=box.width+'px'
  const markerHeight=d.bar.offsetHeight
  top=Math.max(0,Math.min(top,innerHeight-markerHeight))
  d.bar.style.top=top+'px'
  if(!d.p){
   // Keep the floating title clear of the insertion strip without moving the hit target.
   const height=d.ghost.offsetHeight
   const above=top-height-9,below=top+markerHeight+9
   const grab=y-d.dy
   let floating=Math.max(0,Math.min(grab,innerHeight-height))
   if(floating>above&&floating<below){
    floating=above>=0&&(below+height>innerHeight||y<top+markerHeight)?above:below
   }
   d.ghost.style.translate='0 '+(floating-grab)+'px'
  }
 }
 root.onpointermove=e=>{
  const d=dragging
  if(!d||d.id!==e.pointerId)return
  const x=e.clientX,y=e.clientY
  if(!d.ghost){
   if(Math.hypot(d.x-x,d.y-y)<7)return
   clearTimeout(d.timer)
   if(e.pointerType==='touch'&&!editing&&d.p&&!d.hold)return cancel()
   dismiss()
   const src=d.source=d.p?d.el:d.el.closest('.t-section')
   const rect=(d.p?src:src.firstElementChild).getBoundingClientRect()
   d.dx=d.x-rect.left;d.dy=d.y-rect.top
   if(d.p){
    d.ghost=src.cloneNode(true)
    d.ghost.classList.add('t-ghost')
    root.append(d.ghost)
   }else{
    // Move only the header. The original grid remains in place for hit testing.
    d.ghost=make('div','t-ghost t-group-ghost',root)
    make('span','',d.ghost).textContent=d.g.name
    make('i','t-grip',d.ghost)
    if(motion())d.ghost.animate([{opacity:0,scale:'0.98 0.78'},{opacity:1,scale:'1'}],
     {duration:135,easing:settle})
   }
   d.ghost.style.width=rect.width+'px'
   d.ghost.style.height=rect.height+'px'
   d.ghost.inert=true
   src.classList.add('dragging')
   board.classList.add('t-moving')
   d.bar=make('div','t-drop-bar',root)
   d.bar.setAttribute('aria-hidden','true')
   d.scroll=setInterval(()=>{
    const delta=d.py<44?-14:d.py>innerHeight-44?14:0
    if(!delta)return
    scroller.scrollTop+=delta
    aim(d,d.px,d.py)
   },20)
  }
  d.px=x;d.py=y
  aim(d,x,y)
 }
 function cancel(){
  const d=dragging
  if(!d)return
  dragging=null
  clearTimeout(d.timer)
  clearInterval(d.scroll)
  d.target?.classList.remove('t-target')
  d.source?.classList.remove('dragging')
  d.ghost?.remove()
  d.bar?.remove()
  board.classList.remove('t-moving')
  if(d.el.hasPointerCapture(d.id))d.el.releasePointerCapture(d.id)
  if(d.ghost||d.hold)skip=true
 }
 root.onpointerup=e=>{
  const d=dragging
  if(!d||d.id!==e.pointerId)return
  if(d.ghost)aim(d,e.clientX,e.clientY)
  cancel()
  if(!d.ghost||!d.valid)return
  if(d.p){
   if(!d.dest||d.dest!==d.g&&d.g.pins.length===1)rememberLanes()
   move(d.g,d.p,d.dest,d.before,d.lane,d.next)
  }else if(d.dest!==d.g&&d.next!==d.g){
   rememberLanes()
   groups.splice(groups.indexOf(d.g),1)
   const next=d.dest||d.next
   d.g.lane=d.lane
   groups.splice(next?groups.indexOf(next):groups.length,0,d.g)
   save()
  }
 }
 root.onpointercancel=cancel
 root.onlostpointercapture=e=>{if(dragging?.id===e.pointerId)cancel()}
 window.addEventListener('blur',cancel,{signal})
 document.addEventListener('pointerdown',e=>{
  skip=false
  if(!pop.contains(e.target)&&!flyout?.contains(e.target))dismiss()
  if(!rail.contains(e.target)){root.classList.remove('expanded');expand.setAttribute('aria-expanded','false')}
 },{signal,capture:true})
 root.addEventListener('click',e=>{
  if(skip&&e.detail){e.preventDefault();e.stopImmediatePropagation()}
  skip=false
 },true)
 document.addEventListener('keydown',e=>{
  if(e.isComposing||document.querySelector('dialog[open],#deskMenu:not([hidden])'))return
  if(!alphabet.hidden){
   if(e.key==='Escape'){closeIndex();e.preventDefault()}
   else if(!e.ctrlKey&&!e.altKey&&!e.metaKey&&headings.has(e.key.toUpperCase())){
    closeIndex(e.key.toUpperCase())
    e.preventDefault()
   }
   return
  }
  if((e.key==='ContextMenu'||e.shiftKey&&e.key==='F10')&&root.contains(e.target)&&e.target.oncontextmenu){
   e.preventDefault()
   e.target.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))
   return
  }
  if(e.key==='/'&&!e.target.matches('input,textarea')&&!e.ctrlKey){e.preventDefault();dismiss();show(true)}
  if(e.key!=='Escape'||e.target.closest('.t-query'))return
  if(dragging)cancel()
  else if(flyout)closeFlyout(true)
  else if(!pop.hidden)dismiss(true)
  else if(catalog)show(false)
  else if(path.length)back()
  else if(editing)edit.click()
  else return
  e.preventDefault()
 },{signal,capture:true})
 const resize=new ResizeObserver(()=>{
  dismiss()
  if(dragging)cancel()
  if(catalog)return layoutList()
  reflow()
  updateLimit?.()
 })
 show(false)
 resize.observe(scroller)
 return ()=>{resize.disconnect();dismiss();cancel();detachFolder();previewSetting=null;availableWidth=null;planFolderGroups=null}
}
