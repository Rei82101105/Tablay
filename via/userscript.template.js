// ==UserScript==
// @name         Tablay · Via 主页
// @namespace    tablay.via
// @version      __VERSION__
// @description  自定义主页使用 about:blank#tablay，仅在此地址启动。
// @include      about:blank*
// @noframes
// @run-at       document-end
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// ==/UserScript==

;(()=>{
 if(window!==window.top||window.opener||document.referrer||window.origin!=='null'||
    location.href!=='about:blank#tablay'||document.documentElement.dataset.edition==='via')return
 if(typeof GM_getValue!=='function'||typeof GM_setValue!=='function'||typeof GM_deleteValue!=='function'){
  document.body.textContent='Via 未提供脚本存储，请改用 Tablay.html。'
  return
 }
 // A standalone blank page has no web storage. Keep data within the script's namespace.
 const localStorage={
  getItem(key){return GM_getValue(key,null)??null},
  setItem(key,value){GM_setValue(key,String(value))},
  removeItem(key){GM_deleteValue(key)}
 }
 const shell=new DOMParser().parseFromString(__SHELL__,'text/html')
 document.documentElement.replaceWith(document.adoptNode(shell.documentElement))
 __APP__
})()
