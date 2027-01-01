// Page metadata lives next to the layout. A page holds references to existing
// groups, never copies of bookmarks or media. Switching pages is a local read.
function tilePages(model,scope){
 const first='home',groups=[],positions=new Map()
 const list=()=>model.tilePages||[{id:first,name:'第一页'}]
 const key=scope&&'tablay.tiles.page.'+scope
 const find=id=>list().find(p=>p.id===id)
 const owner=g=>g.page||first
 let id=first
 if(key&&model.tilePages){
  try{const last=sessionStorage.getItem(key);if(find(last))id=last}catch{}
 }
 function refresh(){
  groups.length=0
  for(const group of model.groups)if(owner(group)===id)groups.push(group)
 }
 refresh()
 function select(next){
  if(!find(next))return false
  id=next
  refresh()
  if(key)try{sessionStorage.setItem(key,id)}catch{}
  return true
 }
 // Keep the original array alive for the folder conversion and sync helpers.
 function replace(all){
  model.groups.length=0
  for(const group of all)model.groups.push(group)
 }
 function combine(){
  if(!model.tilePages)return groups
  const rest=model.groups.filter(g=>owner(g)!==id)
  for(const g of groups)if(id!==first)g.page=id
  const before=new Set(list().slice(0,list().findIndex(p=>p.id===id)).map(p=>p.id))
  const n=rest.findIndex(g=>!before.has(owner(g)))
  return n<0?rest.concat(groups):rest.slice(0,n).concat(groups,rest.slice(n))
 }
 // Plan changes first. No visible switch or partial mutation if storage rejects the edit.
 function plan({kind,target,name,group}){
  const pages=list().map(p=>({...p}))
  let all=model.groups,next=id
  if(group&&!groups.includes(group))return
  if(kind==='add'){
   if(pages.length>=64)return
   target='p-'+Core.uid()
   pages.push({id:target,name})
   next=target
  }else if(!find(target))return
  else if(kind==='rename')pages.find(p=>p.id===target).name=name
  else if(kind==='remove'){
   if(target===first||all.some(g=>owner(g)===target))return
   pages.splice(pages.findIndex(p=>p.id===target),1)
   if(id===target)next=first
  }
  if(group){
   if(target===id)return
   const moved={...group}
   delete moved.lane
   if(target===first)delete moved.page
   else moved.page=target
   all=all.filter(g=>g!==group).concat(moved)
  }
  return {next,all,pages}
 }
 return {groups,positions,owner,list,find,select,replace,combine,plan,
  get id(){return id},
  get lanes(){return id===first?model.lanes:find(id).lanes||0},
  set lanes(value){
   if(id===first)model.lanes=value
   else if(value)find(id).lanes=value
   else delete find(id).lanes
  }}
}

function tilePageRail({rail,root,menus,model,pages,signal,open,commit,current,icon,arrange}){
 const {action,pop,submenu}=menus
 const list=make('div','t-pages',rail)
 list.setAttribute('role','group')
 list.setAttribute('aria-label','磁贴页面')
 const controls=new Map()
 const add=action(rail,'新建页面','plus',()=>edit(add))
 add.setAttribute('aria-haspopup','dialog')
 function edit(anchor,page,group){
  if(signal.aborted||root.querySelector('.t-page-edit[open]'))return
  const before=current(),dialog=make('dialog','uiSheet t-page-edit',root)
  const form=make('form','',dialog)
  const title=page?'重命名页面':group?'移到新页面':'新建页面'
  dialog.setAttribute('aria-label',title)
  make('h2','',form).textContent=title
  const input=make('input','field',form)
  input.setAttribute('aria-label','页面名称')
  input.maxLength=48
  input.autocomplete='off'
  let index=pages.list().length+1
  while(pages.list().some(p=>p.name==='第 '+index+' 页'))index++
  input.value=page?page.name:'第 '+index+' 页'
  const note=make('small','',form)
  note.setAttribute('role','status')
  const hint=group?'整个分组及其磁贴将一起移动。':'右键点击分组标题，即可将整组磁贴移到其他页面。'
  note.textContent=hint
  const actions=make('div','t-page-actions',form)
  const cancel=button(actions,'取消',()=>dialog.close(),'btn soft')
  cancel.type='button'
  cancel.textContent='取消'
  const submit=make('button','btn primary',actions)
  submit.type='submit'
  submit.textContent=page?'保存':group?'创建并移动':'创建'
  let saved=false
  form.onsubmit=e=>{
   e.preventDefault()
   if(!dialog.open||signal.aborted)return
   const name=input.value.trim()
   if(!name||pages.list().some(p=>p.id!==page?.id&&p.name===name)){
    note.textContent=name?'已有同名页面，请换个名称。':'请填写页面名称。'
    input.focus()
    return
   }
   if(before!==current()||!commit({kind:page?'rename':'add',name,target:page?.id,group})){
    note.textContent='保存失败，请关闭后重试。'
    return
   }
   saved=true
   dialog.close()
  }
  input.oninput=()=>{note.textContent=hint}
  dialog.onclose=()=>{
   dialog.remove()
   if(!signal.aborted)(saved?controls.get(pages.id):anchor)?.focus({preventScroll:true})
  }
  UIMotion.show(dialog,anchor)
  input.focus()
  input.select()
 }
 function pageMenu(b,page,event){
  event.preventDefault()
  event.stopPropagation()
  menus.begin()
  action(pop,'重命名页面','edit',()=>edit(b,page))
  if(!add.hidden)action(pop,'新建页面','plus',()=>edit(b))
  if(page.id!=='home'&&!model.groups.some(g=>g.page===page.id))
   action(pop,'删除空白页','trash',()=>commit({kind:'remove',target:page.id}))
  if(page.id===pages.id&&!root.classList.contains('editing'))action(pop,'触控整理','grid',arrange)
  menus.present(b,event)
 }
 function update(catalog){
  const data=pages.list()
  for(const [id,b] of controls)if(!pages.find(id)){b.remove();controls.delete(id)}
  data.forEach((page,i)=>{
   let b=controls.get(page.id)
   if(!b){
    const id=page.id
    b=action(list,page.name,'grid',()=>open(id))
    controls.set(id,b)
    b.setAttribute('aria-haspopup','menu')
    b.oncontextmenu=e=>pageMenu(b,pages.find(id),e)
    b.ondblclick=()=>edit(b,pages.find(id))
    b.dataset.tilePage=id
   }
   const label=!model.tilePages?'已固定':page.name
   b.title=label
   b.setAttribute('aria-label',label)
   b.setAttribute('aria-pressed',String(!catalog&&pages.id===page.id))
   b.lastElementChild.textContent=label
   if(data.length>1)b.firstElementChild.textContent=String(i+1)
   else b.firstElementChild.innerHTML=icon('grid')
  })
  add.hidden=data.length>=64
  const selected=controls.get(pages.id)
  if(selected&&!catalog)selected.scrollIntoView({block:'nearest',inline:'nearest'})
 }
 function offerMove(group,anchor){
  submenu('移到页面',panel=>{
   for(const page of pages.list())if(page.id!==pages.id){
    const pick=action(panel,page.name,'grid',()=>commit({kind:'move',target:page.id,group}))
    pick.title=page.name
   }
   if(!add.hidden)action(panel,'新建页面','plus',()=>edit(anchor,null,group))
  })
 }
 return {update,offerMove,focus:()=>controls.get(pages.id)?.focus({preventScroll:true})}
}
