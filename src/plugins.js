// Bundled manifests are the only source of plugin IDs and desktop styles.
const TablayPlugins=(()=>{
 const apiVersion=1
  const manifests=[
    {id:'omni',name:'OmniSearch',symbol:'lens',tint:'blue',type:'功能',about:'常用引擎、搜索组、平台库和预设。输入一次，在多个网站搜索。',
     defaults:{omni:false},keywords:'搜索组 多站 快搜 搜索引擎 预设 平台库 快捷键 侧栏',removal:'将关闭搜索组、快捷键和网页侧栏。保留引擎、分组和预设。'},
    {id:'music',name:'背景音乐',symbol:'music',tint:'purple',type:'功能',about:'用本地音频创建歌单，在桌面角落控制播放。',
     defaults:{music:false},keywords:'bgm 音量 歌单 音频 播放',removal:'将停止播放。保留本机歌单和播放偏好。'},
    {id:'full',name:'手机桌面',layout:'tablet',symbol:'grid',tint:'indigo',type:'界面',about:'分页图标、文件夹和桌面小组件。',
     defaults:{phoneEnabled:true},keywords:'翻页 横向 左右 上下 圆点 图标 宽度 间距 留白 居中 紧凑 网址 网格 列数 行数 行列 容量 对齐 自由拖动 桌面 文件夹 整理 隐藏',removal:'将切回极简模式。桌面、文件夹和排列会保留。'},
    {id:'directory',name:'网页导航',layout:'directory',symbol:'layout',tint:'blue',type:'界面',about:'四种布局共用网站和文件夹，支持筛选、折叠和拖动排序。',
     defaults:{directory:true},keywords:'分类 网址 文件夹 列表 宽度 导航',removal:'将停止网页导航。保留网址、分组和排列。'},
    {id:'bookmarks',name:'书签管理',symbol:'book',tint:'amber',type:'功能',about:'直接管理浏览器书签，可选同步到网页导航。',
     defaults:{bookmarks:false},keywords:'收藏夹 网址 导入 HTML 书签栏 图标 低清 增强 实验性',removal:'将关闭书签管理和导入。浏览器收藏及桌面副本都会保留。'},
    {id:'wallpaper',name:'壁纸库',symbol:'gallery',tint:'blue',type:'界面',
     defaults:{wallpaper:true},about:'分类图库、必应每日与 Wallpaper Engine 视频项目。',keywords:'壁纸库 图片 图源 推荐 必应 项目',removal:'停止在线更新，保留当前壁纸。'},
    {id:'clock',name:'时钟与日期',symbol:'time',tint:'slate',type:'界面',about:'设置时间格式、秒钟和日期，也可以只保留搜索框。',
     defaults:{clock:true,date:true},keywords:'时间 24 小时 秒数 日期',removal:'主页将隐藏时间和日期。保留格式、字体和位置。'}
  ]

 function registry(list){
  const ids=new Map(),layouts=new Set(['minimal']),keys=new Set(['full','layout','uninstalled','pages','page','custom','engine','engineOptions','brand','home','mode','minimal','initialized','schemaVersion','desktopStyle','desktopPosition','linkedBar','barOnly','clockDisplay','constructor','prototype'])
  for(const m of list){
   const {id,name,about,keywords,removal,symbol,tint,defaults,requires=[],layout}=m
   if(typeof id!=='string'||!/^[a-z][a-z0-9-]{0,47}$/.test(id)||Object.hasOwn(Object.prototype,id)||ids.has(id)||
      ![name,about,keywords,removal,symbol,tint].every(s=>typeof s==='string'&&s.trim())||
      !['功能','界面'].includes(m.type)||![symbol,tint].every(s=>/^[a-z][a-zA-Z0-9-]*$/.test(s))||
      [name,about,keywords,removal].some(s=>s.length>300||/[<>&"]/.test(s))||
      !Array.isArray(requires)||new Set(requires).size!==requires.length||
      !defaults||!Object.keys(defaults).length||m.apiVersion!==apiVersion||
      !/^\d+\.\d+\.\d+$/.test(m.version))throw Error('插件清单无效 '+id)
   if(layout!==undefined){
    if(typeof layout!=='string'||m.type!=='界面'||!/^[a-z][a-z0-9-]*$/.test(layout)||layouts.has(layout))throw Error('桌面标识冲突 '+id)
    layouts.add(layout)
   }
   for(const [key,value] of Object.entries(defaults)){
    if(keys.has(key)||typeof value!=='boolean'||!/^[a-z][A-Za-z0-9]*$/.test(key))throw Error('开关冲突 '+key)
    keys.add(key)
   }
   ids.set(id,Object.freeze({...m,defaults:Object.freeze({...defaults}),requires:Object.freeze([...requires])}))
  }
  const ordered=[],done=new Set(),pending=new Set()
  function visit(id){
   if(done.has(id))return
   if(!ids.has(id)||pending.has(id))throw Error('缺失依赖或循环依赖 '+id)
   pending.add(id)
   const m=ids.get(id)
   m.requires.forEach(visit)
   pending.delete(id);done.add(id);ordered.push(m)
  }
  ids.forEach(m=>visit(m.id))
  return Object.freeze(ordered)
 }
 const bundled=manifests.map(m=>({apiVersion,version:'1.0.0',author:'Tablay',...m}))
 const plugins=registry(bundled.concat(typeof CommunityManifests==='undefined'?[]:CommunityManifests))
 return Object.freeze({plugins,registry,apiVersion})
})()
if(typeof module!=='undefined')module.exports=TablayPlugins
