import type ts from 'typescript'
import type { Monaco } from '@monaco-editor/react'
import {
  getCompletionEntryDetails,
  getCompletionsAtPosition,
  getDefinitionAndBoundSpan,
} from './tsService'

// Monaco's built-in TS suggest adapter calls
// getCompletionsAtPosition(file, offset) with NO options, so auto-import
// (module-export) completions never appear. This provider fills exactly
// that gap: it returns ONLY entries with a `source` (imports from other
// modules). Locals keep coming from the default provider — no duplicates.

function completionKind(monaco: Monaco, kind: string): number {
  const K = monaco.languages.CompletionItemKind
  switch (kind) {
    case 'method':
      return K.Method
    case 'function':
    case 'local function':
      return K.Function
    case 'class':
      return K.Class
    case 'interface':
      return K.Interface
    case 'type':
    case 'type parameter':
      return K.TypeParameter
    case 'enum':
    case 'enum member':
      return K.EnumMember
    case 'module':
    case 'external module name':
      return K.Module
    case 'property':
    case 'getter':
    case 'setter':
      return K.Property
    case 'var':
    case 'let':
    case 'const':
    case 'parameter':
      return K.Variable
    case 'constructor':
      return K.Constructor
    case 'keyword':
      return K.Keyword
    case 'alias':
      return K.Reference
    default:
      return K.Property
  }
}

function displayPartsText(parts: readonly ts.SymbolDisplayPart[] | undefined): string {
  return (parts ?? []).map((p) => p.text).join('')
}

const COMPLETION_PREFS: ts.GetCompletionsAtPositionOptions = {
  includeCompletionsForModuleExports: true,
  includeCompletionsWithInsertText: true,
  includeCompletionsWithSnippetText: false,
  includeCompletionsWithClassMemberSnippets: false,
  includeAutomaticOptionalChainCompletions: false,
  allowIncompleteCompletions: true,
}

interface PendingData {
  fileName: string
  versionId: number
  offset: number
  entryName: string
  source: string | undefined
  data: unknown
}

let registered = false

export interface OpenFileEventDetail {
  filename: string
  position?: { lineNumber: number; column: number }
}

/** Notify the app to switch the active file tab (go-to-definition). */
export function openFileInRepl(
  filename: string,
  position?: { lineNumber: number; column: number },
): void {
  window.dispatchEvent(
    new CustomEvent<OpenFileEventDetail>('repl:open-file', { detail: { filename, position } }),
  )
}

function toMonacoRange(monaco: Monaco, model: any, span: { start: number; length: number }): any {
  const p1 = model.getPositionAt(span.start)
  const p2 = model.getPositionAt(span.start + span.length)
  return new monaco.Range(p1.lineNumber, p1.column, p2.lineNumber, p2.column)
}

export function registerAutoImportProvider(monaco: Monaco): void {
  if (registered) return
  registered = true

  monaco.languages.registerCompletionItemProvider(['javascript', 'typescript'] as any, {
    triggerCharacters: ['"', "'", '/', '.', '@'],
    provideCompletionItems: async (model: any, position: any, _context: any, token: any) => {
      const lang = model.getLanguageId?.() ?? ''
      if (lang !== 'javascript' && lang !== 'typescript') return undefined
      const fileName: string = model.uri.toString()
      if (!/\.(js|jsx|ts|tsx)$/i.test(fileName)) return undefined
      const offset = model.getOffsetAt(position)
      const versionId = model.getVersionId?.() ?? 0
      let completions: ts.CompletionInfo | undefined
      try {
        completions = await getCompletionsAtPosition(fileName, offset, COMPLETION_PREFS)
      } catch {
        return undefined
      }
      if (!completions || token?.isCancellationRequested || model.isDisposed?.()) {
        return undefined
      }
      if ((model.getVersionId?.() ?? 0) !== versionId) return undefined

      const word = model.getWordUntilPosition(position)
      const wordRange = new monaco.Range(
        position.lineNumber,
        word.startColumn,
        position.lineNumber,
        word.endColumn,
      )
      const suggestions = []
      for (const entry of completions.entries) {
        if (!entry.source) continue // locals: default provider covers these
        let range = wordRange
        if (entry.replacementSpan) {
          const p1 = model.getPositionAt(entry.replacementSpan.start)
          const p2 = model.getPositionAt(entry.replacementSpan.start + entry.replacementSpan.length)
          range = new monaco.Range(p1.lineNumber, p1.column, p2.lineNumber, p2.column)
        }
        const sourceDisplay = displayPartsText((entry as any).sourceDisplay)
        suggestions.push({
          label: entry.name,
          kind: completionKind(monaco, entry.kind),
          detail: sourceDisplay || entry.source,
          documentation: undefined,
          sortText: entry.sortText,
          filterText: (entry as any).filterText ?? entry.name,
          range,
          insertText: (entry as any).insertText ?? entry.name,
          commitCharacters: [],
          _tsAutoImport: {
            fileName,
            versionId,
            offset,
            entryName: entry.name,
            source: entry.source,
            data: entry.data,
          } satisfies PendingData,
        })
      }
      return { suggestions, incomplete: !!completions.isIncomplete }
    },
    resolveCompletionItem: async (item: any, token: any) => {
      const pending = item?._tsAutoImport as PendingData | undefined
      if (!pending) return item
      let details: ts.CompletionEntryDetails | undefined
      try {
        details = await getCompletionEntryDetails(
          pending.fileName,
          pending.offset,
          pending.entryName,
          pending.source,
          pending.data,
        )
      } catch {
        return item
      }
      if (!details || token?.isCancellationRequested) return item
      const sig = displayPartsText(details.displayParts)
      const doc = displayPartsText(details.documentation)
      if (sig || doc) {
        item.documentation = {
          value: (sig ? '```tsx\n' + sig + '\n```' : '') + (sig && doc ? '\n' : '') + doc,
        }
      }
      const model = monaco.editor.getModel(monaco.Uri.parse(pending.fileName))
      // Skip auto-import edits if the buffer changed since completion offsets were computed.
      if (!model || model.isDisposed?.() || (model.getVersionId?.() ?? 0) !== pending.versionId) {
        return item
      }
      const edits: any[] = []
      if (details.codeActions) {
        for (const action of details.codeActions) {
          for (const change of action.changes) {
            if (change.fileName !== pending.fileName) continue
            for (const tc of change.textChanges) {
              const p1 = model.getPositionAt(tc.span.start)
              const p2 = model.getPositionAt(tc.span.start + tc.span.length)
              edits.push({
                range: new monaco.Range(p1.lineNumber, p1.column, p2.lineNumber, p2.column),
                text: tc.newText,
              })
            }
          }
        }
      }
      if (edits.length) item.additionalTextEdits = edits
      return item
    },
  } as any)

  // Go-to-definition through the worker TS service (monaco's default
  // definition adapter stays silent in this setup). Return target URIs only —
  // cross-file tab switches happen in registerEditorOpener on actual click,
  // never during Ctrl/Cmd+hover previews.
  monaco.languages.registerDefinitionProvider(['javascript', 'typescript'] as any, {
    provideDefinition: async (model: any, position: any, token: any) => {
      const lang = model.getLanguageId?.() ?? ''
      if (lang !== 'javascript' && lang !== 'typescript') return undefined
      const fileName: string = model.uri.toString()
      if (!/\.(js|jsx|ts|tsx)$/i.test(fileName)) return undefined
      let result: ts.DefinitionInfoAndBoundSpan | undefined
      try {
        result = await getDefinitionAndBoundSpan(fileName, model.getOffsetAt(position))
      } catch {
        return undefined
      }
      if (!result?.definitions?.length || token?.isCancellationRequested) return undefined
      const locations = []
      for (const def of result.definitions) {
        // Library definitions: let monaco's default adapter (LibFiles)
        // handle those; we only jump within project files.
        if (def.fileName.includes('/node_modules/')) continue
        const targetUri = monaco.Uri.parse(def.fileName)
        const targetModel = monaco.editor.getModel(targetUri)
        if (!targetModel || targetModel.isDisposed?.()) continue
        locations.push({
          uri: targetUri,
          range: toMonacoRange(monaco, targetModel, def.textSpan),
        })
      }
      return locations.length ? locations : undefined
    },
  } as any)

  monaco.editor.registerEditorOpener({
    openCodeEditor(_source: unknown, resource: any, selectionOrPosition: any) {
      if (resource.scheme !== 'file' || resource.path.startsWith('/node_modules/')) {
        return false
      }
      const filename = resource.path.replace(/^\/+/, '')
      const position = selectionOrPosition
        ? 'lineNumber' in selectionOrPosition
          ? { lineNumber: selectionOrPosition.lineNumber, column: selectionOrPosition.column }
          : {
              lineNumber: selectionOrPosition.startLineNumber,
              column: selectionOrPosition.startColumn,
            }
        : undefined
      openFileInRepl(filename, position)
      return true
    },
  })
}
