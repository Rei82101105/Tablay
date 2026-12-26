// The default panel is complete with just the search field. Additional result
// sources can supply their own tabs or prepend matches to the word list.
function createSuggestions({accept,prepend,beforeSearch,showSource=true}={}){
 let tab='',word='',values=[],credit='',match,tabs
 const available=()=>tabs?.available()??(state.basicSuggestions?['words']:[])
 const preferences=()=>Completion.preferences(available().includes('words'),showSource)
 const panel={show,close,keydown,preferences,bindPreferences:Completion.bindPreferences,
  composing:false,configureTabs(options){tabs=options},
  refresh(){
   if(!sug.hidden&&tab!=='words'&&!sug.contains(document.activeElement))render()
  }
 }
 const {cancel}=Completion
 function close({keepTab=false}={}){
  cancel()
  sug.hidden=true
  sug.replaceChildren()
  q.setAttribute('aria-expanded','false')
  word=''
  if(!keepTab)tab=''
 }
 function show(){
  if(accept&&!accept(q.value))return close()
  if(panel.composing)return
  const text=q.value.trim(),enabled=available()
  if(!text||!enabled.length)return close()
  if(!sug.hidden&&word===text)return
  cancel()
  word=text
  if(!enabled.includes(tab))tab=enabled[0]
  const offline=Completion.local(text)
  values=offline.values;match=offline.match;credit='本地'
  render()
  schedule()
 }
 function schedule(){
  if(tab!=='words'||credit!=='本地')return
  Completion.schedule(word,(hits,label)=>{
   values=hits
   credit=label
   renderWords()
  })
 }
 function button(parent,style,html,click,label){
  const b=document.createElement('button')
  b.className=style;b.type='button'
  b.innerHTML=html
  b.onclick=click
  if(label)b.setAttribute('aria-label',label)
  parent.append(b)
  return b
 }
 function fill(text){
  q.value=text
  q.focus({preventScroll:true})
  q.setSelectionRange(text.length,text.length)
  suggest()
 }
 function highlight(text){
  const i=text.toLowerCase().indexOf(word.toLowerCase())
  if(i<0)return esc(text)
  return esc(text.slice(0,i))+'<b>'+esc(text.slice(i,i+word.length))+'</b>'+esc(text.slice(i+word.length))
 }
 function renderWords(){
  const col=sug.querySelector('.wordList')
  if(!col)return
  for(const item of col.querySelectorAll('.wordLine,.wordEmpty'))item.remove()
  if(!values.length){
   const note=document.createElement('p')
   note.className='wordEmpty'
   note.textContent='没有更多联想，按回车直接搜索。'
   col.append(note)
  }
  for(const text of values){
   const line=document.createElement('div')
   line.className='wordLine'
   button(line,'result',icon('lens')+'<span>'+highlight(text)+'</span>',()=>{
    q.value=text
    beforeSearch?.()
    search()
   }).title=text
   button(line,'complete',icon('complete'),()=>fill(text),'补全为 '+text).title='填入搜索框'
   col.append(line)
  }
  sug.querySelector('.provider').textContent=credit+'联想'
 }
 function change(id){
  if(tab!==id){
   cancel()
   tab=id
   render()
   schedule()
  }
  q.focus({preventScroll:true})
 }
 function render(){
  if(!available().includes(tab))return close()
  sug.innerHTML='<div class="choices"><div class="panelHead" role="group" aria-label="面板内容"></div><div class="resultList"></div><div class="panelFoot"></div></div>'
  const left=sug.firstElementChild,head=left.firstElementChild,foot=left.lastElementChild
  const list=left.querySelector('.resultList')
  for(const id of available()){
   const title=id==='words'?'搜索联想':tabs.titles[id]
   const b=button(head,'tab',esc(title),()=>change(id))
   b.setAttribute('aria-pressed',String(tab===id))
   b.dataset.tab=id
  }
  button(head,'panelSettings',icon('sliders'),()=>tabs?tabs.settings():settings('search'),'搜索面板设置').title='搜索面板设置'
  if(tab==='words'){
   list.classList.add('wordList')
   button(foot,'provider','',()=>settings('search')).title='更换联想来源或面板高度'
   renderWords()
   prepend?.(list,word,{button,highlight})
  }else tabs.render({tab,word,match,list,foot,button})
  button(foot,'dismiss','收起 <kbd>Esc</kbd>',()=>{q.focus();close()})
  sug.hidden=false
  q.setAttribute('aria-expanded','true')
  fit()
 }
 function fit(){
  const bar=q.form.getBoundingClientRect()
  const needed=state.suggestRows*46+96
  const down=innerHeight-bar.bottom-21,up=bar.top-21
  const above=down<needed&&up>down
  sug.classList.toggle('up',above)
  sug.style.height=Math.max(0,Math.min(needed,above?up:down))+'px'
 }
 function keydown(e){
  if(e.altKey||e.metaKey||e.ctrlKey)return
  const input=e.target===q,cell=e.target.closest('.result'),label=e.target.closest('.tab')
  if(!input&&!cell&&!label)return
  const items=[...sug.querySelectorAll('.result')]
  const i=items.indexOf(cell)
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
   e.preventDefault()
   const index=!cell&&e.key==='ArrowUp'?items.length-1:i+(e.key==='ArrowDown'?1:-1)
   ;(items[index]||q).focus()
  }else if(!input&&['ArrowLeft','ArrowRight'].includes(e.key)){
   const ids=available()
   e.preventDefault()
   change(ids[(ids.indexOf(tab)+(e.key==='ArrowRight'?1:-1)+ids.length)%ids.length])
   sug.querySelector(label?'.tab[aria-pressed=true]':'.result')?.focus()
  }else if(cell&&e.key==='Tab'&&!e.shiftKey&&cell.nextElementSibling?.classList.contains('complete')){
   e.preventDefault()
   cell.nextElementSibling.click()
  }
 }
 icons.complete='M18 18 6 6m0 10V6h10'
 window.addEventListener('resize',()=>{if(!sug.hidden)fit()})
 return panel
}
