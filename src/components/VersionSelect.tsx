import { useEffect, useRef, useState } from 'react'
import Copy from '../icons/Copy'

const PRERELEASE_RE = /-(alpha|beta|rc|canary|next|experimental)/i

export default function VersionSelect({
  pkg,
  label,
  value,
  onChange,
}: {
  pkg: string
  label: string
  value: string
  onChange: (v: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [versions, setVersions] = useState<string[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const loadingRef = useRef(false)

  useEffect(() => {
    if (!expanded) return
    const close = () => setExpanded(false)
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false)
    }
    window.addEventListener('click', close)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('click', close)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [expanded])

  async function loadVersions() {
    if (loadingRef.current) return
    loadingRef.current = true
    setError(null)
    try {
      const res = await fetch(`https://data.jsdelivr.com/v1/package/npm/${pkg}`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = (await res.json()) as { versions?: string[] }
      let list = Array.isArray(data.versions) ? data.versions : []
      if (pkg === 'react') {
        list = list.filter((v) => !PRERELEASE_RE.test(v)).slice(0, 30)
      }
      setVersions(list)
    } catch {
      setError('Failed to load versions')
    } finally {
      loadingRef.current = false
    }
  }

  function toggle(e: React.MouseEvent) {
    e.stopPropagation()
    setExpanded((v) => !v)
    if (!versions && !loadingRef.current) {
      void loadVersions()
    }
  }

  async function copyVersion(v: string) {
    try {
      await window.navigator.clipboard.writeText(v)
      alert(`${label.replace(/Version$/, 'version')} has been copied to clipboard.`)
    } catch {
      alert('Failed to copy version to clipboard.')
    }
  }

  return (
    <div className="version" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className="active-version"
        aria-expanded={expanded}
        aria-haspopup="listbox"
        onClick={toggle}
      >
        {label} <span className="number">{value}</span>
      </button>
      {expanded && (
        <ul className="versions expanded" role="listbox" aria-label={`${label} versions`}>
          {error && (
            <li className="versions-item">
              <button
                type="button"
                className="version-option"
                onClick={() => void loadVersions()}
              >
                {error} — retry
              </button>
            </li>
          )}
          {!error && !versions && (
            <li>
              <span className="versions-loading">loading...</span>
            </li>
          )}
          {versions?.map((ver) => (
            <li
              key={ver}
              role="option"
              aria-selected={ver === value}
              className={`versions-item${ver === value ? ' active' : ''}`}
            >
              <button
                type="button"
                className="version-option"
                onClick={() => {
                  onChange(ver)
                  setExpanded(false)
                }}
              >
                v{ver}
              </button>
              <button
                type="button"
                title="Copy Version"
                aria-label={`Copy version ${ver}`}
                className="version-copy"
                onClick={() => void copyVersion(`v${ver}`)}
              >
                <Copy />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
