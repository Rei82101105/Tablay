// A cached script can execute before dynamically linked sheets are applied.
// Load in parallel and let the first geometry pass wait for this profile only.
const profileStylesReady=Promise.all(RuntimeProfile.assets.styles.filter(({when})=>RuntimeProfile.needs(when)).map(({file})=>
 new Promise(resolve=>{
  const sheet=document.createElement('link')
  sheet.rel='stylesheet'
  sheet.onload=sheet.onerror=()=>resolve()
  sheet.href=file
  document.head.append(sheet)
 })
))
