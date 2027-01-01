// Read only project descriptors, previews and the selected assets. A handle
// returned by the picker is independent of optional Steam auto-discovery.
const WallpaperProjects=(()=>{
 const types={scene:'场景',video:'视频',web:'网页',image:'图片',application:'应用',other:'其他'}
 const origins={builtin:'内置',workshop:'创意工坊',local:'我的项目',backup:'备份',picked:'本地目录'}
 const media=/\.(?:mp4|m4v|webm|avi|mkv|mov|wmv|mpeg|mpg)$/i
 const picture=/\.(?:png|jpe?g|webp|avif|gif|bmp)$/i
 function relative(name){
  if(typeof name!=='string'||/[:\x00-\x1f]/.test(name))return ''
  const parts=name.replaceAll('\\','/').replace(/^(\.\/)+/,'').split('/')
  return parts.some(part=>!part||part==='.'||part==='..')?'':parts.join('/')
 }
 function kindOf(type,path,pkg){
  const kind=String(type||'').toLowerCase().trim()
  if(kind==='app')return 'application'
  if(kind==='picture')return 'image'
  if(kind)return Object.hasOwn(types,kind)?kind:'other'
  if(media.test(path))return 'video'
  if(picture.test(path))return 'image'
  if(/\.html?$/i.test(path))return 'web'
  if(/\.exe$/i.test(path))return 'application'
  return pkg||/\.(json|pkg)$/i.test(path)?'scene':'other'
 }
 function sourceOf(folder){
  if(/(^|\/)(431960|workshop)(\/|$)/i.test(folder))return 'workshop'
  if(/(^|\/)defaultprojects(\/|$)/i.test(folder))return 'builtin'
  if(/(^|\/)myprojects(\/|$)/i.test(folder))return 'local'
  if(/(^|\/)backup(\/|$)/i.test(folder))return 'backup'
  return 'picked'
 }
 async function project(root,folder,config,find,onlyPackage){
  if(config.size>2097152)throw Error('项目描述文件过大')
  const meta=JSON.parse((await config.text()).replace(/^\uFEFF/,''))
  if(!meta||typeof meta!=='object'||Array.isArray(meta))throw Error('项目描述无效')
  const path=relative(meta.file)
  const pkg=await find('scene.pkg')||onlyPackage
  const scene=pkg||await find('scene.json')
  const kind=kindOf(meta.type,path,scene)
  let file=path&&await find(path)
  if(meta.file&&!path)file=null
  else if(kind==='scene')file=file&&/\.(json|pkg)$/i.test(path)&&path.toLowerCase()!=='project.json'?file:scene
  else if(kind==='web')file=file&&/\.(html?|pkg)$/i.test(path)?file:pkg||await find('index.html')
  else if(kind==='video'&&!media.test(path)||kind==='image'&&!picture.test(path)||
   kind==='application'&&!/\.exe$/i.test(path)||kind==='other')file=null
  const ready=!!file
  let preview
  for(const name of [relative(meta.preview),'preview.jpg','preview.png','preview.gif','preview.webp','preview.jpeg']){
   if(picture.test(name)&&(preview=await find(name)))break
  }
  if(!preview&&kind==='image'&&picture.test(path))preview=file
  const name=folder.split('/').at(-1)
  const title=typeof meta.title==='string'&&meta.title.trim()||name
  const item={id:'dir:'+root+'/'+folder,folder:name,title:title.slice(0,180),kind,source:sourceOf(folder),
   stamp:String(config.lastModified),ready,cover:!!preview,preview,file,root,route:folder}
  const workshop=meta.workshopid
  if((typeof workshop==='string'||Number.isSafeInteger(workshop))&&/^[1-9]\d{0,19}$/.test(workshop))
   item.workshop=String(workshop)
  if(kind==='scene'&&ready){
   // Some workshop packages declare scene.json but ship only a renamed .pkg.
   item.entry=file===scene?file.name:path
   item.meta={type:'scene',file:item.entry,general:{properties:meta.general?.properties||{}}}
   if(meta.general?.supportsaudioprocessing===true)item.meta.general.supportsaudioprocessing=true
   item.asset=async key=>{
    const safe=relative(key)
    if(!safe||safe.length>1024||!/\.(?:json|tex|png|jpe?g|bmp|gif|webp|avif|mp4|m4v|webm|wav|mp3|ogg|flac|m4a|aac|opus|mdl|model|vtx|vvd|anim|obj|glb|gltf|ttf|otf|woff2?|vert|frag|glsl|inc)$/i.test(safe))return null
    const entry=await find(safe)
    const limit=/\.(wav|mp3|ogg|flac|m4a|aac|opus)$/i.test(safe)?128*1024*1024:Infinity
    if(entry?.size>limit)return null
    const asset=await fileOf(entry)
    return asset&&asset.size<=limit?asset:null
   }
  }
  return item
 }
 function allowed(name,child){
  // Don't enumerate unrelated games when the user chooses a whole Steam folder.
  const next=child.toLowerCase()
  switch(name.toLowerCase()){
   case 'steam':case 'steamlibrary':return next==='steamapps'
   case 'steamapps':return next==='common'||next==='workshop'
   case 'common':return next==='wallpaper_engine'
   case 'wallpaper_engine':return next==='projects'
   case 'workshop':return next==='content'
   case 'content':return next==='431960'
   case 'projects':return next!=='templates'
  }
  return !next.startsWith('.')&&!['node_modules','$recycle.bin','system volume information'].includes(next)
 }
 async function files(list,valid=()=>true){
  const paths=new Map(),packages=new Map(),items=[]
  let skipped=0
  for(const file of list){
   const path=file.webkitRelativePath.toLowerCase()
   paths.set(path,file)
   if(path.endsWith('.pkg')){
    const folder=path.slice(0,path.lastIndexOf('/'))
    packages.set(folder,packages.has(folder)?null:file)
   }
  }
  for(const [key,config] of paths){
   if(!valid())break
   if(!key.endsWith('/project.json'))continue
   const folder=config.webkitRelativePath.slice(0,-13)
   const chain=folder.split('/')
   if(chain.some((name,i)=>i&&!allowed(chain[i-1],name)))continue
   const find=name=>paths.get(folder.toLowerCase()+'/'+name.toLowerCase())
   try{items.push(await project('files',folder,config,find,packages.get(folder.toLowerCase())))}catch{skipped++}
  }
  return {items,skipped}
 }
 async function directory(record,valid=()=>true,route){
  const items=[]
  let skipped=0
  async function walk(dir,folder,depth){
   if(!valid())return
   const children=new Map()
   for await(const entry of dir.values()){
    if(!valid())return
    children.set(entry.name.toLowerCase(),entry)
   }
   const machineRoot=record.machine&&dir===record.handle
   const config=!machineRoot&&children.get('project.json')
   if(config?.kind==='file'){
    async function find(path){
     const [name,...rest]=path.split('/')
     let item=children.get(name.toLowerCase())
     try{
      for(let i=0;i<rest.length;i++)item=i===rest.length-1?await item.getFileHandle(rest[i]):await item.getDirectoryHandle(rest[i])
      return item?.kind==='file'?item:undefined
     }catch{return undefined}
    }
    const packages=[...children.values()].filter(entry=>entry.kind==='file'&&/\.pkg$/i.test(entry.name))
    try{
     const item=await project(record.id,folder,await config.getFile(),find,packages.length===1?packages[0]:null)
     // Wallpaper Machine keeps the Workshop ID as the directory name even
     // when the downloaded project.json omits it. Starter projects have none.
     if(record.machine&&/^[1-9]\d{0,19}$/.test(item.folder)){
      item.workshop??=item.folder
      item.source='workshop'
     }
     items.push(item)
    }catch{skipped++}
    return
   }
   if(record.machine&&!machineRoot)return
   // Only fan out the flat project collections. Keep nested paths sequential
   // so a deep directory tree cannot multiply concurrent file requests.
   const folders=[]
   for(const entry of children.values()){
    if(!valid())return
    if(entry.kind!=='directory'||!allowed(dir.name,entry.name))continue
    if(!depth){skipped++;continue}
    folders.push(entry)
   }
   const flat=machineRoot||record.id?.startsWith('steam:')&&/^(431960|projects\/(defaultprojects|myprojects|backup))$/i.test(folder)
   let index=0
   async function next(){
    while(index<folders.length&&valid()){
     const entry=folders[index++]
     try{await walk(entry,folder+'/'+entry.name,depth-1)}catch{skipped++}
    }
   }
   if(flat)await Promise.all(Array.from({length:Math.min(folders.length,4)},next))
   else await next()
  }
  if(route){
   let folder=record.handle
   const [name,...parts]=route.split('/')
   if(name!==folder.name||relative(route)!==route||parts.length>14||record.machine&&parts.length!==1)throw Error('项目目录无效。')
   for(const child of parts){
    if(!allowed(folder.name,child))throw Error('项目目录无效。')
    folder=await folder.getDirectoryHandle(child)
   }
   await walk(folder,route,0)
  }else await walk(record.handle,record.handle.name,14)
  return {items,skipped}
 }
 async function resolve(record,route){
  if(!record?.handle||!route)throw Error('请重新选择壁纸目录。')
  const {items}=await directory(record,()=>true,route)
  if(!items[0]?.ready)throw Error('项目已移动，请重新扫描。')
  return items[0]
 }
 async function restore(ref){
  if(ref?.root?.startsWith('steam:'))return SteamWallpapers.restore(ref)
  const record=await handles('get',ref.root)
  if(await record?.handle?.queryPermission({mode:'read'})!=='granted')throw Error('请重新授权壁纸目录。')
  return resolve(record,ref.route)
 }
 function handles(op='getAll',arg){
  return new Promise((resolve,reject)=>{
   const req=indexedDB.open('tablay.project-folders.v1',1)
   req.onupgradeneeded=()=>req.result.createObjectStore('roots',{keyPath:'id'})
   req.onerror=()=>reject(req.error)
   req.onsuccess=()=>{
    const db=req.result
    try{
     const tx=db.transaction('roots',op==='getAll'||op==='get'?'readonly':'readwrite'),table=tx.objectStore('roots')
     const request=op==='getAll'?table.getAll():table[op](arg)
     tx.oncomplete=()=>resolve(request.result)
     tx.onabort=()=>reject(tx.error)
    }catch(err){reject(err)}finally{db.close()}
   }
  })
 }
 const fileOf=entry=>entry?.kind==='file'?entry.getFile():entry
 return {types,origins,files,directory,handles,fileOf,resolve,restore}
})()
