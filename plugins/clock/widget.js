(()=>{
 function clockMenu({row,el,add,configure,edit}){
  add('时钟设置','sliders',edit)
  if(row){
   add('显示内容','time',()=>{
    for(const [value,label] of [['','跟随全局'],['both','时间和日期'],['clock','仅时间'],['date','仅日期']]){
     add(label,'time',()=>configure({clockDisplay:value||undefined}),{checked:(row.clockDisplay||'')===value})
    }
   },{next:true})
   const {clock,seconds}=clockSettings(row)
   if(clock)add('显示秒数','time',()=>configure({seconds:!seconds}),{checked:seconds})
  }
  add('字号与字体','time',()=>settings('clock',row?.uid))
  WidgetSwitch.actions(el,add)
 }
 Widgets.register({id:'clock',name:'时钟与日期',symbol:'time',selector:'#clock',menu:clockMenu,available:()=>enabled('clock'),
  preview({el,row,sizes,large}){
    el.innerHTML='<time></time><span class="dateCopy"></span>'
    const {seconds,use24}=clockSettings(row)
    el.style.setProperty('--time-limit',(seconds?17:24)*(use24?1:.85)+'cqi')
    for(const key of ['time','date'])Minimal.typography(el,sizes,key)
    el.style.setProperty('--preview-time',(large?sizes.timeSize*.8:Math.min(sizes.timeSize,74)*.72)+'px')
    el.style.setProperty('--preview-date',(large?sizes.dateSize:Math.min(sizes.dateSize,16))+'px')
    el.refresh=now=>paintClock(el,clockSettings(row),now??new Date())
    el.refresh()
  },
  syncFields(fields,draft){
    const options=clockSettings(draft)
    for(const el of fields.querySelectorAll('[name]')){
     if(['timeSize','use24','seconds'].includes(el.name))el.closest('label').hidden=!options.clock
     if(el.name==='dateSize')el.closest('label').hidden=!options.date
    }
  },
  controls({select,range,phone,draft}){
     if(phone){
      const display=state.clock?(state.date?'时间和日期':'仅时间'):'仅日期'
      select('clockDisplay','显示内容',[['','默认 · '+display],['both','时间和日期'],['clock','仅时间'],['date','仅日期']])
      select('timeZone','时区',TablayBase.timeZones(draft.timeZone))
      select('use24','时间制式',[['',state.use24?'默认 · 24 小时':'默认 · 12 小时'],['1','24 小时'],['0','12 小时']])
      select('seconds','秒数',[['',state.seconds?'默认 · 显示':'默认 · 隐藏'],['1','显示'],['0','隐藏']])
     }
     range('timeSize','时间字号')
     range('dateSize','日期字号')
  }
 })
})()
