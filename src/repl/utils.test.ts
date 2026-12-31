import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { addSrcPrefix, atou, stripSrcPrefix, utoa } from './utils.ts'

describe('utoa / atou', () => {
  it('round-trips ASCII and Unicode strings', () => {
    const sample = '{"src/App.tsx":"export default () => <div>héllo 🚀</div>"}'
    const encoded = utoa(sample)
    assert.ok(!/[+/=]/.test(encoded))
    assert.equal(atou(encoded), sample)
  })

  it('handles payloads over 300 KB without overflowing the call stack', () => {
    const big = 'hello 🚀 world '.repeat(20_000)
    assert.ok(new TextEncoder().encode(big).length > 300_000)
    assert.equal(atou(utoa(big)), big)
  })
})

describe('addSrcPrefix / stripSrcPrefix', () => {
  it('normalizes bare, dotted, leading-slash, and config paths consistently', () => {
    assert.equal(addSrcPrefix('import-map.json'), 'src/import-map.json')
    assert.equal(addSrcPrefix('./App.tsx'), 'src/App.tsx')
    assert.equal(addSrcPrefix('/src/App.tsx'), 'src/App.tsx')
    assert.equal(addSrcPrefix('src/App.tsx'), 'src/App.tsx')
    assert.equal(addSrcPrefix(''), '')
    assert.equal(stripSrcPrefix('src/App.tsx'), 'App.tsx')
  })
})
