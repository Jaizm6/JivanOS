import React from 'react';
import { AlertTriangle, Download, RefreshCw } from 'lucide-react';
import { appendSafetyLog, downloadRecoverableData } from '../../utils/appSafety';

interface Props {
  children: React.ReactNode;
  fallbackTitle?: string;
  onReset?: () => void;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: React.ErrorInfo | null;
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
    };
  }

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error, errorInfo: null };
  }

  public componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    const msg = error?.message || '';
    appendSafetyLog('error', error?.name || 'render_error', msg);

    const isStaleChunkOrReactMismatch =
      msg.includes("reading 'useState'") ||
      msg.includes("reading 'useEffect'") ||
      msg.includes("reading 'useContext'") ||
      msg.includes('Invalid hook call') ||
      msg.includes('dynamically imported module') ||
      msg.includes('Importing a module script failed') ||
      msg.includes('ChunkLoadError');

    if (isStaleChunkOrReactMismatch && typeof window !== 'undefined') {
      try {
        const key = 'jivanos_chunk_reload_at';
        const lastReload = Number(sessionStorage.getItem(key) || '0');
        if (Date.now() - lastReload > 10000) {
          sessionStorage.setItem(key, String(Date.now()));
          window.location.reload();
          return;
        }
      } catch (err) {
        appendSafetyLog('warn', 'chunk_reload_guard_failed', err);
      }
    }
    this.setState({ errorInfo });
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, error: null, errorInfo: null });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  private handleExportData = (): void => {
    downloadRecoverableData();
  };

  public render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          data-testid="error-boundary-fallback"
          className="p-6 sm:p-8 rounded-3xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/50 shadow-xl max-w-2xl mx-auto my-8"
        >
          <div className="flex items-center gap-3 text-rose-600 dark:text-rose-400 mb-3">
            <div className="p-2.5 rounded-2xl bg-rose-100 dark:bg-rose-950/60">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                {this.props.fallbackTitle || 'Something went wrong on this screen'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Your data is safe. Other tabs remain usable, or you can export a copy below.
              </p>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-700 dark:text-slate-300 overflow-x-auto my-4 max-h-40">
            {this.state.error?.message || 'Unknown runtime error'}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={this.handleReset}
              className="min-h-[44px] flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reload</span>
            </button>
            <button
              type="button"
              onClick={this.handleExportData}
              className="min-h-[44px] flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export my data</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
