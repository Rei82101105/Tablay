// Ordered classic scripts share the reviewed host's lexical environment.
// A removed module never creates listeners, databases, timers, styles or UI.
if(!document.documentElement.hasAttribute('data-startup-failed')){
 RuntimeProfile.prepare()
 for(const {file,when} of RuntimeProfile.assets.scripts){
  if(!RuntimeProfile.needs(when))continue
  const script=document.createElement('script')
  script.async=false
  script.src=file
  document.head.append(script)
 }
}
