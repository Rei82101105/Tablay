const test = require('node:test')
const assert = require('node:assert/strict')
const Full = require('../src/core')
const Lite = require('../kernel/core')

test('a hidden words tab in a legacy profile disables suggestions in every edition', () => {
  for (const flag of [true, false, undefined]) {
    const original = {...Full.initial(), basicSuggestions:flag, hiddenTabs:['engines','words'], omni:false}
    const full = Full.validate(original, {})
    const lite = Lite.validate(original)
    for (const restored of [full, lite, Full.validate(Lite.exportConfig(lite), {})]) {
      assert.equal(restored.basicSuggestions, false)
      assert.equal(restored.engine, 'browser')
    }
    assert.deepEqual(full.hiddenTabs, ['engines'])
    assert.deepEqual(original.hiddenTabs, ['engines','words'])
    // Once explicitly switched on, an old opaque Full field cannot turn it back off.
    lite.basicSuggestions = true
    const enabled = Full.validate(Lite.exportConfig(lite), {})
    assert.equal(enabled.basicSuggestions, true)
    assert.deepEqual(enabled.hiddenTabs, ['engines'])
  }
})

test('disabling or removing extra tabs alone keeps the chosen suggestion source', () => {
  const saved = {...Full.initial(), hiddenTabs:['engines','groups'], omni:false}
  Full.setInstalled(saved, 'omni', false)
  for (const config of [Full.validate(saved, {}), Lite.validate(saved)]) {
    assert.equal(config.basicSuggestions, true)
    assert.equal(config.suggestSource, 'bing')
  }
})
