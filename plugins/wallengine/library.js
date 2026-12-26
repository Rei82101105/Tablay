// A project browser owns the current scan, selections and preview URLs.
const ProjectLibrary=(()=>{
 const {types,origins,fileOf}=WallpaperProjects
 const link=WallpaperEngine
 const steam=SteamWallpapers
 const sortName=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'})
 const canRemember=()=>typeof showDirectoryPicker==='function'&&!!globalThis.indexedDB
 let session,manual=[],transient=[],epoch=0
 if(steam.supported())Platform.api.permissions.onRemoved?.addListener(change=>{
  if(!change.origins?.includes('file:///*'))return
  steam.revoke()
  ProjectPlayer.stopSteam()
  session?.scan()
 })
 function close(){session?.dispose();session=null}
 function reset(){
  epoch++
  close()
  manual=[];transient=[]
  link.shutdown()
 }
 function changed(){session?.highlight()}
 function html(){
  const refresh='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7"/></svg>'
  return '<div id="wallWEPanel">'+
   '<div class="weToolbar" hidden>'+
    '<label>'+icon('lens')+'<input type="search" id="weSearch" placeholder="搜索本地壁纸" aria-label="搜索本地壁纸" maxlength="120"></label>'+
    '<select id="weOrder" aria-label="壁纸排序"><option value="name">名称</option><option value="used">最近使用</option><option value="recent">最近更新</option></select>'+
    '<button class="soft" id="weRescan" title="重新扫描" aria-label="重新扫描">'+refresh+'</button>'+
    '<button class="soft" id="wallProject">'+icon('folder')+'选择壁纸目录</button>'+
    '<button class="soft" id="weManage" aria-expanded="false" aria-controls="weExtras" title="管理目录和本机连接" aria-label="管理目录和本机连接">'+icon('more')+'<span>目录与连接</span></button>'+
    '<input id="wallFolder" type="file" webkitdirectory multiple hidden>'+
   '</div>'+
   '<div id="weExtras" hidden><div id="weAutomatic" hidden><span></span><button class="soft" id="weDisable" hidden>关闭自动查找</button></div><div id="weFolders"></div>'+
   '<div class="weConnect" hidden><span id="weMessage" role="status"></span><button class="soft" id="weConnect">连接本机</button>'+
    '<button id="weGuide" aria-expanded="false" aria-controls="weInstructions" hidden>安装说明</button>'+
    '<button class="soft" id="weCopy" hidden>复制安装命令</button>'+
    '<div id="weInstructions" hidden><span></span><button class="soft" id="weCode" hidden>复制扩展 ID</button></div></div></div>'+
   '<div class="weFilters" hidden><div id="weKinds" role="group" aria-label="壁纸类型"></div>'+
    '<select id="weSource" aria-label="壁纸来源"><option value="">全部来源</option></select></div>'+
   '<div class="weSummary"><span id="weCount" role="status"></span><button id="weOriginal" hidden>用原引擎播放</button><button id="weSave" hidden>'+icon('downfile')+'另存视频</button>'+
    '<button id="wePrev" title="上一张" aria-label="上一张">'+icon('left')+'</button>'+
    '<button id="weNext" title="下一张" aria-label="下一张">'+icon('right')+'</button></div>'+
   '<div id="weGrid" role="group" aria-label="本地壁纸项目"></div>'+
   '<div id="weEmpty" hidden><div class="weArt" aria-hidden="true">'+icon('gallery')+'</div><strong></strong><p></p>'+
    '<div id="weActions"><button class="soft" id="weAuto" hidden></button></div>'+
    '<button class="soft" id="weClear" hidden>清除筛选</button><button id="weAgain" hidden>重新扫描</button></div></div>'
 }
 function mount(root){
  close()
  const el=selector=>root.querySelector(selector)
  const grid=el('#weGrid'),search=el('#weSearch'),typesBox=el('#weKinds'),source=el('#weSource')
  const sort=el('#weOrder'),folderInput=el('#wallFolder'),dirs=el('#weFolders'),empty=el('#weEmpty')
  const count=el('#weCount'),save=el('#weSave'),prev=el('#wePrev'),next=el('#weNext')
  const pick=el('#wallProject'),tools=el('.weToolbar'),manage=el('#weManage'),extras=el('#weExtras')
  const canDrop=canRemember()&&typeof globalThis.DataTransferItem?.prototype?.getAsFileSystemHandle==='function'
  let expanded=false,needGrant=false,access='unsupported',waiting=false
  const auto=el('#weAuto'),automatic=el('#weAutomatic'),actions=el('#weActions')
  function sources(){
   manage.hidden=!dirs.childElementCount&&el('.weConnect').hidden&&access==='unsupported'
   extras.hidden=!expanded
   manage.setAttribute('aria-expanded',String(!extras.hidden))
   manage.classList.toggle('weWarn',needGrant)
  }
  manage.onclick=()=>{expanded=!expanded;sources()}
  el('#weClear').onclick=()=>{kind='';source.value='';search.value='';render();search.focus()}
  el('#weAgain').onclick=()=>scan()
  let items=[],shown=[],kind='',scanning=false,chosen='',choice=0,generation=0,skipped=0
  let port,granted=false,connected=false,running=false,selected,observer,warmTimer
  const urls=new Set()
  // Keep usage history local. Only stable project IDs, never paths or URLs.
  const prefKey='tablay.wallpaper.library.v1'
  let recent=[]
  if(!privateHost)try{
   const prefs=JSON.parse(localStorage.getItem(prefKey))
   if(['name','used','recent'].includes(prefs?.sort))sort.value=prefs.sort
   if(Array.isArray(prefs?.recent))recent=prefs.recent.filter(id=>/^[a-f0-9]{32}$/.test(id)).slice(0,40)
  }catch{}
  async function historyKey(item){
   if(item.native)return item.id
   if(privateHost||!globalThis.crypto?.subtle)return
   try{
    const bytes=new TextEncoder().encode(item.id)
    const digest=await crypto.subtle.digest('SHA-256',bytes)
    return [...new Uint8Array(digest,0,16)].map(n=>n.toString(16).padStart(2,'0')).join('')
   }catch{}
  }
  function remember(item){
   if(privateHost)return
   if(item?.historyKey)recent=[item.historyKey,...recent.filter(id=>id!==item.historyKey)].slice(0,40)
   try{localStorage.setItem(prefKey,JSON.stringify({sort:sort.value,recent}))}catch{}
  }
  const valid=()=>root.isConnected&&!root.hidden&&studio.open&&session?.root===root&&enabled('wallengine')
  const activeId=()=>chosen||PaperMedia.record?.project?.id
  const release=()=>{
   clearTimeout(warmTimer)
   ProjectPlayer.cool()
   observer?.disconnect()
   port?.close();port=null
   for(const url of urls)URL.revokeObjectURL(url)
   urls.clear()
  }
  function interrupt(){
   choice++
   if(chosen)link.cancelSelection()
   chosen=''
  }
  function dispose(){
   generation++
   window.removeEventListener('focus',retryAfterInstall)
   window.removeEventListener('focus',returnFromDetails)
   release()
   // Dismissing Settings after a click must not cancel that selection.
   // A new selection, rescan or plugin shutdown still supersedes it.
   if(selected?.kind==='application')interrupt()
   rootWatch.disconnect()
   studio.removeEventListener('close',dispose)
   if(session?.root===root)session=null
  }
  const rootWatch=new MutationObserver(()=>{if(!root.isConnected)dispose()})
  rootWatch.observe(content,{childList:true,subtree:true})
  studio.addEventListener('close',dispose,{once:true})
  session={root,dispose,highlight,scan}
  function button(text,action){
   const b=document.createElement('button')
   b.textContent=text;b.onclick=action
   return b
  }
  function highlight(){
   const id=activeId()
   selected=items.find(p=>p.id===id)
   for(const card of grid.children){
    const active=id===card.dataset.id
    card.setAttribute('aria-pressed',String(active))
    card.classList.toggle('weLoading',active&&!!chosen)
   }
   const clip=selected?.id===PaperMedia.record?.project?.id&&PaperMedia.record?.project?.clip
   save.hidden=!selected||(selected.kind!=='video'&&!selected.clip&&!clip)||!selected.ready||!!chosen
   el('#weOriginal').hidden=!!chosen||!running||!selected?.native||!selected.ready||
    !['scene','video'].includes(selected.kind)||!PaperMedia.record?.project?.browser
   prev.disabled=next.disabled=scanning||!shown.some(item=>item!==selected&&canStep(item))
   if(selected)save.title=(selected.clip?'另存场景内嵌视频 · ':'另存原视频 · ')+selected.title
   info()
  }
  function info(){
   const summary=shown.length===items.length?'共 '+items.length+' 个项目':shown.length+' / '+items.length+' 个项目'
   const caption=selected?(chosen?'加载中 · ':'当前 · ')+selected.title:summary
   count.textContent=scanning?'正在扫描本地项目…':caption+(skipped?' · '+skipped+' 个目录无法读取':'')
   count.title=summary+(selected?' · '+selected.title:'')
   el('.weSummary').hidden=!items.length&&!scanning&&!skipped
  }
  function cacheUrl(file){
   const url=URL.createObjectURL(file)
   urls.add(url)
   return url
  }
  async function preview(item){
   if(item.thumb)return item.thumb
   const revision=generation
   if(item.native){
    const raw=await port.call('thumb',{id:item.id})
    if(raw&&revision===generation)item.thumb='data:image/jpeg;base64,'+raw
   }else if(item.preview&&!(item.preview.size>40*1024*1024)){
    const file=await fileOf(item.preview)
    if(valid()&&revision===generation&&file.size<=40*1024*1024)item.thumb=cacheUrl(file)
   }
   return item.thumb
  }
  function observe(){
   observer?.disconnect()
   // Limit decodes and requests, including on a library with thousands of
   // projects. Cards are reused only while their query is current.
   const queue=[]
   const epoch=generation
   let busy=0
   function pump(){
    while(valid()&&epoch===generation&&busy<3&&queue.length){
     const card=queue.shift()
     if(!card.isConnected)continue
     busy++
     preview(card.project).then(url=>{
      if(url&&valid()&&epoch===generation&&card.isConnected){
       const img=new Image()
       img.alt='';img.decoding='async';img.onerror=()=>img.remove()
       img.src=url;card.prepend(img)
      }
     }).catch(()=>{}).finally(()=>{busy--;pump()})
    }
   }
   observer=new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.isIntersecting){
     observer.unobserve(entry.target)
     queue.push(entry.target)
    }
    pump()
   },{root:content,rootMargin:'260px 0px'})
   for(const card of grid.children)if(card.project.cover)observer.observe(card)
  }
  function render(){
   clearTimeout(warmTimer)
   ProjectPlayer.cool()
   const query=search.value.trim().toLocaleLowerCase()
   const pool=items.filter(p=>(!source.value||source.value===p.source)&&
    (!query||[p.title,p.folder,types[p.kind],origins[p.source]].some(s=>s?.toLocaleLowerCase().includes(query))))
   const kinds=['',...Object.keys(types).filter(key=>items.some(p=>p.kind===key))]
   if(!kinds.includes(kind))kind=''
   if(typesBox.children.length!==kinds.length||kinds.some((k,i)=>typesBox.children[i]?.dataset.kind!==k)){
    typesBox.replaceChildren(...kinds.map(key=>{
     const b=button('',()=>{kind=key;render()})
     b.dataset.kind=key
     return b
    }))
   }
   for(const b of typesBox.children){
    const key=b.dataset.kind
    b.textContent=(types[key]||'全部')+' '+(key?pool.filter(p=>p.kind===key).length:pool.length)
    b.setAttribute('aria-pressed',String(kind===key))
   }
   el('.weFilters').hidden=!items.length
   shown=pool.filter(p=>!kind||p.kind===kind)
   const ranks=new Map(recent.map((id,index)=>[id,recent.length-index]))
   const rank=p=>sort.value==='used'?ranks.get(p.historyKey)||0:sort.value==='recent'?Number(p.stamp)||0:0
   shown.sort((a,b)=>rank(b)-rank(a)||sortName.compare(a.title,b.title))
   const fragment=document.createDocumentFragment()
   for(const item of shown){
    const card=button('',()=>choose(item))
    card.dataset.id=item.id;card.className='weTile';card.project=item
    if(item.kind==='video'||ProjectPlayer.supported(item.local||item)){
     const warm=()=>{
      if(valid()&&card.isConnected&&!chosen&&!scanning&&activeId()!==item.id)ProjectPlayer.preheat(item.local||item)
     }
     const delay=()=>{clearTimeout(warmTimer);warmTimer=setTimeout(warm,item.kind==='video'?120:320)}
     card.onpointerenter=card.onfocus=delay
     card.onpointerleave=card.onblur=()=>clearTimeout(warmTimer)
     card.onpointerdown=warm
    }
    const type=types[item.kind],origin=origins[item.source]
    const poster=!canPlay(item)
    card.title=item.title+' · '+origin+' · '+type+(poster?' · '+(item.cover?'仅可用封面':'缺少可播放的文件'):'')
    card.setAttribute('aria-label','使用 '+item.title+' · '+type)
    card.innerHTML=icon('gallery')+'<span class="weTag"></span><span class="weTitle"><span></span></span><span class="weMark">'+icon('check')+'</span>'
    card.querySelector('.weTag').textContent=(item.clip?'场景 · 视频':type)+(poster?(item.cover?' · 封面':' · 缺失'):'')
    card.querySelector('.weTitle span').textContent=item.title
    card.disabled=poster&&!item.cover
    fragment.append(card)
   }
   grid.replaceChildren(fragment)
   tools.hidden=!items.length
   root.classList.toggle('weIntro',!items.length)
   const discover=access!=='unsupported'
   automatic.hidden=!discover||!items.length&&access!=='allowed'
   automatic.querySelector('span').textContent=access==='allowed'?'已开启 Steam 自动查找':
    access==='details'?'在扩展详情中开启「允许访问文件 URL」后返回。':'授权后自动查找 Steam 壁纸。'
   el('#weDisable').hidden=access!=='allowed'
   auto.hidden=!discover||access==='allowed'&&!!items.length
   auto.textContent=access==='details'?'打开扩展详情':access==='allowed'?'重新查找':'自动查找壁纸'
   actions.hidden=!!items.length
   if(items.length){
    if(pick.parentNode!==tools)tools.insertBefore(pick,folderInput)
    if(manage.parentNode!==tools)tools.insertBefore(manage,folderInput)
    if(auto.parentNode!==tools)tools.insertBefore(auto,pick)
   }else{
    if(auto.parentNode!==actions)actions.prepend(auto)
    if(pick.parentNode!==actions)actions.append(pick)
    if(manage.parentNode!==empty)empty.append(manage)
   }
   manualLabel(!items.length&&discover)
   sources()
   empty.hidden=!!shown.length||scanning
   el('#weClear').hidden=!items.length
   el('#weAgain').hidden=!!items.length||discover||!connected&&!dirs.childElementCount
   empty.querySelector('strong').textContent=items.length?'没有匹配的壁纸':needGrant?'重新授权壁纸目录':
    access==='allowed'||connected||dirs.childElementCount?'未找到可用项目':discover?'查找 Steam 壁纸':'添加本地壁纸'
   empty.querySelector('p').textContent=items.length?'试试其他名称或筛选条件。':
    needGrant?'请为下方目录重新授权，或选择其他目录。':
    access==='details'?'请在扩展详情中开启「允许访问文件 URL」，然后回到这里。':
    access==='prompt'?'允许访问本地文件后，自动查找已下载的壁纸。\n只读取 Steam 库配置和壁纸项目。':
    access==='allowed'?'可以重新查找，或选择存放壁纸的文件夹。':
     (canDrop?'选择或拖入':'选择')+' Steam 库、431960 文件夹或单个项目。\n图片、视频和兼容场景可直接播放。'
   highlight();observe()
  }
  function manualLabel(secondary){
   pick.classList.toggle('weSecondary',secondary)
   const label=secondary?'手动选择':'选择壁纸目录'
   if(pick.lastChild?.nodeType===3)pick.lastChild.textContent=label
   else pick.append(label)
  }
  function canPlay(item){
   if(!item.ready)return false
   if(item.kind==='image'||ProjectVideo.available(item)||ProjectPlayer.supported(item)||item.local&&canPlay(item.local))return true
   if(item.native&&running&&['scene','video','web','application'].includes(item.kind))return true
   return ProjectVideo.supported(item)&&(!item.native||item.size<=300*1024*1024)
  }
  function connection(text,code=''){
   const box=el('.weConnect')
   box.hidden=!text
   const store=TablayBundle.storeEdition
   if(store){
    if(code==='missing')text='未找到本机壁纸助手。也可直接选择目录。'
    if(code==='forbidden')text='浏览器拒绝了连接。请核对当前扩展 ID 并修复连接。'
   }else if(TablayBundle.fullEdition){
    if(code==='missing')text+='请在已加载的扩展目录中运行「一键安装.exe」，完成后重试。'
    if(code==='forbidden')text='浏览器拒绝了连接。请确认「一键安装.exe」中选择的目录与已加载的扩展一致，并检查浏览器策略。'
   }
   el('#weMessage').textContent=text
   el('#weConnect').hidden=!link.supported()||connected
   el('#weConnect').textContent=granted?'重试连接':'连接本机'
   const guide=el('#weGuide'),help=el('#weInstructions')
   guide.hidden=!TablayBundle.fullEdition||connected||!link.supported()
   help.querySelector('span').textContent=store?
    '使用对应浏览器的 Tablay Full 包内的「一键安装.exe」。选择商店 / CRX，粘贴扩展 ID，在本页连接。':
    '打开 Full 解压目录中的「一键安装.exe」，确认扩展目录，点击「安装或修复」后回到此页连接。'
   const showHelp=show=>{
    help.hidden=!show||guide.hidden
    guide.setAttribute('aria-expanded',String(!help.hidden))
    guide.textContent=help.hidden?'安装说明':'收起说明'
   }
   guide.onclick=()=>showHelp(help.hidden)
   showHelp(false)
   el('#weCode').hidden=!store
   el('#weCopy').hidden=TablayBundle.fullEdition||!['missing','forbidden','install'].includes(code)
   sources()
  }
  async function roots(){
   const list=[...transient]
   if(canRemember())try{list.push(...await WallpaperProjects.handles())}catch{}
   return list
  }
  function location(record,access){
   if(!access){needGrant=true;expanded=true}
   const line=document.createElement('div')
   const label=document.createElement('span')
   label.textContent=record.handle?.name||'本次选择的文件夹'
   line.append(label)
   if(!access)line.append(button('重新授权',async()=>{
    try{
     if(await record.handle.requestPermission({mode:'read'})==='granted')scan()
     else PaperMedia.note('没有获得读取权限。',true)
    }catch{PaperMedia.note('无法打开此目录，请重新选择。',true)}
   }))
   const forget=button('移除',async()=>{
    try{
     if(record.handle){
      if(transient.includes(record))transient=transient.filter(r=>r!==record)
      else await WallpaperProjects.handles('delete',record.id)
     }else manual=[]
     if(valid())scan()
    }catch{PaperMedia.note('无法移除，请重试。',true)}
   })
   forget.title='从列表移除，不删除本地文件'
   line.append(forget);dirs.append(line)
  }
  // A user may leave this page to run the installer. Retry on return only
  // once, with an existing grant and no manual selections to interrupt.
  function retryAfterInstall(){
   if(valid()&&granted&&!scanning&&!chosen&&!items.length)scan(false)
  }
  async function scan(retryOnFocus=true,refresh=false){
   window.removeEventListener('focus',retryAfterInstall)
   const tag=++generation
   interrupt()
   const now=()=>valid()&&generation===tag
   release()
   scanning=true;connected=running=needGrant=false;skipped=0
   dirs.replaceChildren()
   connection('');PaperMedia.note();highlight()
   grid.inert=true
   el('#weRescan').disabled=true
   const found=[]
   try{
    access=await steam.access()
    if(!now())return
    if(access==='allowed'){
     const result=await steam.scan(now,refresh)
     if(!now())return
     found.push(...result.items)
     skipped+=result.skipped
    }
    const permission=await link.allowed()
    if(!now())return
    granted=permission
    if(granted){
     try{
      port=link.connect()
      const result=await link.scan(port,now)
      if(!now())return
      found.push(...result.items)
      skipped+=result.skipped
      connected=true;running=result.running
      if(!running)connection('本机已连接。播放网页和应用壁纸前，请启动 Wallpaper Engine 并重新扫描。')
      else connection('已连接本机，可以使用原引擎播放。')
     }catch(err){
      if(!now())return
      connection(err.message,err.code)
      if(retryOnFocus&&['missing','forbidden','start'].includes(err.code))
       window.addEventListener('focus',retryAfterInstall,{once:true})
     }
    }else if(link.supported()){
     connection('如需调用原引擎播放，可连接 Windows 助手。')
    }
    for(const record of await roots()){
     if(!now())return
     try{
      const access=await record.handle.queryPermission({mode:'read'})==='granted'
      if(!access){location(record,false);continue}
      const result=await WallpaperProjects.directory(record,now)
      location(record,true)
      found.push(...result.items);skipped+=result.skipped
     }catch{location(record,false);skipped++}
    }
    if(manual.length){
     location({},true)
     const result=await WallpaperProjects.files(manual,now)
     found.push(...result.items);skipped+=result.skipped
    }
    if(!now())return
    // Keep the host ID for history, but prefer a granted local file over
    // streaming it through native messages. The original engine stays available.
    const key=p=>JSON.stringify([p.folder,p.kind,p.title])
    const native=new Map(found.filter(p=>p.native).map(p=>[key(p),p]))
    const picked=new Set(found.filter(p=>!p.native&&!p.file?.readRange&&p.ready).map(key))
    items=found.filter(p=>{
     if(p.file?.readRange&&picked.has(key(p)))return false
     if(p.native||!native.has(key(p)))return true
     if(p.ready)native.get(key(p)).local=p
     return false
    })
    await Promise.all(items.map(async item=>{item.historyKey=await historyKey(item)}))
    if(!now())return
    const old=source.value
    source.replaceChildren(new Option('全部来源',''))
    for(const [id,label] of Object.entries(origins))if(items.some(p=>p.source===id))source.add(new Option(label,id))
    if([...source.options].some(o=>o.value===old))source.value=old
    source.hidden=source.options.length<=2
   }finally{
    if(now()){
     scanning=false;grid.inert=false
     el('#weRescan').disabled=false;render()
    }
   }
  }
  async function choose(item,original=false){
   if(scanning||!valid()||!item||(!canPlay(item)&&!item.cover))return
   const token=PaperMedia.begin(),owner=epoch,action=++choice
   const current=()=>owner===epoch&&enabled('wallengine')&&action===choice&&token===PaperMedia.job
   clearTimeout(warmTimer)
   link.cancelSelection()
   chosen=item.id;highlight();PaperMedia.note()
   const project={id:item.id,kind:item.kind}
   const data={label:item.title,source:'Wallpaper Engine',project}
   let message=''
   try{
    const direct=async()=>{
     const file=item.local?await fileOf(item.local.file):item.native?await link.read(item.id,current,n=>{
      if(current()&&valid())count.textContent='读取原文件 · '+n+'%'
     }):await fileOf(item.file)
     if(!current())return
     if(item.kind==='video'){
      if(!/\.(mp4|m4v|webm)$/i.test(file.name))throw Error('请连接原引擎播放此格式。')
      if(item.native&&!item.local&&file.size>300*1024*1024)throw Error('请通过「选择壁纸目录」直接播放此视频。')
      await PaperMedia.checkVideo(file)
      data.blob=new Blob([file],{type:/\.webm$/i.test(file.name)?'video/webm':'video/mp4'})
      data.video=true
     }else data.blob=await PaperMedia.still(file)
    }
    const fallback=async()=>{
     // A project card is a small thumbnail. Request the full cover for the desktop.
     const file=item.native?await link.read(item.id,current,()=>{},true):await fileOf(item.preview)
     if(!current())return
     if(!file)throw Error('缺少封面，请连接原引擎后重试。')
     data.blob=await PaperMedia.still(file)
     project.poster=true
     message='已使用项目封面。连接并启动 Wallpaper Engine 可实时播放受支持的项目。'
    }
    const stream=async()=>{data.blob=await ProjectPlayer.prepare({...item,stream:true},project,current)}
    const local=item.local||item
    if(original){data.blob=await link.prepare(item,current);project.live=true}
    else if(!canPlay(item))await fallback()
    else if(ProjectPlayer.direct(local)||ProjectPlayer.supported(local)){
     try{data.blob=await ProjectPlayer.prepare(local,project,current)}
     catch(err){
      if(!current())return
      if(item.clip&&ProjectVideo.available(item))await stream()
      else if(!item.native||!running){
       if(!item.cover)throw err
       await fallback()
      }
     }
    }
    else if(item.kind==='video'&&ProjectVideo.available(item)){
     try{await stream()}catch(err){
      if(!current())return
      if(!running){
       if(item.size<=300*1024*1024)await direct()
       else throw err
      }
     }
    }else if(item.kind==='image'||ProjectVideo.supported(local)&&(!item.native||!running||item.size<24*1024*1024)){
     try{await direct()}catch(err){
      if(!item.native||!running||item.kind!=='video')throw err
     }
    }
    if(!current())return
    if(!data.blob){
     try{
      if(!running&&item.clip)await stream()
      else{data.blob=await link.prepare(item,current);project.live=true}
     }catch(err){
      if(!current())return
      if(running&&item.clip&&ProjectVideo.available(item))await stream()
      else if(!running&&item.clip&&item.cover)await fallback()
      else throw err
     }
    }
    if(!current()||!data.blob)return
    if(await PaperMedia.apply(data,token,current)){
     remember(item)
     if(valid())PaperMedia.note(message)
    }else if(current())link.cancelSelection()
   }catch(err){
    if(current()){link.cancelSelection();PaperMedia.fail(err)}
   }finally{
    if(valid()&&choice===action){chosen='';highlight()}
   }
  }
  function canStep(item){return item.kind!=='application'&&(canPlay(item)||item.cover)}
  function step(delta){
   const playable=shown.filter(canStep)
   if(!playable.length)return
   const i=playable.indexOf(selected)
   const item=playable[i<0?(delta>0?0:playable.length-1):(i+delta+playable.length)%playable.length]
   const card=grid.children[shown.indexOf(item)]
   if(card)card.scrollIntoView({block:'nearest',inline:'nearest'})
   choose(item)
  }
  prev.onclick=()=>step(-1);next.onclick=()=>step(1)
  el('#weOriginal').onclick=()=>choose(selected,true)
  // Keep the picker in the original click gesture. Use the same bounded
  // reads as playback so exporting a long movie never loads it into RAM.
  async function saveStream(item){
   const owner=epoch
   const current=()=>owner===epoch&&enabled('wallengine')
   const scene=item.kind==='scene'
   const suggestedName=scene?item.folder.slice(0,160)+'.mp4':item.file.name
   const target=await showSaveFilePicker({suggestedName})
   const file=scene?await ProjectClip.find(item.file,current):item.file
   if(!current())return
   if(!file?.readRange||!file.size)throw Error('未找到可导出的视频。')
   const writer=await target.createWritable()
   try{
    for(let offset=0;offset<file.size;){
     if(!current())throw new DOMException('已停止保存','AbortError')
     const bytes=await file.readRange(offset,Math.min(2*1024*1024,file.size-offset))
     await writer.write(bytes)
     offset+=bytes.length
    }
    if(!current())throw new DOMException('已停止保存','AbortError')
    await writer.close()
   }catch(err){
    await writer.abort().catch(()=>{})
    throw err
   }
   if(valid())PaperMedia.note('视频已另存。')
  }
  save.onclick=async()=>{
   const item=selected
   if(!item||save.hidden)return
   save.disabled=true
   try{
    if(item.native){
     const ok=await link.exportVideo(item.id)
     if(valid()&&ok)PaperMedia.note('视频已另存。')
    }else if(item.file?.readRange&&typeof showSaveFilePicker==='function'){
     await saveStream(item)
    }else{
     const raw=await fileOf(item.file)
     const file=item.kind==='scene'?await ProjectClip.find(raw,valid):raw
     if(!file)throw Error('未找到可导出的视频。')
     const a=document.createElement('a')
     a.href=URL.createObjectURL(file);a.download=file.name||item.folder+'.mp4'
     a.click()
     setTimeout(()=>URL.revokeObjectURL(a.href),60000)
    }
   }catch(err){if(valid()&&err.name!=='AbortError')PaperMedia.fail(err)}
   finally{save.disabled=false}
  }
  sort.onchange=()=>{remember();render()}
  source.onchange=search.oninput=render
  el('#weRescan').onclick=()=>scan(true,true)
  async function returnFromDetails(){
   if(!waiting||!valid())return
   waiting=false
   await scan()
   if(valid()&&access==='prompt')PaperMedia.note('文件访问已开启，请点「自动查找壁纸」授权。')
  }
  auto.onclick=async()=>{
   if(scanning||auto.disabled)return
   auto.disabled=true
   try{
    if(access==='details'){
     waiting=true
     window.addEventListener('focus',returnFromDetails,{once:true})
     await steam.details()
     return
    }
    if(access!=='allowed'&&!await steam.request()){
     if(valid())PaperMedia.note('没有获得文件访问权限，也可以手动选择目录。')
     return
    }
    if(!valid())return
    expanded=false
    await scan(true,access==='allowed')
   }catch{
    if(valid())PaperMedia.note('请在扩展详情中允许访问文件网址，或手动选择目录。',true)
   }finally{auto.disabled=false}
  }
  el('#weDisable').onclick=async()=>{
   try{await steam.remove();if(valid()&&!scanning)scan()}
   catch{if(valid())PaperMedia.note('请在扩展详情中关闭本地文件访问。',true)}
  }
  el('#weConnect').onclick=async()=>{
   if(granted)return scan()
   const button=el('#weConnect')
   button.disabled=true
   try{
    const ok=await link.request()
    if(!valid())return
    if(ok)scan()
    else connection('未开启本机连接，你仍可手动选择目录。')
   }catch{if(valid())connection('浏览器未能开启本机连接，可重新加载扩展或选择目录。')}
   finally{button.disabled=false}
  }
  el('#weCode').onclick=async()=>{
   const id=Platform.api.runtime.id
   try{await navigator.clipboard.writeText(id);PaperMedia.note('已复制扩展 ID，可粘贴到 Windows 助手。')}
   catch{el('#weMessage').textContent='扩展 ID　'+id}
  }
  el('#weCopy').onclick=async()=>{
   const browser=Platform.firefox?'firefox':/Edg\//.test(navigator.userAgent)?'edge':'chrome'
   const command='.\\Tablay-Wallpaper.cmd install '+browser+' '+Platform.api.runtime.id
   try{
    await navigator.clipboard.writeText(command)
    connection('已复制。在 Tablay 工具包目录中运行此命令，再点重试连接。','install')
   }catch{connection('在 Tablay 工具包目录中运行 '+command,'install')}
  }
  async function addFolders(handles){
   const list=await roots()
   for(const handle of handles){
    if(!valid())return
    let record
    for(const old of list){
     try{if(await handle.isSameEntry(old.handle)){record=old;break}}catch{}
    }
    if(record){
     // Replace the stale handle after an explicit re-grant at the picker.
     record.handle=handle
     if(transient.includes(record))continue
    }else{record={id:Core.uid(),handle};list.push(record)}
    try{await WallpaperProjects.handles('put',record)}catch{transient.push(record)}
   }
   if(valid()){
    kind='';search.value='';source.value=''
    scan()
   }
  }
  pick.onclick=async()=>{
   if(!canRemember())return folderInput.click()
   try{
    const handle=await showDirectoryPicker({id:'tablay-wallpapers',mode:'read'})
    await addFolders([handle])
   }catch(err){
    if(err.name!=='AbortError')folderInput.click()
   }
  }
  if(canDrop){
   root.ondragover=event=>{
    if(!event.dataTransfer.types.includes('Files'))return
    event.preventDefault()
    event.dataTransfer.dropEffect='copy'
    root.classList.add('weDrop')
   }
   root.ondragleave=event=>{if(!root.contains(event.relatedTarget))root.classList.remove('weDrop')}
   root.ondrop=async event=>{
    event.preventDefault()
    root.classList.remove('weDrop')
    try{
     // The browser invalidates all drag entries at the first await.
     const reads=[...event.dataTransfer.items].filter(i=>i.kind==='file').map(i=>i.getAsFileSystemHandle())
     const folders=(await Promise.all(reads)).filter(h=>h?.kind==='directory')
     if(!folders.length)throw Error()
     await addFolders(folders)
    }catch{if(valid())PaperMedia.note('请拖入项目所在的文件夹，或点击「选择壁纸目录」。',true)}
   }
  }
  folderInput.onchange=()=>{
   if(folderInput.files.length)manual=[...folderInput.files]
   folderInput.value=''
   scan()
  }
  scan()
 }
 return {html,mount,close,reset,changed}
})()
