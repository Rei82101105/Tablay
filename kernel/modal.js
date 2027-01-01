// The shell is persistent, its controls are not. Let close listeners (for
// example search resume) inspect their controls before retiring the view.
const pop=(()=>{
 let revision=0
 function owner(){
  const current=revision
  return ()=>current===revision
 }
 dlg.addEventListener('close',()=>{
  if(dlg.open)return
  const current=owner()
  setTimeout(()=>{
   if(current())UIMotion.afterClose(dlg,()=>{
    if(current()&&!dlg.open)box.replaceChildren()
   })
  },0)
 })
 function show(title,content){
  revision++
  hidePanel()
  $('h2').textContent=title
  box.innerHTML=content
  if(!dlg.open)UIMotion.show(dlg)
  box.scrollTop=0
 }
 show.owner=owner
 return show
})()
