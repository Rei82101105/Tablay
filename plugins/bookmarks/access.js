;(()=>{
 const {api}=Platform
 // Firefox's bookmarksInfo category is also used by WebDAV. A site icon
 // request additionally requires an explicit choice on this device. Never
 // serialize this grant in a portable backup or the account's sync state.
 const firefox=location.protocol==='moz-extension:'
 const iconAccess={data_collection:['bookmarksInfo']}
 const icons={allowed:!firefox}
 const key='tablay.bookmarks.iconConsent.v1'
 let granted=false,permissionRevision=0,revision=0
 function preference(){
  try{return localStorage.getItem(key)}catch{return '0'}
 }
 function remember(on){
  revision++
  icons.allowed=on&&granted
  try{localStorage.setItem(key,on?'1':'0')}catch{} // Explicit access lasts for this tab only.
 }
 function redraw(before){
  if(before===icons.allowed)return
  // Consent is local. Do not save a stale configuration over another tab's import.
  paint()
  if(studio.open&&section==='bookmarks')renderStudio()
 }
 async function syncIcons(){
  if(!firefox)return
  // A second tab may migrate the preference while Firefox reads the
  // permission list. Use its decision, but never overwrite a newer grant.
  const start=permissionRevision
  try{
   const {data_collection:categories=[]}=await api.permissions.getAll()
   if(start!==permissionRevision)return
   granted=categories.includes('bookmarksInfo')
   const choice=preference()
   if(choice===null){
    // In 0.8.1 icon completion was the only feature that requested this
    // category. Record a negative decision too, before any new DAV grant.
    remember(granted&&state.onlineIcons===true&&!categories.includes('authenticationInfo')&&
     !categories.includes('websiteContent'))
   }else if(!granted&&choice==='1')remember(false)
   else icons.allowed=granted&&choice==='1'
  }catch{if(start===permissionRevision)icons.allowed=granted=false}
 }
 async function allowIcons(){
  if(!firefox)return true
  const start=revision
  try{
   if(!await api.permissions.request(iconAccess))return false
   if(start!==revision)return icons.allowed
   granted=true
   remember(true)
  }catch{return false}
  return icons.allowed
 }
 // Permission requests happen before the import can be committed. Cancelled
 // previews and failed writes must not opt a device into icon completion.
 function iconConsentEffect(){
  const start=revision
  let committed
  return {
   commit(){
    if(start!==revision)return
    granted=true
    remember(true)
    committed=revision
   },
   undo(){if(committed===revision)remember(false)}
  }
 }
 async function observeIcons(){
  if(!firefox)return
  api.permissions.onRemoved.addListener(revoked=>{
   if(!revoked.data_collection?.includes('bookmarksInfo'))return
   const before=icons.allowed
   permissionRevision++
   granted=false
   remember(false)
   redraw(before)
  })
  api.permissions.onAdded.addListener(grant=>{
   if(!grant.data_collection?.includes('bookmarksInfo'))return
   const before=icons.allowed
   permissionRevision++
   granted=true
   icons.allowed=preference()==='1'
   redraw(before)
  })
  window.addEventListener('storage',event=>{
   if(event.key!==key&&event.key!==null)return
   const before=icons.allowed
   revision++
   icons.allowed=granted&&preference()==='1'
   redraw(before)
  })
  await syncIcons()
 }
 Object.assign(Platform,{firefox,icons,iconAccess,syncIcons,allowIcons,observeIcons,iconConsentEffect})
})()
