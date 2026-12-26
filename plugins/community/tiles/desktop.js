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
// Coordinates are in small tiles (a medium tile covers 2 x 2). Automatic
// layouts and old saves need no coordinates. Explicit holes belong to the user.
function footprint(size,cols){
 const w=size==='s'?1:size==='m'?2:size==='full'?cols:4
 return {w,h:size==='s'?1:size==='l'?4:2}
}
function restoreCell(pin,raw){
 if(Number.isInteger(raw.x)&&raw.x>=0&&raw.x<8&&Number.isInteger(raw.y)&&raw.y>=0&&raw.y<65536){
  pin.x=raw.x;pin.y=raw.y
 }
 return pin
}
function tileLayout(pins,cols){
 const cells=new Map(),rows=[]
 function place(p,x,y,w,h){
  const mask=((1<<w)-1)<<x
  for(let i=y;i<y+h;i++)if(rows[i]&mask)return false
  for(let i=y;i<y+h;i++)rows[i]=(rows[i]||0)|mask
  cells.set(p,{x,y,w,h})
  return true
 }
 // Reserve positions first. An added bookmark must not take a saved spot.
 for(const p of pins)if(p.x!==undefined){
  const {w,h}=footprint(p.size,cols)
  if(p.x+w<=cols)place(p,p.x,p.y,w,h)
 }
 let x=0,y=0
 for(const p of pins)if(!cells.has(p)){
  const {w,h}=footprint(p.size,cols)
  while(true){
   if(x+w>cols){x=0;y++}
   if(place(p,x,y,w,h))break
   x++
  }
  x+=w
 }
 return cells
}
function overlaps(a,b){
 return a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h
}
// Remove only horizontal bands with no occupied cells. Track the bottom of
// the entire band, so a tall tile still protects every row it crosses.
function closeEmptyRows(cells){
 let bottom=0,removed=0,result=cells
 for(const [pin,r] of [...cells].sort((a,b)=>a[1].y-b[1].y)){
  if(r.y>bottom){
   if(result===cells)result=new Map(cells)
   removed+=r.y-bottom
  }
  bottom=Math.max(bottom,r.y+r.h)
  if(removed)result.set(pin,{...r,y:r.y-removed})
 }
 return result
}
// Try sliding only the colliding chains. A shallow push into a nearby hole
// wins over shifting a whole row. Downward movement is always available.
function makeRoom(base,pin,target,cols,insertRow=true){
 const result=new Map(base)
 result.set(pin,target)
 const tiles=[]
 let collision=false
 for(const [p,r] of base)if(p!==pin){
  tiles.push(p)
  if(overlaps(target,r))collision=true
 }
 if(!collision)return result
 let best=Infinity,solution
 function slide(axis,sign){
  const horizontal=axis==='x'
  const len=horizontal?'w':'h',cross=horizontal?'y':'x',breadth=horizontal?'h':'w'
  // Sweep from the dragged tile outwards. Track the furthest occupied
  // edge separately on every row/column so mixed-size chains stay disjoint.
  const edge=new Map(),shifted=new Map()
  const start=r=>sign>0?r[axis]:-r[axis]-r[len]
  function reserve(r,end){
   for(let i=r[cross];i<r[cross]+r[breadth];i++)edge.set(i,end)
  }
  reserve(target,start(target)+target[len])
  let cost=0
  tiles.sort((a,b)=>start(base.get(a))-start(base.get(b)))
  for(const p of tiles){
   const r=base.get(p),from=start(r)
   if(from+r[len]<=start(target))continue
   let to=from
   for(let i=r[cross];i<r[cross]+r[breadth];i++)to=Math.max(to,edge.get(i)??from)
   if(from===to)continue
   const pos=r[axis]+sign*(to-from)
   if(pos<0||horizontal&&pos+r.w>cols)return
   cost+=to-from+.25
   if(cost>=best)return
   shifted.set(p,{...r,[axis]:pos})
   reserve(r,to+r[len])
  }
  best=cost;solution=shifted
 }
 slide('x',1)
 slide('x',-1)
 // A crowded row with no sideways exit opens as a unit. Do not tear
 // through tall tiles or open a new row when simply resizing a pin.
 if(insertRow&&!solution){
  let occupied=0,clear=true
  for(const p of tiles){
   const r=base.get(p)
   if(r.y===target.y)occupied+=r.w
   if(r.y<target.y&&r.y+r.h>target.y)clear=false
  }
  if(clear&&occupied>=cols-2){
   for(const p of tiles){
    const r=base.get(p)
    if(r.y>=target.y)result.set(p,{...r,y:r.y+target.h})
   }
   return result
  }
 }
 slide('y',1)
 slide('y',-1)
 for(const [p,r] of solution)result.set(p,r)
 return result
}
function storeCells(group,cells){
 for(const p of group.pins){
  const {x,y}=cells.get(p)
  p.x=x;p.y=y
 }
 // Keyboard navigation follows the same reading order as the visible grid.
 group.pins.sort((a,b)=>a.y-b.y||a.x-b.x)
}
function positionTile(el,r,row=r.y){
 if(el.cellX!==r.x||el.cellW!==r.w){
  el.style.gridColumn=(r.x+1)+' / span '+r.w
  el.cellX=r.x;el.cellW=r.w
 }
 if(el.cellY!==row||el.cellH!==r.h){
  el.style.gridRow=(row+1)+' / span '+r.h
  el.cellY=row;el.cellH=r.h
 }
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
 const imported=Array.isArray(saved?.imported)?saved.imported.filter(id=>typeof id==='string'):[]
 const names=saved?.names&&typeof saved.names==='object'&&!Array.isArray(saved.names)?saved.names:undefined
 return {names,searchEngine:typeof saved?.searchEngine==='string'?saved.searchEngine:'',timeCard:saved?.timeCard==='off'?'off':cardStyle('timeCard',saved?.timeCard),searchCard:saved?.searchCard==='off'?'off':cardStyle('searchCard',saved?.searchCard),dissolved,imported,folders:Array.isArray(saved?.folders)?saved.folders:[],lanes:number('lanes',0,128,0),listColumns:number('listColumns',0,10,0),left:saved?.left===true,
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
 function group(title){
  make('h3','sectionTitle',host).textContent=title
  const surface=make('div','surface',host)
  surface.setAttribute('role','group')
  surface.setAttribute('aria-label',title)
  return surface
 }
 function setting(parent,label,tag='div'){
  const row=make(tag,'prefRow',parent)
  const title=make(tag==='label'?'span':'div','',row)
  make('b','',title).textContent=label
  return row
 }
 const panel=group('磁贴布局')
 function choice(label,key,values,changed,parent=panel){
  const row=setting(parent,label)
  const picker=make('select','',row)
  picker.setAttribute('aria-label',label)
  for(const [text,value] of values)picker.add(new Option(text,String(value)))
  picker.value=String(model[key])
  picker.onchange=()=>{
   const value=values[picker.selectedIndex]?.[1]
   if(value!==undefined&&change(JSON.stringify({...model,[key]:value}),{refresh:!changed})){
    model[key]=value
    changed?.(value)
    if(active&&key==='columns')updateLimit?.()
   }
   picker.value=String(model[key])
  }
  return row
 }
 function range(label,key,min,max,unit,initial){
  const row=make('div','prefRow t-range t-'+key,panel)
  const title=make('label','',row)
  make('b','',title).textContent=label
  title.style.marginRight='auto'
  const reset=initial===undefined?null:button(row,'恢复默认',()=>commit(initial),'soft rangeReset')
  if(reset){
   reset.type='button'
   reset.textContent='恢复默认'
   reset.title=label+'恢复为 '+initial+unit
  }
  const slider=make('input','',row)
  title.htmlFor=slider.id='tileRange-'+key
  slider.type='range'
  slider.min=min
  slider.max=max
  slider.setAttribute('aria-label',label)
  slider.style.cssText='margin:0;accent-color:var(--accent);width:var(--range-width,min(42%,248px));min-width:0'
  const value=make('output','',row)
  value.style.cssText='width:48px;text-align:right;font-variant-numeric:tabular-nums'
  const display=n=>{
   slider.value=n
   n=slider.valueAsNumber
   // Independent plugin: the native slider also works with older hosts.
   slider.classList.add('settingRange')
   slider.style.setProperty('--range-fill',100*(n-min)/Math.max(1,slider.max-min)+'%')
   value.textContent=n+unit
   slider.setAttribute('aria-valuetext',n+unit)
   if(reset)reset.disabled=n===initial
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
  slider.onchange=()=>commit(slider.valueAsNumber)
  function commit(n){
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

 const labels=make('input','',setting(panel,'显示磁贴名称','label'))
 labels.type='checkbox'
 labels.setAttribute('role','switch')
 labels.setAttribute('aria-label','显示磁贴名称')
 labels.checked=model.labels
 labels.onchange=()=>{
  const value=labels.checked
  if(change(JSON.stringify({...model,labels:value}),{refresh:false})){
   model.labels=value
   alignment.hidden=!value
   if(active)previewSetting?.('labels',value)
  }
  labels.checked=model.labels
 }
 const alignment=choice('名称对齐','labelAlign',[['靠左','left'],['居中','center']],value=>{
  if(active)previewSetting?.('labelAlign',value)
 })
 alignment.hidden=!model.labels
 range('桌面遮罩','shade',0,100,'%',defaultShade)
 const cards=group('卡片')
 for(const [key,label] of [['timeCard','时间卡片'],['searchCard','搜索卡片']]){
  const row=setting(cards,label)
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
  const row=setting(panel,'手机桌面文件夹')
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
 const options=group('全部网站')
 const line=setting(options,'每行网站')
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
 if(!active)button(host,'使用磁贴桌面',select,'soft t-activate').textContent='使用磁贴桌面'
}
function render({root,tree,sites,imported=[],drawIcon,open,change,data,icon,signal,preferences,motion,clock,webSearch}){
 root.classList.add('tileHome')
 const items=new Map()
 function index(item){
  items.set(item.uid,item)
  item.items?.forEach(index)
 }
 tree.forEach(page=>page.items.forEach(index))
 const model=readData(data),groups=[]
 // Only auto-pin newly imported IDs. A user who deliberately unpinned an
 // older bookmark must not get it back on every reload or browser edit.
 const previous=new Set(model.imported),incoming=new Set(imported.filter(id=>!previous.has(id)))
 const linked=new Set(imported)
 // Pinned folders remember their own membership and order. Resolve every leaf
 // against today's catalog so renames are live and deleted URLs cannot return.
 const seen=new Set(),folderCells=new Map(),carriedMarks=new WeakMap()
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
  const live=items.get(ref.uid)
  const children=ref.items.map(x=>restoreFolder(x,depth+1)).filter(Boolean)
  // A removed bookmark folder can still hold pins added only in Tiles.
  // Keep it locally while any of those sites survives in the catalog.
  if(previous.has(ref.uid)&&!live&&!children.length)return
  if(live)for(const item of live.items)if(incoming.has(item.uid)&&!seen.has(item.uid))children.push(item)
  const folder={uid:ref.uid,name:linked.has(ref.uid)?live.name:ref.name.slice(0,256),items:children}
  if(Array.isArray(ref.cells)){
   const saved=new Map()
   for(const c of ref.cells)if(typeof c?.uid==='string'&&items.has(c.uid)){
    const cell=restoreCell({uid:c.uid},c)
    if(cell.x!==undefined)saved.set(cell.uid,cell)
   }
   if(saved.size)folderCells.set(folder.uid,saved)
  }
  items.set(ref.uid,folder)
  return folder
 }
 // A website pinned again from All sites can belong to a second independent
 // tile folder. Deduplicate within each folder tree, never across both.
 for(const folder of model.folders){
  seen.clear()
  restoreFolder(folder,1)
 }
 // Local captions follow the item through moves, folder merges and splits.
 // A blank override goes back to following the original site's live title.
 const names=new Map(Object.entries(model.names||{}).filter(([uid,name])=>
  items.has(uid)&&typeof name==='string'&&name.trim()&&name.length<=256))
 model.names=names.size?Object.fromEntries(names):undefined
 const tileName=item=>names.get(item.uid)||item.name
 function folderRef(item){
  if(!item.items)return item.uid
  const ref={uid:item.uid,name:item.name,items:item.items.map(folderRef)}
  const cells=folderCells.get(item.uid)
  if(cells?.size)ref.cells=[...cells.values()]
  return ref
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
     pins.push(restoreCell(widget,p))
     placed.add(p.card)
     continue
    }
    if(!items.has(p?.uid)||fixed.has(p.uid))continue
    fixed.add(p.uid)
    pins.push(restoreCell({uid:p.uid,size:typeof p.size==='string'&&Object.hasOwn(sizes,p.size)?p.size:'m'},p))
   }
   const origin=items.get(g.sourceFolder)
   if(origin?.items)for(const item of origin.items)if(!item.items&&incoming.has(item.uid)&&!fixed.has(item.uid)){
    pins.push(pin(item.uid))
    fixed.add(item.uid)
   }
   if(pins.length){
    const group={name:typeof g.name==='string'?g.name.slice(0,256):'',pins}
    if(origin?.items){
     group.sourceFolder=origin.uid
     if(group.name===g.sourceTitle)group.name=origin.name
     group.sourceTitle=origin.name
    }
    if(Number.isInteger(g.lane)&&g.lane>=0)group.lane=g.lane
    groups.push(group)
   }
  }
  for(const page of tree)for(const item of page.items)if(incoming.has(item.uid)&&!fixed.has(item.uid)){
   let group=groups.at(-1)
   if(!group||group.pins.length>=model.columns*3||group.sourceFolder){
    group={name:'',pins:[]}
    groups.push(group)
   }
   group.pins.push(pin(item.uid))
   fixed.add(item.uid)
  }
 }else{
  for(const page of tree){
   const max=model.columns*3
   const step=Math.max(1,Math.ceil(page.items.length/Math.max(1,Math.ceil(page.items.length/max))))
   for(let start=0;start<page.items.length;start+=step){
    const batch=page.items.slice(start,start+step)
    // Keep a run of folders separate from the following links on a long
    // page. The starter page then fills three lanes and research a fourth.
    const boundary=start&&batch.findIndex(item=>!item.items)
    const parts=boundary>=2&&batch.length-boundary>=2?[batch.slice(0,boundary),batch.slice(boundary)]:[batch]
    for(const part of parts)groups.push({name:start?'':page.name||'',pins:part.map(item=>pin(item.uid))})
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
  JSON.stringify(model.groups)!==JSON.stringify(groups)||JSON.stringify(model.folders)!==JSON.stringify(folders)||
  incoming.size>0||previous.size!==linked.size
 model.imported=imported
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
    pins.push({uid:site.uid,size:pinned.get(site.uid)?.size||'m'})
    moved.add(site.uid)
   }
   if(pins.length)named.push({name:folder.name,pins,...(linked.has(folder.uid)?{sourceFolder:folder.uid,sourceTitle:folder.name}:{})})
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
 // Opening Start expands around the screen center. Switching between the
 // two views within Start uses a separate bottom-up entrance.
 const entering=new Set()
 function stopEntrance(){
  for(const animation of entering)animation.cancel()
  entering.clear()
 }
 function enterView(opening=false){
  const view=(opening?root:scroller).getBoundingClientRect(),visible=[]
  if(!view.height)return
  function queue(el){
   const r=el.getBoundingClientRect()
   if(r.top>=view.bottom)return false
   if(r.bottom>view.top){
    const row=Math.max(0,Math.min(1,(r.top+r.height/2-view.top)/view.height))
    visible.push([el,row,r])
   }
   return true
  }
  // Skip whole off-screen sections and stop reading long bookmark lists
  // after their last visible row. Tiles can be out of order within a grid.
  if(catalog){
   queue(tools)
   if(!results.childElementCount)queue(results)
   for(const section of results.children){
    if(!queue(section.firstElementChild))break
    for(const row of section.lastElementChild.children)if(!queue(row))break
   }
  }else for(const column of board.children)for(const section of column.children){
   if(!section.group){queue(section);continue}
   if(!queue(section.firstElementChild))break
   for(const pin of section.lastElementChild.children)queue(pin)
  }
  // Fade in quickly while the last few pixels continue to settle.
  const frames=[
   {offset:0,transform:'translateY(40px)',easing:'cubic-bezier(.1,.9,.44,.98)'},
   {offset:0,opacity:0,easing:'cubic-bezier(0,0,.28,1)'},
   {offset:110/300,opacity:1},
   {offset:1,opacity:1,transform:'none'}
  ]
  for(const [el,row,r] of visible){
   let animation
   if(opening){
    // Use the same pivot for every tile. Lower rows have a head start,
    // so the bottom settles first without moving the rail or wallpaper.
    const origin=(view.left+view.width/2-r.left)+'px '+(view.top+view.height/2-r.top)+'px'
    animation=el.animate([
     {offset:0,transformOrigin:origin,transform:'scale(.937)',easing:'cubic-bezier(.215,.777,.395,.964)'},
     {offset:0,opacity:.45,easing:'cubic-bezier(.33,.66,.67,1)'},
     {offset:44/334,opacity:1},
     {offset:1,opacity:1,transformOrigin:origin,transform:'none'}
    ],{duration:334,delay:-125*row,fill:'backwards'})
   }else animation=el.animate(frames,{duration:300,delay:60*row,fill:'backwards'})
   entering.add(animation)
   animation.onfinish=()=>entering.delete(animation)
  }
 }
 function enter(){
  stopEntrance()
  if(!catalog&&motion())enterView(true)
 }
 // Keep the real surface until the last frame. A second activation reverses
 // the same two effects and preserves the scroll position and open folder.
 let outgoing
 function clearExit(){
  if(!outgoing)return
  for(const a of outgoing)a.cancel()
  outgoing=null
  root.inert=false
 }
 function leave(){
  if(document.hidden||!motion())return
  if(!outgoing){
   dismiss()
   for(const a of entering)a.pause()
   const surface=alphabet.hidden?scroller:alphabet
   const view=root.getBoundingClientRect(),r=surface.getBoundingClientRect()
   const origin=(view.left+view.width/2-r.left)+'px '+(view.top+view.height/2-r.top)+'px'
   const timing={duration:110,fill:'both'}
   outgoing=[
    root.animate([{opacity:1},{opacity:.98,offset:.22},{opacity:0}],timing),
    surface.animate([{transformOrigin:origin,transform:'none'},
     {transformOrigin:origin,transform:'scale(.967)'}],{...timing,easing:'cubic-bezier(.4,0,.84,.52)'})
   ]
  }else for(const a of outgoing){a.playbackRate=1;a.play()}
  root.inert=true
  return outgoing[0].finished.catch(()=>{})
 }
 function reopen(){
  if(!outgoing)return false
  root.inert=false
  for(const a of entering)a.play()
  const [fade]=outgoing
  if(!fade.currentTime)clearExit()
  else{
   for(const a of outgoing){a.playbackRate=-1;a.play()}
   fade.finished.then(()=>{
    if(outgoing?.[0]===fade&&fade.playbackRate<0)clearExit()
   },()=>{})
  }
  return true
 }
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&outgoing)for(const a of outgoing)a.finish()
 },{signal})
 scroller.addEventListener('pointerdown',stopEntrance,{capture:true})
 scroller.addEventListener('scroll',()=>{dismiss();root.querySelector('.t-pin-name')?.blur();if(scroller.scrollTop)stopEntrance()})
 signal.addEventListener('abort',stopEntrance,{once:true})
 window.addEventListener('blur',()=>dismiss(),{signal})
 function show(on){
  const switching=on!==catalog
  stopEntrance()
  if(dragging)cancel()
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
  if(switching&&motion())enterView()
 }
 function save(keepFolder=false,rollback){
  if(!groups.length)model.lanes=0
  const folders=pinnedFolders(groups)
  const saved=change(JSON.stringify({...model,folders}))
  if(!saved){
   rollback?.()
   groups.splice(0,groups.length,...JSON.parse(committed))
   model.lanes=savedLanes
  }else{
   committed=JSON.stringify(groups)
   model.folders=folders
   savedLanes=model.lanes
  }
  if(!keepFolder)path=[]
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
  const cells=tileLayout(g.pins,model.columns*2)
  cells.delete(entry)
  g.pins.splice(g.pins.indexOf(entry),1)
  if(!g.pins.length)groups.splice(groups.indexOf(g),1)
  else storeCells(g,closeEmptyRows(cells))
 }
 function dissolve(item,g,p){
  if(!p){
   // Preserve the open parent, including its scroll position.
   const next=[...model.dissolved,item.uid]
   if(!change(JSON.stringify({...model,dissolved:next})))return
   model.dissolved=next
   dissolved.add(item.uid)
   if(expanded)expanded.trigger.refreshPreview=true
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
 // Preserve the logical lanes even when the window temporarily folds them
 // into one column. Dropping a tile must never renumber unrelated columns.
 function rememberLanes(){
  if(!model.lanes)model.lanes=Math.min(128,Math.max(groups.length,board.childElementCount))
  groups.forEach((g,i)=>{g.lane??=i%model.lanes})
 }
 function moveToGroup(source,entry,dest,cells,lane,next){
  if(source!==dest){
   if(!dest||source.pins.length===1)rememberLanes()
   const name=source.pins.length===1?source.name:''
   unpin(source,entry)
   if(!dest){
    dest={name,pins:[],lane}
    const index=groups.indexOf(next)
    groups.splice(index<0?groups.length:index,0,dest)
   }
   dest.pins.push(entry)
  }
  storeCells(dest,cells)
  return save(expanded&&expanded.trigger.entry!==entry)?dest:null
 }
 function joinFolder(source,entry,target){
  const site=items.get(entry.uid),other=items.get(target.uid)
  if(!site||site.items||!other||entry===target)return false
  const existing=!!other.items
  const children=existing?[...other.items]:[other]
  if(!children.some(child=>child.uid===site.uid))children.push(site)
  const folder=existing?{...other,items:children}:{
   uid:'tile-folder-'+(crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')),
   name:'文件夹',items:children
  }
  if(source.pins.length===1)rememberLanes()
  unpin(source,entry)
  // Replace the target in its own cell. Neither bookmark tree is writable.
  items.set(folder.uid,folder)
  target.uid=folder.uid
  const saved=save(false,()=>{
   if(existing)items.set(other.uid,other)
   else items.delete(folder.uid)
  })
  // Expand only after persistence has succeeded. The preview is already at
  // the destination and becomes the trigger for the inline folder.
  if(saved&&!signal.aborted){
   const trigger=[...board.querySelectorAll('.t-pin[aria-expanded]')].find(el=>el.entry===target)
   if(trigger){path=[folder];syncFolder(trigger)}
  }
  return saved
 }
 function splitGroup(g,p){
  const cell={x:0,y:0,...footprint(p.size,model.columns*2)}
  const lane=laneOf(g,groups.indexOf(g),model.lanes||board.childElementCount)
  moveToGroup(g,p,null,new Map([[p,cell]]),lane)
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
  stopEntrance()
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
 search.oninput=()=>{stopEntrance();scroller.scrollTop=0;renderList()}
 function editName(input,owner,initial,commit){
  input.maxLength=256;input.value=initial
  let cancel=false
  input.onkeydown=e=>{
   e.stopPropagation()
   if(e.isComposing||e.keyCode===229)return
   if(e.key==='Enter'||e.key==='Escape'){
    e.preventDefault()
    cancel=e.key==='Escape'
    input.blur()
    owner.focus({preventScroll:true})
   }
  }
  input.onblur=()=>{
   if(signal.aborted||!input.isConnected)return
   input.remove()
   owner.hidden=false
   if(!cancel&&input.value!==initial)commit(input.value.trim())
  }
  input.focus({preventScroll:true})
  input.select()
 }
 function rename(g,head){
  if(head.querySelector('input'))return
  const title=head.firstElementChild
  const input=document.createElement('input')
  input.setAttribute('aria-label','分组名称')
  head.insertBefore(input,head.lastElementChild)
  title.hidden=true
  editName(input,title,g.name,name=>{
   // Keep the board alive. The same click may start another edit or drag.
   const previous=g.name
   if(name===previous)return
   g.name=name
   if(change(JSON.stringify(model)))committed=JSON.stringify(groups)
   else g.name=previous
   title.setAttribute('aria-label',title.title=g.name||'命名组')
   title.firstChild.textContent=g.name||(editing?'命名组':'')
  })
 }
 function renameTile(b,item){
  const input=make('input','t-pin-name',root)
  input.setAttribute('aria-label','磁贴名称')
  input.placeholder=item.name
  input.title='留空恢复原名称'
  const rect=b.getBoundingClientRect()
  input.style.left=Math.max(4,Math.min(rect.left,innerWidth-input.offsetWidth-4))+'px'
  input.style.top=Math.max(4,Math.min(rect.bottom,innerHeight-4)-input.offsetHeight)+'px'
  editName(input,b,tileName(item),name=>setCaption(item,name))
 }
 function setCaption(item,name){
  const next=new Map(names)
  if(!name||name===item.name)next.delete(item.uid)
  else next.set(item.uid,name)
  const values=next.size?Object.fromEntries(next):undefined
  if(!change(JSON.stringify({...model,names:values})))return
  model.names=values
  if(next.has(item.uid))names.set(item.uid,name)
  else names.delete(item.uid)
  for(const el of board.querySelectorAll('.t-pin'))if(el.site?.uid===item.uid){
   el.setAttribute('aria-label',el.title=tileName(el.site))
   updateName(el)
  }
  if(expanded&&path.length===1&&path[0].uid===item.uid)
   folderHeading(expanded.panel.firstElementChild,item)
 }
 function unnamed(item){
  return item.uid.startsWith('tile-folder-')&&item.name==='文件夹'&&!names.has(item.uid)
 }
 function folderHeading(header,item){
  const name=unnamed(item)?'命名文件夹':tileName(item)
  header.textContent=name
  header.setAttribute('aria-label',name)
  header.title='重命名文件夹'
 }
 function renameFolder(header,item){
  const field=document.createElement('input')
  field.className='t-folder-name'
  field.setAttribute('aria-label','文件夹名称')
  field.placeholder=unnamed(item)?'命名文件夹':item.name
  header.after(field)
  header.hidden=true
  editName(field,header,unnamed(item)?'':tileName(item),name=>setCaption(item,name))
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
  if(b.classList.contains('t-pin'))action(pop,'重命名','edit',()=>renameTile(b,site))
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
   action(pop,'重命名','edit',()=>renameTile(b,site))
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
     resizePin(g,p,b,size)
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
  if(!p.card)action(pop,'重命名','edit',()=>renameTile(b,item))
  action(pop,'移到新分组','plus',()=>splitGroup(g,p))
  present(b,e)
 }
 function bindPin(b,g,p){
  b.dataset.size=p.size
  b.group=g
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
   if(editing)return menu(b,b.group,p)
   if(!spec.interactive)return spec.activate?spec.activate(b):cards.previewStyles(p)
   if(e.target.closest('input,select,button'))return
   const field=b.querySelector('input')
   if(field.offsetWidth)field.focus()
   else cards.openSearch(p)
  }
  bindPin(b,g,p)
  b.cardStyle=p.style
  return b
 }
 function updateName(b){
  const label=b.querySelector('.t-label')
  if(!model.labels||b.dataset.size==='s'){label?.remove();return}
  const text=label||make('span','t-label',b)
  text.textContent=b.getAttribute('aria-label')
 }
 function tile(grid,item,g,p,prepared){
  const folder=!!item.items
  const b=button(grid,tileName(item),()=>{
   if(editing&&p)return menu(b,b.group,p)
   if(!folder)return open(item.uid)
   if(p)path=path[0]===item?[]:[item]
   else path.push(item)
   syncFolder(p?b:expanded.trigger)
  },'t-pin')
  b.site=item
  if(p&&carriedMarks.has(p)){
   prepared=carriedMarks.get(p)
   carriedMarks.delete(p)
  }
  if(prepared)b.append(prepared)
  else mark(b,item)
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
  // Keep a concurrent board slide alive when the folder is toggled mid-move.
  for(const child of trigger.querySelectorAll('.is-folder,.t-fold,.t-label'))
   for(const a of child.getAnimations())a.cancel()
 }
 function foldMotion(trigger,panel,opening){
  const preview=trigger.querySelector('.is-folder')
  const label=trigger.querySelector('.t-label')
  if(!opening){
   preview.animate([{transform:'translateY(46%)',opacity:0},{transform:'none',opacity:1}],
    {duration:205,easing:settle})
   label?.animate([{opacity:0},{opacity:1}],{duration:120,delay:55,fill:'backwards',easing:settle})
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
   const cell=panel.lastElementChild.cells?.get(pins[i].entry)
   const col=cell?cell.x/2:i%cols
   const delay=92+(cols-1-col)*14
   if(cell?cell.y<2:i<cols)drop(pins[i],'calc(-100% - 36px)',delay,206)
   else pins[i].animate([{opacity:0,transform:'translateY(-30%)'},{opacity:1,transform:'none'}],
    {duration:180,delay:delay+36,fill:'backwards',easing:settle})
  }
  drop(panel.firstElementChild,'-100%',218,135)
  drop(trigger.querySelector('.t-fold'),'-120%',240,130)
 }
 function positionGrid(grid,cells=grid.cells,source){
  let row=Infinity
  if(expanded?.grid===grid){
   // Keep a real track below the folder even during collision previews.
   // A large tile can bridge the cut into another row with a second tall tile.
   const {trigger,panel}=expanded
   const slot=(trigger===source?grid.cells:cells).get(trigger.entry)
   row=slot.y+slot.h
   for(const r of [...cells.values()].sort((a,b)=>a.y-b.y)){
    if(r.y>=row)break
    row=Math.max(row,r.y+r.h)
   }
   grid.style.gridTemplateRows='repeat('+row+',var(--step)) auto'
   panel.style.gridRow=String(row+1)
  }
  for(const el of grid.children)if(el.entry&&el!==source){
   const r=cells.get(el.entry)
   positionTile(el,r,r.y+(r.y>=row?1:0))
  }
  return row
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
  positionGrid(grid)
 }
 function back(){
  path.pop()
  syncFolder(expanded.trigger)
 }
 // The folder view owns its coordinates, even for a read-only bookmark tree.
 // Temporary entries keep drag previews out of the saved top-level groups.
 function layoutFolder(grid,folder){
  const saved=folderCells.get(folder.uid)
  const buttons=[...grid.children]
  for(const b of buttons){
   const uid=b.site.uid
   const entry=b.entry=restoreCell(pin(uid),saved?.get(uid)||{})
   if(!b.site.items)bindDrag(b,expanded.trigger.group,entry,grid)
  }
  grid.cells=closeEmptyRows(tileLayout(buttons.map(b=>b.entry),model.columns*2))
  positionGrid(grid)
  if(saved)arrange(grid,buttons.sort((a,b)=>a.cellY-b.cellY||a.cellX-b.cellX))
 }
 function syncFolder(trigger,animate=true){
  const top=scroller.scrollTop
  if(expanded&&expanded.trigger!==trigger)detachFolder()
  if(!expanded){
   if(!path.length)return
   const grid=trigger.parentElement
   const panel=make('div','t-content',grid)
   trigger.after(panel)
   expanded={grid,trigger,panel}
   positionGrid(grid)
  }
  const {panel,animation}=expanded
  const before=panel.getBoundingClientRect().height
  const opacity=animation?Number(getComputedStyle(panel).opacity):1
  animation?.cancel()
  const current=path.at(-1)
  const toggled=(trigger.getAttribute('aria-expanded')==='true')!==!!current
  const moving=animate&&motion()
  if(toggled)stopFold(trigger)
  trigger.setAttribute('aria-expanded',String(!!current))
  if(current){
   panel.replaceChildren()
   if(path.length>1){
    const close=button(panel,tileName(current),back,'t-header')
    close.innerHTML=icon('left')
    close.append(tileName(current))
   }else{
    const title=button(panel,'命名文件夹',()=>renameFolder(title,current),'t-header')
    folderHeading(title,current)
   }
   const nested=make('div','t-grid',panel)
   for(const child of children(current))tile(nested,child)
   layoutFolder(nested,current)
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
    [{height:before+'px',opacity},{height:after+'px',opacity:current?1:0}],
    {duration:current?215:155,delay:current&&toggled&&before===0?65:0,fill:'both',easing:settle})
   tween.onfinish=()=>{
    if(expanded?.animation!==tween)return
    expanded.animation=null
    tween.cancel()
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
 function laneMetrics(lanes=model.lanes||groups.length){
  const width=board.clientWidth
  availableWidth=width
  const gutter=Math.min(96,Math.max(28,innerWidth*.037))
  // The number of lanes depends only on usable width. A bookmarks bar or
  // changing window height must never reshuffle the horizontal layout.
  const target=model.auto?96:model.size
  const lane=n=>model.columns*(n+gap)-gap
  const fit=n=>(width+gutter)/(lane(n)+gutter)
  const compact=16
  const capacity=n=>Math.floor((width+compact)/(lane(n)+compact))
  let count=Math.max(1,Math.min(lanes,capacity(target)))
  let w=Math.min(width,lane(target))
  if(model.auto){
   // Prefer another lane to unused margins, but keep targets comfortable.
   count=Math.max(1,Math.min(lanes,Math.round(fit(target)),capacity(78)))
   w=Math.min(lane(114),Math.max(lane(78),(width+gutter)/count-gutter),width)
  }
  const space=Math.min(gutter,(width-count*w)/Math.max(1,count-1))
  return {count,width,w,space}
 }
 function measure({count,w,space}=laneMetrics()){
  const cols=model.columns*2
  board.style.setProperty('--lane-gap',space+'px')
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
   board.querySelector('.t-head input,.t-folder-name')?.blur()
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
 // Reorder only the children that moved. Recreating the whole board on a
 // drop would put every asynchronous site icon back into its loading state.
 function arrange(parent,nodes){
  let next=parent.firstElementChild
  for(const el of nodes){
   if(next===el)next=next.nextElementSibling
   else parent.insertBefore(el,next)
  }
  while(next){
   const after=next.nextElementSibling
   next.remove()
   next=after
  }
 }
 function newSection(g,column){
  const section=make('section','t-section',column)
  section.group=g
  const head=make('div','t-head',section)
  const title=button(head,g.name||'命名组',()=>rename(g,head),'t-header')
  make('span','',title)
  const grip=button(head,'移动分组',()=>rename(g,head),'t-grip')
  for(const el of [title,grip]){
   bindDrag(el,g)
   el.setAttribute('aria-haspopup','menu')
   el.oncontextmenu=e=>{
    e.preventDefault()
    if(dragging)return
    dismiss()
    action(pop,'重命名','edit',()=>rename(g,head))
    present(el,e)
   }
  }
  make('div','t-grid',section)
  return section
 }
 function paint(count=measure()){
  if(catalog)return
  const top=scroller.scrollTop
  detachFolder()
  const sections=new Map(),pins=new Map()
  for(const section of board.querySelectorAll('.t-section')){
   sections.set(section.group,section)
   for(const el of section.lastElementChild.children)if(el.entry)pins.set(el.entry,el)
  }
  // Stable lanes prevent other groups jumping sideways when a tile changes size.
  const columns=Array.from({length:count},(_,i)=>board.children[i]||make('div','t-column',board))
  const lanes=columns.map(()=>[])
  let selected
  for(const [index,g] of groups.entries()){
   const lane=laneOf(g,index,count)
   const section=sections.get(g)||newSection(g,columns[lane])
   lanes[lane].push(section)
   const title=section.firstElementChild.firstElementChild.firstElementChild
   const name=g.name||(editing?'命名组':'')
   if(title.textContent!==name)title.textContent=name
   const grid=section.lastElementChild,buttons=[]
   grid.cells=closeEmptyRows(tileLayout(g.pins,model.columns*2))
   for(const p of g.pins){
    const item=items.get(p.uid)
    let b=pins.get(p)
    if(!b||b.site!==item||b.refreshPreview||p.card&&b.cardStyle!==p.style)
     b=p.card?cardTile(grid,g,p):tile(grid,item,g,p,b?.folderPreview)
    else{
     if(b.group!==g)bindPin(b,g,p)
     if(b.dataset.size!==p.size){
      b.dataset.size=p.size
      if(!p.card)updateName(b)
     }
    }
    buttons.push(b)
    if(item&&path[0]===item)selected=b
   }
   arrange(grid,buttons)
   positionGrid(grid)
  }
  for(const [i,column] of columns.entries())arrange(column,lanes[i])
  arrange(board,columns)
  cards.tick()
  if(selected)syncFolder(selected,false)
  if(!groups.length)action(columns[0],'固定网站','plus',()=>show(true)).className='t-new'
  scroller.scrollTop=top
 }
 // Track the actual on-screen positions, including unfinished slides. A
 // new preview can interrupt an old one without snapping back for a frame.
 function watchedPins(section,watch){
  const grid=section.lastElementChild
  if(expanded?.grid===grid&&watch.has(expanded.panel.lastElementChild))
   return [...grid.children,...expanded.panel.lastElementChild.children]
  return grid.children
 }
 function positions(watch){
  if(!motion())return
  const boxes=new Map()
  for(const section of board.querySelectorAll('.t-section')){
   if(section.classList.contains('dragging'))continue
   const r=section.getBoundingClientRect()
   boxes.set(section.group,r)
   if(watch.has(section.group)){
    for(const b of watchedPins(section,watch))if(b.entry)boxes.set(b.entry,b.getBoundingClientRect())
   }
  }
  return boxes
 }
 // A 130px shift in the reference travels ~55px in the first 42ms,
 // ~91px at 83ms, and then eases into the remaining distance.
 const drift={duration:300,easing:'cubic-bezier(.2,.65,.3,1)'}
 function slideFrom(boxes,watch){
  if(!boxes)return
  const sections=board.querySelectorAll('.t-section')
  // Horizontal movement in an open row must not repeatedly restart the
  // animation moving the next group down. Compare positions without transforms.
  const continuing=new Set(),cancel=[]
  function inspect(el){
   const a=el.slide
   if(!a||a.playState==='idle'||a.playState==='finished')return
   if(a.parent===el.parentElement&&a.left===el.offsetLeft&&a.top===el.offsetTop&&
      a.column===el.parentElement.offsetLeft)continuing.add(el)
   else cancel.push(a)
  }
  for(const section of sections){
   inspect(section)
   if(watch.has(section.group))for(const b of watchedPins(section,watch))inspect(b)
  }
  for(const a of cancel)a.cancel()
  // A section absorbs the movement of its whole column. Animate only
  // each pin's remaining offset inside that section. Batch reads and writes.
  const moves=[]
  function move(el,x,y){
   if(Math.abs(x)<.5&&Math.abs(y)<.5)return
   moves.push([el,x,y,{parent:el.parentElement,left:el.offsetLeft,top:el.offsetTop,column:el.parentElement.offsetLeft}])
  }
  for(const section of sections){
   const r=section.getBoundingClientRect(),prev=boxes.get(section.group)
   const dx=prev?prev.x-r.x:0,dy=prev?prev.y-r.y:0
   if(prev&&!continuing.has(section))move(section,dx,dy)
   if(!watch.has(section.group))continue
   for(const b of watchedPins(section,watch)){
    const from=boxes.get(b.entry)
    if(!from||continuing.has(b)||b.classList.contains('dragging'))continue
    const to=b.getBoundingClientRect()
    move(b,from.x-to.x-dx,from.y-to.y-dy)
   }
  }
  for(const [el,x,y,layout] of moves){
   const a=el.animate([{translate:x+'px '+y+'px'},{translate:'0 0'}],drift)
   el.slide=Object.assign(a,layout)
   a.onfinish=a.oncancel=()=>{if(el.slide===a)el.slide=null}
  }
 }
 function resizePin(g,p,b,size){
  const grid=b.parentElement,cols=model.columns*2
  const watch=new Set([g]),before=positions(watch)
  const slot=grid.cells.get(p),span=footprint(size,cols)
  const target={x:Math.min(slot.x,cols-span.w),y:slot.y,...span}
  p.size=size
  storeCells(g,closeEmptyRows(makeRoom(grid.cells,p,target,cols,false)))
  save()
  slideFrom(before,watch)
  for(const el of board.querySelectorAll('.t-pin'))if(el.entry===p){
   el.focus({preventScroll:true})
   if(before){
    const a=before.get(p),r=el.getBoundingClientRect()
    el.animate([{transformOrigin:'0 0',scale:(a.width/r.width)+' '+(a.height/r.height)},{transformOrigin:'0 0',scale:'1'}],
     {duration:180,easing:settle})
   }
  }
 }
 function bindDrag(el,g,p,nested){
  el.onpointerdown=e=>{
   if(!e.isPrimary||e.button!==0||dragging)return
   // Empty search tiles can be grabbed even in the middle. Keep native
   // selection on populated fields and let the submit button handle clicks.
   if(p?.card&&!editing&&e.target.closest('.t-query button,input:not(:placeholder-shown)'))return
   const touch=e.pointerType==='touch'
   const d=dragging={el,g,p,id:e.pointerId,x:e.clientX,y:e.clientY}
   if(nested)d.inner={grid:nested,folder:path.at(-1),trigger:expanded.trigger}
   if(touch&&!editing&&p)d.timer=setTimeout(()=>{
    if(dragging!==d)return
    d.hold=true
    if(nested)siteMenu(el,el.site)
    else menu(el,g,p)
   },420)
   el.setPointerCapture(d.id)
  }
 }
 // Measure once, with the lifted group collapsed. Hit testing follows this
 // map, not animated elements moving back and forth under the pointer.
 function measureDrop(d){
  const scroll=scroller.scrollTop
  d.bounds=scroller.getBoundingClientRect()
  d.lanes=[...board.children].map((column,index)=>{
   const {x,y,width}=column.getBoundingClientRect()
   const slots=[]
   for(const section of column.children){
    if(section===d.source)continue
    const grid=section.lastElementChild
    const rect=grid.getBoundingClientRect()
    const panel=expanded?.grid===grid?expanded.panel.getBoundingClientRect():null
    const fold=panel&&{top:panel.top+scroll,bottom:panel.bottom+scroll,height:panel.height+gap}
    const rows=Math.round((rect.height+gap-(fold?.height||0))/pitch)
    const targets=d.p&&!d.inner&&!d.p.card&&!d.source.site?.items?
     [...grid.children].filter(b=>b.site&&b!==d.source):[]
    slots.push({section,grid,top:rect.top+scroll,bottom:rect.bottom+scroll,fold,rows,targets})
   }
   return {column,index,x,width,top:y+scroll,slots}
  })
  const count=d.lanes.length
  const more=laneMetrics(count+1)
  d.pitch=pitch
  if(d.inner){
   const inner=d.inner,rect=inner.grid.getBoundingClientRect()
   inner.lane=d.lanes.find(l=>l.column.contains(inner.grid))
   inner.top=rect.top+scroll;inner.bottom=rect.bottom+scroll
   inner.rows=Math.round((rect.height+gap)/pitch)
   // A new row is useful only if the previous row would still contain a tile.
   inner.extend=[...inner.grid.cells].some(([p,r])=>p!==d.p&&r.y+r.h===inner.rows)
  }
  if(more.count<=count||count>=128)return
  const {w,space,width}=more
  const origin=board.getBoundingClientRect().left+(width-more.count*w-count*space)/2
  d.edges=[0,count].map(index=>{
   const column=document.createElement('div')
   column.className='t-column'
   return {index,column,extra:more,x:origin+index*(w+space),width:w,slots:[]}
  })
 }
 function closestLane(d,x){
  if(d.edges){
   const [left,right]=d.edges
   const first=d.lanes[0],last=d.lanes.at(-1)
   if(x<first.x-18||d.drop?.lane===left&&x<left.x+left.width)return left
   if(x>last.x+last.width+18||d.drop?.lane===right&&x>right.x)return right
  }
  const distance=lane=>Math.abs(x-lane.x-lane.width/2)
  return d.lanes.reduce((a,b)=>distance(a)<=distance(b)?a:b)
 }
 // Preview a real additional column only when the pointer reaches unused
 // side space. Its width and origin match the final centred board.
 function showEdge(previous,lane){
  if(previous===lane)return
  if(previous?.extra)previous.column.remove()
  if(lane?.extra){
   if(lane.index)board.append(lane.column)
   else board.prepend(lane.column)
   measure(lane.extra)
  }else if(previous?.extra)measure()
 }
 function snap(value,previous){
  // Keep an intentional half-cell until the cursor clearly crosses its edge.
  return Math.abs(value-previous)<.58?previous:Math.round(value)
 }
 function findDrop(d,x,y){
  if(x<d.bounds.left||x>=d.bounds.right||y<d.bounds.top||y>=d.bounds.bottom)return null
  const lane=closestLane(d,x)
  const prev=d.drop,cols=model.columns*2
  const pitch=lane.extra?(lane.width+gap)/cols:d.pitch
  const py=y+scroller.scrollTop
  if(!d.p){
   const next=lane.slots.find(s=>py<(s.top-48+s.bottom)/2)
   return {lane,next:next?.section}
  }
  const span=footprint(d.p.size,cols)
  const gx=snap((x-d.dx-lane.x)/pitch,prev?.lane===lane?prev.x:undefined)
  const left=Math.max(0,Math.min(cols-span.w,gx))
  const inner=d.inner
  const tail=inner?.extend?pitch*1.4+(prev?.inside?5:prev?.grid?-5:0):0
  if(inner&&lane===inner.lane&&x>=lane.x&&x<lane.x+lane.width&&
     py>=inner.top-gap&&py<=inner.bottom+tail){
   const gy=snap((py-inner.top-d.dy)/pitch,prev?.grid===inner.grid?prev.y:undefined)
   return {lane,grid:inner.grid,x:left,y:Math.max(0,Math.min(inner.rows,gy)),inside:true}
  }
  const append=slot=>({lane,grid:slot.grid,x:left,y:slot.rows,append:slot})
  // Once a row has opened, the old next header is inside the new row. Keep
  // the row until the pointer really exits its preview, even on a slow drag.
  const open=prev?.lane===lane&&prev.append
  if(open&&py>=open.bottom-pitch*.4&&py<open.bottom+Math.min(span.h*pitch,56+pitch*.7))return append(open)
  // Reserve the + at the right of a header for a deliberate split. The rest
  // of the gap is usable for inserting into either of the adjacent groups.
  if(x>=lane.x+lane.width-48&&x<=lane.x+lane.width){
   const head=lane.slots.find(s=>py>=s.top-48&&py<s.top-gap)
   if(head)return {lane,next:head.section,x:left}
  }
  for(const [i,slot] of lane.slots.entries()){
   const {grid,section,top,bottom,fold,rows}=slot
   if(py<top){
    const above=lane.slots[i-1]
    if(!above){
     if(section.group===d.g&&d.g.pins.length===1)return null
     if(py<top-48)return {lane,next:section,x:left}
    }else if(py<(above.bottom+top)/2+(prev?.grid===above.grid?6:prev?.grid===grid?-6:0))return append(above)
    return {lane,grid,x:left,y:0}
   }
   if(py>bottom){
    // At the end of a column the folder can preview an extra internal
    // row. Leave a full board row beyond it before offering a new group.
    const extra=inner?.extend&&fold&&Math.abs(bottom-fold.bottom)<1?span.h*pitch:0
    if(i===lane.slots.length-1&&py<=bottom+extra+Math.min(pitch*1.5,d.dy+pitch*.5))return append(slot)
    continue
   }
   if(fold&&py>=fold.top&&py<fold.bottom)return null
   const inGrid=py-top-(fold&&py>=fold.bottom?fold.height:0)
   if(inner&&grid===inner.trigger.parentElement){
    const origin=grid.cells.get(inner.trigger.entry)
    const u=(x-lane.x)/pitch,v=inGrid/pitch
    if(u>=origin.x&&u<origin.x+origin.w&&v>=origin.y&&v<origin.y+origin.h)return null
   }
   const gy=snap((inGrid-d.dy)/pitch,prev?.grid===grid?prev.y:undefined)
   const row=Math.min(rows,Math.max(0,gy))
   if(row===rows||grid!==d.source.parentElement&&py>bottom-Math.min(14,pitch*.3))return append(slot)
   // Test the original cell, never the moving preview. A short pause in a
   // site's centre groups it. A quick drop or an edge hit stays a normal move.
   const center=slot.targets.find(el=>{
    const r=grid.cells.get(el.entry)
    const w=r.w*pitch-gap,h=r.h*pitch-gap
    // Leave an acquired centre a few pixels later than entering it.
    const margin=el===d.center?Math.min(6,w*.1,h*.1):0
    return Math.abs(x-lane.x-r.x*pitch-w/2)<Math.min(w*.25,pitch*.65)+margin&&
           Math.abs(inGrid-r.y*pitch-h/2)<Math.min(h*.25,pitch*.65)+margin
   })
   return {lane,grid,x:left,y:row,center}
  }
  return {lane,x:left}
 }
 function restoreDrop(drop){
  if(!drop?.grid)return
  positionGrid(drop.grid)
 }
 // Borrow the live icon nodes. A cancelled hover returns exactly those
 // nodes, and a completed merge hands the prepared mosaic to the folder.
 function previewFolder(d,button){
  const base=button.querySelector('.t-mark')
  const existing=!!button.site.items
  const icons=existing?[...base.querySelectorAll('i')]:[]
  const preview=make('span','t-mark t-join-preview',button)
  preview.setAttribute('aria-hidden','true')
  if(existing)preview.append(...icons.slice(0,8))
  else make('i','',preview).append(...base.childNodes)
  const incoming=make('i','',preview)
  incoming.append(...d.mark.childNodes)
  const n=preview.childElementCount,cols=n===1?1:n===2||n===4?2:3
  preview.style.gridTemplateColumns='repeat('+cols+',minmax(0,1fr))'
  preview.style.gridTemplateRows='repeat('+Math.ceil(n/cols)+',minmax(0,1fr))'
  button.classList.add('t-join')
  d.closeJoin=keep=>{
   d.closeJoin=null
   button.classList.remove('t-join')
   if(keep){
    // The regular tile shows the first nine entries, in folder order.
    if(icons.length>=9)incoming.replaceWith(icons[8])
    else if(existing&&button.site.items.some(item=>item.uid===d.p.uid))incoming.remove()
    preview.className='t-mark is-folder'
    preview.removeAttribute('style')
    button.folderPreview=preview
   }else{
    d.mark.append(...incoming.childNodes)
    if(existing)base.prepend(...icons)
    else base.append(...preview.firstElementChild.childNodes)
    preview.remove()
   }
  }
 }
 function previewDrop(d,drop){
  const old=d.drop
  if(drop?.join&&old?.join===drop.join)return
  if(old===drop||old&&drop&&old.grid===drop.grid&&old.next===drop.next&&
    old.lane===drop.lane&&old.x===drop.x&&old.y===drop.y&&old.join===drop.join)return
  const watch=new Set([old?.grid?.parentElement.group,drop?.grid?.parentElement.group])
  if(d.inner){watch.add(d.g);watch.add(d.inner.grid)}
  const before=positions(watch)
  d.drop=drop
  if(old?.grid!==drop?.grid||drop?.join)restoreDrop(old)
  d.closeJoin?.()
  d.ghost.classList.toggle('t-joining',!!drop?.join)
  d.spacer.remove()
  if(!drop?.grid||drop.join)d.target.remove()
  showEdge(old?.lane,drop?.lane)
  if(drop?.join){
   previewFolder(d,drop.join)
  }else if(drop?.grid){
   const {grid,x,y}=drop,cols=model.columns*2
   const target={x,y,...footprint(d.p.size,cols)}
   drop.cells=closeEmptyRows(makeRoom(grid.cells,d.p,target,cols))
   const cut=positionGrid(grid,drop.cells,d.source)
   const cell=drop.cells.get(d.p)
   positionTile(d.target,cell,cell.y+(cell.y>=cut?1:0))
   if(d.target.parentElement!==grid)grid.append(d.target)
  }else if(drop){
   drop.lane.column.insertBefore(d.spacer,drop.next||null)
  }
  slideFrom(before,watch)
 }
 function aim(d,x,y){
  d.px=x;d.py=y
  d.ghost.style.translate=(x-d.dx)+'px '+(y-d.dy)+'px'
  const drop=findDrop(d,x,y)
  if(drop?.center!==d.center){
   clearTimeout(d.hover)
   d.center=drop?.center
   d.join=false
   if(d.center)d.hover=setTimeout(()=>{
    if(dragging!==d)return
    d.join=true
    aim(d,d.px,d.py)
   },380)
  }
  if(d.join&&drop)drop.join=d.center
  previewDrop(d,drop)
  d.bar.hidden=!d.drop||!!d.drop.grid
  if(d.bar.hidden)return
  const {lane}=d.drop,markerHeight=32
  d.bar.style.left=lane.x+'px'
  d.bar.style.width=lane.width+'px'
  const y0=d.spacer.getBoundingClientRect().top+6
  const top=Math.max(0,Math.min(y0,innerHeight-markerHeight))
  d.bar.style.top=top+'px'
 }
 function lift(d){
  dismiss()
  const src=d.source=d.p?d.el:d.el.closest('.t-section')
  const rect=(d.p?src:src.firstElementChild).getBoundingClientRect()
  d.dx=d.x-rect.left;d.dy=d.y-rect.top
  const before=positions(new Set())
  if(expanded){
   expanded.animation?.cancel()
   if(!path.length)detachFolder()
  }
  for(const section of board.querySelectorAll('.t-section'))section.slide?.cancel()
  if(d.p){
   src.slide?.cancel()
   d.ghost=src.cloneNode(!!d.p.card)
   if(!d.p.card){
    d.mark=src.querySelector('.t-mark')
    d.ghost.append(d.mark)
    const label=src.querySelector('.t-label')
    if(label)d.ghost.append(label.cloneNode(true))
   }
   if(src===expanded?.trigger)d.ghost.setAttribute('aria-expanded','false')
   d.ghost.classList.add('t-ghost')
   root.append(d.ghost)
  }else{
   d.ghost=make('div','t-ghost t-group-ghost',root)
   make('span','',d.ghost).textContent=d.g.name
   make('i','t-grip',d.ghost)
   if(motion())d.ghost.animate([{opacity:.65},{opacity:1}],{duration:100,easing:settle})
  }
  d.ghost.style.width=rect.width+'px'
  d.ghost.style.height=rect.height+'px'
  d.ghost.inert=true
  d.bar=make('div','t-drop-bar',root)
  d.bar.setAttribute('aria-hidden','true')
  if(d.p)d.bar.textContent='新建分组'
  d.target=document.createElement('div')
  d.target.className='t-target'
  d.target.setAttribute('aria-hidden','true')
  d.spacer=document.createElement('div')
  d.spacer.className='t-spacer'
  d.spacer.setAttribute('aria-hidden','true')
  board.style.minHeight=board.offsetHeight+'px'
  src.classList.add('dragging')
  board.classList.add('t-moving')
  board.classList.toggle('t-moving-pin',!!d.p)
  measureDrop(d)
  slideFrom(before,new Set())
 }
 function scrollDrag(d,time){
  d.frame=0
  if(dragging!==d||!d.ghost)return
  const edge=52
  const speed=Math.max(0,d.py-d.bounds.bottom+edge)-Math.max(0,d.bounds.top+edge-d.py)
  if(!speed)return
  const prev=scroller.scrollTop
  const ms=Math.min(32,time-(d.last||time-16))
  d.last=time
  scroller.scrollTop+=Math.sign(speed)*Math.max(1,Math.min(1,Math.abs(speed)/edge)*ms)
  if(prev===scroller.scrollTop)return
  aim(d,d.px,d.py)
  d.frame=requestAnimationFrame(t=>scrollDrag(d,t))
 }
 root.onpointermove=e=>{
  const d=dragging
  if(!d||d.id!==e.pointerId)return
  const x=e.clientX,y=e.clientY
  if(!d.ghost){
   if(Math.hypot(d.x-x,d.y-y)<7)return
   clearTimeout(d.timer)
   if(e.pointerType==='touch'&&!editing&&d.p&&!d.hold)return cancel()
   lift(d)
  }
  aim(d,x,y)
  if(!d.frame&&(y<d.bounds.top+52||y>d.bounds.bottom-52)){
   d.last=0
   d.frame=requestAnimationFrame(t=>scrollDrag(d,t))
  }
 }
 scroller.addEventListener('scroll',()=>{
  if(dragging?.ghost)aim(dragging,dragging.px,dragging.py)
 },{signal})
 function folderCoordinates(cells){
  const coords=new Map()
  for(const [{uid},{x,y}] of cells)coords.set(uid,{uid,x,y})
  return coords
 }
 function moveInFolder(d,drop){
  const {grid,folder}=d.inner
  const original=grid.cells.get(d.p)
  if(original.x===drop.x&&original.y===drop.y)return
  const previous=folderCells.get(folder.uid)
  folderCells.set(folder.uid,folderCoordinates(drop.cells))
  const folders=pinnedFolders(groups)
  if(!change(JSON.stringify({...model,folders}))){
   if(previous)folderCells.set(folder.uid,previous)
   else folderCells.delete(folder.uid)
   return
  }
  model.folders=folders
  grid.cells=drop.cells
  positionGrid(grid)
  arrange(grid,[...grid.children].sort((a,b)=>a.cellY-b.cellY||a.cellX-b.cellX))
 }
 function moveFromFolder(d,drop,dest,lane,next){
  const {trigger,folder,grid}=d.inner
  const prior=new Map(),saved=folderCells.get(folder.uid)
  // Clone only the affected path. The source can be a frozen browser folder
  // and a visible tile may actually live inside a dissolved subfolder.
  function take(parent){
   const kept=parent.items.filter(child=>child.uid!==d.p.uid).map(child=>child.items?take(child):child)
   if(kept.length===parent.items.length&&kept.every((child,i)=>child===parent.items[i]))return parent
   const updated={...parent,items:kept}
   prior.set(parent.uid,parent)
   items.set(parent.uid,updated)
   return updated
  }
  const root=take(trigger.site)
  const empty=!root.items.length&&root.uid.startsWith('tile-folder-')
  if(saved){
   const remaining=new Map(grid.cells)
   remaining.delete(d.p)
   folderCells.set(folder.uid,folderCoordinates(closeEmptyRows(remaining)))
  }
  // The same site may also have been pinned from All sites. Moving it out
  // leaves one standalone pin, at the chosen spot, even after a reload.
  const previous=groups.find(g=>g.pins.some(p=>p.uid===d.p.uid))
  const duplicate=previous?.pins.find(p=>p.uid===d.p.uid)
  if(!dest||empty||duplicate)rememberLanes()
  if(!dest){
   dest={name:'',pins:[],lane}
   const at=groups.indexOf(next)
   groups.splice(at<0?groups.length:at,0,dest)
  }
  const cells=drop.cells?new Map(drop.cells):new Map([[d.p,{x:drop.x,y:0}]])
  function remove(group,entry){
   if(group===dest)group.pins.splice(group.pins.indexOf(entry),1)
   else unpin(group,entry)
   cells.delete(entry)
  }
  if(duplicate)remove(previous,duplicate)
  if(empty)remove(d.g,trigger.entry)
  else{
   const old=children(trigger.site),index=old.findIndex(child=>child.uid===d.p.uid)
   if(index>=0&&old.length>1&&old.length<=9){
    const mark=trigger.querySelector('.is-folder')
    mark.children[index]?.remove()
    trigger.folderPreview=mark
   }
  }
  carriedMarks.set(d.p,d.mark)
  dest.pins.push(d.p)
  storeCells(dest,closeEmptyRows(cells))
  return save(false,()=>{
   for(const [uid,item] of prior)items.set(uid,item)
   if(saved)folderCells.set(folder.uid,saved)
  })?dest:null
 }
 function finish(d,commit){
  dragging=null
  clearTimeout(d.timer)
  clearTimeout(d.hover)
  cancelAnimationFrame(d.frame)
  if(d.el.hasPointerCapture(d.id))d.el.releasePointerCapture(d.id)
  if(d.ghost||d.hold)skip=true
  if(!d.ghost)return
  const drop=d.drop,dest=drop?.grid?.parentElement.group
  const watch=new Set([d.g,dest])
  if(d.inner)watch.add(d.inner.grid)
  const before=positions(watch)
  before?.set(d.p||d.g,d.ghost.getBoundingClientRect())
  restoreDrop(drop)
  d.closeJoin?.(commit)
  if(d.mark)d.source.prepend(d.mark)
  d.source.classList.remove('dragging')
  d.ghost.remove()
  d.target.remove()
  d.spacer.remove()
  showEdge(drop?.lane,null)
  d.bar.remove()
  board.classList.remove('t-moving','t-moving-pin')
  board.style.minHeight=''
  let entry=d.p
  if(commit&&drop){
   const lane=drop.lane.index,next=drop.next?.group
   if(drop.lane.extra){
    rememberLanes()
    if(!lane)for(const g of groups)g.lane++
    model.lanes++
   }
   if(drop.inside)moveInFolder(d,drop)
   else if(d.inner){
    const created=moveFromFolder(d,drop,dest,lane,next)
    if(created)watch.add(created)
   }else if(drop.join){
    if(joinFolder(d.g,d.p,drop.join.entry))entry=drop.join.entry
   }else if(d.p){
    const original=d.source.parentElement.cells.get(d.p)
    // The only tile cannot split into a new group before itself.
    const sameHeader=next===d.g&&d.g.pins.length===1
    if(!sameHeader&&(dest!==d.g||original.x!==drop.x||original.y!==drop.y)){
     const cells=drop.cells||new Map([[d.p,{x:drop.x,y:0}]])
     const created=moveToGroup(d.g,d.p,dest,cells,lane,next)
     if(created)watch.add(created)
    }
   }else{
    rememberLanes()
    groups.splice(groups.indexOf(d.g),1)
    d.g.lane=lane
    groups.splice(next?groups.indexOf(next):groups.length,0,d.g)
    save()
   }
  }
  if(commit&&drop&&!signal.aborted){
   // Crossing from a long lane to a short one can put the destination
   // above the viewport. Keep the released tile (or group title) in view.
   const landed=entry?[...board.querySelectorAll('.t-grid > .t-pin')].find(el=>el.entry===entry):
    [...board.querySelectorAll('.t-section')].find(el=>el.group===d.g)?.firstElementChild
   if(landed){
    const r=landed.getBoundingClientRect()
    if(r.top<d.bounds.top||r.bottom>d.bounds.bottom)scroller.scrollTop+=r.top<d.bounds.top?
     r.top-d.bounds.top-8:r.bottom-d.bounds.bottom+8
   }
  }
  if(!signal.aborted)slideFrom(before,watch)
 }
 function cancel(){
  if(dragging)finish(dragging,false)
 }
 root.onpointerup=e=>{
  const d=dragging
  if(!d||d.id!==e.pointerId)return
  if(d.ghost)aim(d,e.clientX,e.clientY)
  finish(d,true)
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
  if(e.isComposing||e.target.closest('.t-head input,.t-pin-name,.t-folder-name')||document.querySelector('dialog[open],#deskMenu:not([hidden])'))return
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
  if(e.key!=='Escape')return
  // The empty query field can be the drag handle and still own focus.
  if(dragging)cancel()
  else if(e.target.closest('.t-query'))return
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
  root.querySelector('.t-pin-name')?.blur()
  if(dragging)cancel()
  if(catalog)return layoutList()
  reflow()
  updateLimit?.()
 })
 show(false)
 resize.observe(scroller)
 return {enter,leave,reopen,cleanup(){
  clearExit()
  resize.disconnect();dismiss();cancel();detachFolder()
  previewSetting=null;availableWidth=null;planFolderGroups=null;updateLimit=null
 }}
}
