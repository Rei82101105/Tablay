// Via exposes a bookmark screen, but a standalone homepage has no extension
// bookmark permission. Merge only files the user picks. Never write to Via.
const ViaBookmarks=(()=>{
 const imported=()=>state.pages.find(p=>p.toolbar)
 function readHTML(html,previous){
  // Template contents stay inert, including remote icons and script elements.
  const tpl=document.createElement('template')
  tpl.innerHTML=html
  const root=tpl.content.querySelector('dl')
  if(!root)throw Error('未找到书签，请选择浏览器导出的书签 HTML。')
  let count=0,links=0,skipped=0
  function read(dl,parent,depth){
   if(depth>11)throw Error('书签超过 11 层，请分批导入。')
   // Netscape files have no stable folder IDs. Keep the first imported name
   // with the copy so a local rename survives later imports of the same file.
   const known=new Map(),renamed=new Map(),used=new Set(),out=[]
   function remember(index,name,item){
    if(!index.has(name))index.set(name,[])
    index.get(name).push(item)
   }
   function take(candidates){
    while(candidates?.length){
     const item=candidates.shift()
     if(used.has(item))continue
     used.add(item)
     return item
    }
   }
   for(const item of parent?.items||[]){
    if(!item.items||!item.bookmarkId?.startsWith('via-')||item.bookmarkSource)continue
    const name=item.bookmarkFolder||item.name
    remember(known,name,item)
    if(name!==item.name)remember(renamed,item.name,item)
   }
   for(const node of dl.children){
    if(node.tagName!=='DT')continue
    if(++count>10000)throw Error('书签过多，请分批导入。')
    const a=node.querySelector(':scope > a[href]'),h=node.querySelector(':scope > h3')
    if(a){
     const url=a.getAttribute('href').trim()
     if(!Core.web(url)){skipped++;continue}
     out.push({title:a.textContent,url})
     links++
    }else if(h){
     // Both <DT><H3>…</H3><DL> and <DT><H3>…</H3></DT><DL> occur.
     const child=node.querySelector(':scope > dl')||node.nextElementSibling
     if(child?.tagName!=='DL'){skipped++;continue}
     const title=(h.textContent.trim()||'未命名文件夹').slice(0,256)
     const old=take(known.get(title))||take(renamed.get(title))
     // Core compares the original title as well as the ID for imported copies.
     out.push({title:old?.bookmarkFolder||title,id:old?.bookmarkId||'via-'+Core.uid(),children:read(child,old,depth+1)})
    }
   }
   return out
  }
  const children=read(root,previous,1)
  if(!links)throw Error('未找到可导入的 HTTP 或 HTTPS 书签。')
  return {tree:{children:[{folderType:'bookmarks-bar',children}]},skipped}
 }
 function exportHTML(pages){
  const lines=['<!DOCTYPE NETSCAPE-Bookmark-file-1>','<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
   '<TITLE>Tablay</TITLE>','<H1>Tablay</H1>','<DL><p>']
  let links=0
  function write(items,indent){
   for(const item of items){
    const name=esc(item.name.replace(/[\r\n]+/g,' '))
    if(item.items){
     lines.push(indent+'<DT><H3>'+name+'</H3>',indent+'<DL><p>')
     write(item.items,indent+'    ')
     lines.push(indent+'</DL><p>')
    }else if(Core.web(item.url)){
     lines.push(indent+'<DT><A HREF="'+esc(item.url)+'">'+name+'</A>')
     links++
    }
   }
  }
  for(const page of pages)write(page.items,'    ')
  if(!links)throw Error('所选桌面没有可导出的网址。')
  lines.push('</DL><p>')
  const file=new Blob([lines.join('\r\n')],{type:'text/html;charset=utf-8'})
  const a=document.createElement('a')
  a.download='Tablay-bookmarks.html'
  a.href=URL.createObjectURL(file)
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
 }
 function panel(el){
  el.innerHTML='<div class="surface backupActions">'+
   '<button id="viaOpenBookmarks">'+icon('book')+'打开 Via 书签</button>'+
   '<button id="viaBookFiles">'+icon('folder')+'本机书签库</button>'+
   '<button id="viaImport">'+icon('upload')+'合并书签 HTML</button>'+
   '<input type="file" id="viaFile" accept=".html,.htm,text/html" hidden></div>'+
   '<p class="backupWarning" id="viaStatus" role="status"></p>'+
   '<div class="surface backupActions" id="viaResult" hidden>'+
   '<button id="viaUndo">'+icon('history')+'撤销本次合并</button></div>'+
   '<div class="surface">'+row('导出范围','','<select aria-label="导出范围" id="viaScope">'+
    '<option value="bar">收藏夹栏副本</option><option value="current">当前桌面</option><option value="all">全部桌面</option></select>')+
    '<div class="backupActions"><button id="viaExport">'+icon('downfile')+'导出书签 HTML</button></div></div>'
  const find=id=>el.querySelector('#'+id)
  const input=find('viaFile'),scope=find('viaScope'),status=find('viaStatus'),button=find('viaImport')
  const report=text=>{status.textContent=text}
  const setScope=()=>{
   scope.options[0].hidden=!imported()
   scope.value=imported()?'bar':'current'
  }
  setScope()
  button.disabled=!Core.canView(state,state.layout)
  report(button.disabled?'请先启用桌面插件，再合并书签。':'仅补充缺少的书签，不会删除或覆盖原件。')
  find('viaOpenBookmarks').onclick=()=>location.assign('via://bookmarks')
  find('viaBookFiles').onclick=()=>BookmarkFiles.show()
  button.onclick=()=>input.click()
  input.onchange=async()=>{
   const file=input.files[0]
   input.value=''
   if(!file)return
   if(file.size>5000000)return report('文件超过 5 MB，请分批导入。')
   const source=state,version=saved
   button.disabled=true
   try{
    const [text]=await Promise.all([file.text(),ensureCatalog()])
    if(!el.isConnected||!studio.open)return
    if(state!==source||saved!==version||readDesktop()!==version)return report('桌面已更改，请重新选择文件。')
    const {tree,skipped}=readHTML(text,imported())
    const result=Core.importToolbar(source,tree,builtin)
    const ignored=skipped+result.skipped
    const summary=(result.links||result.folders?'新增 '+result.links+' 个网站、'+result.folders+' 个文件夹':'没有新增书签')+
     (ignored?'，跳过 '+ignored+' 项':'')
    if(!result.links&&!result.folders)return report(summary)
    if(!apply(result.state))return
    const merged=saved
    setScope()
    report(summary)
    find('viaResult').hidden=false
    find('viaUndo').onclick=()=>{
     if(saved!==merged||readDesktop()!==merged)return report('桌面已更改，无法撤销。')
     if(!apply(source))return
     setScope()
     find('viaResult').hidden=true
     find('viaUndo').onclick=null
     report('已撤销合并。')
    }
   }catch(e){report(e.message||'无法读取书签文件。')}
   finally{button.disabled=!Core.canView(state,state.layout)}
  }
  function apply(next){
   const previous=state
   state=next
   if(!save()){
    state=previous
    report('无法保存书签，原有桌面未修改。')
    return false
   }
   if(organizing)organize(false)
   return draw()
  }
  find('viaExport').onclick=()=>{
   try{
    const pages=scope.value==='all'?state.pages:[scope.value==='bar'?imported():current()]
    exportHTML(pages)
   }catch(e){report(e.message||'无法导出书签。')}
  }
 }
 return {open:()=>settings('bookmarks'),panel}
})()
function bookmarkPage(el){ViaBookmarks.panel(el)}
