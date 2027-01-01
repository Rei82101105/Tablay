// A private desktop runs in a disposable document. Its models, undo/redo,
// clipboard, search and widgets disappear together when the document closes.
const PrivacySpace=(()=>{
 icons.privateLock='M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3'
 const aliasKey='tablay.private.command',defaultAlias='::private'
 let prompt,viewDialog,frame,epoch=0,loadingTimer
 const command=word=>word.trimStart().startsWith('::')||word.trim()===':'
 const available=()=>!privateHost&&Core.active(state,'full')
 function submit(word){
  if(!command(word))return false
  hidePanel()
  try{
   if(available()&&currentStyleId()==='tablet'&&word===(localStorage.getItem(aliasKey)||defaultAlias)){
    q.value='';q.blur()
    request()
   }
  }catch{msg('当前页面无法访问本地存储')}
  return true
 }
 function lock(){
  ++epoch
  clearTimeout(loadingTimer)
  if(prompt){prompt.close();prompt.remove();prompt=null}
  if(viewDialog){
   viewDialog.close()
   frame.tablaySession=null
   viewDialog.remove()
   viewDialog=frame=null
  }
  return PrivateStore.lock().catch(err=>msg(err.message))
 }
 function initial(){
  const data=Core.initial()
  Object.assign(data,{full:true,layout:'tablet',initialized:true,phoneEnabled:true,
   uninstalled:Core.plugins.map(m=>m.id).filter(id=>!['full','clock'].includes(id)),
   suggestSource:'local',onlineIcons:false,linkedBar:false,enhanceIcons:false,desktopSearch:false,
   iconStyle:state.iconStyle,mode:state.mode,motion:state.motion,horizontal:state.horizontal})
  return JSON.stringify(Core.enforcePlugins(data))
 }
 function request(){
  if(!available()||viewDialog||prompt||dlg.open)return
  let create
  try{create=!PrivateStore.exists()}catch(err){return msg(err.message)}
  if(studio.open)closeStudio()
  if(studio.open)return
  if(organizing)organize(false)
  hidePanel()
  $('#deskMenu').hidden=true
  DeskContext.dismiss()
  const token=++epoch
  const panel=prompt=document.createElement('dialog')
  panel.id='privatePrompt'
  panel.setAttribute('aria-label',create?'创建隐私空间':'解锁隐私空间')
  panel.innerHTML='<button class="icon" aria-label="取消">'+icon('close')+'</button>'+
   '<div class="lockSymbol">'+icon('privateLock')+'</div><h3>'+(create?'创建隐私空间':'隐私空间')+'</h3>'+
   '<form autocomplete="off">'+
   (create?'<label>搜索暗号<input class="field" name="alias" value="::private" maxlength="42" required spellcheck="false"></label>':'')+
   '<input name="password" class="field" type="password" aria-label="密码" autocomplete="off" placeholder="'+(create?'设置密码，至少 8 位':'输入密码')+'" maxlength="256" required>'+
   (create?'<input class="field" name="confirm" type="password" autocomplete="off" aria-label="确认密码" placeholder="确认密码" required><small>仅保存在本机，不含在普通备份中。忘记密码或清除网站数据将无法恢复。打开网站仍会留下浏览记录。</small>':'')+
   '<div role="alert"></div><button type="submit" class="btn primary wide">'+(create?'创建':'解锁')+'</button></form>'
  document.body.append(panel)
  panel.querySelector('.icon').onclick=lock
  panel.oncancel=e=>{e.preventDefault();lock()}
  panel.onkeydown=e=>e.stopPropagation()
  const form=panel.querySelector('form'),fields=form.elements,submit=form.querySelector('button')
  const error=form.querySelector('[role=alert]')
  form.onsubmit=async e=>{
   e.preventDefault()
   if(submit.disabled)return
   const password=fields.password.value,alias=fields.alias?.value.trim()
   if(create){
    if(!/^::\S{1,40}$/u.test(alias))return error.textContent='暗号以 :: 开头，后面不含空格'
    if(password===alias||password===alias.slice(2))return error.textContent='请勿把暗号用作密码'
    if(password.length<8)return error.textContent='密码至少 8 位'
    if(password!==fields.confirm.value)return error.textContent='两次密码不一致'
   }
   error.textContent=''
   submit.disabled=true
   try{
    const raw=create?initial():await PrivateStore.unlock(password)
    if(create)await PrivateStore.create(password,raw)
    if(token!==epoch)return
    if(create){
     try{localStorage.setItem(aliasKey,alias)}catch{msg('暗号保存失败，请从桌面设置进入')}
    }
    form.reset()
    panel.close();panel.remove();prompt=null
    mount(raw,token)
   }catch(err){
    if(token!==epoch)return
    if(!prompt){lock();msg('隐私桌面未能启动');return}
    error.textContent=err.message
    submit.disabled=false
    fields.password.value=''
    fields.password.focus()
   }
  }
  panel.showModal()
  fields.password.focus()
 }
 function mount(raw,token){
  const host=viewDialog=document.createElement('dialog')
  host.id='privateView'
  host.oncancel=e=>{e.preventDefault();lock()}
  const child=frame=document.createElement('iframe')
  child.title='隐私空间'
  let last=Promise.resolve()
  const live=()=>token===epoch&&PrivateStore.open()
  const fail=()=>{
   if(!live())return
   lock()
   msg('隐私空间加载失败，原数据已保留')
  }
  const session=child.tablaySession={
   read:()=>live()?raw:null,
   write(next){
    if(!live())return false
    raw=next
    last=PrivateStore.save(next)
    last.catch(err=>{if(live())session.error?.(err.message)})
    return true
   },
   flush:()=>last,
   ready(){if(live()){clearTimeout(loadingTimer);child.focus()}},
   fail,lock,
   async visit(url){
    if(!live()||!Core.web(url))return
    try{await last}catch{return}
    if(!live())return
    await lock()
    location.assign(url)
   },
   search(id,word,url){
    if(id!=='browser')return session.visit(url)
    if(!live())return
    Platform.search(word).then(lock,err=>session.error?.(err.message))
   },
   publicItems:()=>live()?listItems():[],
   receive:item=>live()&&receive(item),
   remove:(uid,revision)=>live()&&remove(uid,revision,true)
  }
  if(Core.via){
   if(typeof viaFrameShell==='undefined')return fail()
   const parts=[...document.querySelectorAll('[data-bundle]')]
   child.srcdoc=viaFrameShell.replace(/<@(\d+)@>/g,(_,i)=>parts[i].outerHTML)
  }else if(Platform.extension)child.src=Platform.api.runtime.getURL('index.html')
  else child.srcdoc=previewShell
  host.append(child)
  document.body.append(host)
  host.showModal()
  loadingTimer=setTimeout(fail,12000)
 }
 // Transfer only explicit shortcuts. Never copy a browser bookmark identity,
 // custom search engine, saved HTML or the clipboard across the boundary.
 function listItems(){
  const entries=[]
  function visit(parent,path){
   for(const item of parent.items){
    entries.push({item,path,revision:saved})
    if(item.items)visit(item,path+' › '+item.name)
   }
  }
  for(const page of state.pages)visit(page,pageName(page))
  return entries
 }
 function receive(source){
  if(readDesktop()!==saved||!current())return false
  function clean(x){
   const item={uid:Core.uid(),name:x.name}
   // The sender can be a disposable iframe. Its .map() would keep that realm's Array prototype.
   if(x.items)item.items=Array.from(x.items,clean)
   else{
    item.url=x.url
    if(x.id&&builtin[x.id])item.id=x.id
   }
   return item
  }
  const copy=clean(source),dest=current()
  insert(dest,copy)
  try{Core.validate(state,TARGET_INDEX)}
  catch{removeFrom(dest,copy);return false}
  return draw()
 }
 // An alternate layout stores folder names as well as shortcut positions.
 // Retire every moved reference before publishing the public revision.
 function forgetLayout(item){
  const moved=new Map()
  function collect(node){
   moved.set(node.uid,node)
   node.items?.forEach(collect)
  }
  collect(item)
  Core.excludeBookmarkItems?.(state,moved)
  if(!state.otherDesktop)return
  function keep(node){
   if(node.items)node.items=node.items.filter(keep)
   if(!moved.has(node.uid))return true
   if(!node.items?.length)return false
   // The other layout may hold unrelated sites in the same folder. Keep
   // their positions in a new folder without carrying over its identity.
   node.uid=Core.uid()
   node.name='文件夹'
   delete node.bookmarkId
   delete node.bookmarkSource
   delete node.bookmarkFolder
   return true
  }
  for(const page of state.otherDesktop.pages)page.items=page.items.filter(keep)
 }
 function remove(uid,revision,publicSource=false){
  if(readDesktop()!==saved||revision!==saved)return false
  const parent=folders().find(folder=>folder.items.some(x=>x.uid===uid))
  if(!parent)return false
  const item=parent.items.find(x=>x.uid===uid)
  if(publicSource)forgetLayout(item)
  removeFrom(parent,item)
  if(!draw())return false
  if(publicSource)configRepository.forgetPrevious()
  return true
 }
 function transfers(outgoing=false){
  const entries=outgoing?listItems():privateHost.publicItems()
  pop('桌面互传','<div class="line transferTabs"><button class="soft" aria-pressed="'+!outgoing+'">移入隐私空间</button>'+
   '<button class="soft" aria-pressed="'+outgoing+'">移至普通桌面</button></div>'+
   '<input class="field" type="search" aria-label="查找图标" placeholder="查找图标">'+
   '<small>'+(outgoing?'传出后可在普通桌面和备份中看到。':'移动仅移除普通桌面副本，原始书签和既有备份不变。')+'</small>'+
   '<div id="transferList"></div><small role="alert"></small>')
  const buttons=box.querySelectorAll('.transferTabs button')
  buttons[0].onclick=()=>transfers()
  buttons[1].onclick=()=>transfers(true)
  const list=$('#transferList'),filter=box.querySelector('input')
  async function send(entry,move){
   box.inert=true
   try{
    const {item,revision}=entry
    if(outgoing)await privateHost.flush()
    if(!(outgoing?privateHost.receive(item):receive(item)))throw Error('未传送，请检查桌面容量或自定义引擎')
    if(!outgoing)await privateHost.flush()
    if(move){
     if(!(outgoing?remove(item.uid,revision):privateHost.remove(item.uid,revision)))throw Error('已复制，原项目有变化，未删除')
     if(outgoing)await privateHost.flush()
    }
    dlg.close()
    msg(move?'已移动':'已复制')
   }catch(err){
    box.querySelector('[role=alert]').textContent=err.message
   }finally{box.inert=false}
  }
  function render(){
   list.replaceChildren()
   const term=filter.value.trim().toLowerCase()
   for(const entry of entries){
    const {item,path}=entry
    if(!(path+' '+item.name).toLowerCase().includes(term))continue
    const line=document.createElement('div')
    line.className='line'
    line.innerHTML=icon(item.items?'folder':'globe')+'<div>'+esc(item.name)+'<small>'+esc(path)+'</small></div>'+
     '<button class="soft">复制</button><button class="soft">移动</button>'
    line.lastElementChild.onclick=()=>send(entry,true)
    line.lastElementChild.previousElementSibling.onclick=()=>send(entry,false)
    list.append(line)
   }
   if(!list.childElementCount)list.textContent='没有可传送的图标'
  }
  filter.oninput=render
  render()
 }
 function setup(){
  bindPrivateGesture(privateHost?privateHost.lock:request)
  if(privateHost){
   const exit=document.createElement('button')
   exit.id='privateExit'
   exit.title='锁定并退出'
   exit.setAttribute('aria-label',exit.title)
   exit.innerHTML=icon('privateLock')
   exit.onclick=privateHost.lock
   document.body.append(exit)
   const transfer=document.createElement('button')
   transfer.id='privateTransfer'
   transfer.innerHTML=icon('copy')+'桌面互传'
   transfer.onclick=()=>transfers()
   $('#settings').before(transfer)
   privateHost.error=text=>statusText(text,true)
   privateHost.ready()
  }else{
   function leave(){
    if(prompt||viewDialog)lock()
   }
   window.addEventListener('pagehide',leave)
   document.addEventListener('visibilitychange',()=>{if(document.hidden)leave()})
  }
 }
 return {setup,request,command,submit}
})()
