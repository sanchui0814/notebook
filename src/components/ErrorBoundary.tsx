import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Icon } from './Icon';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

// Last-resort guard: without a boundary, any render-time exception unmounts
// the whole tree and leaves a blank white window.
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Uncaught render error:', error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="unlock-screen">
        <div className="unlock-card" style={{ width: 360 }}>
          <div className="unlock-icon" style={{ background: 'rgba(255,59,48,0.12)', color: 'var(--text-danger)' }}>
            <Icon name="info" size={26} />
          </div>
          <div className="unlock-title">Something went wrong</div>
          <div className="unlock-note">
            <strong>{error.message}</strong>
            The app hit an unexpected rendering error. Your notes stay in the
            local database; reloading does not delete anything.
          </div>
          <button className="btn primary" onClick={() => window.location.reload()}>
            Reload NoteBook
          </button>
        </div>
      </div>
    );
  }
}
