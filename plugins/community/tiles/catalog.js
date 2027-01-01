// Keep the directory independent of the mounted rows. Aliases share a
// result, while the chosen site's original address remains the launch URL.
/**
 * @typedef {{uid:string,name:string,url:string,description?:string}} TileCatalogSite
 * @typedef {{site:TileCatalogSite,aliases:string[],renamed:TileCatalogSite[]}} TileAliases
 * @typedef {{site:TileCatalogSite,label:string}} TileCatalogRow
 * @typedef {object} TileDirectorySource
 * @property {readonly TileCatalogSite[]} sites
 * @property {ReadonlyMap<string,string>} names
 * @property {(site:TileCatalogSite)=>string} tileName
 * @property {(site:TileCatalogSite)=>string} autoNote
 */
const tileCatalogOrder=['◷','&','#',...'ABCDEFGHIJKLMNOPQRSTUVWXYZ','🌐']

// This identity is also used by the unpin menu. Keep paths, fragments
// and meaningful query parameters, including multiple values.
/** @param {string} url */
function tileAddress(url){
 const u=new URL(url)
 for(const key of [...u.searchParams.keys()]){
  if(/^(utm_.*|fbclid|gclid)$/i.test(key))u.searchParams.delete(key)
 }
 return u.host.replace(/^www\./,'')+u.pathname.replace(/\/$/,'')+u.search+u.hash
}

/** @param {TileDirectorySource} source */
function createTileDirectory({sites,names,tileName,autoNote}){
 /** @type {(TileAliases & {letter:string})[]|undefined} */
 let directory
 function collect(){
  // Sorting, collator creation and URL parsing are deferred until the first
  // visit. An unopened board need not index thousands of imported links.
  const byName=new Intl.Collator('zh-CN-u-co-pinyin',{numeric:true,sensitivity:'base'})
  const initials='ABCDEFGHJKLMNOPQRSTWXYZ'
  const boundaries='阿八嚓搭妸发旮哈讥咔垃妈拿噢啪七然撒他挖夕丫匝'
  /** @param {string} name */
  function initial(name){
   const first=Array.from((name||'').trim().normalize('NFKD'))[0]||''
   if(/[a-z]/i.test(first))return first.toUpperCase()
   if(/\p{Number}/u.test(first))return '#'
   if(!/\p{Letter}/u.test(first))return '&'
   if(!/\p{Script=Han}/u.test(first))return '🌐'
   for(let i=boundaries.length-1;i>0;i--)if(byName.compare(first,boundaries[i])>=0)return initials[i]
   return 'A'
  }
  /** @type {Map<string,TileAliases>} */
  const links=new Map()
  for(const site of sites){
   const key=tileAddress(site.url)
   let link=links.get(key)
   if(!link){
    link={site,aliases:[],renamed:[]}
    links.set(key,link)
   }
   link.aliases.push((site.name+' '+site.url+' '+(site.description||autoNote(site))).toLowerCase())
   if(names.has(site.uid))link.renamed.push(site)
  }
  /** @param {string} name */
  const chinese=name=>Number(/^\s*\p{Script=Han}/u.test(name))
  return [...links.values()].map(entry=>({...entry,letter:initial(entry.site.name)}))
   .sort((a,b)=>{
    if(a.letter!==b.letter)return tileCatalogOrder.indexOf(a.letter)-tileCatalogOrder.indexOf(b.letter)
    return chinese(a.site.name)-chinese(b.site.name)||byName.compare(a.site.name,b.site.name)
   })
 }
 /** @param {string} input */
 function select(input){
  directory??=collect()
  const query=input.trim().toLowerCase()
  /** @type {Map<string,TileCatalogRow[]>} */
  const sections=new Map()
  for(const entry of directory){
   const {aliases,letter,renamed}=entry
   const match=query&&renamed.find(s=>tileName(s).toLowerCase().includes(query))
   if(query&&!match&&!aliases.some(text=>text.includes(query)))continue
   const site=match||entry.site
   let rows=sections.get(letter)
   if(!rows)sections.set(letter,rows=[])
   rows.push({site,label:match?tileName(site):site.name})
  }
  return sections
 }
 return {select,invalidate(){directory=undefined}}
}
