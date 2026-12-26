function attachPlacementModel(host){
  const {uid,active}=host
  // Only a legacy layout derives its initial widget locations from Home.
  // An empty list is intentional, including after removing the last widget.
  function placements(s){
    if(s.placements!==undefined)return s.placements
    const rows=[],home=s.home||{uid:s.pages[0].uid,part:0}
    function add(type,fields){
      if(s.hiddenWidgets.includes('tablet.'+type))return
      const target=s.widgetPages?.[type]||home
      if(s[type+'Everywhere']||type==='music'){
        for(const page of s.pages){
          rows.push({uid:uid(),type,page:page.uid,part:page.uid===home.uid?home.part:0,...fields})
        }
      }else rows.push({uid:uid(),type,page:target.uid,part:target.part,...fields})
    }
    const {clockX,clockY,searchX,searchY}=s.desktopPosition
    add('clock',{x:clockX,y:clockY})
    add('search',{x:searchX,y:searchY})
    if(s.tabletBrand.mode!=='hidden')add('brand',s.tabletBrand)
    if(active(s,'music'))add('music',{x:15,y:94})
    s.placements=rows
    return rows
  }
  Object.assign(host,{placements})
}
if(typeof module!=='undefined')module.exports=attachPlacementModel
else attachPlacementModel(Core)
