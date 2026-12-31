import type { ReplStore } from '../repl/store'
import { downloadProject } from '../download/download'
import VersionSelect from './VersionSelect'
import { DEFAULT_REACT_VERSION } from '../repl/importMap'
import Sun from '../icons/Sun'
import Moon from '../icons/Moon'
import Share from '../icons/Share'
import Download from '../icons/Download'
import GitHub from '../icons/GitHub'
import Reload from '../icons/Reload'

export const REPO_URL = 'https://github.com/Oluwasetemi/react-playground'

export default function Header({
  store,
  theme,
  ssr,
  autoSave,
  onToggleTheme,
  onToggleProd,
  onToggleSsr,
  onToggleAutoSave,
  onReload,
}: {
  store: ReplStore
  theme: 'dark' | 'light'
  ssr: boolean
  autoSave: boolean
  onToggleTheme: () => void
  onToggleProd: () => void
  onToggleSsr: () => void
  onToggleAutoSave: () => void
  onReload: () => void
}) {
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(location.href)
      alert('Sharable URL copied to clipboard.')
    } catch {
      alert('Failed to copy URL to clipboard.')
    }
  }

  return (
    <nav>
      <h1>
        <img alt="logo" src="/logo.svg" />
        <span>React Playground</span>
      </h1>
      <div className="links">
        <VersionSelect
          pkg="react"
          label="React"
          value={store.reactVersion || DEFAULT_REACT_VERSION}
          onChange={(v) => store.setReactVersion(v)}
        />
        <button
          type="button"
          title="Toggle dev/prod mode"
          aria-pressed={store.productionMode}
          className={store.productionMode ? 'toggle-prod prod' : 'toggle-prod'}
          onClick={onToggleProd}
        >
          <span>{store.productionMode ? 'PROD' : 'DEV'}</span>
        </button>
        <button
          type="button"
          title="Toggle server rendering mode"
          aria-pressed={ssr}
          className={ssr ? 'toggle-ssr enabled' : 'toggle-ssr'}
          onClick={onToggleSsr}
        >
          <span>{ssr ? 'SSR ON' : 'SSR OFF'}</span>
        </button>
        <button
          type="button"
          title="Toggle editor auto save mode"
          aria-pressed={autoSave}
          className={autoSave ? 'toggle-autosave enabled' : 'toggle-autosave'}
          onClick={onToggleAutoSave}
        >
          <span>{autoSave ? 'AutoSave ON' : 'AutoSave OFF'}</span>
        </button>
        <button
          type="button"
          title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          className="toggle-dark"
          onClick={onToggleTheme}
        >
          <span className="light">
            <Sun />
          </span>
          <span className="dark">
            <Moon />
          </span>
        </button>
        <button
          type="button"
          title="Copy sharable URL"
          aria-label="Copy sharable URL"
          className="share"
          onClick={copyLink}
        >
          <Share />
        </button>
        <button
          type="button"
          title="Reload preview"
          aria-label="Reload preview"
          className="reload"
          onClick={onReload}
        >
          <Reload />
        </button>
        <button
          type="button"
          title="Download project files"
          aria-label="Download project files"
          className="download"
          onClick={() => downloadProject(store)}
        >
          <Download />
        </button>
        <a
          href={REPO_URL}
          target="_blank"
          rel="noreferrer"
          title="View on GitHub"
          aria-label="View on GitHub"
          className="github"
        >
          <GitHub />
        </a>
      </div>
    </nav>
  )
}
