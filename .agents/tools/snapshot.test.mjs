// Exercise the shipping serializer and merge logic with synthetic data only.
import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import * as fc from 'fast-check'
import records from '../../kernel/config-records.js'
import core from '../../src/core.js'
import makeIndex from '../../src/config-index.js'
import makeSnapshot from '../../src/webdav-snapshot.js'

const index = makeIndex(records)
const snapshot = makeSnapshot(index)
const options = {seed: 9101, numRuns: 16}
const label = fc.oneof(fc.string({maxLength: 40}), fc.constantFrom('', '工程 📂', 'a\nb', 'e\u0301', '中文 / 日本語'))
const desktop = fc.array(label, {maxLength: 12}).map(names =>
  JSON.stringify({groups: names.map((name, i) => ({id: 'g' + i, name}))}))
// Model records as produced by JSON.parse, including Object.prototype.
const record = fields => fc.record(fields, {noNullPrototype: true})
const config = record({
  schemaVersion: fc.constant(1),
  paperBackup: fc.constant({version: 1, kind: 'preset'}),
  motion: fc.boolean(),
  layout: fc.constant('tiles'),
  pages: fc.array(record({name: label}), {maxLength: 6}),
  desktopData: record({tiles: desktop, phone: desktop}),
  davBooks: fc.array(label, {maxLength: 4}).map(names => names.map((name, i) => ({
    id: 'book-' + i.toString(16).padStart(64, '0'), name, layouts: ['tiles'], skipped: 0, time: i, globalSearch: false
  })))
})
const pack = data => snapshot.pack(data, new Map())

test('file backups preserve portable data and detect an edited setting', async () => {
  await fc.assert(fc.asyncProperty(config, async ({davBooks, ...doc}) => {
    const file = JSON.parse(await records.backup({...doc, bg: 'blob:local', installTokens: {}},
      core.backupText, index.partition))
    assert.equal(await records.inspect(file), 'verified')
    assert.deepEqual(records.content(file), doc)
    assert(!Object.hasOwn(file, 'bg') && !Object.hasOwn(file, 'installTokens'))
    file.motion = !doc.motion
    assert.equal(await records.inspect(file), 'mismatch')
  }), options)
})

test('portable records round-trip and reject a missing partition', async () => {
  await fc.assert(fc.asyncProperty(config, fc.nat(), async (doc, pick) => {
    const saved = await pack({...doc, installTokens: {test: 'local-only'}, bg: 'blob:local'})
    const back = await snapshot.unpack(saved)
    assert.deepEqual(back, doc)
    assert(snapshot.same(saved.data.index, (await pack(back)).data.index))
    const keys = [...saved.assets.keys()]
    saved.assets.delete(keys[pick % keys.length])
    await assert.rejects(snapshot.unpack(saved), /缺少配置分区/)
  }), options)
})

test('merge independent edits, recognize convergence, flag competing tile edits', async () => {
  await fc.assert(fc.asyncProperty(config, label, async (doc, name) => {
    const before = await pack(doc)
    const basis = snapshot.basis('r1', before, before)
    const edit = suffix => ({...doc, desktopData: {...doc.desktopData,
      tiles: JSON.stringify({groups: [{id: 'new', name: name + suffix}]})}})
    const local = await pack(edit('A'))
    const remote = await pack({...doc, motion: !doc.motion})
    const result = snapshot.resolve(basis, local, remote)
    assert.deepEqual(result.conflicts, [])
    assert.deepEqual(await snapshot.unpack(result.merged), {...edit('A'), motion: !doc.motion})
    const same = snapshot.resolve(basis, local, await pack(edit('A')))
    assert.deepEqual(same.conflicts, [])
    assert.deepEqual(await snapshot.unpack(same.merged), edit('A'))
    const conflict = snapshot.resolve(basis, local, await pack(edit('B')))
    assert.deepEqual(conflict.conflicts, ['workspace'])
    assert.equal(conflict.merged, undefined)
  }), options)
})
