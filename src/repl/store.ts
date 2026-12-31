import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { atou, utoa, addSrcPrefix, stripSrcPrefix } from './utils'
import { defaultFiles, newFileTemplate } from './template'
import { buildReactImportMap, isValidSemver, mergeImportMap, type ImportMap } from './importMap'
import { compileFile } from './transform'

export class ReplFile {
  compiledJs = ''
  compiledCss = ''
  compileErrors: string[] = []
  constructor(
    public filename: string,
    public code = '',
    public hidden = false,
  ) {}
  get language(): string {
    const lower = this.filename.toLowerCase()
    if (lower.endsWith('.css')) return 'css'
    if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'typescript'
    if (lower.endsWith('.json')) return 'json'
    if (lower.endsWith('.html')) return 'html'
    return 'javascript'
  }
}

export interface ReplState {
  files: Record<string, ReplFile>
  activeFilename: string
  mainFile: string
  reactVersion: string | null
  productionMode: boolean
  errors: string[]
}

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

export const IMPORT_MAP_FILE = 'src/import-map.json'
const DEFAULT_IMPORT_MAP = `{
  "imports": {}
}
`

export const TSCONFIG_FILE = 'src/tsconfig.json'
const DEFAULT_TSCONFIG = `{
  "compilerOptions": {
    "jsx": "react-jsx",
    "target": "ESNext",
    "strict": false,
    "allowJs": true,
    "moduleResolution": "bundler"
  }
}
`

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isValidFilename(filename: string): boolean {
  if (!filename || filename.endsWith('/')) return false
  if (filename.includes('\\') || /[\u0000-\u001f\u007f]/.test(filename)) return false
  const parts = filename.split('/')
  return parts.every((seg) => seg.length > 0 && seg !== '.' && seg !== '..' && !UNSAFE_KEYS.has(seg))
}

function templateForFile(filename: string): string {
  const lower = filename.toLowerCase()
  if (lower.endsWith('.css')) return '/* Add styles here */\n'
  if (lower.endsWith('.json')) return '{}\n'
  if (lower.endsWith('.html')) return '<div></div>\n'
  if (lower.endsWith('.svg')) {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"></svg>\n'
  }
  if (lower.endsWith('.ts')) return 'export {}\n'
  return newFileTemplate
}

function createCompiledFile(filename: string, code: string, hidden = false): ReplFile {
  const file = new ReplFile(filename, code, hidden)
  if (filename !== IMPORT_MAP_FILE && filename !== TSCONFIG_FILE) {
    const r = compileFile(filename, code)
    file.compiledJs = r.js
    file.compiledCss = r.css
    file.compileErrors = r.errors
  }
  return file
}

function filesToSerializable(files: Record<string, ReplFile>) {
  const out: Record<string, string> = {}
  for (const [filename, file] of Object.entries(files)) {
    if (file.hidden) continue
    out[stripSrcPrefix(filename)] = file.code
  }
  return out
}

function createFiles(record: Record<string, string>): Record<string, ReplFile> {
  const files: Record<string, ReplFile> = {}
  for (const [name, code] of Object.entries(record)) {
    const filename = addSrcPrefix(name)
    if (!isValidFilename(filename)) continue
    files[filename] = createCompiledFile(filename, code)
  }
  ensureImportMapFile(files)
  ensureTsConfigFile(files)
  return files
}

/** Config files are always present (created on init, protected from delete). */
function ensureImportMapFile(files: Record<string, ReplFile>): void {
  if (!files[IMPORT_MAP_FILE]) {
    files[IMPORT_MAP_FILE] = createCompiledFile(IMPORT_MAP_FILE, DEFAULT_IMPORT_MAP)
  }
}

function ensureTsConfigFile(files: Record<string, ReplFile>): void {
  if (!files[TSCONFIG_FILE]) {
    files[TSCONFIG_FILE] = createCompiledFile(TSCONFIG_FILE, DEFAULT_TSCONFIG)
  }
}

function validateImportMap(raw: string): { map: ImportMap; error: string | null } {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (e: any) {
    return { map: {}, error: `Syntax error in import-map.json: ${e?.message || e}` }
  }
  if (!isPlainObject(parsed)) {
    return { map: {}, error: 'Invalid import-map.json: root must be a JSON object.' }
  }
  const map: ImportMap = {}
  if (parsed.imports !== undefined) {
    if (!isPlainObject(parsed.imports)) {
      return { map: {}, error: 'Invalid import-map.json: "imports" must be an object.' }
    }
    const imports: Record<string, string> = {}
    for (const [k, v] of Object.entries(parsed.imports)) {
      if (typeof v !== 'string') {
        return {
          map: {},
          error: `Invalid import-map.json: import "${k}" must map to a string URL.`,
        }
      }
      imports[k] = v
    }
    map.imports = imports
  }
  if (parsed.scopes !== undefined) {
    if (!isPlainObject(parsed.scopes)) {
      return { map: {}, error: 'Invalid import-map.json: "scopes" must be an object.' }
    }
    const scopes: Record<string, Record<string, string>> = {}
    for (const [scopeKey, scopeVal] of Object.entries(parsed.scopes)) {
      if (!isPlainObject(scopeVal)) {
        return {
          map: {},
          error: `Invalid import-map.json: scope "${scopeKey}" must be an object.`,
        }
      }
      const inner: Record<string, string> = {}
      for (const [k, v] of Object.entries(scopeVal)) {
        if (typeof v !== 'string') {
          return {
            map: {},
            error: `Invalid import-map.json: scope "${scopeKey}" entry "${k}" must be a string URL.`,
          }
        }
        inner[k] = v
      }
      scopes[scopeKey] = inner
    }
    map.scopes = scopes
  }
  return { map, error: null }
}

function deserializeHash(hash: string): {
  files: Record<string, ReplFile>
  reactVersion: string | null
  productionMode: boolean
} {
  let productionMode = false
  let h = hash.replace(/^#/, '')
  if (h.startsWith('__DEV__')) {
    h = h.slice(7)
    productionMode = false
  }
  if (h.startsWith('__PROD__')) {
    h = h.slice(8)
    productionMode = true
  }
  try {
    const saved: unknown = JSON.parse(atou(h))
    if (!isPlainObject(saved)) throw new Error('Invalid hash payload')
    let reactVersion: string | null = null
    const record: Record<string, string> = {}
    for (const k of Object.keys(saved)) {
      if (UNSAFE_KEYS.has(k)) continue
      const val = saved[k]
      if (k === '_rversion') {
        if (isValidSemver(val)) reactVersion = val
      } else if (typeof val === 'string') {
        const normalized = addSrcPrefix(k)
        if (isValidFilename(normalized)) record[normalized] = val
      }
    }
    if (Object.keys(record).length === 0) {
      return { files: createFiles(defaultFiles), reactVersion, productionMode }
    }
    const files = createFiles(record)
    return { files, reactVersion, productionMode }
  } catch {
    const files = createFiles(defaultFiles)
    return { files, reactVersion: null, productionMode }
  }
}

export function useReplStore(initialHash: string) {
  const [{ files: initialFiles, reactVersion: initialVersion, productionMode: initialProd }] =
    useState(() =>
      initialHash
        ? deserializeHash(initialHash)
        : { files: createFiles(defaultFiles), reactVersion: null, productionMode: false },
    )

  const [files, setFiles] = useState<Record<string, ReplFile>>(initialFiles)
  const filesRef = useRef(files)
  useEffect(() => {
    filesRef.current = files
  }, [files])
  const [mainFile, setMainFile] = useState('src/main.tsx')
  const [activeFilename, setActiveFilename] = useState(
    initialFiles['src/main.tsx'] ? 'src/main.tsx' : Object.keys(initialFiles)[0],
  )
  const [reactVersion, setReactVersion] = useState<string | null>(initialVersion)
  const [productionMode, setProductionMode] = useState(initialProd)
  const [outputMode, setOutputMode] = useState<'preview' | 'js' | 'css' | 'ssr output' | 'importmap'>(
    'preview',
  )

  const importMapCode = (files[IMPORT_MAP_FILE] || files['import-map.json'])?.code
  const importMapCheck = useMemo(
    () => (importMapCode !== undefined ? validateImportMap(importMapCode) : { map: {}, error: null }),
    [importMapCode],
  )

  const tsconfigCode = files[TSCONFIG_FILE]?.code
  const tsconfigError = useMemo(() => {
    if (tsconfigCode === undefined) return null
    try {
      const parsed: unknown = JSON.parse(tsconfigCode)
      if (!isPlainObject(parsed)) {
        return 'Invalid tsconfig.json: root must be a JSON object.'
      }
      return null
    } catch (e: any) {
      return `Syntax error in tsconfig.json: ${e?.message || e}`
    }
  }, [tsconfigCode])

  const errors = useMemo(() => {
    const errs: string[] = []
    for (const file of Object.values(files)) {
      if (file.filename !== IMPORT_MAP_FILE && file.filename !== TSCONFIG_FILE) {
        errs.push(...file.compileErrors)
      }
    }
    if (importMapCheck.error) errs.push(importMapCheck.error)
    if (tsconfigError) errs.push(tsconfigError)
    return errs
  }, [files, importMapCheck.error, tsconfigError])

  const importMap: ImportMap = useMemo(
    () => mergeImportMap(buildReactImportMap(reactVersion, productionMode), importMapCheck.map),
    [reactVersion, productionMode, importMapCheck.map],
  )

  // Fallback for old shared URLs whose entry file no longer exists
  // (e.g. pre-TSX hashes containing src/main.jsx).
  const resolvedMain =
    files[mainFile] ??
    Object.values(files).find((f) => /\.(jsx?|tsx?)$/i.test(f.filename)) ??
    files[Object.keys(files)[0]]
  const resolvedMainFile = resolvedMain?.filename ?? mainFile

  const setActive = useCallback((filename: string) => setActiveFilename(filename), [])

  const updateCode = useCallback((filename: string, code: string) => {
    const current = filesRef.current[filename]
    if (!current || current.code === code) return
    // Compile outside the state updater so React StrictMode doesn't run Babel twice.
    const compiled = createCompiledFile(current.filename, code, current.hidden)
    setFiles((prev) => {
      const f = prev[filename]
      if (!f || f.code === code) return prev
      return { ...prev, [filename]: compiled }
    })
  }, [])

  const addFile = useCallback((filename: string): string | null => {
    const normalized = addSrcPrefix(filename.trim())
    if (!isValidFilename(normalized)) {
      alert(`Invalid file name: ${filename}`)
      return null
    }
    setFiles((prev) => {
      if (prev[normalized]) return prev
      return { ...prev, [normalized]: createCompiledFile(normalized, templateForFile(normalized)) }
    })
    setActiveFilename(normalized)
    return normalized
  }, [])

  const deleteFile = useCallback(
    (filename: string): boolean => {
      if (filename === IMPORT_MAP_FILE) {
        alert('import-map.json cannot be deleted.')
        return false
      }
      if (filename === TSCONFIG_FILE) {
        alert('tsconfig.json cannot be deleted.')
        return false
      }
      if (!confirm(`Delete ${stripSrcPrefix(filename)}?`)) return false
      setFiles((prev) => {
        const next = { ...prev }
        delete next[filename]
        return next
      })
      if (activeFilename === filename) setActiveFilename(resolvedMainFile)
      return true
    },
    [activeFilename, resolvedMainFile],
  )

  const renameFile = useCallback(
    (oldFilename: string, newFilename: string): string | null => {
      if (oldFilename === IMPORT_MAP_FILE || oldFilename === TSCONFIG_FILE) {
        alert('Config files cannot be renamed.')
        return null
      }
      const normalized = addSrcPrefix(newFilename.trim())
      if (!normalized || normalized === oldFilename) return null
      if (!isValidFilename(normalized)) {
        alert(`Invalid file name: ${newFilename}`)
        return null
      }
      if (normalized === IMPORT_MAP_FILE || normalized === TSCONFIG_FILE) {
        alert(`${stripSrcPrefix(normalized)} cannot be overwritten.`)
        return null
      }
      const file = files[oldFilename]
      if (!file) {
        alert(`File not found: ${stripSrcPrefix(oldFilename)}`)
        return null
      }
      if (files[normalized]) {
        alert(`A file named ${stripSrcPrefix(normalized)} already exists.`)
        return null
      }
      const renamed = createCompiledFile(normalized, file.code, file.hidden)
      const next: Record<string, ReplFile> = {}
      for (const [name, f] of Object.entries(files)) {
        next[name === oldFilename ? normalized : name] = name === oldFilename ? renamed : f
      }
      setFiles(next)
      if (oldFilename === mainFile) setMainFile(normalized)
      if (activeFilename === oldFilename) setActiveFilename(normalized)
      return normalized
    },
    [files, activeFilename, mainFile],
  )

  const getTsConfig = useCallback((): Record<string, any> => {
    try {
      const parsed = JSON.parse(files[TSCONFIG_FILE]?.code ?? '{}')
      return isPlainObject(parsed) && isPlainObject(parsed.compilerOptions)
        ? parsed.compilerOptions
        : {}
    } catch {
      return {}
    }
  }, [files])

  const serialize = useCallback(() => {
    const data = filesToSerializable(files)
    if (reactVersion) (data as any)._rversion = reactVersion
    let prefix = '#'
    if (productionMode) prefix = '#__PROD__'
    return prefix + utoa(JSON.stringify(data))
  }, [files, reactVersion, productionMode])

  const activeFile = files[activeFilename]

  return useMemo(
    () => ({
      files,
      activeFilename,
      activeFile,
      mainFile: resolvedMainFile,
      reactVersion,
      setReactVersion,
      productionMode,
      setProductionMode,
      outputMode,
      setOutputMode,
      errors,
      importMap,
      setActive,
      updateCode,
      addFile,
      deleteFile,
      renameFile,
      getTsConfig,
      serialize,
    }),
    [
      files,
      activeFilename,
      activeFile,
      resolvedMainFile,
      reactVersion,
      productionMode,
      outputMode,
      errors,
      importMap,
      setActive,
      updateCode,
      addFile,
      deleteFile,
      renameFile,
      getTsConfig,
      serialize,
    ],
  )
}

export type ReplStore = ReturnType<typeof useReplStore>
