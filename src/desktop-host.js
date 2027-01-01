// An adapter for reviewed, packaged desktop styles, not a security sandbox.
// No browser bookmark objects, DOM belonging to other plugins or writable
// references to the persisted desktop tree are handed to the renderer.
let desktopSession
// Preserve the view for in-place history and same-source updates, never
// across a desktop or source change.
function renderDesktopHistory(key){
 // History has already committed the revision. A mounted renderer may
 // recognize a local change and repaint it without replacing its surface.
 const localEdit=!!key&&key===desktopSession?.key
 try{if(desktopSession?.restoreHistory?.({localEdit})===true)return}
 catch(error){console.error(error)}
 const view=desktopSession?.captureView?.()
 renderDesk()
 if(view)desktopSession?.restoreView?.(view)
}
// A site edit (including undo/redo) changes the library, not the layout.
// Only the same desktop on the same library may receive its drafts.
function paintEditedPages(localEdit=true){
 const session=desktopSession
 const view=session?.captureView?.({localEdit})
 paint()
 if(view&&session.key===desktopSession?.key)desktopSession?.restoreView?.(view)
}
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
 const hooks=render.bridge?.({id,dataKey,data,readTree})||{}
 // A settings preview and the mounted board must see the same eligible
 // items, including separators and per-desktop bookmark copies.
 function readTree(source){
  const sites=[],items=new Map(),imported=[]
  const fromFile=!!state.fileSources?.[Core.siteSource(state,id)]
  const roots=new Set(source.pages)
  function add(item){
   if(hooks.allow?!hooks.allow(item):item.hidden)return null
   const {uid,name,url}=item
   if(!item.items&&!Core.web(url))return null
   items.set(uid,item)
   if(item.bookmarkId||fromFile&&!roots.has(item))imported.push(uid)
   if(item.items)return Object.freeze({uid,name,items:Object.freeze(item.items.map(add).filter(Boolean))})
   const link=Object.freeze({uid,name,url,...(item.description?{description:item.description}:{})})
   sites.push(link)
   return link
  }
  const tree=Object.freeze(source.pages.map(add).filter(Boolean))
  return {tree,items,sites,imported,fromFile}
 }
 function write(raw,edit){
  if(typeof raw!=='string'||raw.length>Core.layoutLimit)return false
  const prev=state.desktopData,key=dataKey()
  // A workshop opened from settings can edit a desktop in the background.
  // Its changes must never enter the visible desktop's Ctrl+Z stack.
  const undo=edit&&currentStyleId()===id&&prev?.[key]!==raw?LayoutHistory.desktop(key):null
  state.desktopData={...prev,[key]:raw}
  if(save(prev)){
   if(undo&&typeof edit==='string')msg(edit,undo)
   else if(undo)LayoutHistory.record(undo)
   return true
  }
  state.desktopData=prev
  return false
 }
 registerPlugin(id,{
  initialLayout:hooks.initialLayout,
  configuration:hooks.configuration,
  selfManaged:!!render.selfManaged,
  paths:hooks.paths??render.paths,
  shortcuts:hooks.shortcuts,draft:hooks.draft,
  settings(host){
   const key=dataKey()
   if(render.settings)return render.settings(host,{
    data:data(),scope:key,active:currentStyleId()===id,
    ...hooks.tools,
    current:()=>host.isConnected&&dataKey()===key?data():null,

    startMode:hooks.startMode?.(),
    change(raw,{refresh=true,edit=false}={}){
     if(!host.isConnected||dataKey()!==key)return false
     if(!write(raw,edit))return false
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
   const key=dataKey()
   const session=desktopSession={root,key,controller,responsive:!!render.responsive}
   const ownsSource=()=>desktopSession===session&&dataKey()===key
   // Accept storage changes and retire the old writer immediately. Do not
   // project thousands of links or create an icon renderer until visible.
   // The ordinary same-source checks still decide whether a view transfers.
   if(PageStandby.asleep){
    let view
    session.captureView=()=>view
    session.restoreView=next=>{view=next}
    PageStandby.watch({signal:controller.signal,sleep(){},wake(){
     if(!ownsSource())return
     renderDesk()
     if(view)desktopSession?.restoreView?.(view)
    }})
    return
   }
   if(css){
    const style=document.createElement('style')
    style.textContent=css
    root.append(style)
   }
   const {tree,items,sites,imported,fromFile}=readTree(state)
   const append=siteIcon.renderer(root,hooks.reuseIcons?controller.signal:null)
   function drawIcon(parent,uid,fallback){
    if(desktopSession===session&&items.has(uid)&&!items.get(uid).items)append(parent,items.get(uid),fallback)
   }
   if(append.setLargeBoard)drawIcon.setLargeBoard=append.setLargeBoard
   if(append.reuse)drawIcon.reuse=append.reuse
   if(append.share)drawIcon.share=append.share
   if(append.prime)drawIcon.prime=uid=>{
    if(desktopSession===session)append.prime(items.get(uid))
   }
   const urls=new Map(sites.map(x=>[x.uid,x.url]))
   const open=uid=>{
    if(!ownsSource()||organizing||!urls.has(uid))return
    location.assign(urls.get(uid))
    hooks.afterOpen?.()
   }
   try{
    const lifecycle=render({root,sites:Object.freeze(sites),open,signal:controller.signal,tree,drawIcon,icon,motion:motionEnabled,
     watchStandby:client=>PageStandby.watch({...client,signal:controller.signal}),
     fromFile,
     ...hooks.tools,...hooks.mount?.({imported,items,urls,ownsSource}),
     current:()=>ownsSource()?data():null,
     clock:{use24:state.use24,seconds:state.seconds},
     webSearch:{engine:state.engine,engines:Engines.list().map(({id,name})=>({id,name})),
      submit:(id,text)=>{
       if(ownsSource()&&!organizing&&Engines.find(id))return search(id,text)
      }},
     imported:Object.freeze(imported),data:data(),change:(raw,edit)=>ownsSource()&&write(raw,edit),
     preferences:()=>ownsSource()&&settings(id),exit:()=>ownsSource()&&view(false)})
    // Existing desktops return just a cleanup function. Animated desktops
    // may additionally settle or reverse a switch without rebuilding it.
    // Busy is optional. A sync should never need to know a plugin's DOM.
    if(typeof lifecycle==='function')session.cleanup=lifecycle
    else if(lifecycle)for(const key of ['enter','leave','reopen','cleanup','captureView','restoreView','restoreHistory','busy']){
     if(typeof lifecycle[key]==='function')session[key]=lifecycle[key]
    }
   }catch(error){
    console.error(error)
    unmountStyle()
    state.full=false
    draw()
    msg(spec.name+' 显示失败，已回到极简模式')
   }
  }
 })
}
