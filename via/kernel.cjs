'use strict'
// Bundle exactly the scripts and styles referenced by the standalone page.
// Keep the same order and head/body boundaries in HTML and in the script.
const fs = require('node:fs')
const path = require('node:path')
const { basicEngines, commonSource, settingsSource } = require('../kernel/build.cjs')
const root = path.dirname(__dirname)
const read = file => fs.readFileSync(path.join(root, file), 'utf8')

function image(file) {
  const type = file.endsWith('.svg') ? 'svg+xml' : 'png'
  const bytes = fs.readFileSync(path.join(root, 'assets', file))
  return 'data:image/' + type + ';base64,' + bytes.toString('base64')
}

module.exports = function kernelPage(version) {
  const marks = {}
  for (const file of fs.readdirSync(path.join(root, 'assets/wordmarks'))) {
    if (/^[a-z0-9]+\.(svg|png)$/.test(file)) marks[file.split('.')[0]] = image('wordmarks/' + file)
  }
  function source(file) {
    if (file === 'platform.js')
      return 'const ViaWordmarks=' + JSON.stringify(marks) + '\n' + read('via/kernel-platform.js')
    if (file === 'basic.js') return 'const BASIC=' + JSON.stringify(basicEngines())
    const body = read('kernel/' + file)
    return file === 'common.js' ? commonSource(body) : body
  }

  const head = [], scripts = [], markup = []
  let section = head
  for (const line of read('kernel/index.html').split(/\r?\n/)) {
    const script = line.match(/^<script src="([\w-]+\.js)"><\/script>$/)
    const sheet = line.match(/^<link rel="stylesheet" href="([\w-]+\.css)">$/)
    if (script) section.push(source(script[1]))
    else if (sheet) {
      const css = read('kernel/' + sheet[1])
      markup.push('<style>', sheet[1] === 'studio.css' ? settingsSource(css) : css, '</style>')
    }
    else if (line === '</head>') {
      markup.push('{{head}}', line)
      section = scripts
    } else if (line === '</body></html>') markup.push('{{scripts}}', line)
    else if (!line.startsWith('<button id="cornerSettings"')) markup.push(line)
  }
  const shell = markup.join('\n')
    .replaceAll('{{version}}', version)
    .replaceAll('{{name}}', 'Tablay · Via')
    .replaceAll('{{edition}}', 'via')
    .replace('<meta charset="utf-8">', '<meta charset="utf-8"><meta name="referrer" content="no-referrer">')
    .replace('href="Tablay-Original.svg"', 'href="' + image('Tablay-Original.svg') + '"')
  if (!head.length || !scripts.length || !shell.includes('{{head}}') || !shell.includes('{{scripts}}') ||
      /<script\b|<link rel="stylesheet"/.test(shell)) throw Error('Invalid standalone template')
  return { shell, header: head.join('\n;\n'), app: scripts.join('\n;\n') }
}
