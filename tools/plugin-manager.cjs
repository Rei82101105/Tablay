#!/usr/bin/env node
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const {move,retry} = require('../kernel/output.cjs')
const readline = require('node:readline')

const browsers = ['edge', 'chrome', 'firefox']
const distribution = Symbol('standard distribution')
const digest = data => crypto.createHash('sha256').update(data).digest('hex')
const fail = message => { throw Error(message) }
const writeJSON = (file, data) => fs.writeFileSync(file, JSON.stringify(data), { flag: 'wx' })

// Never follow a link, overwrite a hard-linked file, or use paths from JSON for cleanup.
function inspect(file, kind) {
  const stat = fs.lstatSync(file, {throwIfNoEntry: false})
  if (!stat) return
  if (stat.isSymbolicLink() || !(stat.isDirectory() || stat.isFile()) ||
      (stat.isFile() && stat.nlink !== 1) || (kind && stat.isDirectory() !== (kind === 'dir')))
    fail('拒绝链接或异常路径 ' + file)
  return stat
}
function readJSON(file, limit = 8 * 1024 * 1024) {
  const stat = inspect(file, 'file')
  if (!stat || stat.size > limit) fail('文件不存在或过大 ' + file)
  if (path.relative(file, fs.realpathSync.native(file))) fail('拒绝包含链接的路径 ' + file)
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) }
  catch { fail('无法读取 JSON 文件 ' + file) }
}
function paths(root, browser, inPlace, create = false) {
  if (!browsers.includes(browser)) fail('浏览器请选择 edge、chrome 或 firefox')
  if (!inspect(root, 'dir') || path.relative(root, fs.realpathSync.native(root))) fail('项目路径包含链接 ' + root)
  const dist = path.join(root, 'dist'), base = inPlace ? dist : path.join(dist, 'installed')
  for (const dir of inPlace ? [dist] : [dist, base]) {
    if (!inspect(dir, 'dir') && create) fs.mkdirSync(dir)
  }
  const dir = path.join(base, browser), prefix = path.join(base, '.' + browser + '.tablay')
  const meta = prefix + '.json', work = prefix + '.pending'
  return {
    browser, inPlace, dir, meta, work, owner: path.join(work, 'owner.json'),
    staged: path.join(work, 'next'), stagedMeta: path.join(work, 'next.json'),
    previous: path.join(work, 'previous')
  }
}
function fileDigest(file) {
  const hash = crypto.createHash('sha256')
  const fd = fs.openSync(file, 'r')
  try {
    let bytes
    do {
      bytes = fs.readSync(fd, chunk, 0, chunk.length, null)
      hash.update(chunk.subarray(0, bytes))
    } while (bytes)
    return hash.digest('hex')
  } finally { fs.closeSync(fd) }
}
const chunk = Buffer.allocUnsafe(128 * 1024)
function snapshot(dir) {
  if (!inspect(dir, 'dir')) fail('目录不存在 ' + dir)
  const files = new Map()
  function walk(prefix) {
    for (const name of fs.readdirSync(path.join(dir, prefix))) {
      if (/[\\:]/.test(name)) fail('异常路径 ' + name)
      const rel = prefix + name, file = path.join(dir, rel)
      if (inspect(file).isDirectory()) {
        files.set(rel, null)
        walk(rel + '/')
      } else files.set(rel, fileDigest(file))
    }
  }
  walk('')
  return files
}
function verify(files, entries) {
  for (const [name, hash] of entries) {
    if (files.get(name) !== hash) fail('文件已修改或缺失，请先备份并还原 ' + name)
  }
}
function discard(dir, expected) {
  const actual = snapshot(dir)
  if (expected) {
    if (expected.size !== actual.size) fail('操作期间文件发生变化，已保留原目录')
    verify(actual, expected)
  }
  for (const [name, hash] of [...actual].reverse()) {
    const file = path.join(dir, name)
    if (hash === null) retry(()=>fs.rmdirSync(file))
    else retry(()=>fs.unlinkSync(file))
  }
  retry(()=>fs.rmdirSync(dir))
}
const pluginId = id => typeof id === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(id)
function validTokens(tokens, plugins, mode) {
  if (tokens === undefined) return true
  if (!tokens || typeof tokens !== 'object' || Array.isArray(tokens) || mode === 'distribution') return false
  const entries = Object.entries(tokens)
  return entries.length > 0 && entries.every(([id, token]) =>
    pluginId(id) && plugins.includes(id) && typeof token === 'string' && /^[a-f0-9]{32}$/.test(token))
}
// A new installation can supersede an earlier browser-side uninstall. Keep
// the same token on updates so that later browser-side choices still apply.
function nextTokens(previous, plugins, mode) {
  if (mode === 'distribution') return
  const before = new Set(previous?.plugins)
  const existing = new Map(Object.entries(previous?.installTokens || {}))
  const entries = []
  for (const id of plugins) {
    if (!before.has(id)) entries.push([id, crypto.randomBytes(16).toString('hex')])
    else if (existing.has(id)) entries.push([id, existing.get(id)])
  }
  if (!entries.length) return
  const tokens = Object.fromEntries(entries)
  if (!validTokens(tokens, plugins, mode)) fail('插件安装标记无效')
  return tokens
}
function record(browser, plugins, files, mode, installTokens) {
  const data = {format: 'tablay-local-install', version: 1, browser, mode, plugins, files: [...files], installTokens}
  return {...data, checksum: digest(JSON.stringify(data))}
}
function validEntries(entries) {
  if (!Array.isArray(entries)) return false
  const names = new Set()
  for (const item of entries) {
    if (!Array.isArray(item) || item.length !== 2) return false
    const [name, hash] = item
    if (typeof name !== 'string' || names.has(name) || /[\\:\0]/.test(name) ||
        name.split('/').some(part => !part || part === '.' || part === '..') ||
        (hash !== null && (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)))) return false
    names.add(name)
  }
  return names.has('manifest.json') && names.has('index.html')
}
function loadRecord(p) {
  if (!inspect(p.meta, 'file')) return null
  const info = readJSON(p.meta)
  if (!info || info.browser !== p.browser || !validEntries(info.files) ||
      (p.inPlace ? !['distribution','in-place'].includes(info.mode) : info.mode !== undefined) ||
      !Array.isArray(info.plugins) || !info.plugins.every(pluginId) ||
      !validTokens(info.installTokens, info.plugins, info.mode) ||
      JSON.stringify(record(p.browser, info.plugins, info.files, info.mode, info.installTokens)) !== JSON.stringify(info))
    fail('安装管理记录校验失败，请先还原备份 ' + p.meta)
  return info
}
const treeDigest = files => digest(JSON.stringify([...files]))
function current(p, allowImport = false) {
  const exists = !!inspect(p.dir, 'dir'), state = loadRecord(p)
  if (p.inPlace && !state) {
    if (!allowImport) fail('原目录尚无完整校验记录，请先在项目根目录运行 node build.cjs --full')
    if (exists) return {legacy:true, checksum:treeDigest(snapshot(p.dir)), plugins:[]}
  }
  if (exists !== !!state) fail('目录和管理记录不匹配，已停止以保护已有文件 ' + p.dir)
  return state
}
function readBundle(dir) {
  const header = fs.readFileSync(path.join(dir, 'plugins.js'), 'utf8').split('\n', 1)[0]
  try { return JSON.parse(/^const TablayBundle=(.+)$/.exec(header)[1]) }
  catch { fail('无法读取生成的插件资源清单') }
}
function checkBuild(dir, files, plugins, installTokens, {staged = false} = {}) {
  const manifest = readJSON(path.join(dir, 'manifest.json'))
  if (manifest?.manifest_version !== 3 || !manifest.name || !manifest.version ||
      manifest.chrome_url_overrides?.newtab !== 'index.html' || !files.get('index.html'))
    fail('生成的扩展清单或新标签页无效')
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8')
  if (!html.trim()) fail('生成的新标签页为空')
  const references = [...html.matchAll(/<(?:script|link)\b[^>]*?\s(?:src|href)=["']([^"']+)["']/gi)].map(m => m[1])
  // Startup loads additional assets from a generated JSON literal. Never evaluate
  // the host script or let a resource name choose a path outside the staged tree.
  if (files.has('plugins.js') || files.has('startup.js') || files.has('plugin-catalog.json')) {
    if (!plugins.length || !files.get('plugins.js') || !files.get('plugin-catalog.json'))
      fail('生成的插件清单与安装选择不符')
    const bundle = readBundle(dir)
    if (!validTokens(bundle?.installTokens, plugins) ||
        plugins.some(id => bundle?.installTokens?.[id] !== installTokens?.[id]))
      fail('生成的插件安装标记与管理记录不符')
    const catalog = readJSON(path.join(dir, 'plugin-catalog.json'))
    for (const list of [catalog?.plugins, bundle?.plugins]) {
      if (!Array.isArray(list) || list.length !== plugins.length ||
          !plugins.every(id => list.some(item => item?.id === id))) fail('生成的插件清单与安装选择不符')
    }
    for (const assets of bundle.launch ? [bundle, bundle.launch] : [bundle]) {
      if (!Array.isArray(assets.scripts) || !Array.isArray(assets.styles)) fail('生成的插件资源清单无效')
      for (const item of [...assets.scripts, ...assets.styles]) references.push(item?.file)
    }
    // On-demand tools are intentionally absent from the startup lists.
    // Existing installations are verified against their own file receipts:
    // earlier releases may have inlined the editors or predated WebDAV.
    if (staged) {
      if (plugins.includes('tiles'))
        references.push('plugins/tiles/editors.js','plugins/tiles/workshop.js','plugins/tiles/descriptions.js')
      if (bundle.fullEdition) references.push('webdav.js','webdav.css')
    }
  }
  references.push(...Object.values(manifest.icons || {}), ...(manifest.background?.scripts || []))
  for (const {js = [], css = []} of manifest.content_scripts || []) references.push(...js, ...css)
  for (const file of [manifest.background?.service_worker, manifest.options_page, manifest.options_ui?.page,
    manifest.action?.default_popup, manifest.sidebar_action?.default_panel, manifest.side_panel?.default_path])
    if (file) references.push(file)
  for (const file of references) if (!files.get(file)) fail('生成的扩展缺少资源 ' + file)
}

// Carry unrelated user files across upgrades. They never become manager-owned.
function preserve(p, old, managed, previous) {
  const owned = new Map(previous.files)
  verify(old, owned)
  for (const [name, hash] of old) {
    if (owned.has(name)) continue
    if (managed.has(name) && !(managed.get(name) === null && hash === null))
      fail('与已有文件冲突，未覆盖 ' + name)
    const to = path.join(p.staged, name)
    if (hash === null) {
      fs.mkdirSync(to, {recursive: true})
      managed.delete(name)
    } else {
      fs.mkdirSync(path.dirname(to), {recursive: true})
      fs.copyFileSync(path.join(p.dir, name), to, fs.constants.COPYFILE_EXCL)
      if (hash !== fileDigest(to)) fail('复制时文件发生变化 ' + name)
    }
  }
}

// Only ordinary builds may encounter an older distribution without a receipt.
// A mismatching legacy tree is never deleted. Its initial snapshot is archived
// outside the extension, including every previous version of a colliding file.
function importDistribution(p, old, managed) {
  if (!old.size) return false
  // These resource directories are generated as a unit. An obsolete site
  // icon may be referenced only from a lazy catalog, or no longer referenced.
  // Keep the original folder in the archive, never copy its extras into a
  // new extension. This is only used on first adoption of a verified release.
  const omni = ['omni/bridge.js','omni/manager.js'].every(name => old.get(name) && managed.get(name))
  // Only discard an unreferenced player file if it exactly matches the retired release.
  const oldPlayer = '7e9d1384a391574de50d66c52d097450145b2bbea883b42f3791d1ee87e29390'
  const retired = name => !managed.has(name) && (
    (['music.js','plugins/music/player.js'].includes(name) && old.get(name) === oldPlayer) ||
    (omni && /^omni\/(?:sites|locales?|_locales)(?:\/|$)/.test(name))
  )
  if ([...managed].every(([name, hash]) => old.get(name) === hash) && ![...old.keys()].some(retired)) {
    preserve(p, old, managed, {files:managed})
    return false
  }
  const required = ['manifest.json','index.html','plugin-catalog.json','plugins.js','core.js','app.js','style.css']
  const logo = 'Tablay-Original.svg'
  if (!required.every(name => old.get(name)) || !old.get(logo) || old.get(logo) !== managed.get(logo))
    fail('无法确认旧目录属于 Tablay，已保留原文件 ' + p.dir)
  const manifest = readJSON(path.join(p.dir,'manifest.json'))
  const catalog = readJSON(path.join(p.dir,'plugin-catalog.json'))
  const html = fs.readFileSync(path.join(p.dir,'index.html'),'utf8')
  if (manifest?.name !== 'Tablay' || manifest.manifest_version !== 3 ||
      manifest.chrome_url_overrides?.newtab !== 'index.html' ||
      (p.browser === 'firefox') !== !!manifest.browser_specific_settings?.gecko ||
      catalog?.apiVersion !== 1 || !Array.isArray(catalog.plugins) ||
      !html.includes('<title>Tablay') || !html.includes('id="studio"') || !html.includes('id="q"'))
    fail('旧版 Tablay 清单与目标目录不匹配，已停止构建 ' + p.dir)

  // Only compare names from the old document. Never resolve them as paths.
  const oldLinks = new Set([...html.matchAll(/<(?:script|link)\b[^>]*?\s(?:src|href)=["']([^"']+)["']/gi)].map(m => m[1]))
  if (oldLinks.has('startup.js')) {
    const bundle = readBundle(p.dir)
    for (const list of [bundle?.scripts, bundle?.styles, bundle?.launch?.scripts, bundle?.launch?.styles]) {
      if (Array.isArray(list)) for (const item of list) oldLinks.add(item?.file)
    }
  }
  const extras = new Map()
  for (const [name, hash] of old) {
    if (managed.has(name)) {
      if ((hash === null) !== (managed.get(name) === null)) fail('旧版文件与新目录冲突 ' + name)
      continue
    }
    if (retired(name) || (oldLinks.has(name) && /\.(?:js|css)$/.test(name))) continue
    extras.set(name, hash)
  }
  preserve(p, extras, managed, {files:[]})
  return true
}

// The pending directory is the exclusive lock. Publishing next.json last commits
// the two directory renames. Until then the old record and backup remain intact.
const activeJobs = new Set()
function publish(p, previous, plugins, buildProfile, mode) {
  const {browser, dir, work, staged, stagedMeta} = p
  fs.mkdirSync(work)
  activeJobs.add(work)
  let old, moved = false, switched = false, committed = false, archive = false
  try {
    writeJSON(p.owner, {format: 'tablay-transaction', browser, pid: process.pid, inPlace:p.inPlace,
      legacy:previous?.legacy ? previous.checksum : undefined})
    const checkCurrent = () => {
      if (current(p, true)?.checksum !== previous?.checksum) fail('安装已被更改，请重新核对清单')
    }
    checkCurrent()
    fs.mkdirSync(staged)
    const installTokens = nextTokens(previous, plugins, mode)
    const options = {dir: staged, browser, plugins: [...plugins]}
    if (installTokens) options.installTokens = {...installTokens}
    buildProfile(options)
    const managed = snapshot(staged)
    checkBuild(staged, managed, plugins, installTokens, {staged:true})
    if (previous) {
      old = snapshot(dir)
      if (previous.legacy) archive = importDistribution(p, old, managed)
      else preserve(p, old, managed, previous)
      verify(snapshot(staged), managed)
    }
    writeJSON(stagedMeta, record(browser, plugins, managed, mode, installTokens))
    checkCurrent()
    if (previous) {
      move(dir, p.previous)
      moved = true
    }
    move(staged, dir)
    switched = true
    move(stagedMeta, p.meta)
    committed = true
    if (archive) {
      const saved = fs.mkdtempSync(dir + '.before-tablay-')
      const backup = path.join(saved, 'original')
      move(p.previous, backup)
      return backup
    }
    if (moved) discard(p.previous, old)
  } catch (error) {
    if (committed) fail('新版已就位，旧目录清理未完成。请运行 recover 检查备份。' + error.message)
    try {
      if (switched) move(dir, staged)
      if (moved) move(p.previous, dir)
      if (inspect(staged, 'dir')) discard(staged)
      if (inspect(stagedMeta, 'file')) retry(()=>fs.unlinkSync(stagedMeta))
    } catch (cleanup) {
      fail('操作中断，请运行 recover。' + error.message + ' / ' + cleanup.message)
    }
    throw error
  } finally {
    activeJobs.delete(work)
    // A failed rollback must keep its lock and backup for explicit recovery.
    if (inspect(work, 'dir') && fs.readdirSync(work).every(name => name === 'owner.json')) {
      if (inspect(p.owner, 'file')) retry(()=>fs.unlinkSync(p.owner))
      retry(()=>fs.rmdirSync(work))
    }
  }
}

function recover(p) {
  const {work, dir, previous, staged, stagedMeta} = p
  if (!inspect(work, 'dir')) fail('没有中断的操作')
  const owner = readJSON(p.owner)
  if (owner?.format !== 'tablay-transaction' || owner.browser !== p.browser || !!owner.inPlace !== p.inPlace ||
      !Number.isSafeInteger(owner.pid) || owner.pid < 1) fail('无法确认临时目录的归属，未操作')
  if (owner.pid === process.pid ? activeJobs.has(work) : isRunning(owner.pid)) fail('安装工具正在运行，请等它结束')
  snapshot(work)
  const state = loadRecord(p)
  const exists = inspect(dir, 'dir'), backup = inspect(previous, 'dir')
  const legacy = p.inPlace && owner.legacy && !state
  if (legacy && treeDigest(snapshot(backup ? previous : dir)) !== owner.legacy)
    fail('旧版目录在操作中发生变化，请先核对备份')
  if (inspect(stagedMeta, 'file') && (backup || !state)) {
    if (backup && !state && !legacy) fail('缺少旧安装管理记录，未操作')
    if (backup && state) verify(snapshot(previous), state.files)
    if (exists && (!legacy || backup)) {
      if (inspect(staged, 'dir')) fail('无法判断中断阶段，未操作')
      const next = loadRecord({...p, meta: stagedMeta})
      verify(snapshot(dir), next.files)
      move(dir, staged)
    }
    if (backup) move(previous, dir)
  }
  const active = current(p, true)
  if (active?.files) verify(snapshot(dir), active.files)
  // Uncommitted work may contain user edits. Quarantine instead of deleting it.
  const saved = fs.mkdtempSync(work + '-saved-')
  move(work, path.join(saved, 'interrupted'))
  return {dir, saved, plugins: active?.plugins || []}
}
function isRunning(pid) {
  try { process.kill(pid, 0); return true }
  catch (error) { if (error.code === 'ESRCH') return false; throw error }
}

function createManager({root, buildProfile, listPlugins, inputBase = process.cwd()}) {
  root = path.resolve(root)
  const catalog = listPlugins()
  const byId = new Map(catalog.map(m => [m.id, m]))
  const ids = [...byId.keys()]
  const supported = id => id !== 'music' || byId.has(id)
  function resolve(requested) {
    if (!Array.isArray(requested)) fail('清单中的 plugins 必须是数组')
    const chosen = new Set(), visiting = new Set()
    function visit(id) {
      if (chosen.has(id)) return
      if (!byId.has(id)) fail('清单含未知插件，请核对插件 ID 或更新 Tablay')
      if (visiting.has(id)) fail('插件依赖循环 ' + id)
      visiting.add(id)
      for (const dep of byId.get(id).requires || []) visit(dep)
      visiting.delete(id)
      chosen.add(id)
    }
    requested.forEach(visit)
    return ids.filter(id => chosen.has(id))
  }
  function run({browser = 'edge', command, args = [], cascade = false, preview = false, inPlace = false}) {
    if (typeof inPlace !== 'boolean') fail('安装目录选项有误')
    const p = paths(root, browser, inPlace)
    const automatic = command === distribution
    if (cascade && command !== 'uninstall') fail('--cascade 仅适用于 uninstall')
    const withIds = ['install','uninstall','set'].includes(command)
    if (withIds ? !args.length : args.length !== (command === 'apply' ? 1 : 0)) fail('参数有误，请查看 --help')
    if (command === 'recover') {
      if (preview) fail('恢复操作不支持 --preview')
      return recover(p)
    }
    if (inspect(p.work, 'dir')) fail('正在安装或上次操作中断。如工具已退出，请运行 recover --browser ' + browser + (inPlace ? ' --in-place' : ''))
    const previous = current(p, automatic), before = previous?.plugins || []
    // Merely listing or previewing a distribution must not pin its selection.
    const mode = inPlace ? (automatic && previous?.mode !== 'in-place' ? 'distribution' : 'in-place') : undefined
    if (automatic) command = mode === 'in-place' ? 'update' : 'all'
    if (inPlace && previous?.files) {
      verify(snapshot(p.dir), previous.files)
      checkBuild(p.dir, new Map(previous.files), before, previous.installTokens)
    }
    const installed = before.filter(supported)
    const result = {browser, dir: p.dir, plugins: installed, installed: !!previous, inPlace, mode}
    if (command === 'list') return {...result, mode:previous?.mode}
    if (!previous && ['update','uninstall'].includes(command)) fail('当前浏览器尚未生成本地版本，请先安装')
    let requested
    if (withIds) resolve(args)
    switch (command) {
      case 'install': requested = installed.concat(args); break
      case 'uninstall': {
        const removed = installed.filter(id => resolve([id]).some(dep => args.includes(dep)))
        const extra = removed.filter(id => !args.includes(id))
        if (extra.length && !cascade) fail('还将卸载依赖它的插件 ' + extra.join('、') + '，请确认后加 --cascade')
        requested = installed.filter(id => !removed.includes(id))
        break
      }
      case 'set': requested = args; break
      case 'all': requested = ids; break
      case 'core': requested = []; break
      case 'update': requested = installed; break
      case 'apply': {
        const file = args[0]
        if (!/\.json$/i.test(file) || /^(?:\\\\|\/\/)/.test(file)) fail('请选择本地 JSON 文件')
        const selection = readJSON(path.resolve(inputBase, file), 1024 * 1024)
        if (selection?.format !== 'tablay-plugin-selection' || selection.version !== 1)
          fail('请选择 Tablay 导出的插件清单（版本 1）')
        requested = Array.isArray(selection.plugins) ? selection.plugins.filter(supported) : selection.plugins
        break
      }
      default: fail('未知命令，请查看 --help')
    }
    const plugins = resolve(requested)
    const plan = {...result, plugins, added: plugins.filter(id => !before.includes(id)),
      removed: before.filter(id => !plugins.includes(id)),
      dependencies: plugins.filter(id => !requested.includes(id)),
      commit() {
        plan.backup = publish(paths(root, browser, inPlace, true), previous, plugins, buildProfile, mode)
        plan.installed = true
        return plan
      }
    }
    return preview ? plan : plan.commit()
  }
  return {catalog, run}
}

function publishDistribution({root, browser, buildProfile, listPlugins}) {
  if (!browsers.includes(browser)) fail('无效的浏览器目录')
  const manager = createManager({root, buildProfile, listPlugins})
  const result = manager.run({browser, command:distribution, inPlace:true})
  if (result.backup) console.log('旧版目录已完整备份到 ' + result.backup)
  return result
}

module.exports = {createManager, publishDistribution}

const help = [
  'Tablay 本地插件管理器',
  'node tools/plugin-manager.cjs [命令] [--browser edge|chrome|firefox]',
  '不带参数进入中文菜单。命令行默认选择 Edge。',
  '  --in-place                 沿用已有的 dist/<浏览器>，需先有正式构建记录',
  '  --preview                  仅预览本次选择，不写入安装目录',
  '  list                       查看本地版本和可选插件',
  '  install ID ...             安装插件，自动补齐依赖',
  '  uninstall ID ...           卸载，连带移除依赖它的插件需加 --cascade',
  '  set ID ...                 只安装指定插件及其依赖',
  '  core / all                 生成纯内核或安装全部插件',
  '  apply 文件.json            应用 Tablay 导出的插件清单',
  '  update                     按现有选择原地更新',
  '  recover                    恢复中断的操作，保留备份供检查'
].join('\n')

function display(manager, result) {
  console.log('\n' + result.dir)
  console.log(result.installed ? '已安装 ' + (result.plugins.join('、') || '纯内核') : '尚未生成本地版本')
  if (result.inPlace) console.log(result.mode === 'in-place'
    ? '沿用原目录，常规构建将保留当前选择。'
    : '当前是标准发行版。确认应用后，常规构建将保留你的选择。')
  manager.catalog.forEach(({id, name, requires = [], about}, i) => {
    const mark = result.plugins.includes(id) ? '✓' : '·'
    const deps = requires.length ? '（依赖 ' + requires.join('、') + '）' : ''
    console.log(' ' + mark + ' ' + (i + 1) + '. ' + name + '  ' + id + deps + '  ' + (about || ''))
  })
}
function summary(manager, plan) {
  const names = ids => ids.map(id => {
    const plugin = manager.catalog.find(item => item.id === id)
    return plugin ? plugin.name + ' (' + id + ')' : id
  }).join('、')
  console.log('\n目标目录 ' + plan.dir)
  if (plan.inPlace) console.log('将沿用原扩展目录。以后常规构建也会保留此次选择。')
  if (!plan.installed) console.log('从其他目录切换可能改变扩展 ID。请先备份旧版设置，本工具不会迁移个人数据。')
  if (plan.added.length) console.log('将安装 ' + names(plan.added))
  if (plan.dependencies.length) console.log('自动补齐依赖 ' + names(plan.dependencies))
  if (plan.removed.length) console.log('将卸载 ' + names(plan.removed))
  console.log('完成后 ' + (names(plan.plugins) || '只保留纯内核'))
}
function finish(plan) {
  plan.commit()
  console.log('\n已生成 ' + plan.dir)
  const firefox = plan.browser === 'firefox'
  console.log('前往 ' + (firefox ? 'about:debugging#/runtime/this-firefox' : plan.browser + '://extensions/'))
  console.log(firefox ? '首次临时加载此目录中的 manifest.json。' : '首次请在开发者模式中加载此未打包目录。')
  console.log('已加载这个目录时，点击 Tablay 的「重新加载」，再打开新标签页。请勿移除扩展。')
}
function restore(manager, browser, inPlace) {
  const result = manager.run({browser, command:'recover', inPlace})
  console.log('已恢复，已将中断时的文件保留在 ' + result.saved)
}

async function menu(manager, dropped, inPlace = false, browser) {
  const rl = readline.createInterface({input: process.stdin, output: process.stdout, crlfDelay: Infinity})
  const lines = rl[Symbol.asyncIterator]()
  async function ask(prompt) {
    process.stdout.write(prompt)
    const line = await lines.next()
    return line.done ? null : line.value.trim()
  }
  try {
    console.log('Tablay 本地插件管理器')
    while (true) {
      if (!browser) {
        console.log('新安装或独立版    1 Edge（默认）  2 Chrome  3 Firefox    dist/installed/')
        console.log('沿用原目录        4 Edge          5 Chrome  6 Firefox    dist/')
        const choice = await ask('选择与浏览器已加载目录对应的编号，输入 0 退出 > ')
        if (choice === null || choice === '0') return
        if (choice && !/^[1-6]$/.test(choice)) continue
        const number = Number(choice || '1')
        inPlace = number > 3
        browser = browsers[(number - 1) % 3]
      }
      try {
        let command = 'apply', args = [dropped]
        if (!dropped) {
          let status
          try { status = manager.run({browser, inPlace, command: 'list'}) }
          catch (error) {
            console.error(error.message)
            const action = await ask('输入 9 切换目录，R 恢复中断的操作，或按回车退出\n> ')
            if (action === '9') { browser = null; continue }
            if (action?.toLowerCase() !== 'r') return
            restore(manager, browser, inPlace)
            continue
          }
          display(manager, status)
          console.log('\n1 安装   2 卸载   3 只安装指定项   4 应用 JSON 清单')
          console.log('5 纯内核   6 安装全部   7 原地更新   9 切换浏览器或目录   0 退出')
          const action = await ask('请选择操作编号 > ')
          if (action === null || action === '0') return
          if (action === '9') { browser = null; continue }
          if (!/^[1-7]$/.test(action)) continue
          command = ['install','uninstall','set','apply','core','all','update'][Number(action)-1]
          args = []
          if (command === 'apply') {
            const file = await ask('粘贴插件清单文件路径，回车取消 > ')
            if (!file) continue
            args = [file.replace(/^"(.*)"$/, '$1')]
          } else if (['install','uninstall','set'].includes(command)) {
            const names = await ask('输入插件编号或 ID，多个用空格分隔，回车取消 > ')
            if (!names) continue
            args = names.split(/[\s,，、]+/).map(token =>
              /^\d+$/.test(token) ? manager.catalog[Number(token)-1]?.id : token)
          }
        }
        const plan = manager.run({browser, inPlace, command, args, cascade: command === 'uninstall', preview: true})
        summary(manager, plan)
        const answer = await ask('确认应用？回车确认，输入 n 取消 > ')
        if (answer !== null && /^(?:y|yes|是)?$/i.test(answer)) finish(plan)
        else console.log('已取消')
        if (dropped) return
      } catch (error) {
        if (dropped) throw error
        console.error(error.message)
      }
    }
  } finally { rl.close() }
}

async function main(args) {
  if (args.includes('--help') || args.includes('-h')) return console.log(help)
  const inputBase = process.cwd(), root = path.resolve(__dirname, '..')
  process.chdir(root)
  const {buildProfile, listPlugins} = require('../build.cjs')
  const manager = createManager({root, buildProfile, listPlugins, inputBase})
  if (!args.length) return menu(manager)
  if (args[0] === '--menu' && args.length <= 2) return menu(manager, args[1] || process.env.TABLAY_JSON)
  let browser, cascade = false, inPlace = false, preview = false
  const positional = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--browser' && !browser && args[i+1]) browser = args[++i]
    else if (args[i] === '--cascade' && !cascade) cascade = true
    else if (args[i] === '--in-place' && !inPlace) inPlace = true
    else if (args[i] === '--preview' && !preview) preview = true
    else if (args[i].startsWith('-')) fail('选项有误，请查看 --help')
    else positional.push(args[i])
  }
  if (browser && !browsers.includes(browser)) fail('浏览器请选择 edge、chrome 或 firefox')
  const command = positional.shift()
  if (!command && !cascade && !preview) return menu(manager, undefined, inPlace, browser || 'edge')
  if (command === 'recover' && !positional.length && !cascade && !preview) return restore(manager, browser, inPlace)
  const plan = manager.run({browser, inPlace, command, args: positional, cascade, preview: true})
  if (command === 'list') display(manager, plan)
  else {
    summary(manager, plan)
    if (preview) console.log('仅预览，未写入文件')
    else finish(plan)
  }
}

if (require.main === module) main(process.argv.slice(2)).catch(error => {
  console.error('未能完成操作。' + error.message)
  process.exitCode = 1
})
