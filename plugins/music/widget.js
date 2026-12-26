(()=>{
 function musicMenu({row,add,configure,edit}){
  if(row){
   add('播放器设置','sliders',edit)
   const compact=DesktopWidgets.playerCompact(row)
   add('紧凑显示','music',()=>configure({compact:!compact}),{checked:compact})
  }
  add('歌单与音量','music',()=>settings('music'))
 }
 Widgets.register({id:'music',name:'音乐播放器',symbol:'music',selector:'#nowPlaying',menu:musicMenu,
  available:()=>enabled('music'),apply:on=>document.body.classList.toggle('hidePlayer',!on),
  preview({el,row,sizes,large}){
    const compact=DesktopWidgets.playerCompact(row)
    el.innerHTML='<span class="widgetPlayer">'+icon('music')+(compact?'':'<svg viewBox="0 0 110 40" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"><path d="M4 17v6m8-11v16m8-19v22m8-25v28m8-20v12m8-16v20m8-14v8m8-16v24m8-28v32m8-23v14m8-18v22m8-19v16m8-12v8"/></svg>')+'</span>'
  },
  controls({select,range,phone}){
     select('compact','播放器样式',[['','跟随播放器'],['0','完整'],['1','紧凑']])
  }
 })
})()
