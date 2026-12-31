import type { Monaco } from '@monaco-editor/react'
import type { ReplFile } from '../repl/store'
import { registerAutoImportProvider } from './autoImport'
import { removeTsFile, updateTsFile } from './tsService'

export type TypesStatus = 'idle' | 'loading' | 'ready' | 'error'

export function fileUri(filename: string): string {
  return `file:///${filename.replace(/^\/+/, '')}`
}

export function monacoLanguageFor(filename: string): string {
  const lower = filename.toLowerCase()
  if (lower.endsWith('.css')) return 'css'
  if (lower.endsWith('.json')) return 'json'
  if (lower.endsWith('.html')) return 'html'
  if (lower.endsWith('.svg') || lower.endsWith('.xml')) return 'xml'
  if (/\.(png|jpe?g|gif|webp|avif|ico|bmp)$/.test(lower)) return 'plaintext'
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'typescript'
  return 'javascript' // .js / .jsx
}

export function isTsFamily(filename: string): boolean {
  return /\.(js|jsx|ts|tsx|json)$/i.test(filename)
}

let compilerConfigured = false
let lastTsConfigJson = ''

/** Resolve the TS feature object across monaco versions. */
function tsFeature(monaco: Monaco): any {
  const m = monaco as any
  // monaco-editor >= 0.56 (modular build): top-level `typescript` export.
  // Older / CDN builds: legacy `languages.typescript` namespace.
  return m.typescript ?? m.languages?.typescript
}

/** Compiler options for both TS and JS defaults + eager model sync. Runs once. */
export function configureTypeScript(monaco: Monaco): void {
  if (compilerConfigured) return
  compilerConfigured = true

  const ts = tsFeature(monaco)
  if (!ts) {
    console.warn('[repl] monaco TypeScript services not found; IntelliSense disabled')
    return
  }
  const compilerOptions = {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution:
      (ts.ModuleResolutionKind as any).Bundler ?? ts.ModuleResolutionKind.NodeJs,
    jsx: ts.JsxEmit.ReactJSX,
    allowJs: true,
    checkJs: false,
    strict: false,
    esModuleInterop: true,
    skipLibCheck: true,
    allowImportingTsExtensions: true,
    resolveJsonModule: true,
    types: ['react', 'react-dom'],
    // NOTE: full filenames required — this monaco build does not resolve
    // shorthand lib names ('esnext', 'dom', …), leaving the program with
    // no libs at all (missing `document`, Symbol.iterator, …).
    lib: ['lib.esnext.full.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
  }

  ts.typescriptDefaults.setCompilerOptions(compilerOptions as any)
  ts.javascriptDefaults.setCompilerOptions(compilerOptions as any)

  // Include ALL open models in the TS program so relative imports
  // (./App.jsx, ./components/Button) resolve across files.
  ts.typescriptDefaults.setEagerModelSync(true)
  ts.javascriptDefaults.setEagerModelSync(true)

  // Wildcard for asset imports so they don't error in TS or JS files.
  // (Matches Vite's client types + transform.ts data-URL modules.)
  const wildcards =
    `declare module '*.css' { const content: string; export default content }\n` +
    `declare module '*.svg' { const content: string; export default content }\n` +
    `declare module '*.png' { const content: string; export default content }\n` +
    `declare module '*.jpg' { const content: string; export default content }\n` +
    `declare module '*.jpeg' { const content: string; export default content }\n` +
    `declare module '*.gif' { const content: string; export default content }\n` +
    `declare module '*.webp' { const content: string; export default content }\n` +
    `declare module '*.avif' { const content: string; export default content }\n` +
    `declare module '*.ico' { const content: string; export default content }\n` +
    `declare module '*.bmp' { const content: string; export default content }\n`
  ts.typescriptDefaults.addExtraLib(wildcards, 'file:///wildcards.d.ts')
  ts.javascriptDefaults.addExtraLib(wildcards, 'file:///wildcards.d.ts')

  // Auto-import (module-export) completions — monaco's built-in TS adapter
  // never requests them; our provider fills that gap (see autoImport.ts).
  registerAutoImportProvider(monaco)
}

const JSX_MAP: Record<string, number> = {
  none: 0,
  preserve: 1,
  react: 2,
  'react-native': 3,
  'react-jsx': 4,
  'react-jsxdev': 5,
}

const TARGET_MAP: Record<string, number> = {
  es3: 0,
  es5: 1,
  es2015: 2,
  es2016: 3,
  es2017: 4,
  es2018: 5,
  es2019: 6,
  es2020: 7,
  es2021: 8,
  es2022: 9,
  esnext: 99,
}

/**
 * Apply a subset of tsconfig compilerOptions (jsx, target, strict) to the
 * editor language services. Omitted or unknown values reset to defaults.
 */
export function applyTsConfigOptions(
  monaco: Monaco,
  compilerOptions: Record<string, any>,
): void {
  const ts = tsFeature(monaco)
  if (!ts) return
  const jsx = JSX_MAP[String(compilerOptions.jsx ?? '').toLowerCase()] ?? ts.JsxEmit.ReactJSX
  const target =
    TARGET_MAP[String(compilerOptions.target ?? '').toLowerCase()] ?? ts.ScriptTarget.ESNext
  const strict = typeof compilerOptions.strict === 'boolean' ? compilerOptions.strict : false
  const key = JSON.stringify({ jsx, target, strict })
  if (key === lastTsConfigJson) return
  lastTsConfigJson = key

  for (const defaults of [ts.typescriptDefaults, ts.javascriptDefaults]) {
    defaults.setCompilerOptions({ ...defaults.getCompilerOptions(), jsx, target, strict })
  }
}

/**
 * Mirror every project js/ts/json file into a Monaco model (same file:/// URI
 * the Editor uses) so cross-file imports, go-to-definition and
 * auto-imports work. The active file is owned by the Editor — skip it.
 */
export function syncProjectModels(
  monaco: Monaco,
  files: Record<string, ReplFile>,
  activeFilename: string,
  drafts?: Record<string, string>,
): void {
  const wanted = new Set<string>()
  for (const file of Object.values(files)) {
    if (!isTsFamily(file.filename)) continue
    const code = drafts?.[file.filename] ?? file.code
    const uriString = fileUri(file.filename)
    // The worker TS service (auto-imports) always needs every file,
    // including the active one owned by the Editor.
    updateTsFile(uriString, code)
    if (file.filename === activeFilename) continue
    const uri = monaco.Uri.parse(uriString)
    wanted.add(uri.toString())
    const existing = monaco.editor.getModel(uri)
    if (existing) {
      if (existing.getValue() !== code) existing.setValue(code)
    } else {
      monaco.editor.createModel(code, monacoLanguageFor(file.filename), uri)
    }
  }
  // Dispose models for deleted files (never the active one).
  const activeUri = monaco.Uri.parse(fileUri(activeFilename)).toString()
  for (const model of monaco.editor.getModels()) {
    const uri = model.uri
    if (uri.scheme !== 'file') continue
    if (uri.toString() === activeUri) continue
    if (uri.path.startsWith('/node_modules/')) continue
    if (!wanted.has(uri.toString())) {
      model.dispose()
      removeTsFile(uri.toString())
    }
  }
}

// ---------------------------------------------------------------------------
// React types from CDN (jsDelivr), registered as extra libs under
// file:///node_modules/... so the TS worker resolves bare 'react' imports.
// ---------------------------------------------------------------------------

const JSDELIVR = 'https://cdn.jsdelivr.net/npm'
const DATA_API = 'https://data.jsdelivr.com/v1/packages/npm'
const TYPES_CACHE_NAME = 'react-playground-types-v1'

async function cachedFetchText(url: string): Promise<string> {
  let cache: Cache | null = null
  if (typeof caches !== 'undefined') {
    try {
      cache = await caches.open(TYPES_CACHE_NAME)
      const hit = await cache.match(url)
      if (hit) return await hit.text()
    } catch {
      cache = null
    }
  }
  const res = await fetch(url)
  if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`)
  if (cache) {
    try {
      await cache.put(url, res.clone())
    } catch {
      // Quota/opaque-response failure — ignore.
    }
  }
  return res.text()
}

async function fetchJson(url: string): Promise<any> {
  return JSON.parse(await cachedFetchText(url))
}

async function fetchText(url: string): Promise<string> {
  return cachedFetchText(url)
}

function pickLatest(versions: string[], major: number): string | null {
  const semver = /^(\d+)\.(\d+)\.(\d+)(-.+)?$/
  const matching = versions
    .map((v) => ({ v, m: semver.exec(v) }))
    .filter(
      (x): x is { v: string; m: RegExpExecArray } =>
        !!x.m && Number(x.m[1]) === major && !x.m[4],
    )
    .sort((a, b) => {
      const pa = [Number(a.m[2]), Number(a.m[3])]
      const pb = [Number(b.m[2]), Number(b.m[3])]
      return pb[0] - pa[0] || pb[1] - pa[1]
    })
  return matching[0]?.v ?? null
}

async function resolvePkgVersion(pkg: string, major: number): Promise<string> {
  const data = await fetchJson(`${DATA_API}/${pkg}`)
  const versions: string[] = data.versions?.map((v: any) => v.version ?? v) ?? []
  const picked = pickLatest(versions, major)
  if (!picked) throw new Error(`no @types release for major ${major} (${pkg})`)
  return picked
}

export interface DtsFile {
  pkg: string
  path: string // e.g. /index.d.ts
  content: string
}

const DTS_CONCURRENCY = 8

async function fetchPkgDts(pkg: string, version: string): Promise<DtsFile[]> {
  const data = await fetchJson(`${DATA_API}/${pkg}@${version}?structure=flat`)
  const all: { name: string }[] = data.files ?? []
  const dts = all
    .map((f) => f.name)
    .filter((n) => n.endsWith('.d.ts') && !n.includes('/test') && !n.includes('__tests__'))
  const out: DtsFile[] = []
  for (let i = 0; i < dts.length; i += DTS_CONCURRENCY) {
    const batch = dts.slice(i, i + DTS_CONCURRENCY)
    await Promise.all(
      batch.map(async (name) => {
        try {
          const content = await fetchText(`${JSDELIVR}/${pkg}@${version}${name}`)
          out.push({ pkg, path: name, content })
        } catch {
          // skip individual failures (e.g. canary/experimental entry points)
        }
      }),
    )
  }
  return out
}

/**
 * Load @types/react + @types/react-dom (+csstype dep) for the given React
 * major version. Returns disposables; safe to call again on version change
 * after disposing the previous set.
 */
export async function loadReactTypes(
  monaco: Monaco,
  reactVersion: string | null,
  signal: { cancelled: boolean },
): Promise<{ dispose: () => void; files: DtsFile[] }> {
  const major = Number((reactVersion || '19').split('.')[0]) || 19
  const disposables: { dispose(): void }[] = []
  const empty = { dispose: () => {}, files: [] as DtsFile[] }

  // Resolve all three package versions in parallel (was 2 serial phases).
  const [reactT, reactDomT, csstypeList] = await Promise.all([
    resolvePkgVersion('@types/react', major),
    resolvePkgVersion('@types/react-dom', major),
    fetchJson(`${DATA_API}/csstype`).catch(() => null),
  ])
  if (signal.cancelled) return empty

  // csstype is a runtime dep of @types/react (real package with index.d.ts)
  let csstypeV = '3.1.3'
  if (csstypeList) {
    const versions: string[] = csstypeList.versions?.map((v: any) => v.version ?? v) ?? []
    csstypeV = pickLatest(versions, 3) ?? csstypeV
  }

  // Fetch all .d.ts payloads + csstype in parallel (was 2 serial phases).
  const [reactFiles, reactDomFiles, csstypeContent] = await Promise.all([
    fetchPkgDts('@types/react', reactT),
    fetchPkgDts('@types/react-dom', reactDomT),
    fetchText(`${JSDELIVR}/csstype@${csstypeV}/index.d.ts`).catch(() => null),
  ])
  if (signal.cancelled) return empty

  const allFiles = [...reactFiles, ...reactDomFiles]
  const ts = tsFeature(monaco)
  if (!ts) throw new Error('monaco TypeScript services not found')
  for (const f of allFiles) {
    disposables.push(
      ts.typescriptDefaults.addExtraLib(
        f.content,
        `file:///node_modules/${f.pkg}${f.path}`,
      ),
    )
    disposables.push(
      ts.javascriptDefaults.addExtraLib(
        f.content,
        `file:///node_modules/${f.pkg}${f.path}`,
      ),
    )
  }
  if (csstypeContent) {
    allFiles.push({ pkg: 'csstype', path: '/index.d.ts', content: csstypeContent })
    disposables.push(
      ts.typescriptDefaults.addExtraLib(csstypeContent, 'file:///node_modules/csstype/index.d.ts'),
    )
    disposables.push(
      ts.javascriptDefaults.addExtraLib(csstypeContent, 'file:///node_modules/csstype/index.d.ts'),
    )
  }
  return { dispose: () => disposables.forEach((d) => d.dispose()), files: allFiles }
}
