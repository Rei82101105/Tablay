function attachSearchModel(host){
  const {query}=host
  function plan(items,word,catalog,recursive=false,layout){
    const results=[],skipped=[],seen=new Set(),visited=new Set()
    function visit(item){
      // Visibility belongs to a placement, not a URL. Filter before deduplication
      // and before listing skipped folders, including their descendants.
      if(layout&&host.tileHidden(item,layout))return
      if(item.items){
        if(!recursive||visited.has(item)){skipped.push({item,why:'子文件夹'});return}
        visited.add(item)
        item.items.forEach(visit)
        return
      }
      const target=catalog[item.id]
      const url=target&&query(target.url,word)
      const why=item.include===false?'已排除':!url?'仅可打开':seen.has(url)?'重复目标':''
      if(why){skipped.push({item,why});return}
      seen.add(url)
      results.push({item,url,host:new URL(url).host})
    }
    items.forEach(visit)
    return {results,skipped}
  }
  async function execute(entries,open){
    const failures=[]
    for(const entry of entries){
      try{await open(entry.url)}catch{failures.push(entry)}
    }
    return failures
  }
  Object.assign(host,{plan,execute})
}
if(typeof module!=='undefined')module.exports=attachSearchModel
else attachSearchModel(Core)
