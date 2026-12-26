// Registration is local to this page. Only the reviewed scripts selected
// by the installer can supply handlers. Configuration holds no executable URLs.
const moduleHandlers=Object.create(null)
function registerPlugin(id,handlers){
 if(!feature(id)||Object.hasOwn(moduleHandlers,id)||typeof handlers.settings!=='function')
  throw Error('无效的插件入口 '+id)
 moduleHandlers[id]=Object.freeze(handlers)
}
