// This dialog owns a draft. Editing a video or a crop does not mutate the
// group. The outer Save commits a single board revision, including its media.
function openLiveEditor({root,section,sections,allGroups,anchor,photos,icon,signal,motion,current,commit},
 {make,button,UIMotion,TilePictures,liveTileGeometry,tileWallpaperWindows,paintLiveTiles,normalizeLiveGroup,liveEffects,liveOrders}){
 const group=section.group,before=current()
 if(signal.aborted||before==null||root.querySelector('.t-live-editor[open]'))return
 const draft={...(group.live||normalizeLiveGroup({source:'wallpaper'}))}
 if(sections){
  draft.source='wallpaper'
  delete draft.media
  if(!group.live)draft.order='together'
 }
 const targets=sections||[section]
 const scope=new AbortController(),events={signal:scope.signal}
 const dialog=make('dialog','t-live-editor uiSheet',root)
 const body=make('div','t-live-body',dialog)
 const content=make('div','t-live-scroll',body)
 dialog.setAttribute('aria-label','动态磁贴')
 const discards=[]
 let stopPreview,restoreTimer,savedMedia=false
 const close=()=>dialog.close()
 const valid=()=>dialog.open&&!signal.aborted&&section.isConnected&&current()===before
 const heading=make('div','t-live-heading',content)
 make('h2','',heading).textContent='动态磁贴'
 make('span','',heading).textContent=sections?'全部页面 · '+allGroups.length+' 组':group.name||'未命名分组'
 button(heading,'关闭',close,'t-live-close').innerHTML=icon('close')
 function command(parent,name,run,cls){
  const b=button(parent,name,run,cls)
  b.textContent=name
  return b
 }
 function choices(key,label,options,icons){
  const wrap=make('div',icons?'t-live-effects':'t-live-options',content)
  wrap.setAttribute('role','group')
  wrap.setAttribute('aria-label',label)
  for(const [value,name] of Object.entries(options)){
   const b=button(wrap,name,()=>{draft[key]=value;refresh();sync()})
   if(icons){
    const svg='<svg viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    b.innerHTML=svg+'<path d="'+icons[value]+'"/></svg>'
   }
   make('span','',b).textContent=name
   b.value=value
  }
  function refresh(){
   for(const b of wrap.children)b.setAttribute('aria-pressed',String(b.value===draft[key]))
  }
  refresh()
 }
 if(photos&&!sections)choices('source','背面画面',{wallpaper:'透出壁纸',media:'媒体拼图'})
 if(sections)choices('source','背面画面',{wallpaper:'透出壁纸'})
 const info=make('div','t-live-info',content)
 const tip=make('span','',info)
 const pick=command(info,'选择素材',()=>{
  const g=liveTileGeometry(section)
  photos.editLive(group,{pin:draft.media,ratio:g?g.width/g.height:1,
   commit(next,discard){
    if(!valid())return false
    draft.media=next
    discards.push(discard)
    sync()
    return true
   },onClose:()=>pick.focus({preventScroll:true})})
 })
 make('h3','',content).textContent='切换效果'
 choices('effect','切换效果',liveEffects,{
  cube:'M12 2 21 7v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10',
  flip:'M5 5 16 2v20L5 19zM19 6v12M2 11v2',
  fade:'M4 5h12v14H4zM9 5v14m3-14v14m7-14v14m3-14v14',
  left:'M20 12H4m7-7-7 7 7 7',right:'M4 12h16m-7-7 7 7-7 7',
  up:'M12 20V4m-7 7 7-7 7 7',down:'M12 4v16m-7-7 7 7 7-7',
  blinds:'M3 4h18l-2 3H1zM3 10h18l-2 3H1zM3 16h18l-2 3H1z'
 })
 make('h3','',content).textContent='联动方式'
 choices('order','联动方式',liveOrders)
 const timing=make('div','t-live-timing',content)
 function seconds(key,label){
  const row=make('label','',timing)
  make('span','',row).textContent=label
  const input=make('input','',row)
  Object.assign(input,{type:'number',required:true,min:'3',max:'1800',value:draft[key]})
  input.setAttribute('aria-label',label)
  make('span','',row).textContent='秒'
  input.oninput=()=>{status.textContent=''}
  return input
 }
 const idle=seconds('idle','闲置')
 const repeat=make('label','',timing)
 make('span','',repeat).textContent='循环'
 const loop=make('input','',repeat)
 loop.type='checkbox'
 loop.checked=draft.loop
 loop.setAttribute('role','switch')
 loop.onchange=()=>{draft.loop=loop.checked;sync()}
 const hold=seconds('hold','停留')
 const caption=make('p','',content)
 const status=make('p','t-live-notice',body)
 status.setAttribute('role','status')
 const footer=make('div','t-live-footer',body)
 if((allGroups||[group]).some(g=>g.live))command(footer,'关闭动态磁贴',()=>save(false),'t-live-off')
 const preview=command(footer,'预览',showPreview,'t-live-demo')
 command(footer,'取消',close)
 const saveButton=command(footer,'保存',()=>save(true),'t-live-save')
 if(sections){
  saveButton.textContent='应用到全部组'
  dialog.setAttribute('aria-label','全局动态磁贴')
  saveButton.setAttribute('aria-label',saveButton.textContent)
 }
 const done=command(dialog,'结束预览',rewindPreview,'t-live-stop')
 function sync(){
  const media=draft.source==='media'
  const pin=media&&draft.media
  pick.hidden=!media
  pick.textContent=pick.title=pick.ariaLabel=pin?'编辑素材':'选择素材'
  tip.textContent=sections?'保存会将所有页面的分组统一设为透出壁纸，替换原有动态设置。':!media?'透过磁贴看见原位置的壁纸，动态壁纸会继续播放。':
   !pin?'整组共用一张图片、动图、一段视频或一组轮播图。':
   pin.kind==='video'?'视频 · 静音循环':pin.slides?.length?'图片轮播 · '+(pin.slides.length+1)+' 张':
   pin.kind?'动图 · 循环播放':'图片 · 整组拼图'
  hold.parentElement.hidden=!draft.loop
  saveButton.disabled=preview.disabled=media&&!pin
  status.textContent=''
  caption.textContent=!motion()?'界面动效已关闭，自动切换已暂停。仍可预览静态画面。':
   draft.loop?'画面停留后恢复入口，再次闲置时循环。鼠标移入快速返回。':
   '鼠标移入时整组恢复入口。触屏轻点一次恢复，再点打开。'
 }
 function config(){
  for(const [key,input] of [['idle',idle],['hold',hold]]){
   if(input.parentElement.hidden)continue
   if(!input.checkValidity()){
    status.textContent='请输入 3 到 1800 之间的整数秒数。'
    input.focus()
    return
   }
   draft[key]=input.valueAsNumber
  }
  return normalizeLiveGroup(draft,photos&&TilePictures.normalize)
 }
 function save(enabled){
  const value=enabled?config():undefined
  if(enabled&&!value)return
  if(!valid()){
   status.textContent='分组已更改，请重新打开。'
   return
  }
  if(commit(value)){
   savedMedia=value?.source==='media'
   close()
  }else status.textContent='保存失败，请关闭后重试。'
 }
 function rewindPreview(){
  if(!stopPreview)return
  clearTimeout(restoreTimer)
  stopPreview.reverse(endPreview)
 }
 function endPreview(){
  if(!stopPreview)return
  clearTimeout(restoreTimer)
  stopPreview()
  stopPreview=null
  dialog.classList.remove('t-live-preview')
  if(dialog.open)preview.focus({preventScroll:true})
 }
 function showPreview(){
  const live=config()
  if(!live)return
  const visible=targets.map(target=>({target,geometry:liveTileGeometry(target)})).filter(row=>row.geometry)
  if(!visible.length){
   status.textContent='请展开分组并滚动到能看见磁贴的位置后再预览。'
   return
  }
  status.textContent=''
  dialog.classList.add('t-live-preview')
  done.focus({preventScroll:true})
  const cut=tileWallpaperWindows(root)
  let remaining=visible.length
  const stops=visible.map(({target,geometry})=>paintLiveTiles({root,section:target,live,geometry,cut,photos,motion,
   ready(){if(!--remaining)restoreTimer=setTimeout(rewindPreview,4000)},
   failed(){endPreview();status.textContent='素材不可用，请重新选择。'}}))
  stopPreview=()=>{for(const stop of stops)stop()}
  stopPreview.reverse=finish=>{
   let pending=stops.length
   for(const stop of stops)stop.reverse(()=>{if(!--pending)finish()})
  }
 }
 dialog.oncancel=e=>{if(stopPreview){e.preventDefault();rewindPreview()}}
 dialog.onclick=e=>{if(e.target===dialog&&stopPreview)rewindPreview()}
 dialog.onkeydown=e=>{
  e.stopPropagation()
  // Repeated native cancel events are not always cancelable. Consume the
  // key itself so trying several effects does not discard the draft.
  if(e.key==='Escape'&&stopPreview){e.preventDefault();rewindPreview()}
 }
 function cleanup(){
  if(scope.signal.aborted)return
  scope.abort()
  endPreview()
  signal.removeEventListener('abort',cleanup)
  if(!savedMedia)for(const discard of discards)discard()
  if(signal.aborted)dialog.remove()
  else UIMotion.afterClose(dialog,()=>dialog.remove())
 }
 dialog.onclose=cleanup
 signal.addEventListener('abort',cleanup,{once:true})
 document.addEventListener('visibilitychange',endPreview,events)
 window.addEventListener('resize',endPreview,events)
 section.closest('.t-scroll').addEventListener('scroll',endPreview,events)
 sync()
 UIMotion.show(dialog,anchor||section.firstElementChild)
 return dialog
}
