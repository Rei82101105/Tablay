// Reserved desktop commands must stay out of search previews and OmniSearch.
function omniKeyword(value){
 const text=String(value||'')
 return feature('full')&&PrivacySpace.command(text)?'':text
}
function refreshSelection(){
 $('#review').hidden=!choosing
 if(choosing)$('#review').textContent='预览所选网站 · '+selection.size
 $('body').classList.toggle('searching',!!enhanced())
}
function toggleSelect(){
 choosing=!choosing;selection.clear()
 if(organizing)organize(false)
 $('#multi').innerHTML=icon('check')+(choosing?'取消多选':'多选搜索')
 document.body.classList.toggle('selecting',choosing)
 refreshActions()
}
// A preview can be dismissed while the browser is still opening its tabs.
// Reopening the same selection should follow that batch, not start it twice.
const pendingSearches=new Map()
function preview(name,items,targets=byId,resume){
 const word=omniKeyword(q.value).trim()
 if(!word)return msg('请先输入搜索关键词')
 const layout=targets===byId?state.layout:null
 const expandable=items.some(t=>t.items&&(!layout||!Core.tileHidden(t,layout)))
 const excluded=new Set()
 let deep=false,started=false,owner
 function held(e){
  if(e.key==='Enter'&&e.repeat&&!e.isComposing&&e.keyCode!==229)e.preventDefault()
 }
 function closed(){
  // A queued close from a previous preview can arrive after this one opens.
  if(dlg.open&&owner.isConnected)return
  dlg.removeEventListener('close',closed)
  dlg.removeEventListener('keydown',held)
  if(owner.isConnected&&resume&&!started&&!dlg.open&&!studio.open&&q.value.trim()===word)resume()
 }
 function show(){
  const {results,skipped}=Core.plan(items,word,targets,deep,layout)
  pop(name,'<div class="query">'+icon('lens')+'<span>'+esc(word)+'</span></div>'+
   (expandable?'<label class="option"><input id="deep" type="checkbox" '+(deep?'checked':'')+'>包含子文件夹</label>':'')+
   '<div id="choices">'+results.map(({item,host},i)=>'<label class="choice"><input type="checkbox" data-i="'+i+'" '+(excluded.has(item)?'':'checked')+'>'+img(targets[item.id])+'<span>'+esc(item.name)+'</span><small>'+esc(host)+'</small></label>').join('')+
   skipped.map(({item,why})=>'<div class="skip">'+esc(item.name)+' · '+why+'</div>').join('')+'</div><small>勾选仅本次生效，结果将在后台标签页打开。</small><button class="btn primary wide" id="run"></button><small id="report" role="status"></small>')
  const run=$('#run'),report=$('#report')
  owner=run
  if($('#deep'))$('#deep').onchange=e=>{deep=e.target.checked;show()}
  const selected=()=>results.filter(r=>!excluded.has(r.item))
  function label(){run.textContent='搜索这 '+selected().length+' 个网站';run.disabled=!selected().length}
  label()
  box.querySelectorAll('[data-i]').forEach(c=>c.onchange=()=>{const x=results[c.dataset.i].item;if(c.checked)excluded.delete(x);else excluded.add(x);label()})
  let failures=null
  run.onclick=async()=>{
   const list=failures||selected()
   const key=JSON.stringify(list.map(x=>x.url).sort())
   let batch=pendingSearches.get(key)
   if(!batch&&omniData?.limit!=='off'&&list.length>(Number(omniData?.limit)||5)&&!confirm('将打开 '+list.length+' 个标签页，继续吗？'))return
   started=true
   run.disabled=true;box.querySelectorAll('input').forEach(i=>i.disabled=true)
   run.textContent='正在打开…'
   if(!batch){
    batch=Core.execute(list,Platform.open).finally(()=>pendingSearches.delete(key))
    pendingSearches.set(key,batch)
   }
   const failed=new Set((await batch).map(e=>e.url))
   if(!run.isConnected||!dlg.open)return
   failures=list.filter(e=>failed.has(e.url))
   report.textContent='本次已打开 '+(list.length-failures.length)+' 个标签页'+(failures.length?'。未打开 '+failures.map(f=>f.item.name).join('、'):'')
   run.textContent=failures.length?'仅重试失败的 '+failures.length+' 项':'完成'
   run.disabled=false
   if(!failures.length)run.onclick=()=>dlg.close()
  }
 }
 show()
 dlg.addEventListener('keydown',held)
 dlg.addEventListener('close',closed)
}
