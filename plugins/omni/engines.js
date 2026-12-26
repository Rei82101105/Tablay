// The importer supplies a management action only while enhanced search is enabled.
Engines.manageWith(({head,host,button,heading,commit,list,view,labelParts})=>{
 if(!state.omni)return
 button(head,'从 OmniSearch 导入',importList).className='soft'
  async function importList(){
   host.innerHTML='<div class="sectionTitle">从 OmniSearch 导入</div><div class="surface engineEditor">'+
    '<input type="search" aria-label="查找备选引擎" placeholder="查找常用引擎或平台">'+
    '<div class="optionsImport">正在读取…</div><div class="engineHead"></div></div>'
   heading('从 OmniSearch 导入')
   const field=host.querySelector('input'),rows=host.querySelector('.optionsImport')
   const selected=new Map(),existing=new Set(list().map(e=>e.url))
   const ok=button(host.lastElementChild.lastElementChild,'添加备选',()=>{
    const next=state.engineOptions.slice()
    for(const e of selected.values()){
     const item={id:'option-'+Core.uid(),name:e.name,url:e.url}
     if(builtin[e.id])item.logoId=e.id
     next.push(item)
    }
    if(commit(next))view(true)
   })
   ok.className='soft';ok.disabled=true
   button(ok.parentElement,'取消',()=>view(true))
   field.focus()
   try{
    const [data]=await Promise.all([TablayOmni.get(),ensureCatalog()])
    if(!data||!state.omni||!rows.isConnected)return
    const entries=new Map()
    for(const e of [...data.engines,...data.allEngines]){
     if(e&&Core.template(e.url)&&!entries.has(e.url))entries.set(e.url,e)
    }
    const favorites=new Set(data.engines.map(e=>e.url))
    function filter(){
     rows.replaceChildren()
     const key=field.value.trim().toLowerCase()
     for(const e of entries.values()){
      const domain=new URL(e.url).hostname
      if(!(e.name+' '+domain).toLowerCase().includes(key))continue
      const label=document.createElement('label')
      const box=document.createElement('input'),note=document.createElement('small')
      box.type='checkbox'
      note.textContent=existing.has(e.url)?'已添加':favorites.has(e.url)?'常用':domain
      label.append(box,...labelParts(e.name,builtin[e.id]?.icon),note)
      box.disabled=existing.has(e.url)
      box.checked=selected.has(e.url)
      box.onchange=()=>{
       if(box.checked)selected.set(e.url,e)
       else selected.delete(e.url)
       ok.textContent='添加备选 ('+selected.size+')';ok.disabled=!selected.size
      }
      rows.append(label)
     }
     if(!rows.childElementCount)rows.textContent='没有匹配的引擎'
    }
    field.oninput=filter;filter()
   }catch{rows.textContent='读取失败，请重新打开导入列表。'}
  }
})
