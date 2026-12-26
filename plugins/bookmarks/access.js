;(()=>{
 const {api}=Platform
 // Bookmark access alone never grants permission to contact bookmarked sites.
 const firefox=location.protocol==='moz-extension:'
 const icons={allowed:!firefox}
 async function syncIcons(){
  if(!firefox)return
  try{
   const granted=await api.permissions.getAll()
   icons.allowed=!!granted.data_collection?.includes('bookmarksInfo')
  }catch{icons.allowed=false}
 }
 async function allowIcons(){
  if(!firefox)return true
  try{
   icons.allowed=await api.permissions.request({data_collection:['bookmarksInfo']})
  }catch{icons.allowed=false}
  return icons.allowed
 }
 async function observeIcons(){
  await Platform.syncIcons()
  Platform.api.permissions.onRemoved.addListener(revoked=>{
   if(!revoked.data_collection?.includes('bookmarksInfo'))return
   Platform.icons.allowed=false
   draw()
   if(studio.open&&section==='bookmarks')renderStudio()
  })
  Platform.api.permissions.onAdded.addListener(grant=>{
   if(!grant.data_collection?.includes('bookmarksInfo'))return
   Platform.icons.allowed=true
   draw()
  })
 }
 Object.assign(Platform,{firefox,icons,syncIcons,allowIcons,observeIcons})
})()
