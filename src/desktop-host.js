// An adapter for reviewed, packaged desktop styles, not a security sandbox.
// No browser bookmark objects, DOM belonging to other plugins or writable
// references to the persisted desktop tree are handed to the renderer.
let desktopSession
function unmountStyle(){
 if(!desktopSession)return
 const {root,controller,cleanup}=desktopSession
 desktopSession=null
 controller.abort()
 try{cleanup?.()}catch(error){console.error(error)}
 root.remove()
}
function registerDesktop(id,render,css=''){
 const spec=Core.desktopFor(id)
 if(!spec?.community||Object.hasOwn(moduleHandlers,id)||typeof render!=='function')throw Error('Invalid desktop '+id)
 const dataKey=()=>Core.siteSource(state,id)==='local'?id:id+'-'+Core.siteSource(state,id)
 const data=()=>state.desktopData?.[dataKey()]||''
 function write(raw){
  if(typeof raw!=='string'||raw.length>1500000)return false
  const prev=state.desktopData
  state.desktopData={...prev,[dataKey()]:raw}
  if(save())return true
  state.desktopData=prev
  return false
 }
 moduleHandlers[id]={
  selfManaged:!!render.selfManaged,
  settings(host){
   if(render.settings)return render.settings(host,{
    data:data(),active:currentStyleId()===id,
    change(raw,{refresh=true}={}){
     if(!write(raw))return false
     if(refresh&&currentStyleId()===id)renderDesk()
     return true
    },
    async select(){
     if(!enabled(id))Core.setEnabled(state,id,true)
     if(await view(true,id)&&section===id)closeStudio()
    }
   })
   host.textContent=spec.about
   const v=document.createElement('small')
   v.textContent=spec.author+' · '+spec.version
   host.append(v)
  },
  render(){
   const root=document.createElement('section')
   root.className='communityDesktop'
   root.setAttribute('aria-label',spec.name)
   $('#extras').append(root)
   const controller=new AbortController()
   const session=desktopSession={root,controller,responsive:!!render.responsive}
   if(css){
    const style=document.createElement('style')
    style.textContent=css
    root.append(style)
   }
   const sites=[],items=new Map(),imported=[]
   function add(item){
    if(item.hidden&&(id!=='tiles'||item.hidden===true))return null
    const {uid,name,url}=item
    if(!item.items&&!Core.web(url))return null
    items.set(uid,item)
    if(item.bookmarkId)imported.push(uid)
    if(item.items)return Object.freeze({uid,name,items:Object.freeze(item.items.map(add).filter(Boolean))})
    const link=Object.freeze({uid,name,url})
    sites.push(link)
    return link
   }
   const tree=Object.freeze(state.pages.map(add).filter(Boolean))
   const append=siteIcon.renderer(root)
   function drawIcon(parent,uid){
    if(desktopSession===session&&items.has(uid)&&!items.get(uid).items)append(parent,items.get(uid))
   }
   const urls=new Map(sites.map(x=>[x.uid,x.url]))
   const open=uid=>{
    if(desktopSession===session&&!organizing&&urls.has(uid))location.assign(urls.get(uid))
   }
   try{
    const hooks=render({root,sites:Object.freeze(sites),open,signal:controller.signal,tree,drawIcon,icon,motion:motionEnabled,
     clock:{use24:state.use24,seconds:state.seconds},
     webSearch:{engine:state.engine,engines:Engines.list().map(({id,name})=>({id,name})),
      submit:(id,text)=>{
       if(desktopSession===session&&!organizing&&Engines.find(id))return search(id,text)
      }},
     imported:Object.freeze(imported),data:data(),change:raw=>desktopSession===session&&write(raw),
     preferences:()=>settings(id),exit:()=>view(false)})
    // Existing desktops return just a cleanup function. Animated desktops
    // may additionally settle or reverse a switch without rebuilding it.
    if(typeof hooks==='function')session.cleanup=hooks
    else if(hooks)for(const key of ['enter','leave','reopen','cleanup']){
     if(typeof hooks[key]==='function')session[key]=hooks[key]
    }
   }catch(error){
    console.error(error)
    unmountStyle()
    state.full=false
    draw()
    msg(spec.name+' 显示失败，已回到极简模式')
   }
  }
 }
}
