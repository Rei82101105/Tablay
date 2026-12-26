(()=>{
 function calendarMenu({row,add,configure,edit}){
  if(!row)return
  const month=row.mode==='month'
  add(month?'切换为周历':'切换为月历','grid',()=>configure({mode:month?'week':'month'}))
  add('每周首日','time',()=>{
   for(const [value,label] of [[false,'星期一'],[true,'星期日']]){
    add(label,'grid',()=>configure({sundayStart:value}),{checked:!!row.sundayStart===value})
   }
  },{next:true})
  add('日历设置','sliders',edit)
 }
 Widgets.register({id:'calendar',name:'日历',symbol:'grid',selector:'.miniCalendar',menu:calendarMenu,
  available:()=>DesktopWidgets.active(),
  preview({el,row,sizes,large}){
    const calendar=document.createElement('span')
    calendar.className='widgetCalendar'
    el.dataset.calendar=row.mode
    el.refresh=now=>DesktopWidgets.renderCalendar(calendar,row.mode,now,row.sundayStart)
    el.refresh()
    el.append(calendar)
  },
  controls({select,range,phone}){
     select('mode','视图',[['week','周历'],['month','月历']])
     select('sundayStart','每周首日',[['0','星期一'],['1','星期日']])
  }
 })
})()
