// Ordered classic scripts share the reviewed host's lexical environment.
// A removed module never creates listeners, databases, timers, styles or UI.
RuntimeProfile.prepare()
for(const {file,when} of TablayBundle.scripts){
 if(!RuntimeProfile.needs(when))continue
 const script=document.createElement('script')
 script.async=false
 script.src=file
 script.onerror=()=>{
  const message=document.querySelector('#msg')
  message.textContent='缺少安装文件，请重新运行 Tablay 插件管理器。'
  message.hidden=false
 }
 document.head.append(script)
}
