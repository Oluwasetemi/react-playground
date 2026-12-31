import { Component, type ErrorInfo, type ReactNode } from 'react'

export default class ErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[react-playground] Uncaught render error:', error, info)
  }

  private handleReload = () => {
    location.reload()
  }

  private handleReset = () => {
    try {
      history.replaceState({}, '', location.pathname + location.search)
    } catch {
      location.hash = ''
    }
    location.reload()
  }

  render() {
    if (this.state.error) {
      const e = this.state.error
      return (
        <div style={{ padding: 24, fontFamily: 'system-ui, sans-serif', color: '#c00' }}>
          <h2 style={{ marginTop: 0 }}>Something went wrong</h2>
          <p>{String(e?.message || e)}</p>
          <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
            <button type="button" onClick={this.handleReload}>
              Reload
            </button>
            <button type="button" onClick={this.handleReset}>
              Reset to default
            </button>
          </div>
          {e?.stack && (
            <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, opacity: 0.85 }}>
              {String(e.stack).slice(0, 3000)}
            </pre>
          )}
        </div>
      )
    }
    return this.props.children
  }
}
