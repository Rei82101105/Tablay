const Suggestions=createSuggestions({showSource:Platform.showSource})
let painted=''
const engineButton=$('#engine'),engineRow=$('#engineRow')
function reportSaveError(text){
 $('#msg').hidden=true
 if(dlg.open){
  let label=box.querySelector('[data-write-error]')
  if(!label){
   label=document.createElement('small')
   label.dataset.writeError=''
   box.append(label)
  }
  label.setAttribute('role','alert')
  label.textContent=text
 }else statusText(text,true)
 return false
}
function save(){
 if(!ready)return reportSaveError('本地配置未加载，无法保存。')
 try{
  const next=JSON.stringify(Core.serialize(state))
  const old=readConfig()
  if(old!==saved)return reportSaveError('其他页面已修改配置，请关闭当前操作后重试。')
  if(next===saved)return true
  if(old)localStorage.setItem(storeKey+'.previous',old)
  localStorage.setItem(storeKey,next)
  saved=next
  LayoutHistory.sync()
  statusText('已保存')
  return true
 }catch{return reportSaveError('保存失败，请检查存储空间后重试。')}
}

function draw(){return commitView(paint)}
function commitView(render){
 if(!save()){
  state=saved?Core.validate(JSON.parse(saved)):Core.initial()
  paint()
  return false
 }
 render()
 return true
}
function paint(){
 document.body.classList.toggle('motion',state.motion)
 $('#cornerSettings')?.classList.toggle('pinned',state.pinSettings)
 applyWallpaperTone()
 syncMenu()
 q.form.hidden=!widgetVisible('search')
 Brand.render()
 renderEngine()
 if(painted!==state.mode){landscape(state.mode);painted=state.mode}
 PaperMedia.paint()
 Minimal.apply()
 hidePanel()
 LayoutHistory.sync()
 document.body.classList.add('painted')
}
function hidePanel(){closeEngines();Suggestions.close()}
function suggest(){
 closeEngines()
 if(organizing||dlg.open||studio.open||!q.value.trim())return hidePanel()
 Suggestions.show()
}
async function search(id=state.engine,input=q.value){
 const word=input.trim();if(!word)return q.focus()
 hidePanel()
 try{
  if(id==='browser')await Platform.search(word)
  else{
   const url=Core.query(Engines.find(id)?.url,word)
   if(!url)throw Error('搜索网址无效，请重新设置。')
   location.assign(url)
  }
 }catch(e){msg(e.message)}
}
function renderEngine(){
 const engine=state.engine==='browser'?null:Engines.find(state.engine)
 engineButton.replaceChildren(Engines.labelParts('',engine?.icon)[0],Engines.symbol('down'))
 engineButton.title='切换默认搜索引擎 · '+(engine?.name||'浏览器默认搜索')
 engineButton.setAttribute('aria-label',engineButton.title)
 q.placeholder=engine?.name||'输入搜索内容'
}
function closeEngines(){
 if(engineRow.hidden)return
 engineRow.hidden=true
 engineButton.setAttribute('aria-expanded','false')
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
 for(const {id,name,icon:logo} of Engines.list()){
  const b=document.createElement('button')
  b.type='button'
  b.dataset.engine=id
  b.title=name
  b.setAttribute('aria-label',b.title)
  b.setAttribute('aria-pressed',String(state.engine===id))
  b.append(...Engines.labelParts(id==='browser'?'默认':name,logo))
  b.onclick=()=>{
   const previous=state.engine
   state.engine=id
   if(!save())state.engine=previous
   renderEngine()
   q.focus({preventScroll:true})
   closeEngines()
  }
  b.oncontextmenu=e=>{
   e.preventDefault()
   Engines.quick(id)
  }
  engineRow.append(b)
 }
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

function restore(raw){
 const data=startupPaper?.raw===raw?startupPaper.data:raw===null?null:JSON.parse(raw)
 startupPaper=null
 state=raw===null?Core.initial():Core.validate(data)
 saved=raw
}
function boot(){
 for(const [id,key] of Object.entries({settings:'settings',go:'lens',close:'close'})){
  $('#'+id).insertAdjacentHTML('afterbegin',icon(key))
 }
 $('#settings').onclick=()=>settings()
 const corner=$('#cornerSettings')
 if(corner){
  corner.innerHTML=icon('settings')
  corner.onclick=()=>settings()
 }
 engineButton.onclick=picker
 engineButton.oncontextmenu=e=>{
  e.preventDefault()
  Engines.quick(state.engine)
 }
 const manage=$('#manageEngines')
 manage.append(Engines.symbol('edit'),document.createTextNode('管理'))
 manage.onclick=()=>Engines.quick()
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
 $('#close').onclick=()=>dlg.close()
 $('form').onsubmit=e=>{e.preventDefault();if(!organizing&&!Suggestions.composing)search()}
 // Chromium can mark even the final input event as composing. Always read
 // the committed value on compositionend, including when no input follows.
 q.addEventListener('compositionstart',()=>{
  closeEngines();Suggestions.composing=true;Suggestions.close()
 })
 q.addEventListener('compositionend',()=>{
  Suggestions.composing=false
  if(document.activeElement===q)suggest()
 })
 q.oninput=e=>{if(!e.isComposing&&!Suggestions.composing)suggest()}
 q.onfocus=()=>{if(sug.hidden&&engineRow.hidden)suggest()}
 q.onclick=()=>{if(sug.hidden)suggest()}
 document.addEventListener('pointerdown',e=>{if(!e.target.closest('form'))hidePanel()})
 document.addEventListener('focusin',e=>{if(!e.target.closest('form'))hidePanel()})
 document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.isComposing||e.keyCode===229||studio.open||dlg.open)return
  if(e.key==='Escape'&&!engineRow.hidden){e.preventDefault();closeEngines();engineButton.focus();return}
  if(e.key==='Escape'&&!sug.hidden){e.preventDefault();q.focus();hidePanel();return}
  if(LayoutHistory.keys(e))return
  if(organizing&&e.key==='Escape'){e.preventDefault();organize(false);return}
  if(organizing)return
  if(e.key==='/'&&e.target!==q&&!e.ctrlKey&&!q.form.hidden){e.preventDefault();q.focus({preventScroll:true})}
  if(!sug.hidden)Suggestions.keydown(e)
  else if(e.key==='ArrowDown'&&e.target===q&&q.value.trim()){suggest();if(!sug.hidden)Suggestions.keydown(e)}
 })
 let issue=''
 try{
  try{restore(readConfig())}catch(error){
   // Never replace a newer configuration with an older snapshot on downgrade.
   if(error.code==='NEWER_CONFIG')throw error
   const previous=localStorage.getItem(storeKey+'.previous')
   if(!previous)throw error
   restore(previous)
   localStorage.setItem(storeKey,previous)
   issue='已恢复上一次可用的配置'
  }
  ready=true
 }catch(error){
  issue=error.code==='NEWER_CONFIG'?error.message:'本地配置读取失败，未覆盖原数据。请先检查存储空间。'
 }
 Minimal.setupWidgets()
 organize(false)
 const closeMenu=setupMenu()
 Platform.setup?.(closeMenu)
 if(ready)draw()
 else paint()
 if(issue)msg(issue)

 // Do not discard edits in a modal. Its save will reject a stale revision.
 let pending=false
 function sync(){
  if(dlg.open){pending=true;return}
  pending=false
  try{
   const raw=readConfig()
   if(ready&&raw===saved)return
   restore(raw)
   ready=true
   closeMenu()
   $('#msg').hidden=true
   paint()
   if(studio.open)renderStudio()
  }catch{msg('其他标签页的配置不可用，未覆盖本机数据。')}
 }
 dlg.addEventListener('close',()=>{if(pending)sync()})
 window.addEventListener('storage',event=>{if(event.key===storeKey||event.key===null)sync()})
}
boot()
