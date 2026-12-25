import { Component, type ErrorInfo, type ReactNode } from "react";

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(_e: Error, _i: ErrorInfo) {
    // Intentionally no logging of content; the error message may contain learner text.
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="grid min-h-screen place-items-center bg-arc-ground p-6 text-center text-arc-text">
        <div>
          <h1 className="text-xl font-semibold">Something went wrong</h1>
          <p className="mt-2 text-sm text-arc-text-muted">Your saved progress is safe.</p>
          <button onClick={() => location.reload()} className="mt-4 min-h-11 rounded-arc-button bg-arc-gold px-4 font-medium text-arc-ground">
            Reload
          </button>
        </div>
      </div>
    );
  }
}
