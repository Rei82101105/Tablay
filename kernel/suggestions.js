// The default panel is complete with just the search field. Additional result
// sources can supply their own tabs or prepend matches to the word list.
function createSuggestions({accept,prepend,beforeSearch,showSource=true}={}){
 let tab='',word='',values=[],online=false,match,tabs
 const available=()=>{
  const ids=tabs?.available()??(state.basicSuggestions?['words']:[])
  return ids.length||!prepend?ids:['local']
 }
 const preferences=()=>Completion.preferences(showSource,!!prepend)
 const panel={show,close,keydown,preferences,bindPreferences:Completion.bindPreferences,
  composing:false,configureTabs(options){tabs=options},
  resume(id){
   if(q.form.hidden||dlg.open||studio.open||!available().includes(id))return
   tab=id
   q.focus({preventScroll:true})
   if(sug.hidden)show()
   else render()
  },
  refresh(){
   if(!sug.hidden&&tab!=='words'&&tab!=='local'&&!sug.contains(document.activeElement))
    whenStill(sug.querySelector('.resultList'),'tabs',render)
  }
 }
 const {cancel}=Completion
 // Reuse the painted edge when a tab change or network update is interrupted.
 // Ordinary keystrokes need no extra layout pass.
 let resizing
 function reshape(update){
  if(!UIMotion.enabled())return update()
  const from=sug.offsetHeight,above=sug.classList.contains('up')
  resizing?.cancel()
  update()
  const to=sug.offsetHeight
  if(!from||!to||from===to||above!==sug.classList.contains('up'))return
  const frame=h=>({height:h+'px',maxHeight:h+'px'})
  resizing=UIMotion.play(sug,[frame(from),frame(to)])
 }
 // The first Enter may move focus from an engine or result to the input.
 // Key repeat after that focus change must not submit the form.
 q.form.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&sug.hidden&&tab==='local')close()
  if(e.key==='Enter'&&e.repeat&&!e.isComposing&&e.keyCode!==229&&!panel.composing)e.preventDefault()
  // Let the browser perform the edit. This preserves the native selection,
  // undo history and IME instead of manually inserting characters.
  if(!e.defaultPrevented&&!sug.hidden&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&
     e.target.closest('.result,.complete')&&sug.contains(e.target)&&
     (e.key.length===1&&e.key!==' '||['Backspace','Delete','Process','Dead'].includes(e.key))){
   e.stopPropagation()
   q.focus({preventScroll:true})
  }
 })
 // Only a deliberate move over a result, not a stationary pointer where
 // the panel happened to open, should hold a late network update.
 let pointed
 const waiting=new Map()
 function whenStill(list,kind,paint){
  if(pointed!==list&&!list.matches(':active'))return paint()
  // Keep an online lookup cancellable until its deferred paint or dismissal.
  return new Promise(resolve=>{
   waiting.get(kind)?.(false)
   waiting.set(kind,resolve)
  }).then(show=>{
   if(show&&!sug.hidden&&list.isConnected&&!list.scrollTop&&document.activeElement===q)paint()
  })
 }
 function releaseWaiting(show){
  pointed=null
  for(const resolve of waiting.values())resolve(show)
  waiting.clear()
 }
 sug.addEventListener('pointermove',e=>{
  const list=e.target.closest('.resultList')
  if(list&&e.target.closest('.result,.complete'))pointed=list
  else if(!list)releaseWaiting(true)
 })
 sug.addEventListener('pointerleave',()=>releaseWaiting(true))
 function cancelPending(){
  cancel()
  releaseWaiting(false)
 }
 function close({keepTab=false}={}){
  cancelPending()
  if(!sug.hidden){
   // The crop should close over the visible size, even halfway between tabs.
   if(resizing?.playState==='running')resizing.pause()
   sug.hidden=true
   sug.inert=true
   const closing=sug.querySelector('.resultList')
   UIMotion.afterClose(sug,()=>{
    if(!closing?.isConnected)return
    resizing?.cancel()
    resizing=null
    sug.replaceChildren()
   })
  }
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
  cancelPending()
  word=text
  if(!enabled.includes(tab))tab=enabled[0]
  const offline=Completion.local(text)
  values=offline.values;match=offline.match;online=false
  if((sug.hidden&&sug.firstChild)||resizing?.playState==='running')reshape(render)
  else render()
  schedule()
 }
 function schedule(){
  if(tab!=='words'||online)return
  Completion.schedule(word,(hits,current)=>{
   const list=sug.querySelector('.wordList')
   if(!list||list.scrollTop)return
   return whenStill(list,'online',()=>{
    if(!current())return
    values=hits
    online=true
    reshape(()=>{renderWords();fit()})
   })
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
 function highlight(text,term=word){
  const i=text.toLowerCase().indexOf(term.toLowerCase())
  if(i<0)return esc(text)
  return esc(text.slice(0,i))+'<b>'+esc(text.slice(i,i+term.length))+'</b>'+esc(text.slice(i+term.length))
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
   // On narrow panels keep the distinguishing completion visible even if
   // the already typed prefix is longer than the entire result row.
   const prefix=text.slice(0,word.length),suffix=text.slice(word.length)
   const label=suffix&&prefix.toLowerCase()===word.toLowerCase()?
    '<span class="suggestParts"><b>'+esc(prefix)+'</b><span>'+esc(suffix)+'</span></span>':
    '<span>'+highlight(text)+'</span>'
   button(line,'result',icon('lens')+label,()=>{
    q.value=text
    beforeSearch?.()
    search()
   },text).title=text
   button(line,'complete',icon('complete'),()=>fill(text),'补全为 '+text).title='填入搜索框'
   col.append(line)
  }
 }
 function change(id){
  if(tab!==id){
   const glide=UIMotion.capture(sug.querySelector('.panelHead'))
   cancelPending()
   tab=id
   reshape(render)
   const direction=glide?.(sug.querySelector('.panelHead'))
   if(direction)UIMotion.shift(sug.querySelector('.resultList'),direction,true)
   schedule()
  }
  q.focus({preventScroll:true})
 }
 // Keep the controls and their current highlight when the user types during
 // a tab switch. Results still get a new list so late callbacks can test it.
 let controls=''
 function renderHead(ids){
  const key=tab+':'+ids.join(',')
  if(sug.firstElementChild&&controls===key)return
  controls=key
  sug.innerHTML='<div class="choices"><div class="panelHead" role="group" aria-label="面板内容"></div></div>'
  const head=sug.firstElementChild.firstElementChild
  for(const id of ids){
   const title=id==='words'?'搜索联想':id==='local'?'本地匹配':tabs.titles[id]
   const b=button(head,'tab',esc(title),()=>change(id))
   b.setAttribute('aria-pressed',String(tab===id))
   b.dataset.tab=id
  }
  button(head,'panelSettings',icon('sliders'),()=>tabs?tabs.settings():settings('search'),'搜索面板设置').title='搜索面板设置'
 }
 function render(){
  const ids=available()
  if(!ids.includes(tab))return close()
  renderHead(ids)
  const left=sug.firstElementChild,list=document.createElement('div')
  while(left.childElementCount>1)left.lastElementChild.remove()
  list.className='resultList'
  left.append(list)
  if(tab==='words'||tab==='local'){
   list.classList.add('wordList')
   if(tab==='words')renderWords()
   else{
    // A disabled completion panel stays closed on misses. The first local
    // match may arrive later from the user's on-device index.
    sug.hidden=true
    sug.inert=true
    q.setAttribute('aria-expanded','false')
    return prepend(list,word,{button,highlight,fit:reveal,whenStill,active:()=>tab==='local'&&!!word})
   }
  }else{
   const foot=document.createElement('div')
   foot.className='panelFoot'
   left.append(foot)
   tabs.render({tab,word,match,list,foot,button})
   button(foot,'dismiss','收起 <kbd>Esc</kbd>',()=>{q.focus();close()})
  }
  if(tab==='words'||!state.basicSuggestions)prepend?.(list,word,{button,highlight,fit,whenStill})
  reveal()
 }
 function reveal(){
  sug.inert=false
  sug.hidden=false
  q.setAttribute('aria-expanded','true')
  fit()
 }
 function fit(){
  const bar=q.form.getBoundingClientRect()
  // Only the list scrolls. Late local and network results can fill spare
  // rows without resizing the search bar or flipping the opening direction.
  const css=getComputedStyle(sug)
  const px=name=>parseFloat(css.getPropertyValue(name))
  const frame=px('--head')+px('--foot')+2*px('--inset')
  const normal=px('--row'),list=sug.querySelector('.resultList')
  const cap=state.fitSuggestions?Infinity:state.suggestRows
  const margin=innerHeight<=700?8:16
  const down=innerHeight-bar.bottom-margin,up=bar.top-margin
  const above=up>down&&(state.fitSuggestions||down<frame+cap*normal)
  sug.classList.toggle('up',above)
  const room=Math.max(0,above?up:down)
  // On a short laptop screen use some of the row padding before making
  // the user scroll. Keep regular sizing for touch, engines and groups.
  let row=normal
  if(tab==='words'&&state.fitSuggestions){
   const target=Math.floor((room-frame)/Math.max(1,list.childElementCount))
   row=Math.min(normal,Math.max(px('--min-row'),target))
   list.style.setProperty('--row',row+'px')
  }
  const rows=Math.min(cap,Math.floor((room-frame)/row))
  sug.style.maxHeight=(rows>0?frame+rows*row:room)+'px'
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
   const next=items[index]||q
   next.focus({preventScroll:true})
   if(next!==q)next.scrollIntoView({block:'nearest'})
  }else if(!input&&['ArrowLeft','ArrowRight'].includes(e.key)){
   const ids=available()
   if(ids.length<2)return
   e.preventDefault()
   change(ids[(ids.indexOf(tab)+(e.key==='ArrowRight'?1:-1)+ids.length)%ids.length])
   sug.querySelector(label?'.tab[aria-pressed=true]':'.result')?.focus()
  }else if(cell&&e.key==='Tab'&&!e.shiftKey&&cell.nextElementSibling?.classList.contains('complete')){
   e.preventDefault()
   cell.nextElementSibling.click()
  }
 }
 icons.complete=symbol20('M16 16 4 4m0 9V4h9')
 window.addEventListener('resize',()=>{if(!sug.hidden){resizing?.cancel();fit()}})
 return panel
}
