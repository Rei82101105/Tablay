'use strict'

// A single local session belongs to the WPF window. Keep the checked plan in
// memory until confirmation, then commit that exact plan through the manager.
const path = require('node:path')
const readline = require('node:readline')
const {createManager} = require('./plugin-manager.cjs')

function createSession(options) {
  const manager = createManager(options)
  const catalog = manager.catalog.map(({id, name, about, requires}) =>
    ({id, name, about:about || '', requires:requires || []}))
  let pending, serial = 0

  function describe(plan, preview = false) {
    const {browser, dir, inPlace, installed, plugins} = plan
    const added = preview ? plan.added : []
    const removed = preview ? plan.removed : []
    const current = preview ? plugins.filter(id=>!added.includes(id)).concat(removed) : plugins
    return {
      ok:true, browser, dir, inPlace, installed, plugins, current, added, removed,
      dependencies:preview ? plan.dependencies : [], revision:preview ? serial : null
    }
  }

  return function request(input) {
    const previous = pending
    pending = undefined
    try {
      if (input?.action === 'catalog') return {ok:true, catalog}
      if (input?.action === 'commit') {
        if (!previous || input.revision !== serial) throw Error('预览已过期，请重新核对选择。')
        return describe(previous.commit())
      }
      const {browser, inPlace} = input
      if (!['edge','chrome','firefox'].includes(browser) || typeof inPlace !== 'boolean')
        throw Error('请选择浏览器和安装位置。')
      const target = {browser, inPlace, preview:true}
      if (input.action === 'status') return describe(manager.run({...target, command:'list'}))
      if (input.action !== 'preview') throw Error('不支持此操作。')
      if (typeof input.file === 'string' && input.plugins === undefined) {
        pending = manager.run({...target, command:'apply', args:[input.file]})
      } else if (Array.isArray(input.plugins) && input.file === undefined) {
        pending = manager.run({...target, command:input.plugins.length ? 'set' : 'core', args:input.plugins})
      } else throw Error('请选择插件，或导入一个本地 JSON 文件。')
      ++serial
      return describe(pending,true)
    } catch (error) {
      return {ok:false, error:error.message}
    }
  }
}

module.exports = {createSession}

if (require.main === module) {
  const root = path.resolve(__dirname,'..')
  const request = createSession({root, ...require('../build.cjs')})
  const lines = readline.createInterface({input:process.stdin, crlfDelay:Infinity})
  lines.on('line', line => {
    let input
    try { input = JSON.parse(line) } catch { /* A malformed request invalidates the previous plan. */ }
    process.stdout.write(JSON.stringify(request(input)) + '\n')
  })
}
