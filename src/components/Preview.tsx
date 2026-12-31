import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReplStore } from '../repl/store'
import { BINARY_ASSET_RE, JS_TS_RE, rewriteImports } from '../repl/transform'

const VIRTUAL_PREFIX = '@__repl__/'
const CSS_STUB_SPEC = '@__repl__/__css__'
const CSS_STUB_URL = 'data:text/javascript,export default {}'
const ALLOWED_LOG_LEVELS = new Set(['log', 'info', 'warn', 'error', 'debug'])

function escapeJsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c')
}

function escapeStyleClose(css: string): string {
  return css.replace(/<(?=\/style(?:[\s/>]|$))/gi, '\\3c ')
}

interface RewriteCacheEntry {
  source: string
  hasSprite: boolean
  filesKey: string
  rewritten: string
}

function buildSrcDoc(
  store: ReplStore,
  ssr: boolean,
  rewriteCache: Map<string, RewriteCacheEntry>,
  baseImportMapJson: string,
): string {
  // collect css (injected globally; css imports resolve to an empty module)
  const css = Object.values(store.files)
    .map((f) => f.compiledCss || (/\.css$/i.test(f.filename) ? f.code : ''))
    .filter(Boolean)
    .join('\n')

  // Ship compiled sources into the iframe with relative imports already
  // rewritten to canonical virtual specifiers (`@__repl__/<filename>`).
  // Inside the iframe, a synchronous classic script in <head> creates a
  // single blob URL per file and registers them in a <script type="importmap">
  // BEFORE any module executes — fixing two-pass ordering bugs, circular
  // imports, dynamic imports, and blob leaks in one shot.
  const rawSources: Record<string, string> = {}
  for (const [filename, file] of Object.entries(store.files)) {
    if (JS_TS_RE.test(filename)) {
      rawSources[filename] = file.compiledJs
    } else if (/\.json$/i.test(filename)) {
      rawSources[filename] = file.compiledJs || `export default ${file.code}`
    } else if (/\.svg$/i.test(filename) || BINARY_ASSET_RE.test(filename)) {
      rawSources[filename] = file.compiledJs
    }
  }

  // create-vite serves public/icons.svg at /icons.svg; the iframe has no
  // server, so parse/mount the sprite via DOMParser and rewrite absolute
  // `/icons.svg#id` refs to same-document `#id` refs in shipped sources.
  const spriteFile =
    store.files['src/assets/icons.svg'] ?? store.files['assets/icons.svg']
  const sprite = spriteFile ? spriteFile.code : ''
  const hasSprite = Boolean(sprite)
  const allFiles = Object.keys(rawSources)
  const filesKey = allFiles.join('\0')
  const sources: Record<string, string> = {}

  for (const [filename, code] of Object.entries(rawSources)) {
    const cached = rewriteCache.get(filename)
    if (
      cached &&
      cached.source === code &&
      cached.hasSprite === hasSprite &&
      cached.filesKey === filesKey
    ) {
      sources[filename] = cached.rewritten
      continue
    }
    let rewritten = code
    if (hasSprite && /\.(jsx?|tsx?|json)$/i.test(filename)) {
      rewritten = rewritten
        .split('"/icons.svg#')
        .join('"#')
        .split("'/icons.svg#")
        .join("'#")
    }
    if (JS_TS_RE.test(filename)) {
      rewritten = rewriteImports(rewritten, filename, allFiles, ({ resolved, isCss }) => {
        if (isCss) return CSS_STUB_SPEC
        if (resolved && rawSources[resolved] !== undefined) {
          return `${VIRTUAL_PREFIX}${resolved}`
        }
        return null
      })
    }
    rewriteCache.set(filename, { source: code, hasSprite, filesKey, rewritten })
    sources[filename] = rewritten
  }
  for (const key of rewriteCache.keys()) {
    if (rawSources[key] === undefined) rewriteCache.delete(key)
  }

  // SSR renders the root component to HTML, then hydrates it back to a live
  // React tree (hydrateRoot), like a real server round-trip. Prefer src/App.*
  // next to the entry, else entry.
  const ssrDir = store.mainFile.slice(0, store.mainFile.lastIndexOf('/') + 1)
  const ssrEntry =
    [`${ssrDir}App.tsx`, `${ssrDir}App.jsx`, store.mainFile].find(
      (f) => sources[f] !== undefined,
    ) ?? store.mainFile

  const sourcesJson = escapeJsonForScript(sources)
  const spriteJson = escapeJsonForScript(sprite)
  const mainFileJson = escapeJsonForScript(store.mainFile)
  const ssrEntryJson = escapeJsonForScript(ssrEntry)
  const virtualPrefixJson = escapeJsonForScript(VIRTUAL_PREFIX)
  const cssStubSpecJson = escapeJsonForScript(CSS_STUB_SPEC)
  const cssStubUrlJson = escapeJsonForScript(CSS_STUB_URL)

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>Preview</title>
<style>${escapeStyleClose(css)}</style>
<script>
window.__replSources = ${sourcesJson};
window.__replMainFile = ${mainFileJson};
window.__replSsrEntry = ${ssrEntryJson};
window.__replVirtualPrefix = ${virtualPrefixJson};
window.__replBlobUrls = [];
(function () {
  var baseMap = ${baseImportMapJson};
  var imports = Object.assign({}, baseMap && baseMap.imports ? baseMap.imports : {});
  imports[${cssStubSpecJson}] = ${cssStubUrlJson};
  var sources = window.__replSources;
  var prefix = window.__replVirtualPrefix;
  Object.keys(sources).forEach(function (filename) {
    var url = URL.createObjectURL(new Blob([sources[filename]], { type: 'text/javascript' }));
    window.__replBlobUrls.push(url);
    imports[prefix + filename] = url;
  });
  var mapEl = document.createElement('script');
  mapEl.type = 'importmap';
  mapEl.textContent = JSON.stringify({
    imports: imports,
    scopes: baseMap && baseMap.scopes ? baseMap.scopes : {},
  });
  document.head.appendChild(mapEl);
  window.addEventListener('pagehide', function () {
    window.__replBlobUrls.forEach(function (u) {
      try { URL.revokeObjectURL(u); } catch (e) {}
    });
  });
})();
window.__errors = [];
window.onerror = function (msg, src, line, col) {
  parent.postMessage({ type: 'preview-error', message: String(msg) + ' (' + line + ':' + col + ')' }, '*');
};
window.addEventListener('unhandledrejection', function (e) {
  var reason = e && e.reason;
  parent.postMessage({ type: 'preview-error', message: String((reason && reason.message) || reason) }, '*');
});
// Report document.title live (browser-tab style), on load and on change.
(function () {
  var postTitle = function () {
    try { parent.postMessage({ type: 'preview-title', title: document.title }, '*'); } catch (e) {}
  };
  postTitle();
  window.addEventListener('DOMContentLoaded', postTitle);
  new MutationObserver(postTitle).observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true,
  });
})();
// Mirror console output to the parent.
(function () {
  var serialize = function (a) {
    if (typeof a === 'string') return a;
    if (a instanceof Error) return a.stack || (a.name + ': ' + a.message);
    try {
      var s = JSON.stringify(a);
      return s === undefined ? String(a) : s;
    } catch (err) {
      try { return String(a); } catch (e) { return '[unserializable]'; }
    }
  };
  ['log', 'info', 'warn', 'error', 'debug'].forEach(function (level) {
    var orig = console[level].bind(console);
    console[level] = function () {
      try {
        parent.postMessage({ type: 'preview-console', level: level, args: Array.prototype.map.call(arguments, serialize).slice(0, 10) }, '*');
      } catch (e) {}
      return orig.apply(null, arguments);
    };
  });
})();
<\/script>
</head>
<body>
<div id="root"></div>
<script>
(function () {
  var sprite = ${spriteJson};
  if (!sprite) return;
  try {
    var doc = new DOMParser().parseFromString(sprite, 'image/svg+xml');
    if (doc.querySelector('parsererror')) return;
    var svg = doc.documentElement;
    if (!svg || svg.tagName.toLowerCase() !== 'svg') return;
    var wrap = document.createElement('div');
    wrap.style.display = 'none';
    wrap.setAttribute('aria-hidden', 'true');
    wrap.appendChild(document.importNode(svg, true));
    document.body.appendChild(wrap);
  } catch (e) {}
})();
<\/script>
<script type="module">
const sources = window.__replSources;
const prefix = window.__replVirtualPrefix;
const mainFile = window.__replMainFile;
const ssrEntry = window.__replSsrEntry;
const keys = Object.keys(sources);
const entrySpec = sources[mainFile] !== undefined
  ? prefix + mainFile
  : (keys.length ? prefix + keys[0] : null);
const ssrEntrySpec = sources[ssrEntry] !== undefined ? prefix + ssrEntry : null;

if (${ssr ? 'true' : 'false'}) {
  try {
    const React = await import('react');
    const { renderToString } = await import('react-dom/server');
    const { hydrateRoot } = await import('react-dom/client');
    if (!ssrEntrySpec) throw new Error('No SSR entry file found: ' + ssrEntry);
    const mod = await import(ssrEntrySpec);
    const Root = mod.default || mod.App;
    if (!Root) throw new Error('SSR entry has no default export: ' + ssrEntry);
    const report = (err) => parent.postMessage({ type: 'preview-error', message: 'Hydration: ' + String((err && err.message) || err) }, '*');
    const html = renderToString(React.createElement(Root));
    const container = document.getElementById('root');
    container.innerHTML = html;
    parent.postMessage({ type: 'ssr-output', html }, '*');
    hydrateRoot(container, React.createElement(Root), {
      onUncaughtError: report,
      onCaughtError: report,
    });
    parent.postMessage({ type: 'ssr-hydrated' }, '*');
  } catch (err) {
    parent.postMessage({ type: 'preview-error', message: 'SSR: ' + String((err && err.message) || err) }, '*');
  }
} else if (entrySpec) {
  await import(entrySpec);
} else {
  const pre = document.createElement('pre');
  pre.textContent = 'No entry file found: ' + mainFile;
  document.body.replaceChildren(pre);
}
<\/script>
</body>
</html>`
}

export interface PreviewLog {
  level: string
  text: string
}

const MAX_LOGS = 200

export default function Preview({
  store,
  reloadKey,
  ssr,
  onSsrOutput,
}: {
  store: ReplStore
  reloadKey: number
  ssr: boolean
  onSsrOutput: (html: string) => void
}) {
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const rewriteCacheRef = useRef(new Map<string, RewriteCacheEntry>())
  const [runtimeError, setRuntimeError] = useState('')
  const [logs, setLogs] = useState<PreviewLog[]>([])
  const [previewTitle, setPreviewTitle] = useState('Preview')

  const baseImportMapJson = useMemo(
    () => escapeJsonForScript(store.importMap),
    [store.importMap],
  )

  // CodeEditor already debounces edits when autoSave is on, so rebuild
  // directly here without stacking a second debounce delay.
  const srcDoc = useMemo(
    () => buildSrcDoc(store, ssr, rewriteCacheRef.current, baseImportMapJson),
    [store.files, baseImportMapJson, store.mainFile, ssr],
  )

  useEffect(() => {
    if (!ssr) onSsrOutput('')
  }, [ssr, onSsrOutput])

  useEffect(() => {
    setRuntimeError('')
    setLogs([])
    setPreviewTitle('Preview')
    if (ssr) onSsrOutput('')
    const handler = (e: MessageEvent) => {
      if (e.source !== iframeRef.current?.contentWindow) return
      const data = e.data
      if (!data || typeof data !== 'object') return
      if (data.type === 'preview-error' && typeof data.message === 'string') {
        setRuntimeError(data.message)
      } else if (data.type === 'ssr-output' && typeof data.html === 'string') {
        onSsrOutput(data.html)
      } else if (data.type === 'preview-title' && typeof data.title === 'string') {
        setPreviewTitle(data.title || 'Untitled')
      } else if (data.type === 'preview-console' && Array.isArray(data.args)) {
        const level = ALLOWED_LOG_LEVELS.has(data.level) ? data.level : 'log'
        const text = data.args.map((a: unknown) => String(a)).join(' ')
        setLogs((prev) => [...prev.slice(-MAX_LOGS + 1), { level, text }])
      }
    }
    window.addEventListener('message', handler)
    return () => window.removeEventListener('message', handler)
  }, [srcDoc, reloadKey, ssr, onSsrOutput])

  return (
    <div className="preview-container">
      {runtimeError && <div className="runtime-error">{runtimeError}</div>}
      <div className="preview-titlebar" title={previewTitle}>
        <span className="preview-title-text">{previewTitle}</span>
      </div>
      <iframe
        ref={iframeRef}
        key={reloadKey}
        title="preview"
        sandbox="allow-scripts allow-modals"
        srcDoc={srcDoc}
        className="preview-iframe"
      />
      {logs.length > 0 && (
        <div className="console-panel">
          <div className="console-header">
            <span>console ({logs.length})</span>
            <button onClick={() => setLogs([])}>Clear</button>
          </div>
          <div className="console-logs">
            {logs.map((log, i) => (
              <div key={i} className={`console-log console-${log.level}`}>
                {log.text}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
