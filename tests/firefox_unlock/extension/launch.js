const show=()=>browser.tabs.create({url:browser.runtime.getURL('index.html')})
browser.runtime.onInstalled.addListener(({reason})=>{if(reason==='install')show()})
browser.action.onClicked.addListener(show)
