import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  buildReactImportMap,
  DEFAULT_REACT_VERSION,
  isValidSemver,
  mergeImportMap,
} from './importMap.ts'

describe('isValidSemver', () => {
  it('accepts standard and prerelease versions and rejects URL injection', () => {
    assert.equal(isValidSemver('19.3.0'), true)
    assert.equal(isValidSemver('19.0.0-rc.1'), true)
    assert.equal(isValidSemver('19.0.0/../../evil'), false)
    assert.equal(isValidSemver(19), false)
  })
})

describe('buildReactImportMap', () => {
  it('falls back to DEFAULT_REACT_VERSION for invalid versions', () => {
    const map = buildReactImportMap('19.0.0/evil', false)
    assert.equal(map.imports?.react, `https://esm.sh/react@${DEFAULT_REACT_VERSION}?dev`)
  })

  it('includes dev/prod suffix for jsx-runtime, jsx-dev-runtime, client, and server', () => {
    const dev = buildReactImportMap('19.3.0', false)
    const prod = buildReactImportMap('19.3.0', true)
    for (const key of [
      'react',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      'react-dom',
      'react-dom/client',
      'react-dom/server',
    ]) {
      assert.ok(dev.imports?.[key]?.endsWith('?dev'), `${key} missing ?dev`)
      assert.ok(prod.imports?.[key]?.endsWith('?prod'), `${key} missing ?prod`)
    }
  })
})

describe('mergeImportMap', () => {
  it('deep-merges scopes without dropping earlier entries', () => {
    const merged = mergeImportMap(
      { imports: { a: '1' }, scopes: { '/s/': { x: '1', y: '2' } } },
      { imports: { b: '2' }, scopes: { '/s/': { y: '3', z: '4' }, '/t/': { k: '5' } } },
    )
    assert.deepEqual(merged.imports, { a: '1', b: '2' })
    assert.deepEqual(merged.scopes, {
      '/s/': { x: '1', y: '3', z: '4' },
      '/t/': { k: '5' },
    })
  })
})
