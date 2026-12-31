// Loaded via <script> in index.html (UMD global). Never `import` it —
// Vite cannot ESM-interop babel.js (no exports field), which is exactly
// what caused "Babel.transform is not a function".
function getBabel(): any {
  const B = (globalThis as any).Babel
  if (!B?.transform) {
    throw new Error(
      'Babel standalone not loaded. Check network access to cdn.jsdelivr.net.',
    )
  }
  return B
}

export const BINARY_ASSET_RE = /\.(png|jpe?g|gif|webp|avif|ico|bmp)$/i
export const JS_TS_RE = /\.(jsx?|tsx?)$/i

function babelTransform(
  filename: string,
  code: string,
  sourceMaps = false,
): { js: string; map: string; errors: string[] } {
  try {
    const Babel = getBabel()
    // Keep JSX parsing off for plain .ts files so generic arrow functions
    // like `const id = <T>(x: T) => x` parse cleanly.
    const isTSX = !/\.ts$/i.test(filename)
    const out = Babel.transform(code, {
      filename,
      presets: [
        ['typescript', { isTSX, allExtensions: true }],
        ['react', { runtime: 'automatic' }],
      ],
      sourceType: 'module',
      sourceMaps,
      sourceFileName: filename.split('/').pop(),
    })
    return {
      js: out.code || '',
      map: out.map ? JSON.stringify(out.map) : '',
      errors: [],
    }
  } catch (e: any) {
    return { js: '', map: '', errors: [e?.message || String(e)] }
  }
}

export function generateSourceMap(filename: string, code: string): string {
  if (!JS_TS_RE.test(filename)) return ''
  return babelTransform(filename, code, true).map
}

export function compileFile(
  filename: string,
  code: string,
): { js: string; css: string; map: string; errors: string[] } {
  if (/\.css$/i.test(filename)) {
    return { js: '', css: code, map: '', errors: [] }
  }
  if (/\.json$/i.test(filename)) {
    try {
      JSON.parse(code)
      return {
        js: `export default ${code}`,
        css: '',
        map: '',
        errors: [],
      }
    } catch (e: any) {
      return { js: '', css: '', map: '', errors: [`JSON error in ${filename}: ${e.message}`] }
    }
  }
  if (/\.svg$/i.test(filename)) {
    // SVG source -> data-URL module (like Vite's asset handling).
    return {
      js: `export default ${JSON.stringify(`data:image/svg+xml,${encodeURIComponent(code)}`)}`,
      css: '',
      map: '',
      errors: [],
    }
  }
  if (BINARY_ASSET_RE.test(filename)) {
    // Binary assets are stored as raw base64 in the file; wrap as data URL.
    // (See download.ts which reverses this on export.)
    const mime =
      /\.png$/i.test(filename) ? 'image/png'
      : /\.jpe?g$/i.test(filename) ? 'image/jpeg'
      : /\.gif$/i.test(filename) ? 'image/gif'
      : /\.webp$/i.test(filename) ? 'image/webp'
      : /\.avif$/i.test(filename) ? 'image/avif'
      : /\.ico$/i.test(filename) ? 'image/x-icon'
      : 'image/bmp'
    const payload = code.startsWith('data:') ? code : `data:${mime};base64,${code.trim()}`
    return { js: `export default ${JSON.stringify(payload)}`, css: '', map: '', errors: [] }
  }
  if (JS_TS_RE.test(filename)) {
    const { js, map, errors } = babelTransform(filename, code)
    return { js, css: '', map, errors }
  }
  return { js: '', css: '', map: '', errors: [] }
}

const RESOLVE_EXTENSIONS = [
  '.tsx',
  '.ts',
  '.jsx',
  '.js',
  '.json',
  '.svg',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.avif',
  '.ico',
  '.bmp',
]

const INDEX_FILES = ['index.tsx', 'index.ts', 'index.jsx', 'index.js']

/**
 * Resolve a relative import specifier ("./Foo", "../assets/logo") against
 * the known project file list.
 */
export function resolveRelativeImport(
  fromFile: string,
  importPath: string,
  allFiles: string[],
): string | null {
  if (!importPath.startsWith('.')) return null
  const cleanImport = importPath.split(/[?#]/, 1)[0]
  const dir = fromFile.slice(0, fromFile.lastIndexOf('/') + 1)
  const parts: string[] = []
  for (const seg of (dir + cleanImport).split('/')) {
    if (!seg || seg === '.') continue
    if (seg === '..') parts.pop()
    else parts.push(seg)
  }
  const resolved = parts.join('/')
  const fileSet = new Set(allFiles)
  const candidates = [
    resolved,
    ...RESOLVE_EXTENSIONS.map((ext) => `${resolved}${ext}`),
    ...INDEX_FILES.map((idx) => `${resolved}/${idx}`),
  ]
  for (const c of candidates) {
    if (fileSet.has(c)) return c
    const stripped = c.replace(/^\.\//, '')
    if (fileSet.has(stripped)) return stripped
  }
  return null
}

function unquoteJsString(raw: string): string {
  const quote = raw[0]
  const inner = raw.slice(1, -1)
  return inner.replace(/\\(.)/g, (_, ch: string) => {
    if (ch === 'n') return '\n'
    if (ch === 'r') return '\r'
    if (ch === 't') return '\t'
    if (ch === quote || ch === '\\') return ch
    return ch
  })
}

function isIdentChar(ch: string): boolean {
  return /[A-Za-z0-9_$]/.test(ch)
}

function readStringLiteral(code: string, start: number): number {
  const quote = code[start]
  let i = start + 1
  while (i < code.length) {
    if (code[i] === '\\') {
      i += 2
      continue
    }
    if (code[i] === quote) return i + 1
    i++
  }
  return code.length
}

function skipTemplateLiteral(code: string, start: number): number {
  let i = start + 1
  while (i < code.length) {
    if (code[i] === '\\') {
      i += 2
      continue
    }
    if (code[i] === '`') return i + 1
    if (code[i] === '$' && code[i + 1] === '{') {
      let depth = 1
      i += 2
      while (i < code.length && depth > 0) {
        const ch = code[i]
        if (ch === "'" || ch === '"') {
          i = readStringLiteral(code, i)
          continue
        }
        if (ch === '`') {
          i = skipTemplateLiteral(code, i)
          continue
        }
        if (ch === '/' && code[i + 1] === '/') {
          const nl = code.indexOf('\n', i + 2)
          i = nl === -1 ? code.length : nl + 1
          continue
        }
        if (ch === '/' && code[i + 1] === '*') {
          const end = code.indexOf('*/', i + 2)
          i = end === -1 ? code.length : end + 2
          continue
        }
        if (ch === '{') depth++
        else if (ch === '}') depth--
        i++
      }
      continue
    }
    i++
  }
  return code.length
}

/**
 * Rewrite relative module specifiers in JS module code while skipping
 * comments, string literals, and template literals.
 * Covers:
 *   - import ... from './x'
 *   - export ... from './x'
 *   - import './x' (side-effect imports, including CSS)
 *   - import('./x') (static-string dynamic imports)
 */
export function rewriteImports(
  js: string,
  filename: string,
  allFiles: string[],
  mapSpecifier: (specifier: { resolved: string | null; raw: string; isCss: boolean }) => string | null,
): string {
  const out: string[] = []
  let i = 0
  let lastSig = ''
  let lastWord = ''

  const skipTrivia = (pos: number): { pos: number; text: string } => {
    let p = pos
    while (p < js.length) {
      const ch = js[p]
      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f' || ch === '\v') {
        p++
        continue
      }
      if (ch === '/' && js[p + 1] === '/') {
        const nl = js.indexOf('\n', p + 2)
        p = nl === -1 ? js.length : nl + 1
        continue
      }
      if (ch === '/' && js[p + 1] === '*') {
        const end = js.indexOf('*/', p + 2)
        p = end === -1 ? js.length : end + 2
        continue
      }
      break
    }
    return { pos: p, text: js.slice(pos, p) }
  }

  const rewriteAt = (strStart: number): { next: number; chunk: string } | null => {
    const ch = js[strStart]
    if (ch !== "'" && ch !== '"') return null
    const strEnd = readStringLiteral(js, strStart)
    const rawLit = js.slice(strStart, strEnd)
    const rawSpec = unquoteJsString(rawLit)
    if (!rawSpec.startsWith('.')) return { next: strEnd, chunk: rawLit }
    const isCss = /\.css(?:[?#]|$)/i.test(rawSpec)
    const resolved = isCss ? null : resolveRelativeImport(filename, rawSpec, allFiles)
    const mapped = mapSpecifier({ resolved, raw: rawSpec, isCss })
    return { next: strEnd, chunk: mapped !== null ? JSON.stringify(mapped) : rawLit }
  }

  while (i < js.length) {
    const ch = js[i]
    if (ch === '/' && js[i + 1] === '/') {
      const nl = js.indexOf('\n', i + 2)
      const end = nl === -1 ? js.length : nl + 1
      out.push(js.slice(i, end))
      i = end
      continue
    }
    if (ch === '/' && js[i + 1] === '*') {
      const end = js.indexOf('*/', i + 2)
      const stop = end === -1 ? js.length : end + 2
      out.push(js.slice(i, stop))
      i = stop
      continue
    }
    if (ch === "'" || ch === '"') {
      const end = readStringLiteral(js, i)
      out.push(js.slice(i, end))
      lastSig = ch
      lastWord = ''
      i = end
      continue
    }
    if (ch === '`') {
      const end = skipTemplateLiteral(js, i)
      out.push(js.slice(i, end))
      lastSig = '`'
      lastWord = ''
      i = end
      continue
    }
    if (isIdentChar(ch)) {
      let end = i + 1
      while (end < js.length && isIdentChar(js[end])) end++
      const word = js.slice(i, end)
      const isMemberAccess = lastSig === '.'

      if (!isMemberAccess && word === 'from' && (lastSig === '}' || lastSig === '*' || lastWord !== '')) {
        const trivia = skipTrivia(end)
        const rw = rewriteAt(trivia.pos)
        if (rw) {
          out.push(word, trivia.text, rw.chunk)
          lastSig = js[trivia.pos]
          lastWord = ''
          i = rw.next
          continue
        }
      }

      if (!isMemberAccess && word === 'import') {
        const trivia = skipTrivia(end)
        const nextCh = js[trivia.pos]
        if (nextCh === "'" || nextCh === '"') {
          const rw = rewriteAt(trivia.pos)
          if (rw) {
            out.push(word, trivia.text, rw.chunk)
            lastSig = nextCh
            lastWord = ''
            i = rw.next
            continue
          }
        }
        if (nextCh === '(') {
          const innerTrivia = skipTrivia(trivia.pos + 1)
          const innerCh = js[innerTrivia.pos]
          if (innerCh === "'" || innerCh === '"') {
            const rw = rewriteAt(innerTrivia.pos)
            if (rw) {
              const afterStr = skipTrivia(rw.next)
              if (js[afterStr.pos] === ')' || js[afterStr.pos] === ',') {
                out.push(word, trivia.text, '(', innerTrivia.text, rw.chunk)
                lastSig = innerCh
                lastWord = ''
                i = rw.next
                continue
              }
            }
          }
        }
      }

      out.push(word)
      lastSig = word[word.length - 1]
      lastWord = word
      i = end
      continue
    }

    out.push(ch)
    if (ch !== ' ' && ch !== '\t' && ch !== '\n' && ch !== '\r' && ch !== '\f' && ch !== '\v') {
      lastSig = ch
      lastWord = ''
    }
    i++
  }

  return out.join('')
}
