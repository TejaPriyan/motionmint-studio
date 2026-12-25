import { Component, type ErrorInfo, type ReactNode } from 'react';
import { LuRotateCcw, LuTriangleAlert } from 'react-icons/lu';
import { Button } from './controls.tsx';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/** Catches unexpected runtime errors so the user always sees a recovery screen instead of a blank page. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('MotionMint Studio caught an error:', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="busy" role="alert" style={{ padding: 24 }}>
        <div className="empty" style={{ maxWidth: 460 }}>
          <LuTriangleAlert size={28} style={{ color: 'var(--danger)' }} aria-hidden="true" />
          <h3>Something went wrong</h3>
          <p>
            MotionMint Studio hit an unexpected error. Your saved projects in this browser are safe.
            {this.state.error.message ? ` (${this.state.error.message})` : ''}
          </p>
          <div className="row" style={{ justifyContent: 'center', marginTop: 6 }}>
            <Button onClick={() => this.setState({ error: null })}>Try again</Button>
            <Button variant="primary" onClick={() => window.location.reload()}>
              <LuRotateCcw size={15} aria-hidden="true" /> Reload app
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
