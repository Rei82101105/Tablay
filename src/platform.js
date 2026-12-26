const Platform = (() => {
 const api=globalThis.browser||globalThis.chrome
 const extension=['chrome-extension:','moz-extension:'].includes(location.protocol)
 async function search(text){
  if(Core.via){
   location.assign('via://search?q='+encodeURIComponent(text))
   return
  }
  if(!extension||!api?.search?.query)throw Error('此预览无法调用浏览器默认搜索，请点左侧按钮选择搜索网站')
  await api.search.query({text})
 }
 async function open(url){
  if(!Core.web(url))throw Error('无效网址')
  if(extension)return api.tabs.create({url,active:false})
  const w=window.open('about:blank','_blank')
  if(!w)throw Error('浏览器拦截了弹出窗口')
  w.opener=null;w.location.replace(url)
 }
 return {api,extension,search,open}
})()
