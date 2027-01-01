// These are miniature diagrams of the same groups. Changing the view never
// creates folders, reorders a bookmark, or changes a different desktop.
function directoryPreview(style){
 const rect=(x,y,w,h,color,r=1.6)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+color+'"/>'
 const cards=style==='cards',icons=style==='icons',rows=style==='rows'
 const accent=['#6b90df','#56b6a7','#8f92d4','#d89979']
 let art=rect(6,4,108,64,'#ffffffa8',6)+rect(12,9,24,3,'#82a2d7')+rect(41,9,16,3,'#c3d0da')
 for(let i=0;i<4;i++){
  const x=11+(i%2)*50,y=16+Math.floor(i/2)*24
  if(cards||icons){
   if(cards)art+=rect(x,y,47,21,'#ffffff',3)
   art+=rect(x+3,y+3,14,2.5,'#8ea4c4')
   for(let j=0;j<(icons?4:2);j++){
    const xx=x+3+j*(icons?11:22)
    art+=rect(xx,y+9,icons?7:5,icons?7:5,accent[(i+j)%4])
    art+=icons?rect(xx,y+18,7,1.4,'#b4c2d2'):rect(xx+7,y+10,11,2.8,'#b4c2d2')
   }
  }else if(rows||i<2){
   const yy=rows?16+i*12:16+i*24
   art+=rect(10,yy,100,rows?10:21,'white',2.5)
   art+=rect(13,yy+3.5,16,3,'#8ea4c4')
   for(let j=0;j<(rows?3:4);j++){
    const xx=(rows?35:13)+j*(rows?25:24),top=yy+(rows?2.5:11)
    art+=rect(xx,top,5,5,accent[(i+j)%4])+rect(xx+7,top+1,13,3,'#c0cbd8')
   }
  }
 }
 return '<svg viewBox="0 0 120 72" aria-hidden="true">'+art+'</svg>'
}
function directoryPage(el){
 const previews=Object.entries(Core.directoryStyles).map(([name,id])=>
  '<label><input type="radio" name="directoryStyle" value="'+id+'" '+(state.directoryStyle===id?'checked':'')+'>'+
  directoryPreview(id)+'<span>'+esc(name)+'</span></label>').join('')
 el.innerHTML='<h3 class="sectionTitle">导航布局</h3><div class="surface">'+
  '<div class="directoryPicks" role="radiogroup" aria-label="导航布局">'+previews+'</div>'+
  row('导航宽度','','<button class="soft" id="resetNavWidth">恢复默认</button><input type="range" id="navWidth" aria-label="导航宽度"><output for="navWidth" id="navWidthValue"></output>')+
  hiddenControls()+'</div>'
 for(const input of el.querySelectorAll('[name=directoryStyle]')){
  input.onchange=()=>{
   state.directoryStyle=input.value
   if(!applyPreference('directoryStyle'))el.querySelector('[name=directoryStyle][value='+state.directoryStyle+']').checked=true
  }
 }
 const width=$('#navWidth'),label=$('#navWidthValue'),reset=$('#resetNavWidth')
 let automaticValue
 function display(){
  label.textContent=width.value===automaticValue?'自动':width.value+' px'
  width.setAttribute('aria-valuetext',label.textContent)
  paintRange(width)
 }
 function refresh(){
  width.disabled=innerWidth<=344
  width.max=Directory.maxWidth()
  width.min=Directory.minWidth()
  width.value=state.directoryWidth||Math.round(Math.min(1050,.92*innerWidth))
  automaticValue=state.directoryWidth?null:width.value
  reset.disabled=!state.directoryWidth
  display()
 }
 width.oninput=display
 width.onpointercancel=refresh
 width.onchange=()=>{state.directoryWidth=width.valueAsNumber;commitView(()=>Directory.applyWidth());refresh()}
 reset.onclick=()=>{delete state.directoryWidth;commitView(()=>Directory.applyWidth());refresh()}
 refresh()
 hiddenManager('directory')
}
registerPlugin('directory',{settings:directoryPage,render:renderNavigation,responsive:true,
 paths:[['导航布局','[name=directoryStyle]:checked',Object.keys(Core.directoryStyles).join(' ')],['导航宽度','#navWidth'],['恢复隐藏项','#unhide']]
})
