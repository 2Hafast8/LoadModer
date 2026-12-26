import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface PanelErrorBoundaryProps {
  resetKey?: string;
  children: React.ReactNode;
}

interface PanelErrorBoundaryState {
  error: Error | null;
}

export class PanelErrorBoundary extends React.Component<
  PanelErrorBoundaryProps,
  PanelErrorBoundaryState
> {
  state: PanelErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): PanelErrorBoundaryState {
    return { error };
  }

  componentDidUpdate(prevProps: PanelErrorBoundaryProps): void {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  componentDidCatch(error: Error): void {
    console.error('[LoadModer Overlay PanelErrorBoundary]', error);
  }

  private handleRetry = (): void => {
    this.setState({ error: null });
  };

  render(): React.ReactNode {
    if (this.state.error) {
      return (
        <div className="h-full w-full flex flex-col items-center justify-center p-6 text-center bg-obsidian-bg/95">
          <div className="max-w-sm w-full rounded-xl border border-amber-500/40 bg-obsidian-card p-4 space-y-2.5 shadow-lg">
            <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-300 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div className="text-xs font-bold text-nordic-text">
              Panel gagal dimuat / Panel failed to load
            </div>
            <p className="text-[10px] font-mono text-nordic-muted break-words bg-obsidian-surface/80 border border-obsidian-border rounded p-2">
              {this.state.error.message || 'Unexpected render error'}
            </p>
            <button
              type="button"
              onClick={this.handleRetry}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-primary hover:bg-emerald-active text-black font-bold text-[11px] cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Coba Lagi / Retry</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
