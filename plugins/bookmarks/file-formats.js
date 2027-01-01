// Local formats converge on the same portable tree. Neither HTML nor any
// imported identifier, event handler, script, icon or relative URL is mounted.
function attachBookFormats(host){
 const clean=(value,fallback)=>((typeof value==='string'?value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g,' ').trim():'')||fallback).slice(0,256)
 const tooDeep=()=>Error('文件夹超过 64 层，请拆分文件后重试。')
 function parseBook(filename,text,collectIcon){
  const nodes=[],name=clean(filename.replace(/\.(html?|json|csv|tsv|md|markdown|txt)$/i,''),'未命名书签库')
  let count=0,links=0,skipped=0
  function add(list,item){
   if(++count>150000)throw Error('超过 15 万条记录，请拆分文件后重试。')
   list.push(item)
  }
  function folder(list,title){
   const children=[]
   add(list,{title:clean(title,'未命名文件夹'),children})
   return children
  }
  function link(list,title,address,details){
   const raw=typeof address==='string'?address.trim():''
   if(!host.web(raw)){skipped++;return}
   const u=new URL(raw)
   if(u.href.length>8192){skipped++;return}
   const description=clean(details,'')
   add(list,{title:clean(title,u.hostname),url:u.href,...(description?{description}:{})})
   links++
   return u.href
  }
  function html(){
   const tpl=document.createElement('template')
   tpl.innerHTML=text
   // A Netscape folder's DL may be inside its DT, after </DT> or in a
   // description. Walk in document order, consuming each heading only once.
   const lists=new Map(),pending=new Map()
   const root=tpl.content
   const hasLists=!!root.querySelector('dl')
   for(const el of root.querySelectorAll('dl,h3,a[href]')){
    const parent=el.parentElement?.closest('dl')
    if(hasLists&&!parent&&el.tagName!=='DL')continue
    const {list,depth}=lists.get(parent)||{list:nodes,depth:0}
    if(el.tagName==='DL'){
     const into=pending.get(list)
     if(into&&depth>=64)throw tooDeep()
     lists.set(el,{list:into||list,depth:depth+(into?1:0)})
     pending.delete(list)
    }else if(el.tagName==='H3'&&hasLists){
     pending.set(list,folder(list,el.textContent))
    }else if(el.tagName==='A'){
     pending.delete(list)
     const note=el.closest('dt')?.nextElementSibling
     const url=link(list,el.textContent,el.getAttribute('href'),note?.tagName==='DD'?note.textContent:'')
     if(url&&collectIcon&&el.hasAttribute('icon'))collectIcon(url,el.getAttribute('icon'))
    }
   }
  }
  function json(){
   let data
   try{data=JSON.parse(text)}catch{throw Error('JSON 格式有误，请检查文件是否完整。')}
   function visit(list,input,depth){
    if(depth>64)throw tooDeep()
    for(const x of input){
     if(typeof x==='string'){link(list,'',x);continue}
     const children=x?.children??x?.items
     if(Array.isArray(children))visit(folder(list,x.title||x.name),children,depth+1)
     else link(list,x?.title||x?.name,x?.url||x?.uri||x?.href||x?.link,x?.description)
    }
   }
   const top=data?.roots?Object.values(data.roots):data?.bookmarks??data?.pages??data
   visit(nodes,Array.isArray(top)?top:[top],0)
  }
  function csv(){
   const sep=/\.tsv$/i.test(filename)||text.split(/\r?\n/,1)[0].includes('\t')?'\t':','
   const dirs=new Map()
   let fields=[],value='',quoted=false,headers=null
   function consume(row){
    if(!row.some(s=>s.trim()))return
    if(!headers){
     const keys=row.map(s=>s.trim().toLowerCase())
     const column=names=>keys.findIndex(key=>names.includes(key))
     const url=column(['url','uri','link','href','网址','链接','地址'])
     if(url>=0){
      headers={url,title:column(['name','title','名称','标题','书签名称']),path:column(['folder','path','collection','文件夹','分类','路径']),
       description:column(['description','note','notes','描述','备注','说明'])}
      return
     }
     const first=/^https?:\/\//i.test(row[0].trim())
     headers={url:first?0:1,title:first?1:0,path:2}
    }
    const path=(row[headers.path]||'').split(/[\\/>]/).map(s=>s.trim()).filter(Boolean)
    if(path.length>64)throw tooDeep()
    let list=nodes,key=''
    for(const part of path){
     key+='/'+part
     if(!dirs.has(key))dirs.set(key,folder(list,part))
     list=dirs.get(key)
    }
    link(list,row[headers.title],row[headers.url],row[headers.description])
   }
   for(let i=0;i<=text.length;i++){
    const c=text[i]??'\n'
    if(c==='"'&&(quoted||!value)){
     if(quoted&&text[i+1]==='"'){value+='"';i++}
     else quoted=!quoted
    }else if(!quoted&&(c===sep||c==='\n'||c==='\r')){
     fields.push(value);value=''
     if(c!==sep){consume(fields);fields=[]}
    }else value+=c
   }
   if(quoted)throw Error('CSV 中的引号未闭合，请检查文件。')
  }
  function lines(){
   const stack=[{level:0,list:nodes}]
   let fence=''
   for(const line of text.split(/\r?\n/)){
    const mark=line.trim().match(/^(~{3,}|\x60{3,})/)
    if(mark){if(!fence)fence=mark[1];else if(mark[1].startsWith(fence))fence='';continue}
    if(fence)continue
    const heading=line.match(/^\s*(#{1,6})\s+(.+)/)
    if(heading){
     const level=heading[1].length
     while(stack.at(-1).level>=level)stack.pop()
     stack.push({level,list:folder(stack.at(-1).list,heading[2])});continue
    }
    const list=stack.at(-1).list
    let found=false
    for(const m of line.matchAll(/(!?)\[([^\]\n]{0,512})\]\(\s*<?([^\s()<>]*(?:\([^\s()]*\)[^\s()<>]*)*)>?(?:\s+["'][^"']*["'])?\s*\)/g)){
     found=true
     if(!m[1])link(list,m[2],m[3])
    }
    if(found)continue
    const raw=line.replace(/^\s*(?:[-*+]|\d+\.)\s+/,'').trim()
    const u=raw.match(/<?https?:\/\/[^\s<>]+>?/i)
    if(u)link(list,raw.replace(u[0],''),u[0].replace(/[<>]/g,''))
   }
  }
  text=text.replace(/^\ufeff/,'').trim()
  if(/\.(csv|tsv)$/i.test(filename))csv()
  else if(/\.(md|markdown|txt)$/i.test(filename))lines()
  else if(/\.json$/i.test(filename)||/^[\[{]/.test(text))json()
  else if(/\.html?$/i.test(filename)||text.startsWith('<'))html()
  else lines()
  if(!links)throw Error('未找到可用的 HTTP 或 HTTPS 书签。请检查文件格式和网址。')
  return {name,nodes,skipped}
 }
 function exportBook(nodes){
  const encode=s=>s.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  const lines=['<!DOCTYPE NETSCAPE-Bookmark-file-1>','<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">','<TITLE>Bookmarks</TITLE>']
  function write(list,level){
   const space='  '.repeat(level)
   lines.push(space+'<DL><p>')
   for(const node of list){
    const name=encode(node.title)
    if(node.children){lines.push(space+'  <DT><H3>'+name+'</H3>');write(node.children,level+1)}
    else if(host.web(node.url)){
     lines.push(space+'  <DT><A HREF="'+encode(node.url)+'">'+name+'</A>')
     if(node.description)lines.push(space+'  <DD>'+encode(node.description))
    }
   }
   lines.push(space+'</DL><p>')
  }
  write(nodes,0)
  return lines.join('\n')
 }
 Object.assign(host,{parseBook,exportBook})
}
if(typeof module!=='undefined')module.exports=attachBookFormats
else attachBookFormats(Core)
