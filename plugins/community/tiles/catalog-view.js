// The letter index and list share a scroller. This view owns their focus,
// scroll and query history. The viewport decides which rows to mount.
function createTileCatalog({root,scroller,directory,motion,stopEntrance,layoutFor,windowRows}){
 const library=make('div','t-catalog',scroller)
 const tools=make('div','t-tools',library)
 const search=make('input','',tools)
 search.type='search'
 search.autocomplete='off'
 search.placeholder='查找网站'
 search.setAttribute('aria-label',search.placeholder)
 const alphabet=make('div','t-alphabet',root)
 alphabet.hidden=true
 const keys=make('nav','t-keys',alphabet)
 keys.setAttribute('aria-label','首字母索引')
 const results=make('div','t-results',library)
 library.hidden=true
 let listColumns=1,listSize=0
 const headings=new Map()
 let fromLetter,fromTop
 function labelKey(b,k){
  if(k==='◷'||k==='🌐'){
   const paths=k==='◷'?'M12 5v7l5 2':'M2 12h20M12 2c-6 4-6 16 0 20 6-4 6-16 0-20'
   b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="12" cy="12" r="10"/><path d="'+paths+'"/></svg>'
  }else b.textContent=k
 }
 function zoom(el,scale){
  if(motion())el.animate([{opacity:.25,transform:'scale('+scale+')'},{opacity:1,transform:'none'}],{duration:165,easing:'ease-out'})
 }
 function openIndex(letter){
  stopEntrance()
  fromLetter=letter
  fromTop=scroller.scrollTop
  keys.replaceChildren()
  let current
  for(const k of tileCatalogOrder){
   const name=k==='◷'?'最近添加':k==='🌐'?'其他语言':k
   const key=button(keys,name,()=>closeIndex(k))
   key.disabled=!headings.has(k)
   labelKey(key,k)
   if(k===letter)current=key
  }
  scroller.hidden=true
  alphabet.hidden=false
  current.focus({preventScroll:true})
  current.scrollIntoView({block:'nearest'})
  zoom(keys,1.12)
 }
 function closeIndex(k){
  if(alphabet.hidden)return
  alphabet.hidden=true
  scroller.hidden=false
  layoutList()
  const heading=headings.get(k||fromLetter)
  scroller.scrollTop=fromTop
  if(!heading)return
  heading.focus({preventScroll:true})
  if(k){
   const dest=heading.getBoundingClientRect().top-scroller.getBoundingClientRect().top+scroller.scrollTop
   scroller.scrollTop=Math.max(0,dest-18)
   results.querySelector('.t-chosen')?.classList.remove('t-chosen')
   heading.classList.add('t-chosen')
   heading.onblur=()=>heading.classList.remove('t-chosen')
   if(motion())zoom(heading,1.25)
  }
 }
 alphabet.onclick=e=>{if(!e.target.closest('button'))closeIndex()}
 keys.onkeydown=e=>{
  const jump={ArrowLeft:-1,ArrowRight:1,ArrowUp:-4,ArrowDown:4}[e.key]
  if(!jump||!e.target.matches('button'))return
  e.preventDefault()
  const buttons=[...keys.children]
  for(let i=buttons.indexOf(e.target)+jump;buttons[i];i+=jump){
   if(!buttons[i].disabled){buttons[i].focus();break}
  }
 }
 function layoutList(){
  const width=library.clientWidth
  if(!width)return
  const {columns,left}=layoutFor(width)
  const indent=width<540?32:64
  const fit=min=>Math.max(1,Math.floor((width-indent)/min))
  const count=columns?Math.min(columns,fit(195)):fit(248)
  library.classList.toggle('t-single',count===1)
  results.style.setProperty('--list-cols',count)
  results.style.setProperty('--indent',(count===1?32:indent)+'px')
  results.style.maxWidth=count===1?'var(--single-width)':(count*280+indent)+'px'
  results.style.marginInline=left?'0 auto':'auto'
  listColumns=count
  for(const section of results.querySelectorAll('.t-links')){
   section.style.height=listSize>windowThreshold?Math.ceil(section.entries.length/count)*listRowHeight+'px':''
  }
  windowList(true)
 }
 function windowList(measure=false){
  if(!library.hidden&&alphabet.hidden)windowRows(headings,listSize,listColumns,measure)
 }
 // Only windowed sections have a fixed height independent of their rows.
 // Keep the headings, letter index and query, including keyboard focus.
 function releaseRows(visible){
  if(listSize<=windowThreshold)return false
  const focus=document.activeElement,removed=[]
  for(const heading of headings.values()){
   const {live}=heading.nextElementSibling
   for(const [i,row] of live)if(!row.contains(focus)&&!visible?.(row)){
    live.delete(i)
    removed.push(row)
   }
  }
  for(const row of removed)row.remove()
  return removed.length>0
 }
 function clear(){
  headings.clear()
  results.replaceChildren()
  listSize=0
 }
 function renderList(){
  const rows=document.createDocumentFragment()
  headings.clear()
  listSize=0
  for(const [letter,entries] of directory.select(search.value)){
   const group=make('section','t-letter',rows)
   const heading=button(group,letter==='🌐'?'其他语言':letter,()=>openIndex(letter),'t-initial')
   labelKey(heading,letter)
   headings.set(letter,heading)
   const section=make('div','t-links',group)
   section.entries=entries
   section.live=new Map()
   listSize+=entries.length
  }
  results.replaceChildren(rows)
  if(!results.children.length)results.textContent=search.value.trim()?'没有匹配的网站':'暂无网站'
  layoutList()
 }
 search.oninput=()=>{stopEntrance();scroller.scrollTop=0;renderList()}

 function show(on,restoring){
  library.hidden=!on
  if(!on)return clear()
  renderList()
  if(!restoring&&matchMedia('(pointer:fine)').matches)search.focus({preventScroll:true})
 }
 function handleKey(e){
  if(alphabet.hidden)return false
  if(e.key==='Escape'){closeIndex();e.preventDefault()}
  else if(!e.ctrlKey&&!e.altKey&&!e.metaKey&&headings.has(e.key.toUpperCase())){
   closeIndex(e.key.toUpperCase())
   e.preventDefault()
  }
  return true
 }
 function capture(){
  const querySelection=document.activeElement===search&&[search.selectionStart,search.selectionEnd,search.selectionDirection]
  return {query:search.value,querySelection,index:alphabet.hidden?null:fromLetter,indexTop:fromTop}
 }
 function restoreFocus(view){
  if(view.index&&headings.has(view.index)){
   scroller.scrollTop=view.indexTop
   openIndex(view.index)
  }else if(view.querySelection){
   search.focus({preventScroll:true})
   search.setSelectionRange(...view.querySelection)
  }else if(view.site){
   const row=[...results.querySelectorAll('.t-row')].find(b=>b.site?.uid===view.site)
   row?.focus({preventScroll:true})
  }
 }
 function visitVisible(queue){
  queue(tools)
  if(!results.childElementCount)queue(results)
  for(const section of results.children){
   if(!queue(section.firstElementChild))break
   for(const row of section.lastElementChild.children)if(!queue(row))break
  }
 }
 return {show,clear,releaseRows,closeIndex,handleKey,capture,restoreFocus,visitVisible,
  layout:layoutList,scroll:windowList,
  set query(value){search.value=value},
  get active(){return !library.hidden},
  get surface(){return alphabet.hidden?scroller:alphabet}}
}
