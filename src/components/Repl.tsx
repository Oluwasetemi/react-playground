import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Monaco } from '@monaco-editor/react'
import type { ReplStore } from '../repl/store'
import { stripSrcPrefix } from '../repl/utils'
import {
  applyTsConfigOptions,
  fileUri,
  loadReactTypes,
  syncProjectModels,
  type DtsFile,
  type TypesStatus,
} from '../monaco/typescript'
import { formatHtml } from '../repl/formatHtml'
import { generateSourceMap } from '../repl/transform'
import type { OpenFileEventDetail } from '../monaco/autoImport'
import {
  ensureTsLibs,
  removeTsFiles,
  resetTsService,
  setTsCompilerOptions,
  updateTsFile,
} from '../monaco/tsService'
import Preview from './Preview'
import SplitPane from './SplitPane'

// Lazy-load Monaco + CodeEditor so the shell and live preview paint immediately.
const loadMonaco = () => import('../monaco/loader').then((m) => m.monaco as Monaco)
const CodeEditor = lazy(() => loadMonaco().then(() => import('./CodeEditor')))

export default function Repl({
  store,
  theme,
  reloadKey,
  ssr,
  autoSave,
}: {
  store: ReplStore
  theme: 'dark' | 'light'
  reloadKey: number
  ssr: boolean
  autoSave: boolean
}) {
  const [newFileName, setNewFileName] = useState('')
  const [typesStatus, setTypesStatus] = useState<TypesStatus>('idle')
  const [typesRetry, setTypesRetry] = useState(0)
  const [ssrHtml, setSsrHtml] = useState('')
  const [sourceMapOpen, setSourceMapOpen] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [renaming, setRenaming] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [monaco, setMonaco] = useState<Monaco | null>(null)
  const editorRef = useRef<any>(null)
  const flushEditorRef = useRef<(() => void) | null>(null)
  const draftsRef = useRef(drafts)
  draftsRef.current = drafts
  const typesMajor = useRef<string | null>(null)
  const prevTypesHandle = useRef<{ dispose: () => void } | null>(null)
  const prevTypesUris = useRef<string[]>([])
  const pendingPositionRef = useRef<OpenFileEventDetail | null>(null)
  const prevAutoSaveRef = useRef(autoSave)

  useEffect(() => {
    let cancelled = false
    void loadMonaco().then((m) => {
      if (!cancelled) setMonaco(m)
    })
    return () => {
      cancelled = true
    }
  }, [])

  // Generate sourcemaps lazily only while the sourcemap panel is expanded.
  const activeFilename = store.activeFile?.filename
  const activeCode = store.activeFile?.code
  const activeSourceMap = useMemo(() => {
    if (!sourceMapOpen || store.outputMode !== 'js' || !activeFilename || activeCode === undefined) {
      return ''
    }
    return generateSourceMap(activeFilename, activeCode)
  }, [sourceMapOpen, store.outputMode, activeFilename, activeCode])

  const handleEditorReady = useCallback((editor: any | null) => {
    editorRef.current = editor
  }, [])

  const handleDraftChange = useCallback((filename: string, code: string | undefined) => {
    setDrafts((prev) => {
      if (code === undefined) {
        if (!(filename in prev)) return prev
        const next = { ...prev }
        delete next[filename]
        return next
      }
      if (prev[filename] === code) return prev
      return { ...prev, [filename]: code }
    })
  }, [])

  // Flush pending manual-save drafts when toggling AutoSave back on.
  useEffect(() => {
    const wasAutoSave = prevAutoSaveRef.current
    prevAutoSaveRef.current = autoSave
    if (!wasAutoSave && autoSave) {
      const entries = Object.entries(drafts)
      if (entries.length) {
        for (const [filename, code] of entries) {
          if (store.files[filename]) store.updateCode(filename, code)
        }
        setDrafts({})
      }
    }
  }, [autoSave, drafts, store.files, store.updateCode])

  // Keep every project file mirrored as a Monaco model so relative
  // imports, go-to-definition and auto-imports work across files.
  // Read unsaved manual-save drafts via ref so typing in draft mode does
  // not re-run model syncing across every file on every keystroke.
  useEffect(() => {
    if (monaco) {
      syncProjectModels(
        monaco,
        store.files,
        store.activeFilename,
        autoSave ? undefined : draftsRef.current,
      )
    }
  }, [monaco, store.files, store.activeFilename, autoSave])

  // Apply tsconfig.json compilerOptions (jsx, target, strict) to the
  // editor services and the auto-import language service.
  const tsconfigCode = store.files['src/tsconfig.json']?.code ?? ''
  useEffect(() => {
    if (!monaco) return
    const opts = store.getTsConfig()
    applyTsConfigOptions(monaco, opts)
    setTsCompilerOptions(opts)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monaco, tsconfigCode])

  // Go-to-definition in the editor requests tab switches via event.
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<OpenFileEventDetail | string>).detail
      const payload: OpenFileEventDetail =
        typeof detail === 'string' ? { filename: detail } : detail
      if (!payload?.filename || !store.files[payload.filename]) return
      pendingPositionRef.current = payload
      if (payload.filename === store.activeFilename) {
        const ed = editorRef.current
        if (ed && payload.position) {
          ed.setPosition(payload.position)
          ed.revealPositionInCenter(payload.position)
          ed.focus()
          pendingPositionRef.current = null
        }
      } else {
        store.setActive(payload.filename)
      }
    }
    window.addEventListener('repl:open-file', handler)
    return () => window.removeEventListener('repl:open-file', handler)
  }, [store.files, store.activeFilename, store.setActive])

  // Reveal target position after cross-file tab switch completes.
  useEffect(() => {
    const pending = pendingPositionRef.current
    if (!pending || pending.filename !== store.activeFilename) return
    const targetUri = fileUri(pending.filename)
    let cancelled = false
    let frames = 0
    const tryReveal = () => {
      if (cancelled) return
      const ed = editorRef.current
      const currentUri = ed?.getModel?.()?.uri?.toString()
      if (ed && currentUri === targetUri) {
        if (pending.position) {
          ed.setPosition(pending.position)
          ed.revealPositionInCenter(pending.position)
          ed.focus()
        }
        pendingPositionRef.current = null
      } else if (++frames < 20) {
        requestAnimationFrame(tryReveal)
      } else {
        pendingPositionRef.current = null
      }
    }
    requestAnimationFrame(tryReveal)
    return () => {
      cancelled = true
    }
  }, [store.activeFilename])

  // Leaving SSR mode while viewing its tab would strand a blank pane.
  useEffect(() => {
    if (!ssr && store.outputMode === 'ssr output') store.setOutputMode('preview')
  }, [ssr, store.outputMode, store.setOutputMode])

  // Dispose extra-libs only when Repl unmounts.
  useEffect(() => {
    return () => {
      prevTypesHandle.current?.dispose()
      prevTypesHandle.current = null
    }
  }, [])

  function startRename(filename: string) {
    if (filename === 'src/import-map.json' || filename === 'src/tsconfig.json') {
      alert('Config files cannot be renamed.')
      return
    }
    setRenaming(filename)
    setRenameValue(stripSrcPrefix(filename))
  }

  function commitRename() {
    if (renaming) {
      const oldName = renaming
      const target = renameValue.includes('/')
        ? renameValue
        : `src/${renameValue || stripSrcPrefix(oldName)}`
      const renamedTo = store.renameFile(oldName, target)
      if (renamedTo) {
        setDrafts((prev) => {
          if (!(oldName in prev)) return prev
          const next = { ...prev }
          next[renamedTo] = next[oldName]
          delete next[oldName]
          return next
        })
      }
    }
    setRenaming(null)
  }

  function handleDeleteFile(filename: string) {
    if (store.deleteFile(filename)) {
      handleDraftChange(filename, undefined)
    }
  }

  // Manual save (Ctrl/Cmd+S) flushes pending debounced edits or drafts.
  function flushActiveFile() {
    if (flushEditorRef.current) {
      flushEditorRef.current()
      return
    }
    const model = editorRef.current?.getModel?.()
    const active = store.activeFile
    if (!active) return
    const code = model ? model.getValue() : drafts[store.activeFilename]
    if (code !== undefined && code !== active.code) {
      store.updateCode(store.activeFilename, code)
    }
    handleDraftChange(store.activeFilename, undefined)
  }

  function onEditorKeyDown(e: React.KeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault()
      flushActiveFile()
    }
  }

  // Load React types for IntelliSense (react, react-dom, jsx-runtime).
  // Reload when the React major version changes or retry is requested.
  useEffect(() => {
    if (!monaco) return
    const major = (store.reactVersion || '19').split('.')[0]
    if (typesMajor.current === major && typesRetry === 0) return
    const signal = { cancelled: false }
    setTypesStatus('loading')
    // Overlap TS built-in lib fetch with @types/react download instead of serializing.
    void ensureTsLibs().catch(() => {})
    loadReactTypes(monaco, store.reactVersion, signal).then(
      (h) => {
        if (signal.cancelled) {
          h.dispose()
          return
        }
        // Replace previous major's files cleanly in the main-thread TS service.
        if (prevTypesUris.current.length) {
          removeTsFiles(prevTypesUris.current)
        }
        const nextUris: string[] = []
        const apply = (f: DtsFile) => {
          const uri = `file:///node_modules/${f.pkg}${f.path}`
          nextUris.push(uri)
          updateTsFile(uri, f.content)
        }
        h.files.forEach(apply)
        prevTypesUris.current = nextUris
        resetTsService()

        // Dispose the previous major's Monaco extra-libs, if any.
        prevTypesHandle.current?.dispose()
        prevTypesHandle.current = h
        typesMajor.current = major
        setTypesStatus('ready')
      },
      () => {
        if (!signal.cancelled) setTypesStatus('error')
      },
    )
    return () => {
      signal.cancelled = true
    }
  }, [monaco, store.reactVersion, typesRetry])

  const filenames = Object.keys(store.files)

  return (
    <SplitPane
      left={
        <div className="pane editor-pane">
          <div className="file-tabs" role="tablist" aria-label="Project files">
            {filenames.map((f) => {
              const isDirty = !autoSave && f in drafts && drafts[f] !== store.files[f]?.code
              const canDelete =
                f !== store.mainFile &&
                f !== 'src/import-map.json' &&
                f !== 'src/tsconfig.json'
              return (
                <div
                  key={f}
                  className={f === store.activeFilename ? 'tab active' : 'tab'}
                  role="tab"
                  aria-selected={f === store.activeFilename}
                >
                  {renaming === f ? (
                    <input
                      className="rename-input"
                      aria-label={`Rename ${stripSrcPrefix(f)}`}
                      autoFocus
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      onKeyDown={(e) => {
                        e.stopPropagation()
                        if (e.key === 'Enter') commitRename()
                        else if (e.key === 'Escape') setRenaming(null)
                      }}
                      onBlur={commitRename}
                    />
                  ) : (
                    <button
                      type="button"
                      className="tab-label"
                      onClick={() => store.setActive(f)}
                      onDoubleClick={() => startRename(f)}
                      title="Double-click to rename"
                    >
                      {stripSrcPrefix(f)}
                    </button>
                  )}
                  {isDirty && <span className="dirty-dot" title="Unsaved changes" />}
                  {canDelete && (
                    <button
                      type="button"
                      className="close"
                      aria-label={`Delete ${stripSrcPrefix(f)}`}
                      onClick={() => handleDeleteFile(f)}
                    >
                      ×
                    </button>
                  )}
                </div>
              )
            })}
            <span className="add-file">
              <input
                placeholder="+ file"
                aria-label="New file name"
                value={newFileName}
                onChange={(e) => setNewFileName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newFileName.trim()) {
                    if (store.addFile(newFileName.trim())) {
                      setNewFileName('')
                    }
                  }
                }}
              />
            </span>
            {typesStatus === 'error' ? (
              <button
                type="button"
                className="types-status error types-retry"
                title="Could not load React types — click to retry"
                onClick={() => setTypesRetry((n) => n + 1)}
              >
                ○ retry types
              </button>
            ) : (
              <span
                className={`types-status ${typesStatus}`}
                title={
                  typesStatus === 'ready'
                    ? 'React types loaded — imports & component IntelliSense active'
                    : typesStatus === 'loading'
                      ? 'Loading React types for IntelliSense…'
                      : 'IntelliSense initializing…'
                }
              >
                {typesStatus === 'ready'
                  ? '● types'
                  : typesStatus === 'loading'
                    ? '○ types…'
                    : '○ types'}
              </span>
            )}
          </div>
          <div className="editor-wrap" onKeyDown={onEditorKeyDown}>
            {store.activeFile && monaco ? (
              <Suspense fallback={<div style={{ padding: 12, color: '#999' }}>Loading editor…</div>}>
                <CodeEditor
                  file={store.activeFile}
                  draft={drafts[store.activeFilename]}
                  theme={theme}
                  autoSave={autoSave}
                  onChange={store.updateCode}
                  onDraftChange={handleDraftChange}
                  onEditorReady={handleEditorReady}
                  flushRef={flushEditorRef}
                />
              </Suspense>
            ) : (
              <div style={{ padding: 12, color: '#999' }}>Loading editor…</div>
            )}
          </div>
          {store.errors.length > 0 && (
            <div className="errors">
              {store.errors.map((e, i) => (
                <div key={i} className="error">
                  {e}
                </div>
              ))}
            </div>
          )}
        </div>
      }
      right={
        <div className="pane output-pane">
          <div className="output-tabs" role="tablist" aria-label="Output view">
            {(['preview', 'js', 'css', ...(ssr ? ['ssr output' as const] : []), 'importmap'] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={store.outputMode === m}
                className={store.outputMode === m ? 'tab active' : 'tab'}
                onClick={() => store.setOutputMode(m as typeof store.outputMode)}
              >
                {m === 'importmap' ? 'import-map' : m}
              </button>
            ))}
          </div>
          <div className="output-wrap">
            <div
              className="preview-pane-slot"
              style={{ display: store.outputMode === 'preview' ? 'flex' : 'none' }}
            >
              <Preview store={store} reloadKey={reloadKey} ssr={ssr} onSsrOutput={setSsrHtml} />
            </div>
            {store.outputMode === 'ssr output' && (
              <pre className="code-output">
                {ssrHtml ? formatHtml(ssrHtml) : '<!-- render to see SSR HTML -->'}
              </pre>
            )}
            {store.outputMode === 'js' && (
              <div className="code-output-wrap">
                <pre className="code-output">{store.activeFile?.compiledJs || '// no js output'}</pre>
                {store.activeFile && /\.(jsx?|tsx?)$/i.test(store.activeFile.filename) && (
                  <details
                    className="sourcemap-details"
                    open={sourceMapOpen}
                    onToggle={(e) => setSourceMapOpen((e.currentTarget as HTMLDetailsElement).open)}
                  >
                    <summary>sourcemap ({store.activeFile.filename.split('/').pop()})</summary>
                    <pre className="code-output">{activeSourceMap || '// no sourcemap'}</pre>
                  </details>
                )}
              </div>
            )}
            {store.outputMode === 'css' && (
              <pre className="code-output">
                {Object.values(store.files)
                  .map((f) => f.compiledCss || (/\.css$/i.test(f.filename) ? f.code : ''))
                  .filter(Boolean)
                  .join('\n\n') || '/* no css */'}
              </pre>
            )}
            {store.outputMode === 'importmap' && (
              <pre className="code-output">{JSON.stringify(store.importMap, null, 2)}</pre>
            )}
          </div>
        </div>
      }
    />
  )
}
