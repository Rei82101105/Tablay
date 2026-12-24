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
function registerDesktop(id,render){
 const spec=Core.desktopFor(id)
 if(!spec?.community||Object.hasOwn(moduleHandlers,id)||typeof render!=='function')throw Error('Invalid desktop '+id)
 moduleHandlers[id]={
  settings(host){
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
   const session=desktopSession={root,controller}
   const sites=[]
   function add(item){
    if(item.items)item.items.forEach(add)
    else if(Core.web(item.url))sites.push(Object.freeze({uid:item.uid,name:item.name,url:item.url}))
   }
   state.pages.forEach(add)
   const urls=new Map(sites.map(x=>[x.uid,x.url]))
   const open=uid=>{
    if(desktopSession===session&&!organizing&&urls.has(uid))location.assign(urls.get(uid))
   }
   try{
    const cleanup=render({root,sites:Object.freeze(sites),open,signal:controller.signal})
    if(typeof cleanup==='function')session.cleanup=cleanup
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
