// Let Android dismiss the topmost custom surface without adding history entries.
// Native dialogs and popovers already participate in the browser's close stack.
function setupViaBack(closeMenu){
 if(typeof CloseWatcher!=='function')return
 const menu=$('#deskMenu'),directoryMenu=$('#dirMenu')
 let watcher
 function exposed(){
  return !dlg.open&&!studio.open&&(!menu.hidden||!directoryMenu.hidden||opened||organizing||!engineRow.hidden||!sug.hidden)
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
   if(!directoryMenu.hidden)Directory.dismiss()
   else if(!menu.hidden)closeMenu(true)
   else if(!engineRow.hidden||!sug.hidden)hidePanel()
   else if(drag)cancelDrag()
   else if(opened)folderBack()
   else if(DeskBatch.active())DeskBatch.clear()
   else if(organizing)organize(false)
   sync()
  }
 }
 const observer=new MutationObserver(sync)
 for(const node of [dlg,studio,menu,directoryMenu,layer,engineRow,sug,$('#editMode')]){
  observer.observe(node,{attributeFilter:['open','hidden','aria-pressed']})
 }
 sync()
}
