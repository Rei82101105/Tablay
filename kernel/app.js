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
function save(_previous,prepared){
 if(!ready)return reportSaveError('本地配置未加载，无法保存。')
 try{
  const next=configRepository.commit(saved,()=>Core.serialize(state),undefined,undefined,prepared)
  if(!next)return reportSaveError('其他页面已修改配置，请关闭当前操作后重试。')
  if(next===saved)return true
  saved=next
  LayoutHistory.sync()
  statusText('已保存')
  return true
 }catch{return reportSaveError('保存失败，请检查存储空间后重试。')}
}

function draw(){return commitView(paint)}
function commitView(render,previous,prepared){
 if(!save(previous,prepared)){
  state=saved?Core.validate(configRepository.value(saved)):Core.initial()
  paint()
  return false
 }
 render()
 return true
}
function paint(){
 syncMaterial()
 I18n.apply(state.language)
 TablayAccent.sync(state.uiAccent)
 UIMotion.sync()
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
const {picker,closeEngines,renderButton:renderEngine}=Engines

async function restore(raw,deferIfEditing){
 const loaded=await configRepository.open(raw,startupPaper?.raw===raw?startupPaper.data:undefined)
 startupPaper=null
 // A modal can open during the database read. Keep its original revision
 // until close so a conflicting save still fails.
 if(deferIfEditing&&(readConfig()!==raw||deferIfEditing()))return false
 state=raw===null?Core.initial():Core.validate(loaded.data)
 configRepository.accept(loaded)
 saved=raw
 return true
}
async function boot(){
 for(const [id,key] of Object.entries({settings:'settings',go:'lens',close:'close'})){
  $('#'+id).insertAdjacentHTML('afterbegin',icon(key))
 }
 $('#settings').onclick=()=>settings()
 const corner=$('#cornerSettings')
 if(corner){
  corner.innerHTML=icon('cornerSettings')
  corner.onclick=()=>settings()
 }
 Engines.setupPicker()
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
  const raw=readConfig()
  if(await configRepository.startup(raw,restore))issue='已恢复上一次可用的配置'
  if(saved===null)Completion.firstRun()
  ready=true
 }catch(error){
  issue=error.code==='NEWER_CONFIG'||error.code==='CONFIG_IO'?error.message:'本地配置读取失败，未覆盖原数据。请先检查存储空间。'
 }
 Minimal.setupWidgets()
 organize(false)
 const closeMenu=setupMenu()
 Platform.setup?.(closeMenu)
 if(ready&&!configRepository.preserveOnBoot(saved))draw()
 else paint()
 if(issue)msg(issue)

 // Do not discard edits in a modal. Its save will reject a stale revision.
 let pending=false
 function deferIfEditing(){
  if(!dlg.open)return false
  pending=true
  return true
 }
 async function sync(){
  let raw
  if(deferIfEditing())return
  pending=false
  try{
   raw=readConfig()
   if(ready&&raw===saved)return
   if(!await restore(raw,deferIfEditing))return
   if(!ready)statusText('')
   ready=true
   closeMenu()
   $('#msg').hidden=true
   paint()
   syncStudioView()
  }catch{
   try{if(raw!==undefined&&readConfig()!==raw)return}catch{}
   msg('其他标签页的配置不可用，未覆盖本机数据。')
  }
 }
 dlg.addEventListener('close',()=>{if(pending)sync()})
 window.addEventListener('storage',event=>{if(event.key===storeKey||event.key===null)sync()})
 if(ready&&readConfig()!==saved)sync()
}
if(!document.documentElement.hasAttribute('data-startup-failed'))boot()
