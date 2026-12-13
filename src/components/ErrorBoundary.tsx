import React from 'react';
import { AlertTriangle, RotateCcw, RefreshCw, Home } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  fallback?: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error?: Error;
  showDetails?: boolean;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, showDetails: false };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo);
    const msg = error?.message || '';
    const isStaleModuleMismatch =
      msg.includes("reading 'useContext'") ||
      msg.includes('Invalid hook call') ||
      msg.includes('Failed to fetch dynamically imported module') ||
      msg.includes('Importing a module script failed');
    if (isStaleModuleMismatch && typeof window !== 'undefined') {
      try {
        const reloadKey = 'odonto_boundary_reload_at';
        const lastReload = Number(sessionStorage.getItem(reloadKey) || '0');
        const now = Date.now();
        if (now - lastReload > 15_000) {
          sessionStorage.setItem(reloadKey, String(now));
          window.location.reload();
        }
      } catch {
        // Ignore storage restrictions
      }
    }
  }

  handleReset = () => {
    this.setState({ hasError: false, error: undefined });
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;

      return (
        <div className="min-h-[400px] flex items-center justify-center p-6 text-center">
          <div className="max-w-md w-full bg-white dark:bg-zinc-900 rounded-3xl p-8 shadow-xl border border-zinc-100 dark:border-zinc-800">
            <div className="w-16 h-16 bg-red-50 dark:bg-red-500/10 rounded-2xl flex items-center justify-center text-red-600 dark:text-red-400 mx-auto mb-6">
              <AlertTriangle className="w-8 h-8" />
            </div>
            <h2 className="text-xl font-bold text-text-primary mb-2">Ops! Algo deu errado</h2>
            <p className="text-text-secondary mb-6 text-sm leading-relaxed">
              Ocorreu um erro inesperado ao carregar este conteúdo.
            </p>

            {this.state.error?.message && (
              <div className="mb-6 p-3 bg-red-50/50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-xl text-left">
                <p className="text-[11px] font-mono tabular-nums text-red-600 dark:text-red-400 break-words">
                  {this.state.error.message}
                </p>
              </div>
            )}

            <div className="flex flex-col gap-2.5">
              <button
                onClick={this.handleReset}
                className="flex items-center justify-center gap-2 w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold transition-colors shadow-lg shadow-indigo-500/20 active:scale-95 cursor-pointer text-sm"
              >
                <RefreshCw className="w-4 h-4" />
                Tentar Novamente
              </button>

              <button
                onClick={() => window.location.reload()}
                className="flex items-center justify-center gap-2 w-full py-2.5 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-text-primary rounded-xl font-semibold transition-colors active:scale-95 cursor-pointer text-xs"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Recarregar Aplicativo
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
