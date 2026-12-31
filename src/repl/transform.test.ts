import assert from 'node:assert/strict'
import { before, describe, it } from 'node:test'
import Babel from '@babel/standalone'
import { compileFile, resolveRelativeImport, rewriteImports } from './transform.ts'

before(() => {
  ;(globalThis as any).Babel = Babel
})

describe('compileFile', () => {
  it('compiles generic arrow functions in .ts files', () => {
    const res = compileFile('src/utils.ts', 'export const id = <T>(x: T): T => x;\n')
    assert.deepEqual(res.errors, [])
    assert.ok(res.js.includes('export const id = x => x;'))
  })

  it('compiles JSX in .tsx files', () => {
    const res = compileFile('src/App.tsx', 'export default function App() { return <div>Hi</div>; }\n')
    assert.deepEqual(res.errors, [])
    assert.ok(res.js.includes('jsx'))
  })

  it('handles uppercase asset extensions and reports invalid JSON', () => {
    const img = compileFile('src/assets/HERO.PNG', 'QUJD')
    assert.deepEqual(img.errors, [])
    assert.equal(img.js, 'export default "data:image/png;base64,QUJD"')

    const badJson = compileFile('src/data.json', '{bad}')
    assert.equal(badJson.errors.length, 1)
  })
})

describe('resolveRelativeImport', () => {
  const files = [
    'src/main.tsx',
    'src/App.tsx',
    'src/sub/index.tsx',
    'src/shared/utils.ts',
    'src/assets/pic.jpeg',
    'src/assets/icon.ico',
  ]

  it('resolves index.tsx, parent paths, image assets, and query strings', () => {
    assert.equal(resolveRelativeImport('src/main.tsx', './sub', files), 'src/sub/index.tsx')
    assert.equal(resolveRelativeImport('src/sub/index.tsx', '../shared/utils', files), 'src/shared/utils.ts')
    assert.equal(resolveRelativeImport('src/App.tsx', './assets/pic.jpeg', files), 'src/assets/pic.jpeg')
    assert.equal(resolveRelativeImport('src/App.tsx', './assets/icon.ico?raw', files), 'src/assets/icon.ico')
    assert.equal(resolveRelativeImport('src/main.tsx', 'react', files), null)
  })
})

describe('rewriteImports', () => {
  const files = [
    'src/main.tsx',
    'src/App.tsx',
    'src/sub/index.tsx',
    'src/shared/utils.ts',
    'src/setup.ts',
    'src/Lazy.tsx',
  ]
  const map = ({ resolved, isCss }: { resolved: string | null; isCss: boolean }) =>
    isCss ? '@__repl__/__css__' : resolved ? `@__repl__/${resolved}` : null

  it('rewrites static, re-export, side-effect, CSS, and dynamic imports', () => {
    const src = [
      "import App from './App';",
      "import './App.css';",
      'import css from "./styles.css";',
      "import './setup';",
      "export { a } from './sub';",
      "const Lazy = () => import('./Lazy');",
    ].join('\n')

    assert.equal(
      rewriteImports(src, 'src/main.tsx', files, map),
      [
        'import App from "@__repl__/src/App.tsx";',
        'import "@__repl__/__css__";',
        'import css from "@__repl__/__css__";',
        'import "@__repl__/src/setup.ts";',
        'export { a } from "@__repl__/src/sub/index.tsx";',
        'const Lazy = () => import("@__repl__/src/Lazy.tsx");',
      ].join('\n'),
    )
  })

  it('skips strings, template literals, comments, member access, and import.meta', () => {
    const src = [
      'const s = "import \'./App\'; from \'./Lazy\';";',
      "const t = `export * from './App';`;",
      "// import './App';",
      "/* export { x } from './Lazy'; */",
      "obj.from('./App'); obj.import('./Lazy');",
      'console.log(import.meta.url);',
    ].join('\n')

    assert.equal(rewriteImports(src, 'src/main.tsx', files, map), src)
  })
})
