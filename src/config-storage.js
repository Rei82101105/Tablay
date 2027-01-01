// @ts-check
// Only this host knows the schema of a workspace. The shared storage engine
// can pass an existing structured document through a smaller installation.
const workspaceSchema={
 fields:['pages','otherDesktop','bookRows','placements','widgetPages','siteStamp','fileSources'],
 groups:['desktopData','siteLibraries'],text:'desktopData'
}
/** The order of JSON fields is irrelevant to v1 readers. Write the only
 * part that the desktop renderer owns last, so a drag need not clone,
 * repack or stringify the entire bookmark tree.
 * @param {Record<string,unknown>} record */
function orderedConfig(record){
 const {desktopData,...head}=record
 return desktopData===undefined?head:{...head,desktopData}
}
/** @param {Record<string,unknown>} record */
function encodeConfig(record){return JSON.stringify(orderedConfig(record))}

/** Only replace a verified trailing field. A legacy order, first save,
 * normalized snapshot or stale layout takes the full serialization path.
 * @param {string|null} raw
 * @param {Record<string,string>|undefined} before
 * @param {Record<string,string>} after */
function editLayouts(raw,before,after){
 if(!raw||!before)return null
 const mark=',"desktopData":',previous=JSON.stringify(before),tail=mark+previous+'}'
 if(!raw.endsWith(tail))return null
 // A partitioned head ends in an empty placeholder even for nonempty layouts.
 // After a missed block edit, let the host project the complete v1 document.
 if(previous==='{}'&&raw.includes('"tablayStorage"'))return null
 return raw.slice(0,-tail.length)+mark+JSON.stringify(after)+'}'
}
if(typeof module!=='undefined')module.exports={encodeConfig,editLayouts,workspaceSchema}
