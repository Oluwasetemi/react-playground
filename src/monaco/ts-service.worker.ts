import ts from 'typescript'

interface FileState {
  version: number
  content: string
}

const files = new Map<string, FileState>()

const DEFAULT_JSX = ts.JsxEmit.ReactJSX
const DEFAULT_TARGET = ts.ScriptTarget.ESNext
const DEFAULT_STRICT = false

const options: ts.CompilerOptions = {
  target: DEFAULT_TARGET,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  jsx: DEFAULT_JSX,
  allowJs: true,
  checkJs: false,
  strict: DEFAULT_STRICT,
  esModuleInterop: true,
  skipLibCheck: true,
  allowImportingTsExtensions: true,
  resolveJsonModule: true,
  types: ['react', 'react-dom'],
}

const SERVICE_JSX_MAP: Record<string, ts.JsxEmit> = {
  none: ts.JsxEmit.None,
  preserve: ts.JsxEmit.Preserve,
  react: ts.JsxEmit.React,
  'react-native': ts.JsxEmit.ReactNative,
  'react-jsx': ts.JsxEmit.ReactJSX,
  'react-jsxdev': ts.JsxEmit.ReactJSXDev,
}

const SERVICE_TARGET_MAP: Record<string, ts.ScriptTarget> = {
  es3: ts.ScriptTarget.ES3,
  es5: ts.ScriptTarget.ES5,
  es2015: ts.ScriptTarget.ES2015,
  es2016: ts.ScriptTarget.ES2016,
  es2017: ts.ScriptTarget.ES2017,
  es2018: ts.ScriptTarget.ES2018,
  es2019: ts.ScriptTarget.ES2019,
  es2020: ts.ScriptTarget.ES2020,
  es2021: ts.ScriptTarget.ES2021,
  es2022: ts.ScriptTarget.ES2022,
  esnext: ts.ScriptTarget.ESNext,
}

const host: ts.LanguageServiceHost = {
  getCompilationSettings: () => options,
  getScriptFileNames: () => [...files.keys()],
  getScriptVersion: (name) => String(files.get(name)?.version ?? 0),
  getScriptSnapshot: (name) => {
    const content = files.get(name)?.content
    return content === undefined ? undefined : ts.ScriptSnapshot.fromString(content)
  },
  getCurrentDirectory: () => '/',
  getDefaultLibFileName: (o) => `file:///node_modules/typescript/lib/${ts.getDefaultLibFileName(o)}`,
  fileExists: (name) => files.has(name),
  readFile: (name) => files.get(name)?.content,
  directoryExists: (name) => {
    const prefix = name.endsWith('/') ? name : `${name}/`
    for (const key of files.keys()) {
      if (key.startsWith(prefix)) return true
    }
    return false
  },
  getDirectories: () => [],
  useCaseSensitiveFileNames: () => true,
  getNewLine: () => '\n',
}

let service: ts.LanguageService | null = null

function getTsService(): ts.LanguageService {
  if (!service) service = ts.createLanguageService(host, ts.createDocumentRegistry())
  return service
}

function resetTsService(): void {
  service?.dispose()
  service = null
}

function updateFile(fileName: string, content: string): void {
  const prev = files.get(fileName)
  if (prev && prev.content === content) return
  files.set(fileName, { version: (prev?.version ?? 0) + 1, content })
}

function setCompilerOptions(compilerOptions: Record<string, any>): void {
  const nextJsx = SERVICE_JSX_MAP[String(compilerOptions.jsx ?? '').toLowerCase()] ?? DEFAULT_JSX
  const nextTarget =
    SERVICE_TARGET_MAP[String(compilerOptions.target ?? '').toLowerCase()] ?? DEFAULT_TARGET
  const nextStrict =
    typeof compilerOptions.strict === 'boolean' ? compilerOptions.strict : DEFAULT_STRICT

  let changed = false
  if (nextJsx !== options.jsx) {
    options.jsx = nextJsx
    changed = true
  }
  if (nextTarget !== options.target) {
    options.target = nextTarget
    changed = true
  }
  if (nextStrict !== options.strict) {
    options.strict = nextStrict
    changed = true
  }
  if (changed) resetTsService()
}

const TS_CDN = 'https://cdn.jsdelivr.net/npm'
const LIB_CACHE_NAME = 'react-playground-ts-libs-v1'
const LIB_CONCURRENCY = 8
const loadedLibKeys = new Set<string>()
const inflightLibLoads = new Map<string, Promise<void>>()

async function fetchLibFile(version: string, base: string): Promise<string | null> {
  const url = `${TS_CDN}/typescript@${version}/lib/${base}`
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(LIB_CACHE_NAME)
      const hit = await cache.match(url)
      if (hit) return await hit.text()
      const res = await fetch(url)
      if (!res.ok) return null
      await cache.put(url, res.clone())
      return await res.text()
    } catch {
      // Fall back to direct fetch when Cache API is unavailable.
    }
  }
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    return await res.text()
  } catch {
    return null
  }
}

function ensureTsLibs(): Promise<void> {
  const v = ts.version
  const rootLib = ts.getDefaultLibFileName(options)
  const key = `${v}:${rootLib}`
  if (loadedLibKeys.has(key)) return Promise.resolve()
  const inflight = inflightLibLoads.get(key)
  if (inflight) return inflight

  const task = (async () => {
    const libDir = 'file:///node_modules/typescript/lib/'
    const seen = new Set<string>()
    let wave = [rootLib]
    let failed = false

    while (wave.length) {
      const batch = wave.filter((name) => {
        if (seen.has(name)) return false
        seen.add(name)
        return true
      })
      wave = []
      for (let i = 0; i < batch.length; i += LIB_CONCURRENCY) {
        const slice = batch.slice(i, i + LIB_CONCURRENCY)
        const results = await Promise.all(
          slice.map(async (base) => ({ base, content: await fetchLibFile(v, base) })),
        )
        for (const { base, content } of results) {
          if (content === null) {
            failed = true
            continue
          }
          files.set(libDir + base, { version: 1, content })
          const re = /<reference\s+(?:lib="([^"]+)"|path="([^"]+)")\s*\/>/g
          let m: RegExpExecArray | null
          while ((m = re.exec(content))) {
            if (m[1]) wave.push(`lib.${m[1]}.d.ts`)
            else if (m[2] && m[2].endsWith('.d.ts') && !m[2].startsWith('..')) wave.push(m[2])
          }
        }
      }
    }

    files.set('file:///wildcards.d.ts', {
      version: 1,
      content:
        `declare module '*.css' { const content: string; export default content }\n` +
        `declare module '*.svg' { const content: string; export default content }\n` +
        `declare module '*.png' { const content: string; export default content }\n` +
        `declare module '*.jpg' { const content: string; export default content }\n` +
        `declare module '*.jpeg' { const content: string; export default content }\n` +
        `declare module '*.gif' { const content: string; export default content }\n` +
        `declare module '*.webp' { const content: string; export default content }\n` +
        `declare module '*.avif' { const content: string; export default content }\n` +
        `declare module '*.ico' { const content: string; export default content }\n` +
        `declare module '*.bmp' { const content: string; export default content }\n`,
    })

    if (!failed) {
      loadedLibKeys.add(key)
    }
    resetTsService()
  })().finally(() => {
    inflightLibLoads.delete(key)
  })

  inflightLibLoads.set(key, task)
  return task
}

type WorkerMessage =
  | { type: 'updateFile'; fileName: string; content: string }
  | { type: 'removeFile'; fileName: string }
  | { type: 'removeFiles'; fileNames: string[] }
  | { type: 'setCompilerOptions'; compilerOptions: Record<string, any> }
  | { type: 'reset' }
  | { id: number; type: 'ensureLibs' }
  | {
      id: number
      type: 'getCompletions'
      fileName: string
      offset: number
      prefs: ts.GetCompletionsAtPositionOptions
    }
  | {
      id: number
      type: 'getCompletionDetails'
      fileName: string
      offset: number
      entryName: string
      source: string | undefined
      data: unknown
    }
  | { id: number; type: 'getDefinition'; fileName: string; offset: number }

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<WorkerMessage>) => void) | null
  postMessage: (message: unknown) => void
}

ctx.onmessage = (e: MessageEvent<WorkerMessage>) => {
  const msg = e.data
  switch (msg.type) {
    case 'updateFile':
      updateFile(msg.fileName, msg.content)
      return
    case 'removeFile':
      files.delete(msg.fileName)
      return
    case 'removeFiles':
      for (const name of msg.fileNames) files.delete(name)
      return
    case 'setCompilerOptions':
      setCompilerOptions(msg.compilerOptions)
      return
    case 'reset':
      resetTsService()
      return
    case 'ensureLibs':
      ensureTsLibs().then(
        () => ctx.postMessage({ id: msg.id, ok: true }),
        (err) => ctx.postMessage({ id: msg.id, ok: false, error: String(err?.message || err) }),
      )
      return
    case 'getCompletions':
      try {
        const result = getTsService().getCompletionsAtPosition(msg.fileName, msg.offset, msg.prefs)
        ctx.postMessage({ id: msg.id, ok: true, result })
      } catch (err: any) {
        ctx.postMessage({ id: msg.id, ok: false, error: String(err?.message || err) })
      }
      return
    case 'getCompletionDetails':
      try {
        const result = getTsService().getCompletionEntryDetails(
          msg.fileName,
          msg.offset,
          msg.entryName,
          ts.getDefaultFormatCodeSettings(),
          msg.source,
          {},
          msg.data as any,
        )
        ctx.postMessage({ id: msg.id, ok: true, result })
      } catch (err: any) {
        ctx.postMessage({ id: msg.id, ok: false, error: String(err?.message || err) })
      }
      return
    case 'getDefinition':
      try {
        const result = getTsService().getDefinitionAndBoundSpan(msg.fileName, msg.offset)
        ctx.postMessage({ id: msg.id, ok: true, result })
      } catch (err: any) {
        ctx.postMessage({ id: msg.id, ok: false, error: String(err?.message || err) })
      }
      return
  }
}
