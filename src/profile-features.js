// Shared decisions for packaging and startup. A shared surface is present
// only while at least one local consumer is installed.
function profileFeatures(plugins,has,via){
 const workspace=plugins.some(m=>has(m.id)&&(m.layout||m.id==='bookmarks'))
 const groups={
  workspace,
  catalog:workspace||has('omni'),
  folders:has('directory')||has('full'),
  community:plugins.some(m=>has(m.id)&&m.community),
  bar:has('directory')&&has('bookmarks')&&!via,
  desktops:plugins.some(m=>has(m.id)&&m.layout)
 }
 return key=>!key||(Object.hasOwn(groups,key)?groups[key]:has(key))
}
if(typeof module!=='undefined')module.exports=profileFeatures
