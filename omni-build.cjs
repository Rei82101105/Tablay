// Tablay's bundled OmniSearch module. Build only from files in this repository.
const fs = require('node:fs')
const path = require('node:path')
const { Script } = require('node:vm')

module.exports = function buildOmni(dir, manifest, browser, installToken) {
  const modulePath = path.join(__dirname, 'plugins/omni')
  const output = path.join(dir, 'omni')
  const read = name => fs.readFileSync(path.join(modulePath, name), 'utf8').trimEnd()
  const src = name => read('src/' + name + '.js')
  const ext = name => read('extension/' + name + '.js')
  const shared = name => fs.readFileSync(path.join(__dirname, 'kernel', name), 'utf8')
  const scopedI18n = ['const TABLAY_I18N_SCOPED = true;', shared('i18n-en.js'), shared('i18n.js')]
  const readLanguage = 'I18n.apply((await chrome.storage.local.get("tablay.language"))["tablay.language"] || "system");'
  const emit = (file, code) => {
    const text = code.join('\n') + '\n'
    new Script(text, { filename: file })
    fs.writeFileSync(path.join(output, file), text)
  }
  fs.mkdirSync(path.join(output, 'sites'), {recursive: true})
  const metadata = JSON.parse(read('metadata.json'))
  const builtins = {}, catalog = []
  const builtinInfo = {
    baidu: {tags:['网页','中文'],regions:['中国大陆']},
    google: {tags:['网页','多语言'],regions:['全球']},
    bing: {tags:['网页','多语言'],regions:['全球']},
    bilibili: {tags:['长视频','动漫','教程','社区'],regions:['中国大陆']},
    bewlycat: {tags:['长视频','动漫','浏览器扩展'],regions:['中国大陆'],optional:true}
  }
  for (const entry of require('./assets/targets.json')) {
    const {icon, ...data} = entry
    const meta = metadata[entry.id]
    if (!meta) {
      if (!Object.hasOwn(builtinInfo,entry.id) ||
          !entry.url.endsWith('%s')) throw Error('Missing OmniSearch metadata for ' + entry.id)
      builtins[entry.id] = {...entry,...builtinInfo[entry.id],url:entry.url.slice(0,-2)}
      continue
    }
    // Keep vector logos inline, including in the compact sidebar catalog.
    // Serving SVG bytes as a PNG breaks decoding on extension origins.
    if (!meta.logoFile && icon.startsWith('data:image/svg+xml;base64,')) {
      catalog.push({...entry, ...meta})
      continue
    }
    const format = {png:'png', jpg:'jpeg', ico:'x-icon'}[/^[\w-]+\.(png|jpg|ico)$/.exec(meta.logoFile)?.[1]]
    if (!format || !icon.startsWith('data:image/' + format + ';base64,')) {
      throw Error('Invalid logo ' + entry.id)
    }
    fs.writeFileSync(path.join(output,'sites',meta.logoFile), Buffer.from(icon.split(',')[1], 'base64'))
    catalog.push({...data, ...meta})
  }

  const routes = src('routes')
  // A manually enabled sidebar is specific to this installation. Ordinary
  // updates keep the marker, including the original boolean in older builds.
  const consent = 'const sidebarConsent = ' + JSON.stringify(installToken ?? true) + ';'
  const start = "(() => { 'use strict';\n" + consent
  const end = '})();'
  const style = (manager, embedded) => ['base', ...(manager ? ['manager','groups','plans','backup','tablay'] : [])]
    .map(name => {
      const css = read('src/' + name + '.css')
      // In the studio, the available width is that of the right pane.
      if (!embedded || name === 'base' || name === 'tablay') return css
      return css.replace(/@media\s*\((?=(?:min|max)-width:)/g, '@container omni (')
    }).join('\n')
  function ui(manager, embedded) {
    const pages = ['recommendations','helpers','manager','group-history','filters','library',
      'presets','plans','groups','preferences','backup']
    const slim = catalog.map(({id,name,url,color,mark,ink,logoFile,icon,backplate}) =>
      ({id,name,url,color,mark,ink,logoFile,icon,backplate}))
    return [
      'const embedded = ' + embedded + ', hasManagementTools = ' + manager + ';',
      'const isManager = hasManagementTools, overlay = isManager && !embedded;',
      routes, ext('storage'), embedded ? read('tabs.js') : ext('client'),
      'const BUILTIN_ENGINES = ' + JSON.stringify(builtins) + ';',
      'const catalog = ' + JSON.stringify(manager ? catalog : slim) + ';',
      src('engines'), src('model'),
      'const styles = ' + JSON.stringify(style(manager, embedded)) + ';',
      src('sidebar'), src('quick'),
      ...(manager ? pages.map(src) : [ext('content')]),
      src('events')
    ]
  }
  manifest.permissions = [...new Set([...manifest.permissions, 'storage'])]
  const sidebar = browser === 'edge' || browser === 'chrome'
  emit('bridge.js',[start,'const supportsSidebar = '+sidebar+';',read('bridge.js'),end])
  emit('manager.js',[start,'globalThis.createTablayOmni = async function(chrome, openPanel) {',
    ...ui(true,true),read('controller.js'),'};',end])
  if (!sidebar) return
  manifest.permissions.push('scripting')
  manifest.optional_host_permissions = ['http://*/*','https://*/*']
  manifest.background = {service_worker:'omni/worker.js'}
  manifest.web_accessible_resources = [{
    resources:['omni/sites/*.png','omni/sites/*.jpg','omni/sites/*.ico'],
    matches:['http://*/*','https://*/*'],use_dynamic_url:true
  }]
  emit('worker.js',[start,routes,'const catalog = '+JSON.stringify(catalog.map(({id,url})=>({id,url})))+';',
    ext('worker'),ext('actions'),end])
  emit('gate.js',[start,routes,
    'const templates = '+JSON.stringify(Object.fromEntries(catalog.map(e=>[e.id,e.url])))+';',
    ext('gate'),end])
  emit('content.js',["(async () => { 'use strict';",consent,
    'if (globalThis.omniSidebar || window !== top) return; globalThis.omniSidebar = true;',
    ...scopedI18n,readLanguage,
    "chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&Object.hasOwn(changes,'tablay.language'))I18n.apply(changes['tablay.language'].newValue||'system')});",
    ...ui(false,false),end])
  emit('options.js',[start,'async function startManager(initialPage) {',
    ...scopedI18n,readLanguage,
    ...ui(true,false),'}',ext('manager'),end])
}
