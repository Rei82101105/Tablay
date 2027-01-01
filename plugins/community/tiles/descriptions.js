// Plan and review are both local. Keep at most one page of rows mounted.
function openDescriptions(dialog,{api,win,links,notes,save,signal}){
 const rows=new Map()
 let written=0,skipped=0
 for(const link of links){
  if(link.description?.trim()){written++;continue}
  const url=descriptionTarget(link.url)
  if(!url){skipped++;continue}
  let row=rows.get(url.href)
  if(!row){
   row={name:link.name,url,originals:new Set(),previous:'',checked:true}
   rows.set(url.href,row)
  }
  row.originals.add(link.url)
  if(typeof notes[link.url]==='string'&&notes[link.url]){
   row.previous=notes[link.url].slice(0,256)
   row.checked=false
  }
 }
 const entries=[...rows.values()]
 const pageSize=24
 let index=0,stage='select',filtered=entries,selected=[],origins=null,active,access,done=0,found=0,issue=''
 dialog.replaceChildren()
 dialog.classList.toggle('win',win())
 function el(parent,tag,cls,text){
  const node=document.createElement(tag)
  if(cls)node.className=cls
  if(text!=null)node.textContent=text
  parent.append(node)
  return node
 }
 function button(parent,name,fn,cls=''){
  const node=el(parent,'button',cls,name)
  node.type='button'
  node.onclick=fn
  return node
 }
 function check(parent,label,on){
  const box=el(parent,'input')
  box.type='checkbox'
  box.ariaLabel=label
  box.checked=!!on
  return box
 }
 el(dialog,'style','',sheet)
 const head=el(dialog,'div','td-top')
 const title=el(head,'h2','','补全书签简介')
 const close=button(head,'×',()=>dialog.close(),'td-close')
 close.ariaLabel='关闭'
 const note=el(dialog,'p','td-note')
 note.textContent='仅访问所选网页及其首页，不发送登录信息。预览后再保存到磁贴。'
 const bar=el(dialog,'div','td-bar')
 const find=el(bar,'input','td-find')
 find.type='search'
 find.placeholder=find.ariaLabel='搜索网站、网址或简介'
 const allLabel=el(bar,'label','td-all')
 const all=check(allLabel,'全选筛选结果')
 el(allLabel,'span','','全选')
 const tally=el(bar,'span','td-tally')
 const list=el(dialog,'div','td-list')
 const pager=el(dialog,'div','td-pager')
 const prev=button(pager,'上一页',()=>{index--;paint()})
 const num=el(pager,'span')
 const next=button(pager,'下一页',()=>{index++;paint()})
 const option=el(dialog,'label','td-option')
 const opened=check(option,'读取已打开的同网址页面')
 el(option,'span','','优先读取本窗口已打开的同网址页面')
 option.title='只读取与所选书签网址完全一致的标签页中的公开简介字段，不会自动打开网页。'
 const canReadTabs=!!api.scripting?.executeScript&&!!api.tabs?.query
 const footer=el(dialog,'div','td-footer')
 const status=el(footer,'div','td-status')
 status.setAttribute('role','status')
 const back=button(footer,'返回',()=>{stage='select';issue='';filter()})
 const clear=button(footer,'恢复域名',()=>{
  const picked=entries.filter(row=>row.checked&&row.previous)
  if(!picked.length)return
  const updated={...notes}
  for(const row of picked)for(const key of row.originals)delete updated[key]
  issue=save(updated)||''
  sync()
 })
 clear.title='只清除所选磁贴已补全的简介，保留手写内容'
 const start=button(footer,'开始获取',run,'td-primary')
 const stop=button(footer,'停止',()=>{active?.abort();stop.disabled=true})
 const apply=button(footer,'应用所选',()=>{
  const updated={...notes}
  for(const row of selected)if(row.use&&row.text)for(const key of row.originals)updated[key]=row.text
  issue=save(updated)||''
  sync()
 },'td-primary')
 const field=()=>stage==='select'?'checked':'use'
 const selectable=r=>stage==='select'||!!r.text
 function sync(){
  const busy=stage==='running',review=stage==='review'
  const fieldName=field()
  const possible=filtered.filter(selectable)
  const checked=possible.filter(r=>r[fieldName]).length
  const targets=stage==='select'?entries.filter(r=>r.checked):selected.filter(r=>r.use&&r.text)
  all.indeterminate=checked>0&&checked<possible.length
  all.checked=possible.length>0&&checked===possible.length
  all.disabled=busy||!possible.length
  start.disabled=!targets.length||!origins
  apply.disabled=!targets.length
  title.textContent=busy?'正在获取简介':review?'预览书签简介':'补全书签简介'
  option.hidden=busy||review||!canReadTabs||!entries.length
  stop.hidden=!busy
  back.hidden=apply.hidden=!review
  start.hidden=stage!=='select'
  clear.hidden=review||busy||!targets.some(r=>r.previous)
  tally.textContent=busy?'已找到 '+found+' 条':'已选 '+targets.length+' 项'
  note.textContent=review?'只应用勾选的简介。页面没有可用内容时，使用网站首页简介。':
   '仅访问所选网页及其首页，不发送登录信息。预览后再保存到磁贴。'
  const hint=['共 '+entries.length+' 个网址',written?'保留 '+written+' 条手写简介':'',skipped?'跳过 '+skipped+' 个不适用网址':''].filter(Boolean)
  status.textContent=issue||(busy?'正在检查 '+done+' / '+selected.length+' 个网址':review?
   '页面 '+selected.filter(r=>r.text&&r.source!=='网站首页').length+' · 首页 '+selected.filter(r=>r.source==='网站首页').length+' · 未找到 '+(done-found)+(done<selected.length?' · 已停止':''):hint.join(' · '))
 }
 function paint(reset=true){
  const busy=stage==='running'
  const top=reset?0:list.scrollTop
  const pages=Math.max(1,Math.ceil(filtered.length/pageSize))
  index=Math.max(0,Math.min(index,pages-1))
  list.replaceChildren()
  if(!filtered.length)el(list,'p','td-empty',entries.length?'没有匹配的书签':written?'已有手写简介，已为你保留。':'当前没有适合补全的公开网页。')
  for(const row of filtered.slice(index*pageSize,(index+1)*pageSize)){
   const item=el(list,'label','td-row')
   const box=check(item,row.name,row[field()])
   box.disabled=busy||!selectable(row)
   box.onchange=()=>{row[field()]=box.checked;sync()}
   const copy=el(item,'div','td-copy')
   el(copy,'b','',row.name).title=row.name
   const desc=stage==='select'?row.previous:row.text
   const detail=el(copy,'span','td-text',desc||row.url.href)
   detail.title=desc?desc+'\n'+row.url.href:row.url.href
   if(desc)el(copy,'small','',row.url.href).title=row.url.href
   const source=stage==='select'?(row.previous?'已保存':row.originals.size>1?'合并 '+row.originals.size+' 条':''):
    row.source||(busy?'待获取':'未检查')
   if(source)el(item,'span','td-source',source)
  }
  list.scrollTop=top
  prev.disabled=index===0
  next.disabled=index+1>=pages
  num.textContent=(index+1)+' / '+pages
  pager.hidden=pages<=1
  sync()
 }
 function filter(){
  const term=find.value.toLowerCase().trim()
  filtered=(stage==='select'?entries:selected).filter(r=>!term||
   [r.name,r.url.href,stage==='select'?r.previous:r.text].some(x=>x?.toLowerCase().includes(term)))
  index=0
  paint()
 }
 find.oninput=filter
 all.onchange=()=>{
  for(const row of filtered)if(selectable(row))row[field()]=all.checked
  paint(false)
 }
 async function checkAccess(){
  try{origins=(await api.permissions.getAll()).origins||[]}
  catch{origins=null;issue='无法读取网站权限，请检查扩展设置。'}
  sync()
 }
 async function release(){
  if(!access)return
  const spec=access
  access=null
  try{if(await api.permissions.remove(spec))return}catch{}
  issue='请在扩展管理页检查网站访问权限。'
 }
 function abort(){active?.abort();release()}
 function gone(){dialog.close();abort()}
 signal?.addEventListener('abort',gone,{once:true})
 window.addEventListener('pagehide',gone,{once:true})
 dialog.addEventListener('close',()=>{
  signal?.removeEventListener('abort',gone)
  window.removeEventListener('pagehide',gone)
  abort()
 },{once:true})
 async function run(){
  if(active||!origins)return
  selected=entries.filter(row=>row.checked)
  if(!selected.length)return
  const need=missingOrigins(new Set(selected.map(r=>r.url.origin)),origins)
  const job=active=new AbortController()
  issue=''
  start.disabled=true
  let updateTimer
  try{
   if(need.length){
    if(!await api.permissions.request({origins:need})){
     issue='未获得网站读取权限，未发起请求。'
     return
    }
    access={origins:need}
   }
   if(job.signal.aborted||!dialog.open)return
   done=found=0
   for(const row of selected)Object.assign(row,{use:false,text:'',source:''})
   stage='running'
   find.value=''
   stop.disabled=false
   filter()
   await completeDescriptions(api,selected,job.signal,canReadTabs&&opened.checked,(row,text,source)=>{
    Object.assign(row,{use:!!text,text,source})
    done++
    if(text)found++
    if(!updateTimer)updateTimer=setTimeout(()=>{updateTimer=null;paint(false)},250)
   })
  }catch{issue='未完成获取。请检查网站权限，或减少选择后重试。'}
  finally{
   clearTimeout(updateTimer)
   await release()
   active=null
   if(dialog.open){
    if(stage==='running')stage='review'
    origins=null
    filter()
    checkAccess()
   }
  }
 }
 paint()
 checkAccess()
 if(entries.length)find.focus()
 else close.focus()
}
