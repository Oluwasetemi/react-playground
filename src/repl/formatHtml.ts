// Minimal HTML pretty-printer for the SSR output tab (display only —
// the raw renderToString output is kept verbatim in state).

const VOID_ELEMENTS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
])

const RAW_TEXT_ELEMENTS = new Set(['script', 'style', 'pre', 'textarea'])

function readTagEnd(html: string, start: number): number {
  let quote: string | null = null
  for (let i = start + 1; i < html.length; i++) {
    const ch = html[i]
    if (quote) {
      if (ch === quote) quote = null
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (ch === '>') {
      return i + 1
    }
  }
  return html.length
}

export function formatHtml(html: string, indentSize = 2): string {
  const pad = (depth: number) => ' '.repeat(depth * indentSize)
  const lines: string[] = []
  let depth = 0
  let i = 0

  while (i < html.length) {
    if (html.startsWith('<!--', i)) {
      const end = html.indexOf('-->', i + 4)
      const stop = end === -1 ? html.length : end + 3
      lines.push(pad(depth) + html.slice(i, stop).trim())
      i = stop
      continue
    }
    if (html[i] === '<') {
      const tagEnd = readTagEnd(html, i)
      const token = html.slice(i, tagEnd).trim()
      i = tagEnd
      if (token.startsWith('<!')) {
        lines.push(pad(depth) + token)
        continue
      }
      if (token.startsWith('</')) {
        depth = Math.max(0, depth - 1)
        lines.push(pad(depth) + token)
        continue
      }
      const name = token.slice(1).split(/[\s/>]/, 1)[0].toLowerCase()
      const selfClosing = token.endsWith('/>') || VOID_ELEMENTS.has(name)
      lines.push(pad(depth) + token)
      if (!selfClosing && RAW_TEXT_ELEMENTS.has(name)) {
        const closeRe = new RegExp(`<\\/${name}\\s*>`, 'gi')
        closeRe.lastIndex = i
        const closeMatch = closeRe.exec(html)
        if (closeMatch) {
          const inner = html.slice(i, closeMatch.index)
          if (inner.length > 0) lines.push(inner)
          lines.push(pad(depth) + closeMatch[0])
          i = closeMatch.index + closeMatch[0].length
          continue
        }
      }
      if (!selfClosing) depth++
      continue
    }
    const nextLt = html.indexOf('<', i)
    const stop = nextLt === -1 ? html.length : nextLt
    const text = html.slice(i, stop).replace(/\s+/g, ' ').trim()
    if (text) lines.push(pad(depth) + text)
    i = stop
  }
  return lines.join('\n')
}
