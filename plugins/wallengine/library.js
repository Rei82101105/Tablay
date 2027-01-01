// A project browser owns the current scan, selections and preview URLs.
const ProjectLibrary=(()=>{
 const {types,origins,fileOf}=WallpaperProjects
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
  epoch++;clearTimeout(timer)
  close()
  manual=[];transient=[]
  ProjectPlayer.shutdown()
 }
 const prefs=ProjectPrefs
 function canPlay(item){
  return item.ready&&(item.kind==='image'||ProjectVideo.supported(item)||ProjectPlayer.supported(item))
 }
 async function roots(){
  const list=[...transient]
  if(canRemember())try{list.push(...await WallpaperProjects.handles())}catch{}
  return list
 }
 function selectable(item){return canPlay(item)||item.cover}
 async function collect(now,refresh=false,location=()=>{},restoring=false){
  const found=[]
  let skipped=0
  const access=await steam.access()
  if(!now())return
  if(access==='allowed'){
   const result=await steam.scan(now,refresh).catch(err=>{
    if(!restoring)throw err
    return {items:[],skipped:1}
   })
   if(!now())return
   found.push(...result.items)
   skipped+=result.skipped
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
  // A manually chosen copy takes priority when Steam finds the same project.
  const key=p=>JSON.stringify([p.folder,p.kind,p.title])
  const picked=new Set(found.filter(p=>!p.file?.readRange&&p.ready).map(key))
  const items=restoring?found:found.filter(p=>!p.file?.readRange||!picked.has(key(p)))
  await Promise.all(items.map(async item=>{item.historyKey=await prefs.identify(item)}))
  if(!now())return
  return {items,skipped,access}
 }
 async function loadItem(item,current,backup){
  const project={id:item.id,kind:item.kind,key:item.historyKey}
  if(item.workshop)project.workshop=item.workshop
  const data={label:item.title,source:'Wallpaper Engine',project}
  const cover=async()=>{
   const file=await fileOf(item.preview)
   if(!current())return
   if(!file)throw Error('此项目缺少封面。')
   data.blob=await PaperMedia.imageBlob(file)
   project.poster=true
  }
  if(!canPlay(item)){
   if(backup)throw Error('无法播放原项目。')
   await cover()
  }else if(ProjectPlayer.direct(item)||ProjectPlayer.supported(item)){
   try{data.blob=await ProjectPlayer.prepare(item,project,current,backup)}
   catch(err){
    if(!current())return
    if(backup||!item.cover)throw err
    await cover()
   }
  }else{
   const file=await fileOf(item.file)
   if(!current())return
   if(item.kind==='video'){
    data.blob=new Blob([file],{type:/\.webm$/i.test(file.name)?'video/webm':'video/mp4'})
    data.video=true
   }else data.blob=await PaperMedia.imageBlob(file)
  }
  if(current()&&data.blob)return data
 }
 async function applyItem(item,token,current){
  let applied=false
  try{
   const data=await loadItem(item,current)
   if(!current()||!data)return
   await ProjectPlayback.dim()
   if(!current())return
   if(await PaperMedia.apply(data,token,current)){
    applied=true
    prefs.verified(item,!!(data.project.live||data.video))
    if(interval())prefs.write('due',Date.now()+interval())
    return true
   }
  }finally{
   if(!applied&&token===PaperMedia.job)ProjectPlayer.cancel()
   ProjectPlayback.resume()
   schedule()
  }
 }
 // Keys identify one grant on one device. The portable fingerprint omits
 // the parent directory so another Steam library or picker grant can match.
 const fingerprint=(kind,folder,title)=>prefs.identify({id:JSON.stringify([kind,folder,title])})
 const digest=id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id)
 const workshopId=id=>typeof id==='string'&&/^[1-9]\d{0,19}$/.test(id)
 function workshop(project){
  const id=/\/431960\/(\d{1,20})$/.exec(project.id)?.[1]||project.workshop
  return workshopId(id)?id:undefined
 }
 async function exportBackup(record=PaperMedia.record){
  const project=record?.project
  if(!project||typeof project.id!=='string'||typeof project.kind!=='string'||!Object.hasOwn(types,project.kind))return null
  const key=project.key||await prefs.identify(project)
  if(!digest(key))return null
  const kind=project.kind,folder=project.id.split('/').at(-1)
  const identity=await fingerprint(kind,folder,record.label)
  const preferences=prefs.portable(prefs.get(key))
  if(kind!=='scene')preferences.properties={}
  return {version:1,kind,key,identity,workshop:workshop(project),preferences,favorite:prefs.favorite(key)}
 }
 function restorePlan(info){
  const valid=!privateHost&&!Core.via&&info?.version===1&&['image','video','scene'].includes(info.kind)&&
   digest(info.key)&&digest(info.identity)&&(info.workshop==null||workshopId(info.workshop))
  return {valid,permission:valid&&steam.supported()}
 }
 // Match other saved projects using the same scan as the active wallpaper.
 // An opaque device key is sufficient when the Steam path hasn't changed.
 async function exportPreferences(){
  const data=prefs.exportLibrary(PaperMedia.record?.project?.key)
  if(!data?.items.length||state.wallengine===false)return data
  try{
   const items=session?.list()||(await collect(()=>true,false,()=>{},true))?.items||[]
   const byKey=new Map(items.map(item=>[item.historyKey,item]))
   await Promise.all(data.items.map(async row=>{
    const item=byKey.get(row.key)
    if(!item)return
    row.identity=await fingerprint(item.kind,item.folder,item.title)
    row.workshop=workshop(item)
   }))
  }catch{} // An inaccessible library does not block exporting local settings.
  return data
 }
 async function matchPreferences(effect,items){
  const {rows}=effect
  if(!rows.size)return
  const map=new Map(),used=new Set()
  function add(id,item){if(id)map.set(id,map.has(id)?null:item)}
  await Promise.all(items.map(async item=>{
   if(!digest(item.historyKey))return
   if(rows.has(item.historyKey))used.add(item.historyKey)
   const number=workshop(item)
   if(number)add('id:'+number,item)
   add(await fingerprint(item.kind,item.folder,item.title),item)
  }))
  for(const row of rows.values()){
   if(used.has(row.key))continue
   const item=row.workshop?map.get('id:'+row.workshop):map.get(row.identity)
   if(!item||used.has(item.historyKey))continue
   row.local=item.historyKey
   if(row.preferences)row.preferences.properties=prefs.values(item.meta,row.preferences)
   used.add(row.local)
  }
 }
 async function stagePreferences(raw,tx,paper){
  const effect=prefs.stageLibrary(raw)
  if(!effect)return tx.warn('本机壁纸库偏好格式无效，已跳过。')
  tx.effects.push(effect)
  if(tx.next?.wallengine===false)return
  if(![...effect.rows.values()].some(row=>row.identity||row.workshop))return
  if(paper?.kind==='project'){
   if(tx.selected.has('project'))tx.projectPreferences=effect
   return
  }
  // No active project. Use only existing grants, without a picker, a new
  // permission prompt or activation of any project from the backup.
  try{
   const scan=await collect(tx.current,false,()=>{},true)
   if(scan&&tx.current())await matchPreferences(effect,scan.items)
  }catch{}
 }
 async function restoreBackup(info,current=()=>true,preferences){
  const fail=error=>({ok:false,error})
  if(!restorePlan(info).valid)return fail('壁纸项目无效或当前浏览器不支持原项目。')
  const owner=epoch,now=()=>owner===epoch&&current()
  const backup={}
  let granted=false,denied=false
  try{
   if(!now())return fail('已取消恢复壁纸。')
   // Only scan locally discovered roots. No backup field ever becomes a
   // route, URL, handle, media record, or argument to the directory picker.
   const scan=await collect(now,true,(_,ok)=>{if(ok)granted=true;else denied=true},true)
   if(!now()||!scan)return fail('已取消恢复壁纸。')
   if(preferences)await matchPreferences(preferences,scan.items)
   const choices=scan.items.filter(p=>p.kind===info.kind)
   const matches=(await Promise.all(choices.map(async p=>{
    const number=workshop(p)
    if(info.workshop&&number)return info.workshop===number?p:null
    if(await fingerprint(p.kind,p.folder,p.title)===info.identity)return p
   }))).filter(Boolean)
   if(!now())return fail('已取消恢复壁纸。')
   const exact=matches.find(p=>p.historyKey===info.key)
   if(!exact&&matches.length>1)return fail('找到多个相同的壁纸项目，请在本机壁纸库中手动选择。')
   const item=exact||matches[0]
   if(!item){
    if(denied)return fail('请在本机壁纸库中重新授权原壁纸目录。')
    if(!granted&&scan.access==='details')return fail('请在扩展详情中开启「允许访问文件网址」，或手动选择壁纸目录。')
    if(!granted&&scan.access!=='allowed')return fail('请在本机壁纸库中授权或选择原壁纸目录。')
    return fail('未在本机壁纸库中找到原壁纸项目。')
   }
   const key=item.historyKey
   if(!digest(key)||!canPlay(item))return fail('原壁纸文件缺失或无法播放。')
   const p=backup.preferences=prefs.portable(info.preferences)
   p.properties=prefs.values(item.meta,p)
   const data=await loadItem(item,now,backup)
   if(!now()||!data){backup.cancel?.();return fail('无法读取原壁纸项目。')}
   let previous,closed=false
   return {ok:true,data,
    commit(){
     if(closed||previous)return
     previous={prefs:prefs.read('prefs.'+key),star:prefs.favorite(key)}
     const saved=prefs.save(key,p)
     if(typeof info.favorite==='boolean')prefs.favorite(key,info.favorite)
     if(interval()){
      previous.due=prefs.read('due')
      prefs.write('due',Date.now()+interval())
     }
     backup.commit?.()
     if(!saved)return '壁纸已恢复，空间不足，调整参数仅在本页生效。'
    },
    cancel(){if(!previous){closed=true;backup.cancel?.()}},
    undo(){
     if(closed||!previous)return
     closed=true
     backup.cancel?.()
     prefs.save(key,previous.prefs)
     prefs.favorite(key,previous.star)
     if('due' in previous)prefs.write('due',previous.due)
    }}
  }catch{
   backup.cancel?.()
   return fail('无法读取或播放原壁纸项目，请检查本地文件和目录权限。')
  }
 }
 let timer,rotating=false
 const interval=()=>[1,5,15,30,60].includes(prefs.read('minutes'))?prefs.read('minutes')*60000:0
 const random=list=>list[Math.floor(Math.random()*list.length)]
 function available(){
  return enabled('wallengine')&&!privateHost&&!document.hidden&&!state.wallPaused&&
   !!PaperMedia.record?.project&&!session?.busy()&&interval()
 }
 function schedule(){
  clearTimeout(timer)
  if(rotating||!available())return
  const due=Number(prefs.read('due'))||0
  timer=setTimeout(rotate,Math.max(100,Math.min(interval(),due-Date.now())))
 }
 async function rotate(){
  if(!available()||rotating)return
  if(prefs.read('due')>Date.now())return schedule()
  rotating=true
  const owner=epoch,job=PaperMedia.job,record=PaperMedia.record
  const current=()=>owner===epoch&&job===PaperMedia.job&&record===PaperMedia.record&&available()
  // Reserve this interval before async I/O. No prompts and no catalogue
  // scan during normal startup or while settings already have a list.
  prefs.write('due',Date.now()+interval())
  try{
   const list=session?.list()||(await collect(current))?.items
   if(!list||!current())return
   const favorite=random(list.filter(p=>prefs.favorite(p.historyKey)&&selectable(p)&&p.id!==record.project.id))
   if(!favorite)return
   const token=PaperMedia.begin()
   await applyItem(favorite,token,()=>owner===epoch&&token===PaperMedia.job&&!!available())
  }catch(err){if(session)PaperMedia.fail(err)}
  finally{rotating=false;schedule()}
 }
 function changed(){
  if(!document.hidden)session?.highlight()
  schedule()
 }
 document.addEventListener('visibilitychange',()=>{
  if(!document.hidden)session?.pump()
  schedule()
 })
 window.addEventListener('storage',e=>{
  if(e.key===prefs.prefix+'due'||e.key===prefs.prefix+'minutes')schedule()
 })

 function html(){
  const refresh='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7"/></svg>'
  const favorite='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 5.6a5.5 5.5 0 0 0-7.8 0L12 6.3l-.7-.7a5.5 5.5 0 0 0-7.8 7.8L12 21l8.5-7.6a5.5 5.5 0 0 0 0-7.8Z"/></svg>'
  const controls='<button id="weStar" hidden aria-pressed="false" aria-label="收藏">'+favorite+'</button>'
  return '<div id="wallWEPanel" class="wallTools">'+
   '<div class="wePages" role="tablist" aria-label="壁纸引擎">'+
    '<button id="weBrowse" role="tab" aria-selected="true" aria-controls="weCatalogue">'+icon('gallery')+'本机壁纸库</button>'+
    '<button id="weTune" role="tab" aria-selected="false" aria-controls="weAdjust" tabindex="-1">'+icon('sliders')+'调整壁纸</button></div>'+
   '<div class="surface" id="weCurrent">'+PaperMedia.currentHTML(controls)+'</div><p id="wallNote" role="status"></p>'+
   '<div id="weAdjust" role="tabpanel" aria-labelledby="weTune" hidden>'+
    '<p id="weWait" role="status" hidden>正在读取场景设置…</p>'+
    '<div id="weEditor" hidden></div>'+
    '<div id="weNoProject" class="surface" hidden><p>选择一张本地壁纸后，就可以在这里调整画面和播放设置。</p>'+
     '<button class="soft" id="wePickCurrent">前往本机壁纸库</button></div></div>'+
   '<div id="weCatalogue" role="tabpanel" aria-labelledby="weBrowse">'+
   '<div class="weSummary sectionTitle"><span id="weCount" role="status"></span>'+
    '<select id="weCycle" aria-label="收藏轮播" title="定时从收藏中随机选择，不重复当前壁纸"><option value="0">收藏轮播 · 关</option>'+
     [1,5,15,30,60].map(n=>'<option value="'+n+'">每 '+n+' 分钟</option>').join('')+'</select>'+
    '<button id="weRandom" title="从当前列表随机换一张">随机</button>'+
    '<button id="wePrev" title="上一张" aria-label="上一张">'+icon('left')+'</button>'+
    '<button id="weNext" title="下一张" aria-label="下一张">'+icon('right')+'</button></div>'+
   '<div class="surface weLibrary">'+
   '<div class="weToolbar" hidden>'+
    '<label>'+icon('lens')+'<input type="search" id="weSearch" placeholder="搜索本地壁纸" aria-label="搜索本地壁纸" maxlength="120"></label>'+
    '<select id="weOrder" aria-label="壁纸排序"><option value="name">名称</option><option value="used">最近使用</option><option value="recent">最近更新</option></select>'+
    '<button id="weFilter" aria-expanded="false" aria-controls="weFilters">筛选</button>'+
    '<button class="soft" id="weRescan" title="重新扫描" aria-label="重新扫描">'+refresh+'</button>'+
    '<button class="soft" id="wallProject">'+icon('folder')+'选择壁纸目录</button>'+
    '<button class="soft" id="weManage" aria-expanded="false" aria-controls="weExtras" title="管理目录" aria-label="管理目录">'+icon('more')+'<span>管理目录</span></button>'+
    '<input id="wallFolder" type="file" webkitdirectory multiple hidden>'+
   '</div>'+
   '<div id="weExtras" hidden><div id="weAutomatic" hidden><span>已开启 '+steam.provider+' 自动查找</span><button class="soft" id="weDisable">关闭自动查找</button></div><div id="weFolders"></div></div>'+
   '<div class="weFilters" id="weFilters" hidden><div id="weKinds" role="group" aria-label="壁纸类型"></div>'+
    '<div class="weChoices"><button id="weStars" aria-pressed="false">仅收藏</button>'+
    '<button id="weLive" aria-pressed="false" title="只显示在此设备上成功播放过的视频和场景">已验证动态</button>'+
    '<select id="weSource" aria-label="壁纸来源"><option value="">全部来源</option></select></div></div>'+
   '<div id="weGrid" role="group" aria-label="本地壁纸项目"></div>'+
   '<div id="weEmpty" hidden><div class="weArt" aria-hidden="true">'+icon('gallery')+'</div><strong></strong><p></p>'+
    '<div id="weActions"><button class="soft" id="weAuto" hidden></button></div>'+
    '<button class="soft" id="weClear" hidden>清除筛选</button><button id="weAgain" hidden>重新扫描</button></div></div></div></div>'
 }
 // Cross-tab settings sync can rebuild the host while this panel is open.
 // Reattach the live page before its removal observer runs. This keeps the
 // catalogue, uncommitted author options and scroll position in this dialog.
 function reattach(host){
  if(!session||session.root.isConnected||!studio.open)return false
  host.append(session.root)
  PaperMedia.bindCurrent()
  session.highlight()
  content.scrollTop=session.offset
  return true
 }
 function mount(root){
  close()
  const el=selector=>root.querySelector(selector)
  const grid=el('#weGrid'),search=el('#weSearch'),typesBox=el('#weKinds'),source=el('#weSource')
  const sort=el('#weOrder'),folderInput=el('#wallFolder'),dirs=el('#weFolders'),empty=el('#weEmpty')
  const count=el('#weCount'),save=document.createElement('button'),prev=el('#wePrev'),next=el('#weNext')
  save.id='weSave';save.hidden=true;save.textContent='另存视频';el('#weStar').after(save)
  const filter=el('#weFilter'),filters=el('#weFilters')
  filter.onclick=()=>{
   filters.hidden=!filters.hidden
   filter.setAttribute('aria-expanded',String(!filters.hidden))
  }
  const pick=el('#wallProject'),tools=el('.weToolbar'),manage=el('#weManage'),extras=el('#weExtras')
  const canDrop=canRemember()&&typeof globalThis.DataTransferItem?.prototype?.getAsFileSystemHandle==='function'
  let expanded=false,needGrant=false,access='unsupported',waiting=false
  const auto=el('#weAuto'),automatic=el('#weAutomatic'),actions=el('#weActions')
  function sources(){
   manage.hidden=!dirs.childElementCount&&access!=='allowed'
   extras.hidden=manage.hidden||!expanded
   manage.setAttribute('aria-expanded',String(!extras.hidden))
   manage.classList.toggle('weWarn',needGrant)
  }
  manage.onclick=()=>{expanded=!expanded;sources()}
  const star=el('#weStar'),tune=el('#weTune'),editor=el('#weEditor'),cycle=el('#weCycle')
  const stars=el('#weStars'),live=el('#weLive')
  const pressed=b=>b.getAttribute('aria-pressed')==='true'
  for(const b of [stars,live])b.onclick=()=>{b.setAttribute('aria-pressed',String(!pressed(b)));render()}
  function resetFilters(){
   kind='';source.value='';search.value=''
   for(const b of [stars,live])b.setAttribute('aria-pressed','false')
  }
  el('#weClear').onclick=()=>{resetFilters();render();search.focus()}
  star.onclick=()=>{
   const key=selected?.historyKey||PaperMedia.record?.project?.key
   if(!key)return
   prefs.favorite(key,!pressed(star))
   render()
  }
  const browse=el('#weBrowse'),catalogue=el('#weCatalogue'),adjust=el('#weAdjust')
  const scroll=new Map()
  function showPage(tab){
   const editing=tab===tune
   if(tab.getAttribute('aria-selected')==='true')return
   const glide=UIMotion.capture(tab.parentElement,'button[aria-selected=true]')
   scroll.set(editing?browse:tune,content.scrollTop)
   for(const b of [browse,tune]){
    b.setAttribute('aria-selected',String(b===tab))
    b.tabIndex=b===tab?0:-1
   }
   catalogue.hidden=editing
   adjust.hidden=!editing
   if(editing){clearTimeout(warmTimer);ProjectPlayer.cool()}
   else pump()
   highlight()
   content.scrollTop=scroll.get(tab)||0
   const direction=glide?.()
   if(direction)UIMotion.shift(editing?adjust:catalogue,direction,true)
   rememberOffset()
   schedule()
  }
  // Studio search focuses the matched tab directly.
  for(const tab of [browse,tune])tab.onfocus=tab.onclick=()=>showPage(tab)
  el('#wePickCurrent').onclick=()=>{showPage(browse);browse.focus({preventScroll:true})}
  el('.wePages').onkeydown=e=>{
   if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return
   e.preventDefault()
   const tab=e.key==='Home'?browse:e.key==='End'?tune:adjust.hidden?tune:browse
   showPage(tab);tab.focus({preventScroll:true})
  }
  cycle.value=String(interval()/60000)
  cycle.onchange=()=>{
   prefs.write('minutes',Number(cycle.value))
   prefs.write('due',Date.now()+interval())
   schedule()
   PaperMedia.note(interval()&&items.filter(p=>prefs.favorite(p.historyKey)).length<2?'收藏两张或更多壁纸即可连续轮播。':'')
  }
  el('#weRandom').onclick=()=>choose(random(shown.filter(p=>p!==selected&&selectable(p))))
  el('#weAgain').onclick=()=>scan()
  let items=[],shown=[],kind='',scanning=false,chosen='',choice=0,generation=0,skipped=0
  let selected,observer,warmTimer
  // A search replaces cards, not the underlying projects. Keep the read
  // limit, active destinations and object URLs local to this catalogue.
  const urls=new Map(),loading=new Map(),queue=[]
  // Keep usage history local. Only stable project IDs, never paths or URLs.
  const prefKey='tablay.wallpaper.library.v1'
  let recent=[]
  if(!privateHost)try{
   const prefs=JSON.parse(localStorage.getItem(prefKey))
   if(['name','used','recent'].includes(prefs?.sort))sort.value=prefs.sort
   if(Array.isArray(prefs?.recent))recent=prefs.recent.filter(id=>/^[a-f0-9]{32}$/.test(id)).slice(0,40)
  }catch{}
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
   observer?.disconnect();observer=null
   queue.length=0;loading.clear()
   for(const url of urls.values())URL.revokeObjectURL(url)
   urls.clear()
  }
  function interrupt(){
   choice++
   if(chosen)ProjectPlayer.cancel()
   chosen=''
  }
  function dispose(){
   generation++
   ProjectEditor.release(editor)
   content.removeEventListener('scroll',rememberOffset)
   window.removeEventListener('focus',returnFromDetails)
   release()
   // Dismissing Settings after a click must not cancel that selection.
   // A new selection, rescan or plugin shutdown still supersedes it.
   rootWatch.disconnect()
   studio.removeEventListener('close',dispose)
   if(session?.root===root){session=null;schedule()}
  }
  const rootWatch=new MutationObserver(()=>{if(!root.isConnected)dispose()})
  rootWatch.observe(content,{childList:true,subtree:true})
  studio.addEventListener('close',dispose,{once:true})
  function rememberOffset(){if(session?.root===root)session.offset=content.scrollTop}
  content.addEventListener('scroll',rememberOffset,{passive:true})
  session={root,dispose,highlight,scan,pump,busy:()=>scanning||!!chosen||!adjust.hidden,list:()=>items,offset:0}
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
   prev.disabled=next.disabled=scanning||!shown.some(item=>item!==selected&&selectable(item))
   el('#weRandom').disabled=prev.disabled
   cycle.hidden=!items.length
   const record=PaperMedia.record
   const current=record?.project?.key&&(selected?.historyKey===record.project.key?selected:
    {historyKey:record.project.key,kind:record.project.kind,meta:record.project.meta})
   star.hidden=!current||!!chosen||scanning
   const saved=prefs.favorite(current?.historyKey)
   star.setAttribute('aria-pressed',String(saved))
   star.title=saved?'取消收藏':'收藏当前壁纸'
   el('#weCurrent').hidden=!current
   el('#weNoProject').hidden=!!current||!!chosen
   // Scene capabilities arrive after the saved preview. Don't build the
   // editor with a partial schema (or let it overwrite pending settings).
   const waiting=!adjust.hidden&&ProjectPlayer.sceneLoading(current?.historyKey)
   el('#weWait').hidden=!waiting
   editor.hidden=adjust.hidden||!current||waiting
   editor.inert=!!chosen||scanning||waiting
   adjust.setAttribute('aria-busy',String(editor.inert))
   if(editor.record?.project?.key!==record?.project?.key){
    scroll.delete(tune)
    if(!adjust.hidden)content.scrollTop=0
   }
   const ready=current&&!!ProjectPlayer.sceneItem(current.historyKey)
   if(!editor.hidden&&!editor.inert&&(editor.record!==record||ready&&!editor.sceneReady)){
    editor.record=record
    editor.sceneReady=ready
    ProjectEditor.build(editor,current,record,choose)
   }
   if(selected)save.title=(clip?'另存场景内嵌视频 · ':'另存原视频 · ')+selected.title
   info()
  }
  function info(){
   const summary=shown.length===items.length?'共 '+items.length+' 个项目':shown.length+' / '+items.length+' 个项目'
   const caption=chosen&&selected?'加载中 · '+selected.title:'本地壁纸 · '+summary.replace(/^共 /,'').replace(/ 个项目$/,'')
   count.textContent=scanning?'正在扫描本地项目…':caption+(skipped?' · '+skipped+' 个目录无法读取':'')
   count.title=summary+(selected?' · '+selected.title:'')
   el('.weSummary').hidden=!items.length&&!scanning&&!skipped
  }
  async function preview(item,revision){
   let url=urls.get(item)
   if(!url){
    const limit=40*1024*1024
    if(!item.preview||item.preview.size>limit)return
    const file=await fileOf(item.preview)
    if(!valid()||revision!==generation||!(file instanceof Blob)||file.size>limit)return
    url=URL.createObjectURL(file)
    urls.set(item,url)
   }
   const img=new Image()
   img.alt='';img.decoding='async';img.src=url
   await img.decode()
   const card=loading.get(item)
   if(valid()&&revision===generation&&card?.isConnected)card.prepend(img)
  }
  function pump(){
   const revision=generation
   // Finish in-flight reads. Only the preview queue sleeps. Explicit
   // choices, exports and scans keep their existing validity checks.
   while(queue.length&&loading.size<3&&!document.hidden&&!catalogue.hidden&&!scanning&&valid()){
    const card=queue.shift()
    if(!card.isConnected)continue
    const item=card.project
    loading.set(item,card)
    preview(item,revision).catch(()=>{}).finally(()=>{
     if(revision!==generation)return
     loading.delete(item);pump()
    })
   }
  }
  function observe(){
   observer?.disconnect()
   queue.length=0
   observer=new IntersectionObserver((entries,source)=>{
    if(source!==observer)return
    for(const entry of entries)if(entry.isIntersecting){
     const card=entry.target
     source.unobserve(card)
     if(loading.has(card.project))loading.set(card.project,card)
     else queue.push(card)
    }
    pump()
   },{root:content,rootMargin:'260px 0px'})
   for(const card of grid.children)if(card.project.cover&&card.firstElementChild?.tagName!=='IMG')observer.observe(card)
  }
  function render(){
   clearTimeout(warmTimer)
   ProjectPlayer.cool()
   const query=search.value.trim().toLocaleLowerCase()
   const pool=items.filter(p=>(!source.value||source.value===p.source)&&
    (!pressed(stars)||prefs.favorite(p.historyKey))&&(!pressed(live)||prefs.verified(p))&&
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
   filters.hidden=!items.length||filter.getAttribute('aria-expanded')!=='true'
   const applied=[source.value,kind,pressed(stars),pressed(live)].filter(Boolean).length
   filter.textContent=applied?'筛选 ('+applied+')':'筛选'
   shown=pool.filter(p=>!kind||p.kind===kind)
   const ranks=new Map(recent.map((id,index)=>[id,recent.length-index]))
   const rank=p=>sort.value==='used'?ranks.get(p.historyKey)||0:sort.value==='recent'?Number(p.stamp)||0:0
   shown.sort((a,b)=>rank(b)-rank(a)||sortName.compare(a.title,b.title))
   const fragment=document.createDocumentFragment()
   // Keep decoded images for retained results without keeping hidden DOM
   // alive as a second cache for the whole collection.
   const visible=new Map()
   for(const img of grid.querySelectorAll('.weTile>img')){
    const item=img.parentElement.project
    if(urls.has(item))visible.set(item,img)
   }
   for(const item of shown){
    const card=button('',()=>choose(item))
    card.dataset.id=item.id;card.className='weTile';card.project=item
    if(item.kind==='video'||ProjectPlayer.supported(item)){
     const warm=()=>{
      if(valid()&&!catalogue.hidden&&card.isConnected&&!chosen&&!scanning&&activeId()!==item.id)ProjectPlayer.preheat(item)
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
    const tag=card.querySelector('.weTag')
    tag.textContent=(item.clip?'场景 · 视频':type)+(poster?(item.cover?' · 封面':' · 缺失'):'')
    if(prefs.favorite(item.historyKey))tag.prepend(star.firstElementChild.cloneNode(true))
    card.querySelector('.weTitle span').textContent=item.title
    card.disabled=poster&&!item.cover
    if(visible.has(item))card.prepend(visible.get(item))
    fragment.append(card)
   }
   grid.replaceChildren(fragment)
   tools.hidden=!items.length
   root.classList.toggle('weIntro',!items.length)
   const discover=access!=='unsupported'
   automatic.hidden=access!=='allowed'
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
   el('#weAgain').hidden=!!items.length||access==='allowed'||!dirs.childElementCount
   empty.querySelector('strong').textContent=items.length?'没有匹配的壁纸':needGrant?'重新授权壁纸目录':
    access==='allowed'||dirs.childElementCount?'未找到可用项目':discover?'查找 '+steam.provider+' 壁纸':'添加本地壁纸'
   empty.querySelector('p').textContent=items.length?'试试其他名称或筛选条件。':
    needGrant?'请为下方目录重新授权，或选择其他目录。':
    access==='details'?'请在扩展详情中开启「允许访问文件 URL」，然后回到这里。':
    access==='prompt'&&steam.mac?'授权后将读取 /Users 下的目录名，查找 Wallpaper Machine 默认壁纸库。':
    access==='prompt'?'允许访问本地文件后，自动查找已下载的壁纸。\n只读取 Steam 库配置和壁纸项目。':
    steam.mac&&access==='allowed'?'请确认壁纸已下载，或手动选择 Wallpaper Machine 的 Library 文件夹。':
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
  async function scan(refresh=false){
   const tag=++generation
   interrupt()
   const now=()=>valid()&&generation===tag
   release()
   scanning=true;needGrant=false;skipped=0
   dirs.replaceChildren()
   PaperMedia.note();highlight()
   grid.inert=true
   el('#weRescan').disabled=true
   try{
    const result=await collect(now,refresh,location)
    if(!now()||!result)return
    ;({access,items,skipped}=result)
    const old=source.value
    source.replaceChildren(new Option('全部来源',''))
    for(const [id,label] of Object.entries(origins))if(items.some(p=>p.source===id))source.add(new Option(label,id))
    if([...source.options].some(o=>o.value===old))source.value=old
    source.hidden=source.options.length<=2
   }finally{
    if(now()){
     scanning=false;grid.inert=false
     el('#weRescan').disabled=false;render();schedule()
    }
   }
  }
  async function choose(item){
   if(scanning||!valid()||!item||!selectable(item))return
   const token=PaperMedia.begin(),owner=epoch,action=++choice
   const current=()=>owner===epoch&&enabled('wallengine')&&action===choice&&token===PaperMedia.job
   clearTimeout(warmTimer)
   ProjectPlayer.cancel()
   chosen=item.id;highlight();PaperMedia.note()
   try{
    if(await applyItem(item,token,current)){
     remember(item)
     if(valid())PaperMedia.note()
    }
   }catch(err){
    if(current())PaperMedia.fail(err)
   }finally{
    if(valid()&&choice===action){chosen='';pressed(live)?render():highlight()}
    schedule()
   }
  }
  function step(delta){
   const playable=shown.filter(selectable)
   if(!playable.length)return
   const i=playable.indexOf(selected)
   const item=playable[i<0?(delta>0?0:playable.length-1):(i+delta+playable.length)%playable.length]
   const card=grid.children[shown.indexOf(item)]
   if(card)card.scrollIntoView({block:'nearest',inline:'nearest'})
   choose(item)
  }
  prev.onclick=()=>step(-1);next.onclick=()=>step(1)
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
    if(item.file?.readRange&&typeof showSaveFilePicker==='function'){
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
  el('#weRescan').onclick=()=>scan(true)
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
    await scan(access==='allowed')
   }catch{
    if(valid())PaperMedia.note('请在扩展详情中允许访问文件网址，或手动选择目录。',true)
   }finally{auto.disabled=false}
  }
  el('#weDisable').onclick=async()=>{
   try{await steam.remove();if(valid()&&!scanning)scan()}
   catch{if(valid())PaperMedia.note('请在扩展详情中关闭本地文件访问。',true)}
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
    resetFilters()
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
     if(!valid())return
     showPage(browse)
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
 return {html,mount,reattach,close,reset,changed,exportBackup,restorePlan,restoreBackup,exportPreferences,stagePreferences}
})()
