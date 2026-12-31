export interface ImportMap {
  imports?: Record<string, string | undefined>
  scopes?: Record<string, Record<string, string>>
}

const SEMVER_RE = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/

export function isValidSemver(version: unknown): version is string {
  return typeof version === 'string' && SEMVER_RE.test(version)
}

export function mergeImportMap(a: ImportMap, b: ImportMap): ImportMap {
  const scopes: Record<string, Record<string, string>> = {}
  for (const src of [a.scopes, b.scopes]) {
    if (!src || typeof src !== 'object') continue
    for (const [scopeKey, scopeMap] of Object.entries(src)) {
      if (!scopeMap || typeof scopeMap !== 'object') continue
      scopes[scopeKey] = { ...(scopes[scopeKey] || {}), ...scopeMap }
    }
  }
  return {
    imports: { ...(a.imports || {}), ...(b.imports || {}) },
    scopes,
  }
}

export const DEFAULT_REACT_VERSION = '19.3.0'

export function buildReactImportMap(
  reactVersion: string | null,
  productionMode: boolean,
): ImportMap {
  const version = isValidSemver(reactVersion) ? reactVersion : DEFAULT_REACT_VERSION
  // esm.sh ?dev / ?prod suffix controls dev vs prod builds.
  // NOTE: every entry point must carry the suffix. Prefix mappings
  // ('react-dom/') cannot append a query string, so 'react-dom/client'
  // (imported by main.tsx) needs an explicit entry — otherwise it loads
  // the default (prod) build while react loads dev, giving two React
  // copies and "Invalid hook call".
  const suffix = productionMode ? '?prod' : '?dev'
  const base = `https://esm.sh`
  return {
    imports: {
      react: `${base}/react@${version}${suffix}`,
      'react/': `${base}/react@${version}/`,
      'react/jsx-runtime': `${base}/react@${version}/jsx-runtime${suffix}`,
      'react/jsx-dev-runtime': `${base}/react@${version}/jsx-dev-runtime${suffix}`,
      'react-dom': `${base}/react-dom@${version}${suffix}`,
      'react-dom/client': `${base}/react-dom@${version}/client${suffix}`,
      'react-dom/server': `${base}/react-dom@${version}/server${suffix}`,
      'react-dom/': `${base}/react-dom@${version}/`,
    },
  }
}
