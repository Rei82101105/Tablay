// A session is a draft. No changes, including restores, reach the desktop
// until save() has successfully written the entire set in a single undo step.
// Three-way merge. Explicit exclusions (false) and an absent override
// have different meanings when automatic matching is enabled.
function mergeArtwork(base,mine,latest){
 const remote=TileArt.parse(latest)
 const items={...remote?.items}
 const keys=new Set([...Object.keys(base?.items||{}),...Object.keys(mine?.items||{})])
 for(const key of keys){
  const before=JSON.stringify(base?.items?.[key]),wanted=JSON.stringify(mine?.items?.[key])
  if(before===wanted)continue
  const current=JSON.stringify(remote?.items?.[key])
  if(current!==before&&current!==wanted)throw Error(key+' 已在其他标签页修改。草稿已保留，可先导出。')
  if(wanted===undefined)delete items[key]
  else items[key]=mine.items[key]
 }
 const auto=!!base?.auto===!!mine?.auto?!!remote?.auto:!!mine?.auto
 return TileArt.parse({auto,items})
}
// Recovery stays local to one mounted source. Never retain a photo, an
// imported file, a bookmark title/path or an editor closure after close.
const workshopDrafts=new WeakMap()
function openWorkshop({dialog,owner,sites,target,art,save,win,bindSwitches,paintRange,mergeLatest,layoutLimit}){
 const draft=new Map(),selection=new Set(),dbKeys=Object.keys(db.icons)
 const symbols={
  back:'M8.5 4 2.5 10l6 6M3 10h14',
  close:'M5 5l10 10M15 5L5 15',search:'M13 13l4 4M14.5 8.5a6 6 0 1 1-12 0 6 6 0 0 1 12 0',
  import:'M10 13V2m-4 7 4 4 4-4M3 13v3a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3',
  export:'M10 13V2m-4 4 4-4 4 4M3 13v3a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3',
  picture:'M2.5 4.5q0-2 2-2h11q2 0 2 2v11q0 2-2 2h-11q-2 0-2-2ZM3 14l5-5 4 4 2-2 3 3M13 6.5h.1',
  reset:'M3 4v5h5M3.5 9a7 7 0 1 1 2 6',
  undo:'m7 4-4.5 4.5L7 13m-4.5-4.5h9a5.5 5.5 0 0 1 5.5 5.5v1.5',
  redo:'m13 4 4.5 4.5L13 13m4.5-4.5h-9A5.5 5.5 0 0 0 3 14v1.5',
  folder:'M2 6V4.5A1.5 1.5 0 0 1 3.5 3H7l2.5 2.5h7A1.5 1.5 0 0 1 18 7v8.5a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6Z',
  pen:'m4 12 9.5-9.5 4 4L8 16l-5 1Zm7-7 4 4',
  match:'M2.5 10 7 14.5l7-9m-4 8 1.5 1.5 6-8'
 }
 const glyph=name=>'<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6"><path d="'+symbols[name]+'"/></svg>'
 Object.assign(dialog.style,{padding:'0',margin:'auto',overflow:'hidden',border:'0',borderRadius:'16px',background:'var(--ui-sheet,#f4f6f8)',backdropFilter:'var(--ui-blur,none)',color:'#16191e'})
 dialog.replaceChildren()
 const mount=document.createElement('div')
 mount.style.height='100%'
 dialog.append(mount)
 const shadow=mount.attachShadow({mode:'open'})
 const css=document.createElement('style')
 css.textContent=sheet
 shadow.append(css)
 const body=document.createElement('div')
 body.className='workbench preferenceFields'+(win?' win':'')
 // End a text edit inside the dialog. A bare blur can route Ctrl+Z to the desktop.
 body.tabIndex=-1
 const focusEditor=()=>body.focus({preventScroll:true})
 // Only constant UI markup goes through the HTML parser.
 body.innerHTML=`
 <header>
  <div class="title"><h2>磁贴工坊</h2><span>实验性</span></div>
  <div class="history" role="group" aria-label="编辑历史">
   <button id="undo" class="quiet circle" aria-label="撤销调整" title="撤销调整 (Ctrl+Z)" disabled>`+glyph('undo')+`</button>
   <button id="redo" class="quiet circle" aria-label="重做调整" title="重做调整 (Ctrl+Y)" disabled>`+glyph('redo')+`</button>
  </div>
  <div class="push"></div>
  <div class="find">`+glyph('search')+`<input id="filter" type="search" autocomplete="off" placeholder="搜索网站或域名" aria-label="搜索网站或域名"><button id="clearFilter" class="clear" aria-label="清空网站搜索" hidden>`+glyph('close')+`</button></div>
  <button id="import" aria-label="导入" aria-expanded="false" aria-controls="imports">`+glyph('import')+`导入</button>
  <button id="close" class="circle" title="关闭" aria-label="关闭磁贴工坊">`+glyph('close')+`</button>
 </header>
 <div class="workspace">
  <main>
   <div id="imports" class="imports" hidden>
    <div class="line"><b>导入网站或磁贴</b><div class="push"></div><button id="hideImport" class="quiet circle" aria-label="收起导入">`+glyph('close')+`</button></div>
    <p>按域名制作图标，不会改动浏览器书签。</p>
    <div id="importErrors" aria-label="未完整导入的文件" role="list" hidden></div>
    <textarea id="urls" aria-label="网址或域名" placeholder="粘贴网址或域名，用空格或换行分隔" rows="2"></textarea>
    <div class="line">
     <button id="choose" title="选择书签 HTML、磁贴 ZIP 或 JSON 文件">`+glyph('folder')+`选择文件</button>
     <input hidden multiple type="file" id="sourcefile" accept=".htm,.html,.zip,.json">
     <div class="push"></div>
     <button class="primary" id="add" title="添加网址 (Ctrl+Enter)">添加网址</button>
    </div>
   </div>
   <div class="selection line">
    <label><input type="checkbox" id="all" aria-label="全选当前列表"><span id="total">全选</span></label>
    <button id="exact" class="quiet" title="选中当前列表中已匹配的域名">`+glyph('match')+`选择匹配项</button>
    <div class="push"></div>
    <button id="scan" class="quiet" title="用本机图标补全待确认的网站">`+glyph('pen')+`批量描摹</button>
    <button id="stopScan" class="quiet" aria-label="停止批量描摹" hidden>停止</button>
    <select id="scope" aria-label="筛选网站">
     <option value="all">全部网站</option><option value="exact">域名匹配</option><option value="review">待确认</option>
     <option value="applied">已应用</option><option value="checked">已勾选</option>
    </select>
   </div>
   <div id="recovery" class="line" hidden>
    <span id="lastSession"></span>
    <button class="quiet" id="resume">继续草稿</button>
    <button class="quiet" id="discard" title="丢弃草稿" aria-label="丢弃草稿">`+glyph('close')+`</button>
   </div>
   <button id="repair" class="quiet" aria-label="查看描摹失败的图标" hidden></button>
   <div class="list" role="group" tabindex="-1" aria-label="磁贴列表">
    <div class="cards"></div>
    <div class="empty" hidden><span></span><button id="unfilter" class="quiet">清除筛选</button></div>
   </div>
   <label class="auto"><span><b>自动生成品牌磁贴</b><small>按域名匹配，保留手动调整的图标。</small></span><input type="checkbox" id="auto" role="switch" aria-label="自动生成品牌磁贴"></label>
  </main>
  <aside aria-label="调整图标">
   <div id="emptyEditor" hidden>
    <div id="emptyHint">`+glyph('picture')+`选择一枚磁贴开始编辑</div>
    <button id="reviewPicks" class="quiet" hidden><span id="pickedIcons"></span><span id="pickedSummary"></span></button>
   </div>
   <div id="inspector">
    <div class="line caption">
     <button id="backToList" class="quiet circle" title="返回磁贴列表" aria-label="返回磁贴列表">`+glyph('back')+`</button>
     <div class="heading"><b id="name"></b><small id="domain"></small></div>
     <button id="reset" class="quiet circle" title="重置本次调整" aria-label="重置本次调整">`+glyph('reset')+`</button>
    </div>
    <div class="artwork">
     <div class="samples"><div id="original" hidden></div><div id="preview"></div></div>
     <div id="method"></div>
    </div>
    <div class="lookup">
     <div class="find">`+glyph('search')+`<input id="brand" type="search" autocomplete="off" placeholder="搜索品牌标志" aria-label="搜索品牌标志" aria-controls="matches" aria-expanded="false"><button id="clearBrand" class="clear" aria-label="清空品牌搜索" hidden>`+glyph('close')+`</button></div>
    <div id="matches" role="group" tabindex="-1" aria-label="品牌搜索结果" hidden></div>
    </div>
    <div class="pair">
     <button id="cached" title="从本机保存的网站图标描摹轮廓">`+glyph('pen')+`描摹原图</button>
     <button id="upload">`+glyph('picture')+`替换图片</button>
     <input hidden id="image" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon,.ico">
    </div>
    <div id="tracing" hidden>
     <label>提取方式<select id="mode">
      <option value="alpha">透明轮廓</option><option value="contrast">去除底色</option><option value="dark">提取暗色</option>
      <option value="light">提取亮色</option><option value="original">保留彩色</option>
     </select></label>
     <div class="line"><label for="cut">阈值</label><input id="cut" type="range" min="8" max="92"><output for="cut" id="threshold"></output></div>
     <label>精细描摹<input id="fine" type="checkbox" role="switch"></label>
    </div>
    <div class="tune">
     <div class="line tone"><label for="color">磁贴底色</label>
      <button id="theme" class="quiet" title="使用当前界面的主题色作为磁贴底色">主题色</button>
      <div class="color"><input id="color" type="color" aria-label="磁贴底色"><input id="hex" aria-label="底色色值" maxlength="7" spellcheck="false"></div>
     </div>
     <div class="line"><label for="size">图标占比</label><input id="size" type="range" min="20" max="80" step="1" aria-label="图标占比"><output for="size" id="ratio"></output></div>
     <div class="pair bulk">
      <button id="paintAll" title="将当前底色应用到所有已选磁贴">统一底色</button>
      <button id="sizeAll" title="将当前图标占比应用到所有已选磁贴">统一占比</button>
     </div>
    </div>
   </div>
  </aside>
 </div>
 <footer>
  <div id="task" class="line" hidden>
   <span id="progress" role="status"></span><button id="cancelTask" class="quiet"></button>
  </div>
  <div role="status" aria-live="polite" id="notice" hidden></div>
  <small id="guide">点图案预览，点名称多选</small>
  <button id="restore" class="quiet" aria-label="恢复原图标" title="恢复所选磁贴的原始网站图标">`+glyph('reset')+`<span>恢复原图标</span></button>
  <button id="deselect" class="quiet">清空选择</button>
  <button id="outside" class="quiet" title="查看全部已选磁贴" hidden></button>
  <div class="push"></div>
  <div class="exporter">
   <button id="export" aria-expanded="false" aria-controls="formats">`+glyph('export')+`导出</button>
   <div id="formats" hidden>
    <label>透明背景<input id="clear" type="checkbox" role="switch"></label>
    <button id="download">已选磁贴<span>ZIP</span></button>
    <button id="png">当前磁贴<span>PNG</span></button>
    <button id="svg">当前磁贴<span>SVG</span></button>
   </div>
  </div>
  <button id="apply" class="primary">应用</button>
 </footer>`
 const frame=document.createElement('div')
 frame.className=document.body.classList.contains('motion')?'motion':''
 frame.style.height='100%'
 frame.append(body)
 shadow.append(frame)
 const unbind=bindSwitches(body)
 body.addEventListener('input',e=>{
  if(e.target.matches('input[type=range]'))paintRange(e.target)
 })
 const $=selector=>body.querySelector(selector)
 const auto=$('#auto'),filter=$('#filter'),scope=$('#scope'),list=$('.list'),cards=$('.cards')
 const brand=$('#brand'),matches=$('#matches'),all=$('#all'),notice=$('#notice')
 const input=$('#image'),picker=$('#sourcefile'),targetHost=TileArt.host(target)
 const later=()=>new Promise(next=>setTimeout(next,0))
 const issue=error=>tell(error?.message||'操作失败，请稍后重试',true)
 let active,anchor,shown=[],busy=false,timeout
 // A workshop session owns its undo stack. Saved desktop history only starts
 // after Apply. Skin, source canvas and tracing options are replaced, not cloned.
 const past=[],future=[],tracing=new Set()
 let appliedRows
 function retainEdits(){
  if(!owner?.isConnected)return
  const prev=workshopDrafts.get(owner)
  const replaced=new Set(Array.from(appliedRows||[],row=>row.host))
  const rows=[]
  let used=0,omitted=0
  function keep(item){
   const cost=item.host.length+JSON.stringify(item.skin).length+60
   if(used+cost>layoutLimit){omitted++;return}
   used+=cost
   rows.push(item)
  }
  for(const row of draft.values()){
   if(row.skin===row.original||appliedRows?.has(row))continue
   // A failed trace can still have a valid preceding preview. Only
   // restore validated output, not an invalid intermediate adjustment.
   const skin=TileArt.clean(row.skin)
   if(!skin)continue
   replaced.add(row.host)
   keep({host:row.host,skin,customBg:!!row.customBg,picked:selection.has(row)&&!row.invalid,review:row.review||row.invalid})
  }
  // A quick edit from another tile must not discard unrelated unsaved work.
  for(const item of prev?.rows||[])if(!replaced.has(item.host))keep(item)
  const setting=!appliedRows&&auto.checked!==!!art?.auto?auto.checked:
   prev?.setting!==auto.checked?prev?.setting:undefined
  if(rows.length||setting!==undefined){
   const host=rows.some(row=>row.host===active?.host)?active.host:rows[0]?.host
   workshopDrafts.set(owner,{rows,setting,omitted:omitted+(prev?.omitted||0),host})
  }else workshopDrafts.delete(owner)
 }
 function showRecovery(){
  const prev=workshopDrafts.get(owner)
  $('#recovery').hidden=!prev||busy||!!past.length||!!tracing.size||!$('#imports').hidden
  if(!prev)return
  const n=prev.rows.length
  $('#lastSession').textContent=(n?'上次有 '+n+' 枚未应用':'上次设置未应用')+(prev.omitted?'，另有 '+prev.omitted+' 枚超出容量':'')
  $('#lastSession').title='仅在当前页面临时保留图标和配色。刷新页面或切换来源后清空。'
 }
 $('#discard').onclick=()=>{
  if(!workshopDrafts.has(owner)||busy||tracing.size)return
  remember([])
  workshopDrafts.delete(owner)
  showRecovery()
  focusEditor()
  tell('已丢弃草稿，可撤销。')
 }
 $('#resume').onclick=()=>{
  const prev=workshopDrafts.get(owner)
  if(!prev||busy||tracing.size)return
  remember()
  workshopDrafts.delete(owner)
  for(const row of selection)choose(row,false)
  for(const {host,skin,customBg,picked,review} of prev.rows){
   const row=addSite({url:host,savedOnly:true})
   Object.assign(row,{skin,customBg,review,invalid:false,photo:null,method:'上次调整'})
   choose(row,picked)
   updateCard(row)
  }
  if(prev.setting!==undefined)auto.checked=prev.setting
  filter.value=''
  scope.value='all'
  draw(draft.get(prev.host)||draft.get(prev.rows[0]?.host))
  if(active)reveal(shown.indexOf(active))
  else auto.focus()
  tell('已恢复上次调整，应用后生效。')
 }
 let gesture
 function snapshot(rows){
  const catalog=rows?null:new Map(draft)
  const changes=new Map()
  for(const row of rows||draft.values()){
   const {skin,method,photo,params,invalid,review,traceAttempted,bitmap,customBg,aliases}=row
   changes.set(row,{skin,method,photo,params,invalid,review,traceAttempted,bitmap,customBg,aliases})
  }
  // Undoing "resume" must also restore the draft offered on the next visit.
  return {catalog,changes,recovery:workshopDrafts.get(owner),picked:new Set(selection),auto:auto.checked,active,
   scope:scope.value,query:filter.value,offset:list.scrollTop}
 }
 function push(before){
  resetRange()
  if(past.length===16)past.shift()
  past.push(before)
  future.length=0
  historyButtons()
 }
 function remember(rows,control){
  if(!control||gesture!==control)push(snapshot(rows))
  gesture=control
 }
 function historyButtons(){
  $('#undo').disabled=busy||!!tracing.size||!past.length
  $('#redo').disabled=busy||!!tracing.size||!future.length
 }
 function cancelTrace(row){
  clearTimeout(row.timer)
  row.finishTrace=null
  tracing.delete(row)
 }
 function travel(forward){
  const from=forward?future:past,to=forward?past:future
  if(!from.length||busy||tracing.size)return
  const control=shadow.activeElement
  gesture=null
  const back=from.pop()
  to.push(snapshot(back.catalog?null:back.changes.keys()))
  if(back.recovery)workshopDrafts.set(owner,back.recovery)
  else workshopDrafts.delete(owner)
  if(back.catalog){
   draft.clear()
   for(const [host,row] of back.catalog)draft.set(host,row)
  }
  for(const [row,data] of back.changes){
   cancelTrace(row)
   Object.assign(row,data)
   updateCard(row)
  }
  for(const row of selection)choose(row,false)
  for(const row of back.picked)choose(row)
  auto.checked=back.auto
  scope.value=back.scope
  filter.value=back.query
  brand.value=''
  hideMatches()
  showImports(false)
  tell('')
  draw(back.active,false,back.offset)
  // Restoring a filter can unmount the card that received Ctrl+Z.
  if(control?.closest('.card')){
   const index=shown.indexOf(active)
   if(index<0)scope.focus()
   else reveal(index,control.matches('input')?'check':'button')
  }
 }
 $('#undo').onclick=()=>travel(false)
 $('#redo').onclick=()=>travel(true)
 body.addEventListener('change',()=>{gesture=null})
 // Disabling a focused export or history button can send focus to the
 // document. Never let the desktop beneath this modal consume draft undo.
 function historyKey(e){
  if(!dialog.open||e.defaultPrevented||e.isComposing||e.keyCode===229||e.altKey||!(e.ctrlKey||e.metaKey))return
  if(!['KeyZ','KeyY'].includes(e.code))return
  const field=e.composedPath()[0]
  if(field!==document.body&&field!==dialog&&!body.contains(field))return
  // A committed brand clears the lookup. Undo should now undo the choice,
  // while a live query and the other text fields keep their native history.
  if(field.matches('textarea,input[type=search],#hex')&&(field!==brand||brand.value))return
  e.preventDefault()
  if(field.matches('input[type=range][data-dragging]'))return
  if(field===document.body||field===dialog)focusEditor()
  travel(e.code==='KeyY'||e.shiftKey)
 }
 auto.checked=!!art?.auto
 function tell(text,warn=false){
  if(!dialog.open)return
  clearTimeout(timeout)
  notice.textContent=text
  notice.classList.toggle('error',warn)
  notice.hidden=!text
  if(text)timeout=setTimeout(()=>{notice.hidden=true},warn?6500:3400)
 }
 // A status from the previous action should never obscure a new edit.
 for(const type of ['pointerdown','input'])body.addEventListener(type,()=>{
  if(!busy&&!notice.hidden)tell('')
 },true)
 const needsTrace=row=>row.review&&!!row.skin.letter&&!!row.bitmap
 // Cancel immediately, including a stalled file read or image decoder.
 // Matching the token also keeps late work from unlocking a newer job.
 let job
 const progress=$('#progress'),cancelTask=$('#cancelTask')
 function release(){
  job=null
  busy=false
  $('#task').hidden=true
  body.removeAttribute('aria-busy')
  if(dialog.open)syncReview()
 }
 function cancelJob(){
  if(!job?.name)return false
  const {name}=job
  release()
  $(name==='导入'?'#import':'#export').focus({preventScroll:true})
  tell('已取消'+name+'，草稿未改变。')
  return true
 }
 cancelTask.onclick=cancelJob
 function pending(work,name){
  if(busy||tracing.size)return
  const task=job={name}
  const live=()=>job===task&&dialog.open
  function report(i,n){
   if(!live())return false
   progress.textContent='正在'+name+' '+i+' / '+n
   return true
  }
  busy=true
  body.setAttribute('aria-busy','true')
  refresh()
  if(name){
   tell('')
   progress.textContent='正在'+name
   cancelTask.textContent='取消'+name
   $('#task').hidden=false
   cancelTask.focus({preventScroll:true})
  }
  return Promise.resolve().then(()=>live()&&work(live,report))
   .catch(error=>{if(live())issue(error)})
   .finally(()=>{
    if(job!==task)return
    const refocus=live()&&name&&shadow.activeElement===cancelTask
    release()
    if(!refocus)return
    if(name==='导出')$('#export').focus({preventScroll:true})
    else if($('#imports').hidden&&active)reveal(shown.indexOf(active))
    else if(!$('#imports').hidden)$('#urls').focus({preventScroll:true})
    else $('#import').focus({preventScroll:true})
   })
 }
 function fallback(host,name){
  const letter=Array.from(name||host).find(c=>/^[\p{L}\p{N}]$/u.test(c))||'T'
  return {bg:'#697889',size:40,letter:Array.from(letter.toUpperCase())[0]}
 }
 function savedSwatch(host){
  const skin=art?.items?.[host]
  if(!skin)return false
  if(typeof skin.customBg==='boolean')return skin.customBg
  // Older versions stored only the resulting color. Keep nonstandard
  // swatches and traces, but don't treat a size-only brand edit as paint.
  const preset=skin.brand&&TileArt.brand(skin.brand,db)
  return !preset||preset.bg.toUpperCase()!==skin.bg.toUpperCase()
 }
 function addSite(site){
  const {host,id,guess}=TileArt.lookup(site.url,db)
  if(!host)return
  if(draft.has(host)){
   const row=draft.get(host)
   if(!site.savedOnly){
    row.count++
    if(site.name&&site.name!==row.name)row.aliases.add(site.name)
   }
   return row
  }
  const current=TileArt.resolve(art,host)
  const skin=current||TileArt.brand(id,db)||fallback(host,site.name)
  const method=current?'已应用':guess?'名称推测':id?'域名匹配':'首字占位'
  const row={host,name:site.name||host,bitmap:site.bitmap,exact:!!id&&!guess,current,skin,method,
   original:skin,initial:method,customBg:savedSwatch(host),review:!current&&(!id||!!guess),savedOnly:!!site.savedOnly,
   count:1,aliases:new Set()}
  draft.set(host,row)
  return row
 }
 function choose(row,on=true){
  if(on)selection.add(row)
  else selection.delete(row)
  if(row.check)row.check.checked=on
  row.card?.classList.toggle('picked',on)
 }
 // A replacement supplies a mark and a suggested color. A preview and its
 // committed result must retain the same scale and explicit swatch.
 function replacement(row,skin){
  return {...skin,size:row.skin.size,bg:row.customBg?row.skin.bg:skin.bg}
 }
 function setSkin(row,skin,method,select=true){
  row.skin=replacement(row,skin)
  row.method=method
  row.review=false
  row.invalid=false
  if(select)choose(row)
  updateCard(row)
  if(active===row){
   // A deferred trace can finish while the user is typing the next color.
   // Refresh the artwork without replacing their text or caret.
   if(!select&&shadow.activeElement===hexField)preview({...row.skin,bg:hexValue()||row.skin.bg})
   else inspect()
  }
  if(!busy)syncReview()
 }
 function matchesScope(row){
  const q=filter.value.trim().toLowerCase()
  if(q&&!(row.name+' '+row.host).toLowerCase().includes(q)&&
     ![...row.aliases].some(s=>s.toLowerCase().includes(q)))return false
  switch(scope.value){
   case 'exact':return row.exact
   case 'review':return row.review
   case 'applied':return !!row.current
   case 'checked':return selection.has(row)
   default:return true
  }
 }
 function singleTarget(){
  return !selection.size&&auto.checked===!!art?.auto?active:null
 }
 function refresh(){
  const total=selection.size,visible=shown.reduce((n,row)=>n+selection.has(row),0)
  const locked=busy||tracing.size>0,invalid=Array.from(selection).filter(row=>row.invalid).length
  $('#repair').hidden=locked||!invalid
  if(invalid&&!locked)$('#repair').textContent=invalid+' 枚描摹失败，点此调整或取消勾选'
  const typing=shadow.activeElement===hexField&&!!active
  const pendingColor=typing&&(hexValue()!==active.skin.bg.toUpperCase()||hexEdited&&!active.customBg)
  const willSelect=pendingColor&&!selection.has(active)
  const count=total+Number(willSelect)
  const current=singleTarget(),applied=current&&current.skin===current.current
  const single=current&&!applied,saving=auto.checked!==!!art?.auto
  historyButtons()
  showRecovery()
  $('#clearFilter').hidden=!filter.value
  $('#outside').hidden=total===visible
  $('#outside').textContent='含筛选外 '+(total-visible)+' 枚'
  $('#apply').title=total>visible?'共选 '+total+' 枚，含筛选外 '+(total-visible)+' 枚':
   single?'应用到 '+active.host:'仅更改磁贴，不修改书签'
  all.indeterminate=visible>0&&visible!==shown.length
  all.checked=!!visible&&visible===shown.length
  $('#total').textContent=visible?'已选 '+visible+' / '+shown.length:'全选 · '+shown.length
  $('#apply').textContent=count?'应用 '+count+' 枚':saving?'保存设置':single?'应用当前':applied?'已应用':'应用所选'
  $('#apply').disabled=locked||invalid||typing&&!hexValue()||(!count&&!saving&&(!single||active.invalid))
  const restorable=applied||[...selection].some(row=>row.current||auto.checked&&row.exact)
  $('#guide').hidden=!!total||!active||!!applied
  if(!active){
   // A search miss must not make an existing batch look like an empty draft.
   $('#emptyHint').hidden=!!total
   $('#reviewPicks').hidden=!total
   const icons=$('#pickedIcons')
   icons.replaceChildren()
   for(const row of selection){
    icons.append(TileArt.image(row.skin))
    if(icons.childElementCount===4)break
   }
   $('#pickedSummary').textContent='查看已勾选的 '+total+' 枚'
  }
  $('#restore').title=applied?'恢复 '+current.host+' 的原图标':'恢复所选磁贴的原始网站图标'
  $('#restore').hidden=!restorable
  $('#restore').disabled=locked||!restorable
  $('#deselect').hidden=!total
  $('#deselect').disabled=busy||!total
  $('#download').disabled=locked||invalid||!total||total>200
  $('#download').firstChild.nodeValue=total>200?'最多 200 枚':total?'已选 '+total+' 枚':'已选磁贴'
  $('#download').title=total>200?'每个 ZIP 最多 200 枚，请减少勾选数量':'将勾选的图标打包为 ZIP'
  $('#export').disabled=locked||(!active&&!total)
  $('#png').disabled=$('#svg').disabled=locked||!active||!!active?.invalid
  auto.disabled=locked
  all.disabled=busy||!shown.length
  $('#exact').disabled=busy||!shown.some(row=>row.exact&&!selection.has(row))
  $('#scan').disabled=locked||!shown.some(needsTrace)
  const bulk=!!active&&total>Number(selection.has(active))
  $('.bulk').hidden=!bulk
  $('#sizeAll').disabled=$('#paintAll').disabled=locked||!bulk||!!active?.invalid
  $('#reset').disabled=!active||(active.skin===active.original&&!active.invalid&&!active.photo)
  for(const el of body.querySelectorAll('#import,#choose,#add,#upload,#cached'))el.disabled=locked||(el.id==='cached'&&!active?.bitmap)
  $('#inspector').inert=busy
  $('.list').inert=busy
 }
 function updateCard(row){
  if(!row.card)return
  row.card.classList.toggle('focused',row===active)
  row.card.classList.toggle('review',row.review)
  row.card.classList.toggle('failed',!!row.invalid&&!tracing.has(row))
  row.card.classList.toggle('picked',selection.has(row))
  row.check.checked=selection.has(row)
  row.button.setAttribute('aria-pressed',String(row===active))
  if(row.rendered!==row.skin){
   row.button.firstElementChild.replaceChildren(TileArt.image(row.skin))
   row.rendered=row.skin
  }
  row.button.title=row.name+'\n'+row.host+' · '+row.method+(row.count>1?'\n同域 '+row.count+' 项共用此图标':'')
  row.button.setAttribute('aria-description',row.name+'，'+row.method+'。按住 Ctrl 点选，Shift 连选。')
 }
 // Keep a single tab stop pair in the grid. Arrow keys move the preview,
 // Space toggles the checkbox. Reversing a range restores prior choices.
 let rangeBefore,rangeOn
 function resetRange(row){
  anchor=row
  rangeBefore=null
 }
 function toggle(row,on,range){
  const start=range?shown.indexOf(anchor):-1,end=shown.indexOf(row)
  if(start<0||end<0){
   choose(row,on)
   resetRange(row)
  }else{
   // A checkbox has already toggled before its click handler runs. When
   // shrinking a range that toggle is the opposite of the original intent.
   if(rangeBefore){
    on=rangeOn
    for(const [item,picked] of rangeBefore)choose(item,picked)
   }else rangeOn=on
   rangeBefore=new Map()
   for(let i=Math.min(start,end);i<=Math.max(start,end);i++){
    rangeBefore.set(shown[i],selection.has(shown[i]))
    choose(shown[i],on)
   }
  }
  if(on)focus(row)
  if(scope.value!=='checked'||on)return refresh()
  // A deselected card disappears immediately. Keep keyboard users at that
  // place in the list, even when the last item of a virtual row is removed.
  const control=shadow.activeElement===row.check?'check':shadow.activeElement===row.button?'button':null
  draw(null,true,list.scrollTop)
  const index=Math.min(end,shown.length-1)
  if(!selection.has(active))focus(shown[index])
  if(control){
   if(index>=0)reveal(index,control)
   else $('#unfilter').focus({preventScroll:true})
  }
 }
 let entry
 function tabStops(){
  const next=active?.card?.isConnected?active:mounted[0]
  if(entry&&entry!==next&&entry.button)entry.button.tabIndex=entry.check.tabIndex=-1
  entry=next
  if(entry)entry.button.tabIndex=entry.check.tabIndex=0
 }
 function reveal(index,control='button'){
  const row=shown[index]
  if(!row)return
  if(!row.card&&windowed()){
   list.scrollTop=Math.floor(index/columns)*pitch
   paintWindow()
  }
  row[control].focus({preventScroll:true})
  row.card.scrollIntoView({block:'nearest',inline:'nearest'})
 }
 $('#backToList').onclick=()=>{
  $('.workspace').scrollTop=0
  const index=shown.indexOf(active)
  if(index<0)scope.focus({preventScroll:true})
  else reveal(index)
 }
 list.onkeydown=e=>{
  if(busy||e.isComposing||e.altKey)return
  const card=e.target.closest('.card')
  const row=card&&mounted.find(r=>r.card===card)
  if(!row)return
  if((e.ctrlKey||e.metaKey)&&e.code==='KeyA'){
   e.preventDefault()
   pickShown(true)
   return
  }
  const from=shown.indexOf(row)
  if(e.key===' '&&e.target===row.button){
   e.preventDefault()
   if(e.repeat)return
   toggle(row,!selection.has(row),e.shiftKey)
   return
  }
  if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End'].includes(e.key))return
  e.preventDefault()
  const cols=columns||getComputedStyle(cards).gridTemplateColumns.split(' ').length
  const dest={ArrowUp:from-cols,ArrowDown:from+cols,ArrowLeft:from-1,
   ArrowRight:from+1,Home:0,End:shown.length-1}[e.key]
  const index=Math.min(Math.max(dest,0),shown.length-1),next=shown[index]
  if(e.shiftKey){
   if(!anchor)resetRange(row)
   toggle(next,true,true)
  }else{
   resetRange(next)
   focus(next)
  }
  reveal(index)
 }
 function card(row){
  if(row.card)return row.card
  const el=row.card=document.createElement('div')
  el.className='card'
  const b=row.button=document.createElement('button')
  b.setAttribute('aria-label','编辑 '+row.host)
  b.append(document.createElement('span'))
  const caption=document.createElement('label')
  const check=row.check=document.createElement('input')
  check.type='checkbox'
  check.tabIndex=b.tabIndex=-1
  check.setAttribute('aria-label','选择 '+row.host)
  check.onclick=e=>toggle(row,check.checked,e.shiftKey)
  // Firefox doesn't forward a modified label click to its checkbox.
  caption.onclick=e=>{
   if(e.target===check||!(e.shiftKey||e.ctrlKey||e.metaKey))return
   e.preventDefault()
   check.focus({preventScroll:true})
   toggle(row,!selection.has(row),e.shiftKey)
  }
  const label=document.createElement('span')
  label.textContent=row.name
  caption.title=row.name+' · 点击勾选，按住 Shift 可连续选择'
  caption.append(check,label)
  b.onclick=e=>{
   if(e.ctrlKey||e.metaKey||e.shiftKey){toggle(row,e.shiftKey||!selection.has(row),e.shiftKey);return}
   resetRange(row)
   focus(row)
   if(narrow.matches){
    $('aside').scrollIntoView({block:'start'})
    $('#backToList').focus({preventScroll:true})
   }
  }
  el.append(b,caption)
  updateCard(row)
  return el
 }
 function focus(row){
  if(row===active)return
  gesture=null
  const old=active
  active=row
  if(old)updateCard(old)
  if(row)updateCard(row)
  tabStops()
  brand.value=''
  hideMatches()
  inspect()
  const sample=$('#preview')
  sample.classList.add('reveal')
  sample.onanimationend=sample.onanimationcancel=()=>sample.classList.remove('reveal')
  refresh()
 }
 // The whole catalog participates in filters and selection. A long list only
 // needs DOM and decoded images for its visible rows plus a few either side.
 let mounted=[],columns=0,pitch=0
 const windowed=()=>shown.length>180
 function showRows(start,end){
  const next=shown.slice(start,end)
  if(next.length===mounted.length&&next.every((row,i)=>mounted[i]===row))return
  const keep=new Set(next)
  for(const row of mounted)if(!keep.has(row)){
   row.card.remove()
   row.card=row.button=row.check=row.rendered=null
  }
  let cursor=cards.firstElementChild
  for(const row of next){
   const el=card(row)
   if(cursor===el)cursor=cursor.nextElementSibling
   else cards.insertBefore(el,cursor)
  }
  mounted=next
  tabStops()
 }
 function paintWindow(offset=list.scrollTop){
  if(!windowed()||!pitch||!columns)return
  const rows=Math.ceil(shown.length/columns)
  const visible=Math.ceil(list.clientHeight/pitch)+1
  const top=Math.min(Math.max(0,rows-visible),Math.floor(Math.max(0,offset)/pitch))
  const start=Math.max(0,top-3),end=Math.min(rows,top+visible+3)
  cards.style.setProperty('--before',start*pitch+'px')
  cards.style.setProperty('--after',(rows-end)*pitch+'px')
  showRows(start*columns,end*columns)
 }
 function measureRows(offset,prefer){
  if(!windowed()||!cards.firstElementChild)return
  const style=getComputedStyle(cards)
  columns=style.gridTemplateColumns.split(' ').length
  pitch=cards.firstElementChild.getBoundingClientRect().height+parseFloat(style.rowGap)
  if(!pitch)return
  if(prefer)offset=Math.floor(Math.max(0,shown.indexOf(prefer))/columns)*pitch
  paintWindow(offset)
  list.scrollTop=offset
 }
 const reflow=new ResizeObserver(()=>{
  if(!windowed()||!dialog.open)return
  const first=columns&&pitch?shown[Math.floor(list.scrollTop/pitch)*columns]:undefined
  measureRows(list.scrollTop,first)
 })
 reflow.observe(list)
 list.addEventListener('scroll',()=>paintWindow())
 function draw(prefer,keepEditor=false,offset=keepEditor?list.scrollTop:0){
  resetRange()
  shown=Array.from(draft.values()).filter(matchesScope)
  // A history snapshot may still be editing a site just removed from "review".
  if(prefer)focus(prefer)
  else if(!keepEditor&&!shown.includes(active))focus(shown[0])
  $('.empty').hidden=!!shown.length
  $('.empty span').textContent=!draft.size?'导入网址或磁贴包，开始制作图标':
   !filter.value&&scope.value==='review'?'已确认所有图标':'没有符合条件的网站'
  $('#unfilter').hidden=!draft.size||(!filter.value&&scope.value==='all')
  if(windowed()){
   if(!mounted.length)showRows(0,18)
   measureRows(offset,offset?null:prefer)
  }else{
   columns=pitch=0
   cards.style.removeProperty('--before')
   cards.style.removeProperty('--after')
   showRows(0,shown.length)
   list.scrollTop=offset
   if(!offset&&prefer?.card?.isConnected){
    const end=prefer.card.getBoundingClientRect().bottom-list.getBoundingClientRect().bottom
    if(end>0)list.scrollTop+=end+8
   }
  }
  if(!keepEditor)inspect()
  refresh()
 }
 function syncReview(){
  // Never swap the inspector to the next domain while the user is adjusting
  // a slider on a tile which just left the review filter.
  if(scope.value==='review'&&!busy)draw(null,true)
  else refresh()
 }
 function inspect(){
  const row=active
  $('#inspector').hidden=!row
  $('#emptyEditor').hidden=!!row
  if(!row)return
  $('#name').textContent=row.name
  $('#domain').textContent=row.host+(row.savedOnly?' · 域名规则':row.count>1?' · 同域 '+row.count+' 项':'')
  $('#name').title=row.name
  $('#domain').title=[row.host,...row.aliases].join('\n')
  $('#color').value=row.skin.bg
  $('#hex').value=row.skin.bg.toUpperCase()
  $('#size').value=row.skin.size
  paintRange($('#size'))
  $('#tracing').hidden=$('#original').hidden=!row.photo
  $('#original').replaceChildren()
  if(row.photo){
   $('#original').append(row.photo.source)
   $('#mode').value=row.params.mode
   $('#cut').value=row.params.cut
   paintRange($('#cut'))
   $('#threshold').textContent=row.params.cut
   $('#fine').checked=row.params.fine
  }
  preview()
 }
 function preview(skin=active?.skin){
  if(!active)return
  $('#ratio').textContent=skin.size+'%'
  $('#preview').replaceChildren(TileArt.image(skin))
  const title=db.icons[active.skin.brand]?.[0]
  $('#method').textContent=active.method+(title&&title.toLowerCase()!==active.name.toLowerCase()?' · '+title:'')
  $('#method').classList.toggle('error',!!active.invalid)
 }
 function adjust(field,value,control){
  if(!active||active.skin[field]===value&&(field!=='bg'||active.customBg))return
  active.finishTrace?.()
  const reviewing=active.review
  remember([active],control)
  active.skin={...active.skin,[field]:value}
  if(field==='bg')active.customBg=true
  if(field==='size'&&$('#size').valueAsNumber!==value){
   $('#size').value=value
   paintRange($('#size'))
  }
  if(active.method==='已应用')active.method='手动调整'
  active.review=false
  choose(active)
  preview()
  updateCard(active)
  if(reviewing)syncReview()
  else refresh()
 }
 function across(field){
  const value=active.skin[field]
  const changed=[...selection].filter(row=>row.skin[field]!==value||field==='bg'&&!row.customBg)
  if(!changed.length){tell('所选磁贴的'+(field==='bg'?'底色':'占比')+'已一致');return}
  remember(changed)
  for(const row of changed){
   row.skin={...row.skin,[field]:value}
   if(field==='bg')row.customBg=true
   updateCard(row)
  }
  refresh()
  tell('已统一 '+selection.size+' 枚磁贴的'+(field==='bg'?'底色':'占比')+'，应用后生效。')
 }
 const color=$('#color'),hexField=$('#hex')
 color.oninput=()=>{
  const hex=hexField.value=color.value.toUpperCase()
  adjust('bg',hex,color)
 }
 function hexValue(){
  let value=hexField.value.trim().replace(/^#/,'').toUpperCase()
  if(/^[0-9A-F]{3}$/.test(value))value=value.replace(/./g,c=>c+c)
  if(/^[0-9A-F]{6}$/.test(value))return '#'+value
 }
 let hexEdited=false
 hexField.onfocus=()=>{hexEdited=false;hexField.select()}
 // A typed code is a preview until Enter or blur. Escape must not change
 // selection, the review filter, or create an undo step.
 hexField.oninput=e=>{
  // Undoing the text back to its initial value withdraws the color edit.
  hexEdited=e.inputType!=='historyUndo'||hexField.value!==active.skin.bg.toUpperCase()
  const value=hexValue()
  const bg=value||active.skin.bg
  hexField.setAttribute('aria-invalid',String(!value))
  color.value=bg
  preview({...active.skin,bg})
  refresh()
 }
 hexField.onblur=()=>{
  const edited=hexEdited
  hexEdited=false
  if(!active)return
  const value=hexValue()
  if(!value)tell('请填写 3 位或 6 位十六进制颜色。',true)
  else if(edited)adjust('bg',value)
  color.value=hexField.value=active.skin.bg.toUpperCase()
  hexField.removeAttribute('aria-invalid')
  preview()
  refresh()
 }
 hexField.onkeydown=e=>{
  if(e.isComposing||!['Enter','Escape'].includes(e.key))return
  e.preventDefault()
  if(e.key==='Escape'){hexEdited=false;hexField.value=active.skin.bg}
  focusEditor()
 }
 $('#theme').onclick=()=>{
  const accent=getComputedStyle(body).getPropertyValue('--tile-swatch').trim().toUpperCase()
  if(!/^#[A-F0-9]{6}$/.test(accent))return
  adjust('bg',accent)
  color.value=hexField.value=accent
 }
 // The shared control marks pointer samples and emits one change on release.
 // Keep samples out of selection, undo and recovery, even if a trace finishes
 // while the thumb is held. Keyboard and native input still edit immediately.
 function previewRange(input,read,paint,commit){
  let sample
  function clear(){
   const old=sample
   sample=null
   if(old)paint(old,old.start)
   return old
  }
  input.onpointerdown=e=>{
   if(e.isPrimary&&e.button===0)active?.finishTrace?.()
  }
  input.oninput=()=>{
   const value=input.valueAsNumber
   if(input.hasAttribute('data-dragging')){
    sample??={row:active,start:read(active)}
    if(value===sample.start)clear()
    else paint(sample,value)
   }else if(sample)clear() // Escape or loss of capture restored the input.
   else commit(value)
  }
  input.onchange=()=>{
   const prior=clear()
   if(prior&&prior.row===active)commit(input.valueAsNumber,prior)
  }
 }
 function scalePreview({row,start},value){
  $('#ratio').textContent=value+'%'
  // Scale the decoded samples during the gesture. Encoding a new SVG and
  // scanning the selection are only needed once, when the size is accepted.
  for(const box of [$('#preview'),row.button?.firstElementChild])if(box){
   const live=value!==start
   box.classList.toggle('sizing',live)
   box.style.setProperty('--sample-size',live?value/start:'')
   box.style.setProperty('--sample-bg',live?row.skin.bg:'')
  }
 }
 const sizeInput=$('#size')
 previewRange(sizeInput,row=>row.skin.size,scalePreview,value=>adjust('size',value,sizeInput))
 $('#sizeAll').onclick=()=>across('size')
 $('#paintAll').onclick=()=>across('bg')
 $('#reset').onclick=()=>{
  const row=active
  if(!tracing.has(row))remember([row])
  cancelTrace(row)
  row.photo=null
  row.skin=row.original
  row.customBg=savedSwatch(row.host)
  row.method=row.initial
  row.review=['名称推测','首字占位'].includes(row.method)
  row.invalid=false
  choose(row,false)
  tell('')
  if(scope.value==='checked'){draw();return}
  inspect()
  updateCard(row)
  syncReview()
 }
 // Search-only labels for the English catalog. They must never participate
 // in automatic domain matching or change an exported brand identifier.
 const localNames=Object.entries({
  bilibili:'哔哩哔哩 B站',baidu:'百度',zhihu:'知乎',xiaohongshu:'小红书',douban:'豆瓣',
  wechat:'微信',sinaweibo:'微博 新浪微博',neteasecloudmusic:'网易云音乐',tiktok:'抖音',
  taobao:'淘宝',alipay:'支付宝',alibabacloud:'阿里云',alibabadotcom:'阿里巴巴',
  juejin:'掘金',gitee:'码云',deepseek:'深度求索',qwen:'通义千问',bytedance:'字节跳动',
  kuaishou:'快手',meituan:'美团',huawei:'华为',xiaomi:'小米',wikipedia:'维基百科',
  google:'谷歌',googlescholar:'谷歌学术 Google学术',googletranslate:'谷歌翻译',
  googlemaps:'谷歌地图',googlephotos:'谷歌相册',googledocs:'谷歌文档',
  googledrive:'谷歌云端硬盘 谷歌网盘',googlecalendar:'谷歌日历',gmail:'谷歌邮箱',
  apple:'苹果',applemusic:'苹果音乐',telegram:'电报',firefox:'火狐',x:'推特',youtube:'油管'
 }).flatMap(([id,names])=>names.split(' ').map(name=>({id,name,key:name.toLowerCase()})))
 function search(){
  const q=brand.value.normalize('NFKC').trim().toLowerCase()
  matches.replaceChildren()
  if(!q){hideMatches();return}
  $('#clearBrand').hidden=false
  brand.setAttribute('aria-expanded','true')
  matches.hidden=false
  const alias=TileArt.lookup(q,db).id
  const local=new Map(),term=q.replace(/\s+/g,'')
  if(/\p{Script=Han}/u.test(term))for(const item of localNames){
   if(item.key.includes(term)&&(!local.has(item.id)||item.key===term))local.set(item.id,item)
  }
  function rank(id){
   const label=local.get(id)?.key
   if(id===alias||id===q||label===term)return 0
   return id.startsWith(q)||label?.startsWith(term)?1:2
  }
  const results=dbKeys.filter(id=>id===alias||local.has(id)||id.includes(q)||db.icons[id][0].toLowerCase().includes(q))
   .sort((a,b)=>rank(a)-rank(b)).slice(0,40)
  for(const id of results){
   const b=document.createElement('button'),skin=TileArt.brand(id,db)
   const name=document.createElement('span')
   name.textContent=b.title=db.icons[id][0]
   b.tabIndex=-1
   b.append(TileArt.image({...skin,size:60}),name)
   if(local.has(id)){
    const label=document.createElement('small')
    label.textContent=local.get(id).name
    b.append(label)
   }
   b.onclick=()=>{
    brand.value=''
    hideMatches()
    if(!tracing.has(active))remember([active])
    cancelTrace(active)
    active.photo=null
    setSkin(active,skin,'手动匹配')
    brand.focus({preventScroll:true})
    tell('')
   }
   matches.append(b)
  }
  if(!results.length)matches.textContent='未找到标志，可替换图片'
  matches.scrollTop=0
  placeMatches()
 }
 function hideMatches(){
  matches.hidden=true
  brand.setAttribute('aria-expanded','false')
  $('#clearBrand').hidden=!brand.value
 }
 function placeMatches(){
  if(matches.hidden||!dialog.open)return
  // The inspector and the narrow workspace can both scroll. Use the
  // intersection of their visible areas rather than the window height.
  const field=$('.lookup').getBoundingClientRect()
  const bounds=[$('aside'),$('.workspace')].map(el=>el.getBoundingClientRect())
  const above=field.top-Math.max(...bounds.map(b=>b.top))-12
  const below=Math.min(...bounds.map(b=>b.bottom))-field.bottom-12
  const flip=below<212&&above>below
  matches.classList.toggle('above',flip)
  // Reserve both 6px edges and open on whole rows, including short windows.
  const room=Math.max(36,(flip?above:below)-12)
  const count=Math.min(5,Math.floor(room/36))
  const height=Math.min(40,Math.floor(room/count))
  matches.style.setProperty('--match-height',height+'px')
  matches.style.maxHeight=12+count*height+'px'
 }
 const narrow=matchMedia('(max-width:680px)')
 function switchColumns(){
  if(narrow.matches&&!$('aside').contains(shadow.activeElement))$('.workspace').scrollTop=0
  placeMatches()
 }
 narrow.addEventListener('change',switchColumns)
 const resize=new ResizeObserver(placeMatches)
 resize.observe($('.workspace'))
 resize.observe($('aside'))
 $('aside').addEventListener('scroll',placeMatches)
 $('.workspace').addEventListener('scroll',placeMatches)
 $('#clearBrand').onclick=()=>{brand.value='';hideMatches();brand.focus()}
 brand.onfocus=brand.oninput=search
 $('.lookup').onkeydown=e=>{
  if(matches.hidden||e.isComposing||e.keyCode===229)return
  const first=matches.firstElementChild
  if(e.key==='Escape'){e.preventDefault();brand.focus();hideMatches()}
  if(e.key==='Enter'&&e.target===brand){e.preventDefault();first?.click()}
  if(e.key==='ArrowDown'&&first){e.preventDefault();(e.target===brand?first:e.target.nextElementSibling||first).focus()}
  if(e.key==='ArrowUp'&&first){e.preventDefault();(e.target===brand?matches.lastElementChild:e.target.previousElementSibling||brand).focus()}
 }
 body.addEventListener('pointerdown',e=>{if(!e.target.closest('.lookup'))hideMatches()})
 $('.lookup').addEventListener('focusout',e=>{
  if(!e.currentTarget.contains(e.relatedTarget))hideMatches()
 })
 function redraw(row,prepared){
  if(!tracing.has(row))remember([row])
  // Select on input, not when the deferred render finishes. A user may
  // have unchecked the icon or changed the selection in the meantime.
  choose(row)
  row.params={mode:$('#mode').value,cut:$('#cut').valueAsNumber,fine:$('#fine').checked}
  $('#threshold').textContent=row.params.cut
  if(prepared){
   setSkin(row,prepared,'矢量描摹',false)
   return
  }
  tracing.add(row)
  row.invalid=true
  row.method='正在描摹…'
  preview()
  refresh()
  clearTimeout(row.timer)
  // Finish a pending trace before another control takes its undo snapshot.
  // A temporary 'working' flag is not a restorable editor state.
  row.finishTrace=()=>{
   cancelTrace(row)
   if(!dialog.open||!row.photo)return
   try{
    const skin=TileTrace.trace(row.photo,row.params)
    setSkin(row,skin,'矢量描摹',false)
    tell('')
   }catch(error){
    row.method='描摹失败'
    row.invalid=true
    updateCard(row)
    if(row===active)preview()
    refresh()
    issue(error)
   }
  }
  row.timer=setTimeout(row.finishTrace,100)
 }
 for(const key of ['mode','fine'])$('#'+key).oninput=()=>redraw(active)
 function tracePreview(sample,value){
  const {row,start}=sample
  clearTimeout(sample.timer)
  $('#threshold').textContent=value
  if(value===start){
   if(row===active)preview()
   return
  }
  sample.skin=null
  sample.timer=setTimeout(()=>{
   if(!dialog.open||active!==row||!row.photo)return
   try{
    sample.skin=TileTrace.trace(row.photo,{...row.params,cut:value})
    preview(replacement(row,sample.skin))
   }catch(error){
    $('#method').textContent=error.message
    $('#method').classList.add('error')
   }
  },100)
 }
 previewRange($('#cut'),row=>row.params.cut,tracePreview,(_,sample)=>redraw(active,sample?.skin))
 async function redrawSource(row,input,manual,batch=false){
  const photo=await TileTrace.read(input)
  if(!dialog.open)return
  const params={mode:photo.mode,cut:50,fine:false}
  const skin=TileTrace.trace(photo,params)
  if(!batch)remember([row])
  row.params=params
  row.photo=photo
  cancelTrace(row)
  // Small favicons can be inspected without silently replacing a recognisable
  // original with a poor outline. Keep any explicit prior selection.
  const review=batch&&!selection.has(row)&&(photo.side<24||photo.mode==='original')
  setSkin(row,skin,manual?'图片描摹':'网站图标描摹')
  if(review){
   choose(row,false)
   row.review=true
   row.method=photo.side<24?'原图仅 '+photo.side+' px · 请确认轮廓':'保留彩色 · 请确认轮廓'
   updateCard(row)
   if(row===active)preview()
  }
  return review
 }
 function replace(file){
  const row=active
  if(!row&&file)return tell('请先选择要替换图标的网站。',true)
  if(row&&file)pending(async()=>{
   await redrawSource(row,file,true)
   tell('')
  })
 }
 $('#upload').onclick=()=>input.click()
 input.onchange=()=>{replace(input.files[0]);input.value=''}
 $('#cached').onclick=()=>pending(async()=>{
  const row=active,src=await row.bitmap?.()
  if(!src)throw Error('本机暂无这个网站的图标，可搜索品牌或替换图片。')
  await redrawSource(row,src,false)
  tell('')
 })
 const scan=$('#scan'),stopScan=$('#stopScan')
 let stopRequested=false
 stopScan.onclick=()=>{
  stopRequested=true
  stopScan.disabled=true
  stopScan.textContent='正在停止…'
 }
 scan.onclick=()=>pending(async()=>{
  const rows=shown.filter(needsTrace)
  const batch=rows.filter(row=>!row.traceAttempted).slice(0,60)
  if(!batch.length)batch.push(...rows.slice(0,60))
  const before=snapshot(batch)
  let completed=0,review=0,tried=0
  scan.hidden=true
  stopScan.hidden=stopScan.disabled=stopRequested=false
  stopScan.focus({preventScroll:true})
  try{
   for(const [index,row] of batch.entries()){
    if(!dialog.open||stopRequested)break
    stopScan.textContent='停止 '+(index+1)+' / '+batch.length
    try{
     const src=await row.bitmap()
     if(!dialog.open||stopRequested)break
     if(src){
      if(await redrawSource(row,src,false,true))review++
      completed++
     }
    }catch{} // A cache miss or a noisy image must not stop the batch.
    row.traceAttempted=true
    tried++
    await later()
   }
  }finally{
   scan.hidden=false
   stopScan.hidden=true
  }
  if(!dialog.open)return
  if(completed)push(before)
  const skipped=tried-completed
  tell((stopRequested?'已停止，保留 ':'已描摹 ')+completed+' 枚'+
   (review?'，'+review+' 枚待确认':'')+(skipped?'，跳过 '+skipped+' 枚':'')+'。'+
   (!stopRequested&&rows.some(row=>!row.traceAttempted)?'可继续描摹下一批。':''))
 })
 function searchSites(){
  $('.workspace').scrollTop=0
  draw()
 }
 function clearFilter(value='all'){
  filter.value=''
  scope.value=value
  searchSites()
 }
 function revealScope(value){
  clearFilter(value)
  if(active)reveal(shown.indexOf(active))
 }
 $('#unfilter').onclick=()=>revealScope('all')
 $('#repair').onclick=()=>{
  const row=[...selection].find(item=>item.invalid)
  if(!row)return
  clearFilter('checked')
  focus(row)
  reveal(shown.indexOf(row))
  $('#mode').focus({preventScroll:true})
  $('#mode').scrollIntoView({block:'nearest'})
 }
 $('#outside').onclick=$('#reviewPicks').onclick=()=>revealScope('checked')
 $('#clearFilter').onclick=()=>{clearFilter(scope.value);filter.focus()}
 filter.oninput=scope.onchange=searchSites
 filter.onkeydown=e=>{
  if(e.isComposing||e.altKey||e.ctrlKey||e.metaKey||busy)return
  if((e.key==='ArrowDown'||e.key==='Enter')&&shown.length){
   e.preventDefault()
   resetRange(shown[0])
   focus(shown[0])
   reveal(0)
  }else if(e.key==='Escape'&&filter.value){
   e.preventDefault()
   clearFilter(scope.value)
  }
 }
 all.onchange=()=>pickShown(all.checked)
 function pickShown(on){
  resetRange()
  for(const row of shown)choose(row,on)
  if(scope.value==='checked')draw()
  else refresh()
 }
 $('#exact').onclick=()=>{
  resetRange()
  for(const row of shown)if(row.exact)choose(row)
  if(scope.value==='checked')draw()
  else refresh()
 }
 $('#deselect').onclick=()=>{
  resetRange()
  for(const row of selection)choose(row,false)
  if(scope.value==='checked')clearFilter()
  else refresh()
 }
 auto.onchange=()=>{
  const before=snapshot([])
  before.auto=!auto.checked
  push(before)
  refresh()
 }
 function showImports(open){
  $('#imports').hidden=!open
  if(open)$('#imports p').before(notice)
  else $('footer').prepend(notice)
  showRecovery()
  $('#import').setAttribute('aria-expanded',String(open))
  if(open){
   $('.workspace').scrollTop=0
   $('#urls').focus({preventScroll:true})
  }
 }
 $('#import').onclick=()=>showImports($('#imports').hidden)
 $('#hideImport').onclick=()=>{showImports(false);$('#import').focus()}
 function collect(pool,item){
  const host=TileArt.host(item.host||item.url)
  if(!host)return
  const before=pool.get(host)
  if(!before){
   if(pool.size>=200){pool.omitted=(pool.omitted||0)+1;return}
   pool.set(host,{...item,host})
  }else{
   // A bookmark supplies a title or a cached original. An explicit mark
   // wins over it in either order. Keep the first valid duplicate mark.
   if(!before.skin&&item.skin)before.skin=item.skin
   if(!before.name&&item.name)before.name=item.name
   if(item.name&&item.name!==before.name){
    const aliases=before.aliases??=new Set()
    if(aliases.size<64)aliases.add(item.name)
   }
   if(!before.bitmap&&item.bitmap)before.bitmap=item.bitmap
  }
  return true
 }
 function fileErrors(failures){
  const panel=$('#importErrors')
  panel.replaceChildren()
  panel.hidden=!failures.length
  $('#import').classList.toggle('partial',!!failures.length)
  for(const [name,reason] of failures){
   const line=document.createElement('div')
   const file=document.createElement('bdi')
   line.setAttribute('role','listitem')
   file.textContent=file.title=name
   line.append(file,document.createTextNode(reason))
   panel.append(line)
  }
 }
 function addBatch(items,omitted=0){
  if(!dialog.open)return
  if(!items.size)throw Error('未找到可用的网站，请检查文件或网址。')
  const before=snapshot()
  let first,rules=0
  for(const [host,item] of items){
   const row=addSite({...item,url:host,savedOnly:true})
   // Add search aliases without renaming the desktop item. Use a new
   // set so undo restores exactly the previous search results.
   if(item.name){
    const aliases=new Set(row.aliases)
    if(item.name!==row.name)aliases.add(item.name)
    for(const name of item.aliases||[])if(name!==row.name)aliases.add(name)
    row.aliases=aliases
   }
   if(row.savedOnly)rules++
   if(item.skin){
    cancelTrace(row)
    row.photo=null
    row.method='素材包'
    row.review=row.invalid=false
    row.skin=item.skin
    row.customBg=true
   }
   if(!row.exact&&item.bitmap){
    row.bitmap=item.bitmap
    row.traceAttempted=false
   }
   if(!first)first=row
   if(item.skin||!row.review)choose(row)
   updateCard(row)
  }
  push(before)
  filter.value=''
  scope.value='all'
  draw(first)
  omitted+=items.omitted||0
  const info=rules?'，其中 '+rules+' 个仅保存图标规则':''
  tell('已识别 '+items.size+' 个域名'+info+'。'+(omitted?'跳过 '+omitted+' 项。':''),omitted>0)
  return first
 }
 const urls=$('#urls')
 urls.onkeydown=e=>{
  if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!e.isComposing){
   e.preventDefault()
   if(!e.repeat)$('#add').click()
  }
 }
 $('#add').onclick=()=>{
  try{
   const items=new Map(),rejected=[]
   for(const url of urls.value.split(/[\s,，;；]+/))if(url&&!collect(items,{url}))rejected.push(url)
   const first=addBatch(items,rejected.length-(items.omitted||0))
   urls.value=rejected.join('\n')
   fileErrors([])
   if(rejected.length){
    tell('已添加 '+items.size+' 个域名，'+rejected.length+' 项留在输入框。'+(items.omitted?'每批最多 200 个域名。':'请检查后重试。'),true)
    urls.focus()
   }else{
    showImports(false)
    reveal(shown.indexOf(first))
   }
  }catch(error){urls.focus();issue(error)}
 }
 async function readFile(file,items,live){
  if(/\.(zip|json)$/i.test(file.name)){
   const data=await TileAssets.manifest(file,live)
   if(!live())return 0
   const entries=TileAssets.entries(data)
   for(const item of entries)collect(items,item)
   return entries.skipped||0
  }
  if(file.size>16*1024*1024)throw Error('书签文件超过 16 MB，请分批导入')
  const html=await file.text()
  if(!live())return 0
  // Detached, inert template. Never attach imported elements or use live URLs.
  const template=document.createElement('template')
  template.innerHTML=html
  const before=items.omitted||0
  let usable=false,lastYield=performance.now()
  for(const link of template.content.querySelectorAll('a[href]')){
   if(performance.now()-lastYield>12){
    await later()
    if(!live())return 0
    lastYield=performance.now()
   }
   const url=link.getAttribute('href')
   if(!/^https?:\/\//i.test(url))continue
   const src=link.getAttribute('icon')||''
   const bitmap=src.length<=600000&&/^data:image\/(png|jpeg|webp|x-icon|gif);base64,/i.test(src)?()=>src:null
   if(collect(items,{url,name:link.textContent.trim().slice(0,140),bitmap}))usable=true
  }
  return usable||(items.omitted||0)>before?0:1
 }
 $('#choose').onclick=()=>picker.click()
 const isPack=file=>/\.(html?|zip|json)$/i.test(file.name)
 function receive(files,row){
  // DataTransfer.files clears when the drop handler returns.
  const batch=Array.from(files)
  if(!batch.length||busy||tracing.size)return
  const pack=batch.every(isPack)
  if(!pack&&batch.length!==1)return tell('请一次拖入一张图片，或单独导入素材包和书签。',true)
  // Drop and paste can leave the old field focused. Finish its own undo
  // step before changing the inspected row or decoding a replacement.
  if(shadow.activeElement===hexField)focusEditor()
  if(!pack){
   if(row&&row!==active)focus(row)
   return replace(batch[0])
  }
  pending(async(live,report)=>{
   const items=new Map(),failures=[]
   let skipped=0
   for(const [i,file] of batch.entries()){
    if(!report(i+1,batch.length))return
    try{
     const before=items.omitted||0
     const lost=await readFile(file,items,live)
     if(lost)failures.push([file.name,/\.html?$/i.test(file.name)?'未识别到可导入的书签':'跳过 '+lost+' 条重复或无效记录'])
     const excess=(items.omitted||0)-before
     if(excess)failures.push([file.name,'每批最多 200 个域名，跳过 '+excess+' 项'])
     skipped+=lost
    }
    catch(error){
     failures.push([file.name,error instanceof SyntaxError?'文件格式有误':error?.message||'无法读取'])
     skipped++
    }
   }
   if(!live())return
   fileErrors(failures)
   showImports(!!failures.length||!!urls.value)
   if(!items.size&&failures.length)throw Error(failures[0][1])
   addBatch(items,skipped)
  },'导入')
 }
 picker.onchange=()=>{receive(picker.files);picker.value=''}
 let over
 function highlight(card){
  if(card===over)return
  over?.classList.remove('drop')
  over=card
  over?.classList.add('drop')
 }
 body.ondragover=e=>{
  if(!e.dataTransfer.types.includes('Files'))return
  e.preventDefault()
  const items=e.dataTransfer.items
  const image=items?.length===1&&items[0].type.startsWith('image/')
  highlight(image&&!busy?e.target.closest('.card'):null)
 }
 body.ondragleave=e=>{if(!body.contains(e.relatedTarget))highlight(null)}
 body.ondrop=e=>{
  e.preventDefault()
  highlight(null)
  if(busy||tracing.size)return
  const card=e.target.closest('.card')
  receive(e.dataTransfer.files,card&&mounted.find(row=>row.card===card))
 }
 body.onpaste=e=>{
  const files=e.clipboardData?.files
  if(files?.[0]?.type.startsWith('image/')){e.preventDefault();receive(files)}
 }
 function showFormats(open){
  $('#formats').hidden=!open
  $('#export').setAttribute('aria-expanded',String(open))
 }
 function dismissFormats(e){
  e.preventDefault()
  showFormats(false)
  $('#export').focus({preventScroll:true})
 }
 $('#export').onclick=()=>showFormats($('#formats').hidden)
 // A repeated native dialog cancel can become non-cancelable. Handle the
 // menu's Escape locally and leave dialog.oncancel for system back actions.
 $('.exporter').onkeydown=e=>{
  if(e.key==='Escape'&&!e.isComposing&&!$('#formats').hidden)dismissFormats(e)
 }
 body.addEventListener('pointerdown',e=>{if(!e.target.closest('.exporter'))showFormats(false)})
 $('.exporter').addEventListener('focusout',e=>{
  if(!e.currentTarget.contains(e.relatedTarget))showFormats(false)
 })
 for(const type of ['png','svg'])$('#'+type).onclick=()=>pending(async()=>{
  const {skin,host}=active,clear=$('#clear').checked
  showFormats(false)
  const file=type==='png'?new Blob([await TileAssets.png(skin,clear)],{type:'image/png'}):
   new Blob([TileArt.svg(skin,false,clear)],{type:'image/svg+xml'})
  if(dialog.open)TileAssets.download(file,host.replace(/[^a-z0-9_.-]/gi,'-')+'.'+type)
 })
 $('#download').onclick=()=>pending(async(live,report)=>{
  showFormats(false)
  const batch=Array.from(selection,row=>({host:row.host,skin:row.skin}))
  const file=await TileAssets.pack(batch,$('#clear').checked,report)
  if(file&&live()){TileAssets.download(file,'Tablay-Tiles.zip');tell('已生成 '+batch.length+' 枚磁贴')}
 },'导出')
 function commit(restore){
  if(busy||tracing.size)return
  const items={...art?.items}
  const current=singleTarget()
  const targets=current?[current]:selection
  for(const row of targets){
   if(restore){
    if(auto.checked&&TileArt.automatic(row.host))items[row.host]=false
    else delete items[row.host]
   }else{
    if(row.invalid)return tell('请先修正描摹失败的图标或取消勾选。',true)
    // Only untouched suggestions follow the automatic switch. An import
    // or explicit edit can deliberately match the preset pixel for pixel.
    const standard=auto.checked&&TileArt.automatic(row.host)
    const previous=art?.items?.[row.host]
    if(standard&&!previous&&!row.customBg&&row.skin===row.original&&row.skin.brand===standard.brand&&
       row.skin.bg===standard.bg&&row.skin.size===standard.size)delete items[row.host]
    else if(row.skin!==previous)items[row.host]={...row.skin,customBg:row.customBg}
   }
  }
  const next=TileArt.parse({auto:auto.checked,items})
  const publish=async()=>{
   if(!dialog.open)return
   if(await mergeLatest?.(latest=>mergeArtwork(art,next,latest),()=>dialog.open)){
    appliedRows=new Set(targets)
    return dialog.close()
   }
   if(!dialog.open)return
   const error=save(next)
   if(error)tell(error,true)
   else appliedRows=new Set(targets)
  }
  // Serialize the short read/merge/write step, never the time spent editing.
  // Without Web Locks the same stale-data checks still run before saving.
  if(navigator.locks)return pending(()=>navigator.locks.request('tablay.tiles.artwork',publish))
  return pending(publish)
 }
 $('#restore').onclick=()=>commit(true)
 $('#apply').onclick=()=>commit(false)
 $('#close').onclick=()=>dialog.close()
 dialog.oncancel=e=>{
  if(cancelJob())e.preventDefault()
  else if(!stopScan.hidden){stopScan.click();e.preventDefault()}
  else if(!$('#formats').hidden)dismissFormats(e)
  else if(!matches.hidden){hideMatches();e.preventDefault()}
  else if(!$('#imports').hidden){showImports(false);e.preventDefault()}
 }
 document.addEventListener('keydown',historyKey,true)
 dialog.addEventListener('close',()=>{
  retainEdits()
  document.removeEventListener('keydown',historyKey,true)
  unbind()
  narrow.removeEventListener('change',switchColumns)
  resize.disconnect()
  reflow.disconnect()
  for(const row of tracing)cancelTrace(row)
  past.length=future.length=0
  clearTimeout(timeout)
  draft.clear()
  selection.clear()
 },{once:true})
 for(const field of [filter,brand]){
  field.parentElement.onclick=e=>{
   if(!e.target.closest('button')&&e.target!==field)field.focus()
  }
 }
 for(const site of sites)addSite(site)
 for(const host of Object.keys(art?.items||{}))addSite({url:host,savedOnly:true})
 for(const row of draft.values()){
  if(targetHost&&row.host===targetHost)choose(row)
 }
 draw(draft.get(targetHost))
 if(!draft.size&&!workshopDrafts.has(owner))showImports(true)
 else if(!targetHost&&matchMedia('(pointer:fine)').matches)filter.focus({preventScroll:true})
}
