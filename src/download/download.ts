import { saveAs } from 'file-saver'
import type { ReplStore } from '../repl/store'
import { DEFAULT_REACT_VERSION } from '../repl/importMap'
import { BINARY_ASSET_RE } from '../repl/transform'
import { stripSrcPrefix } from '../repl/utils'

import indexHtml from './template/index.html?raw'
import pkgJson from './template/package.json?raw'
import viteConfig from './template/vite.config.ts?raw'
import tsconfig from './template/tsconfig.json?raw'
import readme from './template/README.md?raw'

export async function downloadProject(store: ReplStore) {
  if (!confirm('Download project files?')) return
  try {
    const { default: JSZip } = await import('jszip')
    const zip = new JSZip()
    const reactVersion = store.reactVersion || DEFAULT_REACT_VERSION
    const major = reactVersion.split('.')[0] || '19'
    const pkg = JSON.parse(pkgJson.replaceAll('__REACT_VERSION__', reactVersion))
    pkg.devDependencies['@types/react'] = `^${major}.0.0`
    pkg.devDependencies['@types/react-dom'] = `^${major}.0.0`

    // base project structure (mirrors create-vite react-ts)
    zip.file('index.html', indexHtml)
    zip.file('package.json', `${JSON.stringify(pkg, null, 2)}\n`)
    zip.file('vite.config.ts', viteConfig)
    zip.file('tsconfig.json', tsconfig)
    zip.file('README.md', readme)

    // user files
    for (const [filename, file] of Object.entries(store.files)) {
      if (
        filename === 'import-map.json' ||
        filename === 'src/import-map.json' ||
        filename === 'src/tsconfig.json'
      ) {
        continue
      }
      const dest = filename.startsWith('src/') ? filename : `src/${stripSrcPrefix(filename)}`
      if (dest === 'src/assets/icons.svg') {
        // Exported App.tsx references `/icons.svg#...` from Vite's public dir.
        zip.file('public/icons.svg', file.code)
        continue
      }
      if (dest === 'src/assets/vite.svg') {
        // Exported index.html references `/vite.svg` as favicon while App.tsx
        // also imports `./assets/vite.svg`.
        zip.file('public/vite.svg', file.code)
      }
      if (BINARY_ASSET_RE.test(filename)) {
        // Stored as raw base64 in the playground; write real binary on export.
        const raw = file.code.startsWith('data:')
          ? file.code.slice(file.code.indexOf(',') + 1)
          : file.code.trim()
        zip.file(dest, raw, { base64: true })
        continue
      }
      zip.file(dest, file.code)
    }
    const blob = await zip.generateAsync({ type: 'blob' })
    saveAs(blob, 'react-project.zip')
  } catch (e) {
    console.error('[react-playground] Export failed:', e)
    alert(`Failed to export project: ${e instanceof Error ? e.message : String(e)}`)
  }
}
