const Platform = (() => {
 const api=globalThis.browser||globalThis.chrome
 const extension=['chrome-extension:','moz-extension:'].includes(location.protocol)
 async function search(text){
  if(!extension||!api?.search?.query)throw Error('此预览无法调用浏览器默认搜索，请点左侧按钮选择搜索网站')
  await api.search.query({text})
 }
 return {api,extension,search}
})()
