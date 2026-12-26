// Release the last displayed key to toggle. A held prefix can be reused for
// another tap. A third key (e.g. a virtual desktop arrow) cancels this one.
const DesktopShortcut=(()=>{
 const defaults={from:'minimal',to:'tiles',keys:['Control','Meta'],returnToPrevious:true}
 const defaultKeys=cfg=>cfg.keys.join()===defaults.keys.join()
 // Only a saved copy of the old default should change with Start. Keep
 // custom pairs, custom chords and explicitly selected fixed returns.
 const startPair=cfg=>cfg.from===defaults.from&&cfg.to===defaults.to
 const followsStart=cfg=>startPair(cfg)&&(cfg.returnToPrevious??defaultKeys(cfg))
 const present=id=>id==='minimal'||!!Core.desktopFor(id)
 function config(){
  const saved=state.desktopShortcut
  if(saved&&present(saved.from)&&present(saved.to))return saved
  if(!saved&&feature('tiles'))return defaults
  // Never redirect a saved chord to another desktop. An unbound pair is
  // shown for editing only; leave the original in storage for a reinstall.
  return {from:'minimal',to:Core.layouts(state)[0]?.layout,keys:[]}
 }
 const available=id=>id==='minimal'||Core.canView(state,id)
 const modifiers=['Control','Alt','Shift','Meta']
 const names={Control:'Ctrl',Meta:'Win',Space:'空格',ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→',
  Minus:'-',Equal:'=',Backquote:'\x60',BracketLeft:'[',BracketRight:']',Semicolon:';',Quote:"'",Backslash:'\\',
  Comma:',',Period:'.',Slash:'/'}
 // Older preferences may list an ordinary key before a modifier.
 const primary=keys=>keys.find(k=>!modifiers.includes(k))||keys.at(-1)
 function display(keys){
  const main=primary(keys)
  const ordered=keys.filter(k=>k!==main)
  if(main)ordered.push(main)
  return ordered.map(k=>names[k]||k.replace(/^(Key|Digit)(?=.$)/,'')).join(' + ')
 }
 function keyName(e){
  const code=e.code.replace(/(Left|Right)$/,'')
  if(e.key==='OS'||e.key==='Win'||code==='OS')return 'Meta'
  if(modifiers.includes(e.key))return e.key
  if(modifiers.includes(code))return code
  return e.code&&e.code!=='Unidentified'?e.code:''
 }
 function blocked(e,keys){
  if(!ready||drag||choosing||organizing||opened||Suggestions.composing||window.TablayOmni?.active?.())return true
  if($('dialog[open],#deskMenu:not([hidden]),.t-menu:not([hidden]),#dirMenu:not([hidden]),.tileHome.editing,.t-moving'))return true
  const field=e.target.closest?.('input,textarea,select,[contenteditable]')
  if(!field)return false
  if(field!==q&&!field.matches('.t-query input,.t-tools input'))return true
  // Single letters and ordinary editing shortcuts must keep working in search.
  if(!keys.some(k=>['Meta','Control','Alt'].includes(k)))return !keys.some(k=>/^F\d+$/.test(k))
  return !keys.includes('Alt')&&keys.some(k=>/^Key[ACVXYZ]$/.test(k))
 }
 const held=new Set()
 let recording=null,canceled=false,armed
 function clear(){
  held.clear()
  canceled=false
  armed=null
 }
 function start(){
  const pointers=new Set()
  function cancel(){
   clear()
   recording?.finish()
  }
  function blur(){pointers.clear();cancel()}
  window.addEventListener('blur',blur)
  document.addEventListener('visibilitychange',blur)
  window.addEventListener('pointerdown',e=>{pointers.add(e.pointerId);cancel()},true)
  for(const name of ['pointerup','pointercancel'])window.addEventListener(name,e=>pointers.delete(e.pointerId),true)
  window.addEventListener('wheel',cancel,{capture:true,passive:true})
  window.addEventListener('compositionstart',cancel,true)
  window.addEventListener('keydown',e=>{
   const key=keyName(e)
   if(!key||e.isComposing||e.keyCode===229||e.getModifierState('AltGraph'))return cancel()
   if(recording){
    if(key==='Tab')return cancel()
    e.preventDefault()
    e.stopPropagation()
    if(key==='Escape')return cancel()
   }
   if(e.repeat){
    if(!held.has(key))return cancel()
    if(armed){e.preventDefault();e.stopPropagation()}
    return
   }
   if(held.has(key)||modifiers.some(k=>e.getModifierState(k)&&k!==key&&!held.has(k)))canceled=true
   held.add(key)
   if(canceled)return
   if(recording){
    recording.preview([...held])
    return
   }
   const cfg=config()
   if(pointers.size||!cfg.keys.includes(key)||e.defaultPrevented){
    canceled=true
    return
   }
   if(held.size!==cfg.keys.length||!cfg.keys.every(k=>held.has(k)))return
   // Windows may report Win before Ctrl. For ordinary keys require the
   // modifiers to be down first, so typing followed by Ctrl stays typing.
   const main=primary(cfg.keys)
   if(key!==main&&!modifiers.includes(main))return
   if(!available(cfg.from)||!available(cfg.to)||blocked(e,cfg.keys))return
   armed=cfg
   e.preventDefault()
   e.stopPropagation()
  },true)
  window.addEventListener('keyup',e=>{
   const key=keyName(e)
   if(!held.size)return
   const valid=!canceled&&!e.isComposing&&e.keyCode!==229&&!e.defaultPrevented
   if(recording){
    e.preventDefault()
    e.stopPropagation()
    const chord=[...held]
    recording.finish(valid&&key===primary(chord)?chord:null)
    return
   }
   if(!held.delete(key))return cancel()
   const cfg=config(),action=armed,main=primary(cfg.keys)
   armed=null
   // Only the remaining prefix can carry over. Releasing a modifier
   // ahead of the main key cancels this press, even if it is pressed again.
   canceled=held.has(main)||[...held].some(k=>!cfg.keys.includes(k))
   if(!valid||action!==cfg||key!==main||blocked(e,cfg.keys))return
   const {from,to}=action
   if(!available(from)||!available(to))return
   e.preventDefault()
   const current=requestedStyleId(),layout=current===to?from:to
   if(feature('tiles')&&(layout==='tiles'||current==='tiles')){
    pulseTileStart()
    if(followsStart(action))return toggleTileStart()
   }
   view(layout!=='minimal',layout)
  },true)
 }
 function settings(row){
  row.innerHTML='<div class="shortcutFields"><b>桌面切换快捷键</b>'+
   '<span><select aria-label="第一个桌面"></select> ⇄ <select aria-label="第二个桌面"></select></span></div>'+
   '<div class="shortcutKeys"><button class="soft" id="recordShortcut" aria-describedby="shortcutHint"></button>'+
   '<span><button id="clearShortcut">清除</button><button id="resetShortcut">恢复默认</button></span></div>'+
   '<p id="shortcutHint" role="status"></p>'
  const previous='_previous'
  const [from,to]=row.querySelectorAll('select')
  const [record,remove,reset]=row.querySelectorAll('button')
  const hint=row.querySelector('p')
  record.title='点击录制桌面切换快捷键'
  function label(text){
   record.innerHTML=icon('keyboard')
   record.append(text)
  }
  function refresh(){
   recording=null
   const cfg=config()
   for(const [select,id] of [[from,cfg.from],[to,cfg.to]]){
    select.replaceChildren()
    if(select===from&&cfg.to==='tiles'&&feature('tiles'))select.add(new Option('上一个桌面',previous))
    for(const item of styles())select.add(new Option(item.name,item.layout))
    if(!available(id)){
     const option=new Option(Core.desktopFor(id).name+'（未启用）',id)
     option.disabled=true
     select.add(option)
    }
    select.value=select===from&&followsStart(cfg)?previous:id
   }
   record.setAttribute('aria-pressed','false')
   label(cfg.keys.length?display(cfg.keys):'录制快捷键')
   remove.disabled=!cfg.keys.length
   reset.disabled=!state.desktopShortcut||feature('tiles')&&followsStart(cfg)&&defaultKeys(cfg)
   const missing=[cfg.from,cfg.to].filter(id=>!available(id)).map(id=>Core.desktopFor(id).name)
   hint.textContent=!cfg.keys.length?'快捷键已关闭。点击录制可重新启用。':
    missing.length?'启用'+missing.join('和')+'后即可切换，也可以选择其他桌面。':
    cfg.keys.length===1?'搜索框中优先输入文字。使用单键前请点击桌面空白处。':
    '松开 '+display([primary(cfg.keys)])+' 即可切换。'+(defaultKeys(cfg)?'若系统占用此组合，可改用 Ctrl + Shift + 空格。':'')
  }
  function set(next){
   state.desktopShortcut=next
   commitView(()=>{})
   refresh()
  }
  function savePair(a,b,keys=config().keys){
   // Keep real layout IDs in backups. 'previous' is only a dropdown choice.
   const next={from:a===previous?'minimal':a,to:b,keys}
   if(startPair(next))next.returnToPrevious=a===previous
   set(next)
  }
  from.onchange=()=>savePair(from.value,from.value===to.value?config().from:to.value)
  to.onchange=()=>savePair(to.value===config().from?config().to:config().from,to.value)
  remove.onclick=()=>savePair(from.value,to.value,[])
  reset.onclick=()=>set(undefined)
  record.onclick=()=>{
   clear() // Do not capture the Enter that activated this button.
   record.focus({preventScroll:true})
   label('请按快捷键')
   record.setAttribute('aria-pressed','true')
   hint.textContent='先按住修饰键，再按下并松开主键保存。按 Esc 取消。'
   recording={preview:keys=>label(display(keys)),finish:keys=>{
    clear()
    if(!keys)return refresh()
    const other=keys.filter(k=>!modifiers.includes(k))
    if(other.length>1||!other.length&&keys.length<2){
     refresh()
     hint.textContent='请按一个主键，或同时按下至少两个修饰键。'
     return
    }
    savePair(from.value,to.value,keys)
   }}
  }
  record.onblur=()=>recording?.finish()
  refresh()
 }
 return {start,settings}
})()
