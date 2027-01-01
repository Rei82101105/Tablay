// The compact board reuses the catalog's ordering, site menus and icon
// pipeline. Keep just the rows around the scrollport, even for huge libraries.
function tileSideList({scroller,directory,buildRow,dismiss,signal}){
 const screen=matchMedia('(min-width:900px)')
 const height=38,overscan=5
 let enabled=false,panel,body,resize,rows,raf,index=0
 const mounted=new Map()
 function paint(){
  if(!body)return
  const start=Math.max(0,Math.floor(panel.scrollTop/height)-overscan)
  const end=Math.min(rows.length,Math.ceil((panel.scrollTop+panel.clientHeight)/height)+overscan)
  for(const [i,el] of mounted){
   if(i>=start&&i<end||el===document.activeElement)continue
   mounted.delete(i)
   el.remove()
  }
  if(!panel.contains(document.activeElement)&&(index<start||index>=end)){
   index=start
   while(index<end&&!rows[index].site)index++
  }
  // Reinsert earlier rows in document order as the window moves upwards.
  // Keyboard navigation and assistive reading must follow the visual order.
  let before=mounted.get(end)||null
  for(let i=end-1;i>=start;i--){
   const row=rows[i]
   if(!mounted.has(i)){
    const el=row.site?buildRow(body,row):make('div','t-side-heading',body)
    if(!row.site)el.textContent=row.label
    el.style.top=i*height+'px'
    el.dataset.row=i
    if(before)body.insertBefore(el,before)
    mounted.set(i,el)
   }
   before=mounted.get(i)
   if(row.site)before.tabIndex=i===index?0:-1
  }
 }
 function focus(e){
  if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return
  const step=e.key==='ArrowDown'||e.key==='Home'?1:-1
  let i=e.key==='Home'?0:e.key==='End'?rows.length-1:index+step
  while(rows[i]&&!rows[i].site)i+=step
  if(!rows[i])return
  e.preventDefault()
  e.stopPropagation()
  const prev=mounted.get(index)
  if(prev)prev.tabIndex=-1
  index=i
  if(i*height<panel.scrollTop)panel.scrollTop=i*height
  else if((i+1)*height>panel.scrollTop+panel.clientHeight)panel.scrollTop=(i+1)*height-panel.clientHeight
  paint()
  mounted.get(i).focus({preventScroll:true})
 }
 function invalidate(){
  if(!panel)return
  rows=[]
  for(const [label,links] of directory.select('')){
   rows.push({label})
   for(const link of links)rows.push(link)
  }
  mounted.clear()
  body.replaceChildren()
  body.style.height=rows.length*height+'px'
  index=1
  paint()
 }
 function release(){
  cancelAnimationFrame(raf)
  resize?.disconnect()
  panel?.remove()
  mounted.clear()
  panel=body=resize=rows=null
 }
 function sync(){
  if(!enabled||!screen.matches)return release()
  if(panel)return
  panel=document.createElement('aside')
  panel.className='t-side-list'
  panel.setAttribute('aria-label','网站索引')
  scroller.before(panel)
  body=make('div','t-side-body',panel)
  panel.onscroll=()=>{
   dismiss()
   cancelAnimationFrame(raf)
   raf=requestAnimationFrame(paint)
  }
  panel.onkeydown=focus
  panel.onfocusin=e=>{
   if(!e.target.matches('.t-row'))return
   const old=mounted.get(index)
   if(old)old.tabIndex=-1
   index=Number(e.target.dataset.row)
   e.target.tabIndex=0
  }
  resize=new ResizeObserver(paint)
  resize.observe(panel)
  invalidate()
 }
 screen.addEventListener('change',sync,{signal})
 signal.addEventListener('abort',release,{once:true})
 return {show(value){enabled=value;sync()},invalidate}
}
