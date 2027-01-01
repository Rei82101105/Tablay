// Android's default search belongs to Via. Suggestions stay on this page.
const Platform=(()=>{
 function search(text){
  location.assign('via://search?q='+encodeURIComponent(text))
 }

 function setup(closeMenu){
  if(location.protocol==='about:')PaperMedia.useImageStorage(PaperMedia.imageData)
  if(typeof CloseWatcher!=='function')return
  const menu=$('#deskMenu')
  let watcher
  const exposed=()=>!dlg.open&&!studio.open&&(!menu.hidden||!engineRow.hidden||!sug.hidden||organizing)
  function sync(){
   if(!exposed()){
    watcher?.destroy()
    watcher=null
    return
   }
   if(watcher)return
   watcher=new CloseWatcher()
   watcher.onclose=()=>{
    watcher=null
    if(!exposed())return
    if(!menu.hidden)closeMenu(true)
    else if(!engineRow.hidden||!sug.hidden)hidePanel()
    else if(organizing)organize(false)
    sync()
   }
  }
  const observer=new MutationObserver(sync)
  for(const node of [dlg,studio,menu,engineRow,sug,$('#editMode')])
   observer.observe(node,{attributeFilter:['open','hidden','aria-pressed']})
  sync()
 }
 return {search,wordmarks:ViaWordmarks,setup,extension:false,showSource:false,via:true}
})()
