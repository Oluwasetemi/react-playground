export function utoa(data: string): string {
  const buffer = new TextEncoder().encode(data)
  const CHUNK_SIZE = 0x8000
  const chunks: string[] = []
  for (let i = 0; i < buffer.length; i += CHUNK_SIZE) {
    chunks.push(String.fromCharCode(...buffer.subarray(i, i + CHUNK_SIZE)))
  }
  return btoa(chunks.join(''))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

export function atou(base64: string): string {
  const normalized = base64.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
  const bin = atob(padded)
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

export function debounce<T extends (...args: any[]) => void>(
  fn: T,
  delay = 300,
): T {
  let timer: ReturnType<typeof setTimeout> | null = null
  return ((...args: any[]) => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => fn(...args), delay)
  }) as T
}

export function stripSrcPrefix(file: string): string {
  return file.replace(/^src\//, '')
}

export function addSrcPrefix(file: string): string {
  const cleaned = file.replace(/^(\.\/|\/)+/, '')
  if (!cleaned) return ''
  return cleaned.startsWith('src/') ? cleaned : `src/${cleaned}`
}
