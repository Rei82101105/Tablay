// Run from a clean checkout without npm install or network access.
import {strict as assert} from 'node:assert'
import {createHash} from 'node:crypto'
import {readdirSync, readFileSync, statSync} from 'node:fs'
import {basename, join, relative, sep} from 'node:path'
import {fileURLToPath} from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const sources = JSON.parse(readFileSync(join(root, 'sources.json'), 'utf8'))
const names = new Set()
let count = 0
for (const source of sources) {
  assert.match(source.ref, /^[0-9a-f]{40}$/)
  for (const license of source.licenses) {
    assert.ok(statSync(join(root, 'licenses', license)).size, license)
  }
  for (const skill of source.skills) {
    const name = basename(skill.path)
    assert(!names.has(name), 'Duplicate skill: ' + name)
    names.add(name)
    const dir = join(root, 'skills', name)
    const header = readFileSync(join(dir, 'SKILL.md'), 'utf8').split(/^---\s*$/m)[1]
    assert.equal(header?.match(/^name: (.+)$/m)?.[1], name)
    assert.match(header, /^description: .+/m)
    const files = readdirSync(dir, {recursive: true, withFileTypes: true})
      .filter(entry => !entry.isDirectory())
      .map(entry => {
        assert(entry.isFile(), entry.name)
        return relative(dir, join(entry.parentPath, entry.name)).split(sep).join('/')
      }).sort()
    assert.equal(files.length, skill.files, name)
    // Hash the path and content of each text file, independent of checkout EOLs.
    const hash = createHash('sha256')
    for (const file of files) {
      const text = readFileSync(join(dir, file), 'utf8').replaceAll('\r\n', '\n')
      hash.update(file + '\0').update(createHash('sha256').update(text).digest())
    }
    assert.equal(hash.digest('hex'), skill.sha256, name)
    count += files.length
  }
}
console.log('Verified %d skills and %d files from %d repositories.', names.size, count, sources.length)
