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
function preview(name,items,targets=byId){
 const word=q.value.trim(),excluded=new Set()
 let deep=false
 function show(){
  const {results,skipped}=Core.plan(items,word,targets,deep)
  pop(name,'<div class="query">'+icon('lens')+'<span>'+esc(word)+'</span></div>'+
   (items.some(t=>t.items)?'<label class="option"><input id="deep" type="checkbox" '+(deep?'checked':'')+'>包含子文件夹</label>':'')+
   '<div id="choices">'+results.map(({item,host},i)=>'<label class="choice"><input type="checkbox" data-i="'+i+'" '+(excluded.has(item)?'':'checked')+'>'+img(targets[item.id])+'<span>'+esc(item.name)+'</span><small>'+esc(host)+'</small></label>').join('')+
   skipped.map(({item,why})=>'<div class="skip">'+esc(item.name)+' · '+why+'</div>').join('')+'</div><small>本次勾选不会改动文件夹。结果在后台标签页中打开。</small><button class="btn primary wide" id="run"></button><small id="report" role="status"></small>')
  const run=$('#run'),report=$('#report')
  if($('#deep'))$('#deep').onchange=e=>{deep=e.target.checked;show()}
  const selected=()=>results.filter(r=>!excluded.has(r.item))
  function label(){run.textContent='搜索这 '+selected().length+' 个网站';run.disabled=!selected().length}
  label()
  box.querySelectorAll('[data-i]').forEach(c=>c.onchange=()=>{const x=results[c.dataset.i].item;if(c.checked)excluded.delete(x);else excluded.add(x);label()})
  let failures=null
  run.onclick=async()=>{
   const list=failures||selected()
   if(omniData?.limit!=='off'&&list.length>(Number(omniData?.limit)||5)&&!confirm('将打开 '+list.length+' 个标签页，继续吗？'))return
   run.disabled=true;box.querySelectorAll('input').forEach(i=>i.disabled=true)
   failures=await Core.execute(list,Platform.open)
   report.textContent='本次已打开 '+(list.length-failures.length)+' 个标签页'+(failures.length?'。未打开 '+failures.map(f=>f.item.name).join('、'):'')
   run.textContent=failures.length?'仅重试失败的 '+failures.length+' 项':'完成'
   run.disabled=false
   if(!failures.length)run.onclick=()=>dlg.close()
  }
 }
 show()
}
