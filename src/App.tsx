import { useCallback, useEffect, useRef, useState } from 'react'
import Header from './components/Header'
import Repl from './components/Repl'
import { useReplStore } from './repl/store'
import './styles.css'

const HASH_SYNC_DEBOUNCE_MS = 300

function readInitialHash(): { initialHash: string; ssrInit: boolean } {
  if (typeof location === 'undefined') return { initialHash: '', ssrInit: false }
  let hash = location.hash.slice(1)
  let ssrInit = false
  if (hash.startsWith('__SSR__')) {
    hash = hash.slice(7)
    ssrInit = true
  }
  return { initialHash: hash ? `#${hash}` : '', ssrInit }
}

export default function App() {
  const [{ initialHash, ssrInit }] = useState(readInitialHash)
  const store = useReplStore(initialHash)
  const [theme, setTheme] = useState<'dark' | 'light'>(() =>
    document.documentElement.classList.contains('dark') ? 'dark' : 'light',
  )
  const [reloadKey, setReloadKey] = useState(0)
  const [ssrMode, setSsrMode] = useState(ssrInit)
  const [autoSave, setAutoSave] = useState<boolean>(() => {
    try {
      return JSON.parse(localStorage.getItem('react-playground-auto-save') ?? 'true')
    } catch {
      return true
    }
  })

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    try {
      localStorage.setItem('react-playground-prefer-dark', String(theme === 'dark'))
    } catch {
      // Storage unavailable (private/restricted context)
    }
  }, [theme])

  const hasMountedRef = useRef(false)

  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true
      return
    }
    const timer = setTimeout(() => {
      try {
        const serialized = store.serialize()
        const withSsr = ssrMode ? serialized.replace(/^#/, '#__SSR__') : serialized
        if (location.hash !== withSsr) {
          history.replaceState({}, '', withSsr)
        }
      } catch (e) {
        console.warn('[react-playground] Failed to sync URL hash:', e)
      }
    }, HASH_SYNC_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [store.serialize, ssrMode])

  const toggleTheme = useCallback(() => {
    setTheme((t) => (t === 'dark' ? 'light' : 'dark'))
  }, [])

  const toggleAutoSave = useCallback(() => {
    setAutoSave((v) => {
      const next = !v
      try {
        localStorage.setItem('react-playground-auto-save', String(next))
      } catch {
        // Storage unavailable
      }
      return next
    })
  }, [])

  const toggleProd = useCallback(
    () => store.setProductionMode(!store.productionMode),
    [store.productionMode, store.setProductionMode],
  )
  const toggleSsr = useCallback(() => setSsrMode((v) => !v), [])
  const reload = useCallback(() => setReloadKey((k) => k + 1), [])

  return (
    <div className={theme === 'dark' ? 'app dark' : 'app'}>
      <Header
        store={store}
        theme={theme}
        ssr={ssrMode}
        autoSave={autoSave}
        onToggleTheme={toggleTheme}
        onToggleProd={toggleProd}
        onToggleSsr={toggleSsr}
        onToggleAutoSave={toggleAutoSave}
        onReload={reload}
      />
      <Repl store={store} theme={theme} reloadKey={reloadKey} ssr={ssrMode} autoSave={autoSave} />
    </div>
  )
}
