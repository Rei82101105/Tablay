// Via exposes a bookmark screen, not the extension bookmarks API.
const extensionMode=false
const LiveBar=Object.freeze({
 supported:()=>false,available:()=>false,active:()=>false,leave(){},resume(){}
})
function setupBookmarks(){
 $('#bookmarks').textContent='收藏夹'
}
function syncImportButton(){
 $('#bookmarks').hidden=!enabled('bookmarks')
}
function openLibrary(importOnly){
 if(dlg.open)dlg.close()
 ViaBookmarks.open()
 if(importOnly===true)$('#viaImport')?.click()
}
