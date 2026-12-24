// Trusted bundled UI. Only the host handles navigation.
function render({root,sites,open,signal}){
 const list=document.createElement('div')
 list.style.cssText='margin:auto;max-width:680px;background:#ffffffed;color:#193453;border-radius:20px;padding:12px'
 for(const {uid,name,url} of sites){
  const row=document.createElement('button')
  row.style.cssText='width:100%;padding:12px;text-align:left;justify-content:space-between;gap:12px'
  row.textContent=name
  const domain=document.createElement('small')
  domain.textContent=new URL(url).hostname
  row.append(domain)
  row.addEventListener('click',()=>open(uid),{signal})
  list.append(row)
 }
 if(!sites.length)list.textContent='暂无网站'
 root.append(list)
}
