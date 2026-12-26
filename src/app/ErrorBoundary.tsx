import { Component, type ReactNode } from 'react'

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main style={{ padding: 'var(--gutter)', display: 'grid', gap: 'var(--space-4)' }}>
        <h1>This page didn't load</h1>
        <p>Check your connection, then reload. Your original files are not affected.</p>
        <p>
          <button className="button primary" onClick={() => location.reload()}>
            Reload
          </button>
        </p>
      </main>
    )
  }
}
