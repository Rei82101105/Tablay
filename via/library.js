// Via opens its native bookmark screen or merges an exported file.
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
