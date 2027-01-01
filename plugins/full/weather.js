// Weather settings use their own dialog so a cancelled edit cannot leave
// a browser permission attached to a pending market draft.
(()=>{
 icons.forecast='M6 19a4 4 0 1 1 .4-8 5 5 0 0 1 9.7 1H18a3.5 3.5 0 1 1 0 7ZM15 7a3 3 0 0 1 5 3M17 2v1m4 2 1-1m0 5h1'
 Widgets.register({id:'weather',name:'天气',symbol:'forecast',selector:'.miniWeather',
  available:()=>DesktopWidgets.active()&&DesktopWidgets.supports('weather')&&!privateHost,
  menu({add,row,el}){
   add('天气设置','sliders',()=>WeatherWidget.edit(el.firstElementChild,row.weather,
    weather=>DesktopWidgets.configure(row,{...row,weather})))
  },
  preview({el,row}){
   const card=document.createElement('span')
   card.className='widgetWeather'
   WeatherWidget.render(card,row.weather,{preview:true})
   el.append(card)
  }
 })
})()
