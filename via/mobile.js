// Let Android dismiss the topmost custom surface without adding history entries.
// Native dialogs and popovers already participate in the browser's close stack.
function setupViaBack(closeMenu){
 if(typeof CloseWatcher!=='function')return
 const menu=$('#deskMenu'),contextMenu=$('#dirMenu')
 const contextOpen=()=>contextMenu&&!contextMenu.hidden
 let watcher
 function exposed(){
  return !dlg.open&&!studio.open&&(!menu.hidden||contextOpen()||opened||organizing||!engineRow.hidden||!sug.hidden)
 }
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
   if(contextOpen())DeskContext.dismiss()
   else if(!menu.hidden)closeMenu(true)
   else if(!engineRow.hidden||!sug.hidden)hidePanel()
   else if(workspace&&drag)cancelDrag()
   else if(workspace&&opened)folderBack()
   else if(feature('full')&&DeskBatch.active())DeskBatch.clear()
   else if(organizing)organize(false)
   sync()
  }
 }
 const observer=new MutationObserver(sync)
 for(const node of [dlg,studio,menu,contextMenu,$('#folderLayer'),engineRow,sug,$('#editMode')]){
  if(node)observer.observe(node,{attributeFilter:['open','hidden','aria-pressed']})
 }
 sync()
}
