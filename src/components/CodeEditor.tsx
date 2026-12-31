import { useCallback, useEffect, useRef } from 'react'
import Editor, { type OnChange, type OnMount } from '@monaco-editor/react'
import type { ReplFile } from '../repl/store'
import {
  configureTypeScript,
  fileUri,
  monacoLanguageFor,
} from '../monaco/typescript'
import { updateTsFile } from '../monaco/tsService'

const EDITOR_OPTIONS = {
  minimap: { enabled: false },
  fontSize: 13,
  automaticLayout: true,
  scrollBeyondLastLine: false,
  tabSize: 2,
  suggestOnTriggerCharacters: true,
  quickSuggestions: true,
  tabCompletion: 'on' as const,
}

const MAX_EMITTED_HISTORY = 64
const AUTO_SAVE_DEBOUNCE_MS = 150

function normalizeEol(text: string): string {
  return text.replace(/\r\n?/g, '\n')
}

export default function CodeEditor({
  file,
  draft,
  theme,
  autoSave,
  onChange,
  onDraftChange,
  onEditorReady,
  flushRef,
}: {
  file: ReplFile
  draft: string | undefined
  theme: 'dark' | 'light'
  autoSave: boolean
  onChange: (filename: string, code: string) => void
  onDraftChange: (filename: string, code: string | undefined) => void
  onEditorReady: (editor: any | null) => void
  flushRef: React.MutableRefObject<(() => void) | null>
}) {
  const editorRef = useRef<any>(null)
  const latestRef = useRef({ file, autoSave, onChange, onDraftChange })
  latestRef.current = { file, autoSave, onChange, onDraftChange }

  const pendingCommitRef = useRef<{
    filename: string
    code: string
    timer: ReturnType<typeof setTimeout>
  } | null>(null)

  // Track edits committed from Monaco for the active file so stale React prop
  // echoes never overwrite the live model and jump the cursor to EOF.
  const emittedRef = useRef<{ filename: string; values: string[] }>({
    filename: file.filename,
    values: [],
  })

  const recordEmitted = useCallback((filename: string, code: string) => {
    if (emittedRef.current.filename !== filename) {
      emittedRef.current = { filename, values: [] }
    }
    const history = emittedRef.current.values
    history.push(code)
    if (history.length > MAX_EMITTED_HISTORY) history.shift()
  }, [])

  const flushPending = useCallback(() => {
    const pending = pendingCommitRef.current
    if (!pending) return
    clearTimeout(pending.timer)
    pendingCommitRef.current = null
    recordEmitted(pending.filename, pending.code)
    latestRef.current.onChange(pending.filename, pending.code)
  }, [recordEmitted])

  // Flush any pending edit before switching to a different file or leaving autoSave.
  const prevMetaRef = useRef({ filename: file.filename, autoSave })
  useEffect(() => {
    const prev = prevMetaRef.current
    prevMetaRef.current = { filename: file.filename, autoSave }
    if (prev.filename !== file.filename || (prev.autoSave && !autoSave)) {
      flushPending()
    }
    if (prev.filename !== file.filename) {
      emittedRef.current = { filename: file.filename, values: [] }
    }
  }, [file.filename, autoSave, flushPending])

  // Expose manual flush (Ctrl/Cmd+S) so pending debounced edits cancel cleanly.
  useEffect(() => {
    flushRef.current = () => {
      const pending = pendingCommitRef.current
      if (pending) {
        clearTimeout(pending.timer)
        pendingCommitRef.current = null
      }
      const { file: curFile, onChange: curOnChange, onDraftChange: curOnDraftChange } =
        latestRef.current
      const model = editorRef.current?.getModel?.()
      const code = model?.uri?.toString() === fileUri(curFile.filename)
        ? model.getValue()
        : pending?.code
      if (code !== undefined) {
        recordEmitted(curFile.filename, code)
        curOnChange(curFile.filename, code)
      }
      curOnDraftChange(curFile.filename, undefined)
    }
    return () => {
      flushRef.current = null
    }
  }, [flushRef, recordEmitted])

  useEffect(() => {
    return () => {
      flushPending()
      if ((window as any).__replEditor === editorRef.current) {
        delete (window as any).__replEditor
        delete (window as any).__replMonaco
      }
      onEditorReady(null)
    }
  }, [onEditorReady, flushPending])

  // Keep the active Monaco model in sync ONLY for genuine external changes.
  const expectedCode = autoSave ? file.code : (draft ?? file.code)
  useEffect(() => {
    const editor = editorRef.current
    const model = editor?.getModel?.()
    if (!editor || !model) return
    if (model.uri.toString() !== fileUri(file.filename)) return
    // Don't overwrite the live buffer while a local debounced commit is pending.
    if (pendingCommitRef.current?.filename === file.filename) return

    const history = emittedRef.current.values
    const idx = history.indexOf(expectedCode)
    if (idx !== -1) {
      history.splice(0, idx + 1)
      return
    }

    if (normalizeEol(model.getValue()) !== normalizeEol(expectedCode)) {
      const viewState = editor.saveViewState()
      model.setValue(expectedCode)
      if (viewState) editor.restoreViewState(viewState)
    }
  }, [file.filename, expectedCode])

  const handleChange: OnChange = useCallback(
    (value) => {
      const code = value ?? ''
      const {
        file: curFile,
        autoSave: curAutoSave,
        onChange: curOnChange,
        onDraftChange: curOnDraftChange,
      } = latestRef.current

      // Keep the worker TS service live immediately (off-thread, ~0.05 ms).
      if (/\.(js|jsx|ts|tsx|json)$/i.test(curFile.filename)) {
        updateTsFile(fileUri(curFile.filename), code)
      }

      if (curAutoSave) {
        // Debounce Babel compilation + React/Preview re-render so keystrokes
        // never wait on synchronous compilation.
        const prev = pendingCommitRef.current
        if (prev) clearTimeout(prev.timer)
        const targetFilename = curFile.filename
        const timer = setTimeout(() => {
          pendingCommitRef.current = null
          recordEmitted(targetFilename, code)
          curOnChange(targetFilename, code)
        }, AUTO_SAVE_DEBOUNCE_MS)
        pendingCommitRef.current = { filename: targetFilename, code, timer }
        return
      }

      recordEmitted(curFile.filename, code)
      if (code === curFile.code) {
        curOnDraftChange(curFile.filename, undefined)
      } else {
        curOnDraftChange(curFile.filename, code)
      }
    },
    [recordEmitted],
  )

  const handleMount: OnMount = useCallback(
    (editor, monaco) => {
      editorRef.current = editor
      // Exposed for e2e checks and future editor actions (format, find, …).
      ;(window as any).__replEditor = editor
      ;(window as any).__replMonaco = monaco
      onEditorReady(editor)
    },
    [onEditorReady],
  )

  // Uncontrolled (`defaultValue`, no `value`): @monaco-editor/react's
  // controlled-value effect calls executeEdits(getFullModelRange(), value)
  // whenever React lags behind Monaco, jumping the cursor to EOF.
  return (
    <Editor
      height="100%"
      path={fileUri(file.filename)}
      language={monacoLanguageFor(file.filename)}
      theme={theme === 'dark' ? 'vs-dark' : 'light'}
      defaultValue={expectedCode}
      onChange={handleChange}
      beforeMount={configureTypeScript}
      onMount={handleMount}
      keepCurrentModel
      options={EDITOR_OPTIONS}
    />
  )
}
