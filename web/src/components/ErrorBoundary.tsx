// A crash in one page shows a recoverable message instead of a blank screen.
// The boundary resets when the path changes, so navigating away recovers.
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Alert } from './ui/alert';
import { Button } from './ui/button';

export class ErrorBoundary extends Component<
  { children: ReactNode; resetKey: string },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidUpdate(prev: { resetKey: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <Alert
        tone="destructive"
        title="This page hit an error"
        live
        action={
          <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
            Reload
          </Button>
        }
      >
        {this.state.error.message}
      </Alert>
    );
  }
}
