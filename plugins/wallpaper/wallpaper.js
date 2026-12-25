// Optional sources. Playback, effects and local media belong to the core.
const Wallpaper=(()=>{
 const {note,fail,apply,still}=PaperMedia
 let active=false,lifetime,updateTimer,fetching=false
 const today=()=>new Date().toLocaleDateString('sv-SE')
 const inSettings=()=>studio.open&&section==='wallpaper'&&enabled('wallpaper')
 function sync(on){
  if(active===on)return
  active=on
  if(on){
   lifetime=new AbortController()
   PaperMedia.watch({schedule,describe:item=>item?.daily?'必应 · 每日更新':''})
  }else{
   lifetime.abort();clearTimeout(updateTimer);gallery++
   PaperMedia.watch(null)
  }
 }
 async function project(files,valid){
  if(!files.length)return
  const token=PaperMedia.begin()
  try{
    const config=files.find(f=>/^[^/]+\/project\.json$/i.test(f.webkitRelativePath))
    if(!config||config.size>2097152)throw Error('请选择包含 project.json 的单个项目目录。')
    let p
    try{p=JSON.parse((await config.text()).replace(/^\uFEFF/,''))}catch{throw Error('无法解析 project.json。')}
    if(String(p?.type).toLowerCase()!=='video')throw Error('仅支持 Wallpaper Engine 视频项目。实时场景和网页项目需用原引擎播放。')
    const path=String(p.file).replaceAll('\\','/').replace(/^\.\//,'').toLowerCase()
    const file=files.find(f=>f.webkitRelativePath.split('/').slice(1).join('/').toLowerCase()===path)
    if(!file||!(/\.(mp4|webm|m4v)$/i.test(file.name)))throw Error('找不到该项目引用的 MP4 或 WebM 文件。')
    const label=String(p.title||file.name)
    if(valid()&&token===PaperMedia.job)await PaperMedia.local(file,valid,'Wallpaper Engine',label,token)
  }catch(err){if(valid()&&token===PaperMedia.job)fail(err)}
 }
 const bing=['www.bing.com','cn.bing.com'],commons=['commons.wikimedia.org','upload.wikimedia.org','thumb.wikimedia.org']
 async function allow(hosts,ask=true){
  if(privateHost||!Platform.extension&&hosts===bing)throw Error('必应壁纸需使用浏览器扩展。')
  if(!Platform.extension)return
  const api=Platform.api.permissions,req={origins:hosts.map(h=>'https://'+h+'/*')}
  if(!(await (ask?api.request(req):api.contains(req))))throw Error('未获得图库访问权限，已保留原壁纸。')
 }
 function trusted(str,hosts){
  const u=new URL(str)
  if(u.protocol!=='https:'||!hosts.includes(u.host)||u.username||u.password)throw Error('未识别的图片来源。')
  return u.href
 }
 async function get(src,hosts,json=false){
  if(!active)throw Error('壁纸库已停用')
  const r=await fetch(trusted(src,hosts),{credentials:'omit',referrerPolicy:'no-referrer',
   signal:AbortSignal.any([lifetime.signal,AbortSignal.timeout(18000)])})
  if(!r.ok)throw Error('图源暂时不可用（'+r.status+'），请稍后再试。')
  trusted(r.url,hosts)
  if(json)return r.json()
  const blob=await r.blob()
  if(!/^image\/(jpeg|webp|png|avif)$/i.test(blob.type))throw Error('图源没有返回有效图片。')
  return blob
 }
 async function archive(){
  const data=await get('https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=8&mkt=zh-CN',bing,true)
  const items=(data.images||[]).filter(i=>i.wp!==false&&/^\/th\?id=OHR\./.test(i.url)).map(i=>({
   src:trusted('https://www.bing.com'+i.url,bing),thumb:trusted('https://www.bing.com'+i.urlbase+'_400x240.jpg',bing),
   title:String(i.enddate).slice(4,6)+' / '+String(i.enddate).slice(6,8),label:i.copyright||i.title,
   link:i.copyrightlink?.startsWith('https://www.bing.com/')?i.copyrightlink:'https://www.bing.com/',source:'必应精选'}))
  if(!items.length)throw Error('必应暂无可用壁纸。')
  return items
 }
 async function wiki(params,width){
  const query=new URLSearchParams({action:'query',...params,prop:'imageinfo',iiprop:'url|size',iiurlwidth:width,format:'json',origin:'*'})
  const data=await get('https://commons.wikimedia.org/w/api.php?'+query,commons,true)
  if(data.error)throw Object.assign(Error('图库暂时无法检索，请稍后重试。'),{code:data.error.code})
  const pages=Object.values(data.query?.pages||{}).sort((a,b)=>a.index-b.index)
  return {pages,cursor:data.continue}
 }
 // Use Commons' own categories and opaque continuation tokens.
 const categories=new Map([['mountains','山峰'],['coasts','海岸'],['forests','森林'],['bodies of water','湖海'],['islands','岛屿'],['volcanoes','火山'],['gardens','花园']])
 // If Commons full-text search is busy, filter only names from the selected
 // category. Fetch metadata for the visible page, never the entire image set.
 async function categoryNames(query,title,offset){
  if(!query.ids){
   const params=new URLSearchParams({action:'query',format:'json',origin:'*',list:'categorymembers',
    cmtitle:'Category:'+title,cmtype:'file',cmlimit:500,cmprop:'ids|title'})
   const data=await get('https://commons.wikimedia.org/w/api.php?'+params,commons,true)
   if(!data.query?.categorymembers)throw Error('分类暂时不可用，请稍后重试。')
   const words=query.term.toLowerCase().split(/\s+/)
   query.ids=data.query.categorymembers.filter(item=>words.every(word=>item.title.toLowerCase().includes(word))).map(item=>item.pageid)
  }
  const ids=query.ids.slice(offset,offset+12)
  const {pages}=ids.length?await wiki({pageids:ids.join('|')},500):{pages:[]}
  return {pages,cursor:query.ids.length>offset+12?{offset:offset+12}:null,fallback:'在分类内按文件名匹配'}
 }
 async function browse(query,cursor){
  const {term,category}=query
  const title=category&&'Featured pictures of '+category
  const page=params=>wiki({...params,...cursor},500)
  let result
  if(query.ids){
   result=await categoryNames(query,title,cursor?.offset||0)
  }else if(title&&!term){
   result=await page({generator:'categorymembers',gcmtitle:'Category:'+title,gcmtype:'file',gcmlimit:12})
  }else if(!cursor?.gapcontinue){
   try{
    result=await page({generator:'search',gsrsearch:term+(title?' incategory:"'+title+'"':''),
     gsrnamespace:6,gsrlimit:12})
   }catch(err){
    if(cursor||err.code!=='cirrussearch-too-busy-error')throw err
    if(title)result=await categoryNames(query,title,0)
   }
  }
  if(!result){
   const prefix=term[0].toUpperCase()+term.slice(1)
   result=await page({generator:'allpages',gapnamespace:6,gaplimit:12,gapprefix:prefix})
   result.fallback='按文件名前缀匹配'
  }
  const items=[]
  for(const p of result.pages){
   const info=p.imageinfo?.[0]
   if(!info?.thumburl||!(/\.(jpe?g|png|webp)$/i.test(p.title)))continue
   const title=p.title.replace(/^File:/,'').replace(/\.[^.]+$/,'')
   items.push({title,label:title,thumb:trusted(info.thumburl,commons),page:p.pageid,link:'https://commons.wikimedia.org/?curid='+p.pageid,source:'Wikimedia Commons'})
  }
  return {items,cursor:result.cursor,fallback:result.fallback}
 }
 async function download(item,daily,token,valid){
  let src=item.src
  if(item.page){
   const {pages:[page]}=await wiki({pageids:item.page},1920)
   src=page?.imageinfo?.[0]?.thumburl
   if(!src)throw Error('找不到该图片的高清版本。')
  }
  const blob=await still(await get(src,item.page?commons:bing))
  await apply({blob,label:item.label,source:item.source,link:item.link,daily,day:today()},token,valid)
 }
 // Once per local day on a visible page, with one refresh across tabs.
 function schedule(){
  clearTimeout(updateTimer)
  if(!active||!Platform.extension||privateHost||!PaperMedia.record?.daily||document.hidden)return
  const now=new Date(),midnight=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1,0,0,2)
  const left=Number(localStorage.getItem('tablay.wall.retry'))-Date.now()
  if(PaperMedia.record.day===today()||left>0){
   updateTimer=setTimeout(schedule,PaperMedia.record.day===today()?midnight-now:Math.min(left,1800000))
   return
  }
  if(fetching)return
  const id=PaperMedia.current,token=PaperMedia.job
  fetching=true
  async function update(){
   if(!active||document.hidden||PaperMedia.job!==token||JSON.parse(localStorage.getItem(storeKey))?.wall!==id)return
   if(Number(localStorage.getItem('tablay.wall.retry'))>Date.now())return
   localStorage.setItem('tablay.wall.retry',String(Date.now()+1800000))
   await allow(bing,false)
   if(!active||token!==PaperMedia.job)return
   const [item]=await archive()
   if(!active||token!==PaperMedia.job)return
   await download(item,true,token,()=>active)
   localStorage.removeItem('tablay.wall.retry')
  }
  const run=navigator.locks?navigator.locks.request('tablay.wall.daily',update):update()
  run.catch(()=>{if(token===PaperMedia.job&&inSettings())note('每日更新失败，保留上次壁纸，稍后重试。',true)})
   .finally(()=>{fetching=false;if(active&&PaperMedia.current===id&&PaperMedia.record?.daily)updateTimer=setTimeout(schedule,60000)})
 }
 let gallery=0
 async function loadGallery(type,query,history=[null]){
  const area=$('#wallResults'),request=++gallery
  const fromBing=type==='bing'
  const cursor=history.at(-1)
  const valid=()=>area.isConnected&&gallery===request&&inSettings()
  if(privateHost)return
  area.inert=true
  note('正在获取图片…')
  try{
   await allow(fromBing?bing:commons)
   if(!valid())return
   const {items,cursor:more,fallback}=fromBing?{items:await archive()}:await browse(query,cursor)
   if(!valid())return
   note(fromBing?'':(fallback?'搜索繁忙，已'+fallback+'。':'')+(!items.length?'没有匹配的图片':'使用前请查看作品许可与署名。'))
   async function pick(item,daily){
    const token=PaperMedia.begin(),version=gallery
    const selected=()=>grid.isConnected&&gallery===version&&inSettings()
    note('正在保存高清壁纸…')
    try{await download(item,daily,token,selected)}catch(e){if(PaperMedia.job===token&&selected())fail(e)}
   }
   area.replaceChildren()
   if(fromBing){
    const daily=document.createElement('button');daily.className='soft wallDaily'
    daily.textContent='启用必应每日更新';daily.onclick=()=>pick(items[0],true)
    area.append(daily)
   }
   const grid=document.createElement('div');grid.className='wallGallery'
   for(const item of items){
    const b=document.createElement('button'),img=new Image(),title=document.createElement('span')
    img.alt='';if(!fromBing)img.crossOrigin='anonymous';img.referrerPolicy='no-referrer';img.loading='lazy';img.src=item.thumb
    img.onerror=()=>{img.hidden=true}
    title.textContent=item.title;b.title=item.label;b.setAttribute('aria-label','使用 '+item.label)
    b.append(img,title);b.onclick=()=>pick(item,false);grid.append(b)
   }
   if(!fromBing&&(history.length>1||more)){
    const pager=document.createElement('div')
    pager.className='wallPager'
    pager.innerHTML='<button aria-label="上一页">'+icon('right')+'</button><span>'+history.length+'</span><button aria-label="下一页">'+icon('right')+'</button>'
    pager.firstChild.disabled=history.length===1
    pager.lastChild.disabled=!more
    pager.firstChild.onclick=()=>loadGallery(type,query,history.slice(0,-1))
    pager.lastChild.onclick=()=>loadGallery(type,query,[...history,more])
    area.append(pager)
   }
   area.append(grid)
  }catch(e){
   if(valid()){
    fail(e)
    const retry=document.createElement('button')
    retry.className='soft';retry.textContent='重试'
    retry.onclick=()=>loadGallery(type,query,history)
    $('#wallNote').append(' ',retry)
   }
  }finally{if(valid())area.inert=false}
 }
 function settingsHTML(){
  const sources=[['lib','在线图库'],...(Platform.extension?[['bing','必应每日']]:[]),['we','视频项目']]
  return `<div class="surface wallTools">
   ${PaperMedia.currentHTML('<button id="wallStop" hidden>固定此图</button>')}
   <div class="wallTabs">${sources.map(([id,name])=>'<button id="wall'+(id==='we'?'WE':id[0].toUpperCase()+id.slice(1))+'" data-source="'+id+'">'+name+'</button>').join('')}</div>
   <div id="wallLibPanel" hidden>
    <div class="wallQuery"><input id="wallTerm" type="search" placeholder="搜索维基共享资源" maxlength="64" aria-label="搜索维基共享资源"><button class="soft" id="wallFind">搜索</button></div>
    <div id="wallCategories" role="group" aria-label="图库分类">
     <button data-category="" aria-pressed="true">全部</button>
     ${[...categories].map(([id,name])=>'<button data-category="'+id+'" aria-pressed="false">'+name+'</button>').join('')}
    </div>
   </div>
   <div id="wallWEPanel" hidden><p>Wallpaper Engine 仅支持视频项目。</p>
    <button class="soft" id="wallProject">选择项目文件夹</button></div>
   <p id="wallNote" role="status"></p><div id="wallResults"></div>
    <div class="wallLinks"><a href="https://unsplash.com/wallpapers" target="_blank" rel="noreferrer">Unsplash ↗</a><a href="https://www.pexels.com/search/wallpaper/" target="_blank" rel="noreferrer">Pexels ↗</a><a href="https://pixabay.com/videos/search/wallpaper/" target="_blank" rel="noreferrer">Pixabay 视频 ↗</a></div>
   <input id="wallFolder" type="file" webkitdirectory multiple hidden>
  </div>`
 }
 function bind(){
  PaperMedia.bindCurrent()
  $('#wallStop').onclick=()=>{
   const item=PaperMedia.record
   if(item)apply({...item,daily:false},PaperMedia.begin(),()=>active).catch(fail)
  }
  const picker=$('#wallFolder')
  $('#wallProject').onclick=()=>picker.click()
  picker.onchange=()=>{
   const files=[...picker.files];picker.value=''
   project(files,()=>picker.isConnected&&inSettings())
  }
  function tab(id,load){
   gallery++;$('#wallResults').inert=false;$('#wallResults').replaceChildren();note()
   for(const b of content.querySelectorAll('.wallTabs button'))b.setAttribute('aria-pressed',b.dataset.source===id)
   $('#wallLibPanel').hidden=id!=='lib'
   $('.wallLinks').hidden=id!=='lib'
   $('#wallWEPanel').hidden=id!=='we'
   if(load&&id==='bing')loadGallery(id)
  }
  tab('lib')
  for(const b of content.querySelectorAll('.wallTabs button'))b.onclick=()=>tab(b.dataset.source,true)
  const input=$('#wallTerm'),buttons=$('#wallCategories').children
  function search(category=$('#wallCategories [aria-pressed=true]').dataset.category){
   const term=input.value.trim()
   for(const b of buttons)b.setAttribute('aria-pressed',b.dataset.category===category)
   if(!term&&!category){
    gallery++;$('#wallResults').inert=false;$('#wallResults').replaceChildren();note();input.focus();return
   }
   loadGallery('commons',{term,category})
  }
  for(const b of buttons)b.onclick=()=>search(b.dataset.category)
  $('#wallFind').onclick=()=>search()
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();search()}}
  input.onsearch=()=>{if(!input.value)search()}
 }
 const paths=[...(Platform.extension?[['必应每日壁纸','#wallBing','bing']]:[]),
  ['在线图库','#wallLib','免费 维基 Wikimedia'],['Wallpaper Engine','#wallWE','壁纸引擎 创意工坊']]
 Core.adapters.push({importConfig(next){
  if(PaperMedia.record?.daily||state.wall&&!PaperMedia.scene(state.wall)&&!PaperMedia.record)next.wallpaper=state.wallpaper&&next.wallpaper
 }})
 return {sync,settingsHTML,bind,paths}
})()
function wallpaperPage(el){
 if(!enabled('wallpaper')){
  el.innerHTML='<button class="soft" id="enableWallpaper">启用壁纸库</button>'
  $('#enableWallpaper').onclick=()=>changePower('wallpaper',true)
  return
 }
 el.innerHTML=Wallpaper.settingsHTML()
 Wallpaper.bind()
}
