import { loader } from '@monaco-editor/react'

// Selectively import Monaco's core API, only the 5 basic languages + 4 language
// features this playground uses, and essential editor contributions.
// Compared to `import * as monaco from 'monaco-editor'`, this drops
// monaco-lsp-client, diffEditor, 76 unused language definitions, and ~30
// unused editor contributions.
import '../../node_modules/monaco-editor/esm/vs/base/browser/ui/codicons/codicon/codicon.css'
import '../../node_modules/monaco-editor/esm/vs/base/browser/ui/codicons/codicon/codicon-modifiers.css'
import '../../node_modules/monaco-editor/esm/vs/editor/browser/widget/codeEditor/codeEditorWidget.js'
import '../../node_modules/monaco-editor/esm/vs/editor/browser/coreCommands.js'
import '../../node_modules/monaco-editor/esm/vs/editor/common/standaloneStrings.js'
import '../../node_modules/monaco-editor/esm/vs/editor/contrib/anchorSelect/browser/anchorSelect.js'
import '../../node_modules/monaco-editor/esm/vs/editor/contrib/bracketMatching/browser/bracketMatching.js'
import '../../node_modules/monaco-editor/esm/vs/editor/contrib/clipboard/browser/clipboard.js'
import '../../node_modules/monaco-editor/esm/vs/editor/contrib/codeAction/browser/codeActionContributions.js'
import '../../node_modules/monaco-editor/esm/vs/editor/contrib/comment/browser/comment.js'
import '../../node_modules/monaco-editor/esm/vs/editor/contrib/contextmenu/browser/contextmenu.js'
import '../../node_modules/monaco-editor/esm/vs/editor/contrib/cursorUndo/browser/cursorUndo.js'
import '../../node_modules/monaco-editor/esm/vs/editor/contrib/find/browser/findController.js'
import '../../node_modules/monaco-editor/esm/vs/editor/contrib/folding/browser/folding.js'
import '../../node_modules/monaco-editor/esm/vs/editor/contrib/format/browser/formatActions.js'
import '../../node_modules/monaco-editor/esm/vs/editor/contrib/gotoError/browser/gotoError.js'
import '../../node_modules/monaco-editor/esm/vs/editor/contrib/gotoSymbol/browser/goToCommands.js'
import '../../node_modules/monaco-editor/esm/vs/editor/contrib/gotoSymbol/browser/link/goToDefinitionAtPosition.js'
import '../../node_modules/monaco-editor/esm/vs/editor/contrib/hover/browser/hoverContribution.js'
import '../../node_modules/monaco-editor/esm/vs/editor/contrib/indentation/browser/indentation.js'
import '../../node_modules/monaco-editor/esm/vs/editor/contrib/lineSelection/browser/lineSelection.js'
import '../../node_modules/monaco-editor/esm/vs/editor/contrib/linesOperations/browser/linesOperations.js'
import '../../node_modules/monaco-editor/esm/vs/editor/contrib/links/browser/links.js'
import '../../node_modules/monaco-editor/esm/vs/editor/contrib/multicursor/browser/multicursor.js'
import '../../node_modules/monaco-editor/esm/vs/editor/contrib/parameterHints/browser/parameterHints.js'
import '../../node_modules/monaco-editor/esm/vs/editor/contrib/rename/browser/rename.js'
import '../../node_modules/monaco-editor/esm/vs/editor/contrib/smartSelect/browser/smartSelect.js'
import '../../node_modules/monaco-editor/esm/vs/editor/contrib/snippet/browser/snippetController2.js'
import '../../node_modules/monaco-editor/esm/vs/editor/contrib/suggest/browser/suggestController.js'
import '../../node_modules/monaco-editor/esm/vs/editor/contrib/wordHighlighter/browser/wordHighlighter.js'
import '../../node_modules/monaco-editor/esm/vs/editor/contrib/wordOperations/browser/wordOperations.js'

// Only syntax grammars used by the playground (JSON ships via features/json).
import '../../node_modules/monaco-editor/esm/vs/languages/definitions/javascript/register.js'
import '../../node_modules/monaco-editor/esm/vs/languages/definitions/typescript/register.js'
import '../../node_modules/monaco-editor/esm/vs/languages/definitions/css/register.js'
import '../../node_modules/monaco-editor/esm/vs/languages/definitions/html/register.js'
import '../../node_modules/monaco-editor/esm/vs/languages/definitions/xml/register.js'

import '../../node_modules/monaco-editor/esm/vs/languages/features/css/register.js'
import '../../node_modules/monaco-editor/esm/vs/languages/features/html/register.js'
import '../../node_modules/monaco-editor/esm/vs/languages/features/json/register.js'
import * as tsFeature from '../../node_modules/monaco-editor/esm/vs/languages/features/typescript/register.js'
import * as editorApi from '../../node_modules/monaco-editor/esm/vs/editor/editor.api.js'

// NOTE: relative paths (not the package subpath) — rolldown/Vite 8 cannot
// resolve monaco-editor's `esm/...` subpaths through its `exports` map
// when combined with the `?worker` suffix.
import editorWorker from '../../node_modules/monaco-editor/esm/vs/editor/editor.worker.js?worker'
import jsonWorker from '../../node_modules/monaco-editor/esm/vs/language/json/json.worker.js?worker'
import cssWorker from '../../node_modules/monaco-editor/esm/vs/language/css/css.worker.js?worker'
import htmlWorker from '../../node_modules/monaco-editor/esm/vs/language/html/html.worker.js?worker'
import tsWorker from '../../node_modules/monaco-editor/esm/vs/language/typescript/ts.worker.js?worker'

self.MonacoEnvironment = {
  getWorker(_: unknown, label: string) {
    if (label === 'json') return new jsonWorker()
    if (label === 'css' || label === 'scss' || label === 'less') return new cssWorker()
    if (label === 'html' || label === 'handlebars' || label === 'razor') return new htmlWorker()
    if (label === 'typescript' || label === 'javascript') return new tsWorker()
    return new editorWorker()
  },
}

export const monaco = { ...editorApi, typescript: tsFeature } as any

loader.config({ monaco })
