import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  fallback: ReactNode
  children: ReactNode
}

interface State {
  failed: boolean
}

/** Aísla una parte de la UI (p. ej. la escena 3D) para que un error no tumbe toda la página. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.warn('Vista aislada por un error:', error.message, info.componentStack?.split('\n')[1]?.trim() ?? '')
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
