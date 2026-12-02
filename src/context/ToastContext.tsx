import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal';

export type ToastVariant = 'info' | 'success' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  message: string;
  variant: ToastVariant;
}

export interface ConfirmDialogOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'warning' | 'info';
}

export interface PromptDialogOptions {
  title: string;
  message: string;
  placeholder?: string;
  defaultValue?: string;
  confirmLabel?: string;
  cancelLabel?: string;
}

interface InternalConfirmState extends ConfirmDialogOptions {
  resolve: (value: boolean) => void;
}

interface InternalPromptState extends PromptDialogOptions {
  resolve: (value: string | null) => void;
}

type ToastListener = (toast: ToastItem) => void;
type ConfirmListener = (req: InternalConfirmState) => void;
type PromptListener = (req: InternalPromptState) => void;

let toastListener: ToastListener | null = null;
let confirmListener: ConfirmListener | null = null;
let promptListener: PromptListener | null = null;

function inferVariant(message: string): ToastVariant {
  const lower = message.toLowerCase();
  if (
    lower.startsWith('erro') ||
    lower.includes('erro ao') ||
    lower.includes('falha') ||
    lower.includes('inválid') ||
    lower.includes('negad') ||
    lower.includes('não foi possível') ||
    lower.includes('não coincidem') ||
    lower.includes('não encontramos') ||
    lower.includes('incorret') ||
    lower.includes('muito grande') ||
    lower.includes('já existe') ||
    lower.includes('não é possível')
  ) {
    return 'error';
  }
  if (
    lower.includes('sucesso') ||
    lower.includes('enviado') ||
    lower.includes('convertidos') ||
    lower.includes('autenticado') ||
    lower.includes('restaurados') ||
    lower.includes('atualizad')
  ) {
    return 'success';
  }
  if (
    lower.includes('atenção') ||
    lower.includes('pendente') ||
    lower.includes('selecione') ||
    lower.includes('preencha') ||
    lower.includes('adicione') ||
    lower.includes('nenhum') ||
    lower.includes('não possui') ||
    lower.includes('verificad')
  ) {
    return 'warning';
  }
  return 'info';
}

export function showToast(message: string, variant?: ToastVariant): void {
  const resolvedVariant = variant || inferVariant(message);
  if (!toastListener) {
    console.warn('[Toast]', resolvedVariant, message);
    return;
  }
  const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  toastListener({ id, message, variant: resolvedVariant });
}

export function confirmDialog(options: ConfirmDialogOptions | string): Promise<boolean> {
  const normalized: ConfirmDialogOptions =
    typeof options === 'string' ? { message: options } : options;
  if (!confirmListener) {
    return Promise.resolve(false);
  }
  return new Promise<boolean>((resolve) => {
    confirmListener!({ ...normalized, resolve });
  });
}

export function promptDialog(options: PromptDialogOptions): Promise<string | null> {
  if (!promptListener) {
    return Promise.resolve(null);
  }
  return new Promise<string | null>((resolve) => {
    promptListener!({ ...options, resolve });
  });
}

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<InternalConfirmState | null>(null);
  const [promptState, setPromptState] = useState<InternalPromptState | null>(null);
  const [promptValue, setPromptValue] = useState('');

  useEffect(() => {
    toastListener = (item) => {
      setToasts((prev) => [...prev.slice(-3), item]);
      const duration = item.message.length > 140 || item.message.includes('\n') ? 7500 : 4500;
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== item.id));
      }, duration);
    };

    confirmListener = (req) => {
      setConfirmState(req);
    };

    promptListener = (req) => {
      setPromptValue(req.defaultValue || '');
      setPromptState(req);
    };

    return () => {
      toastListener = null;
      confirmListener = null;
      promptListener = null;
    };
  }, []);

  const dismissToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  return (
    <>
      {children}

      {/* Non-blocking Toasts */}
      <div
        className="fixed bottom-[calc(max(0.75rem,env(safe-area-inset-bottom,0px))+74px)] md:bottom-4 right-4 z-[130] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none no-print"
        aria-live="polite"
      >
        <AnimatePresence initial={false}>
          {toasts.map((toast) => (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="pointer-events-auto bg-surface border border-border-subtle rounded-xl shadow-lg p-3.5 flex items-start gap-2.5 text-xs sm:text-sm text-text-primary"
              role="status"
            >
              {toast.variant === 'error' ? (
                <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" strokeWidth={1.5} />
              ) : toast.variant === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" strokeWidth={1.5} />
              ) : toast.variant === 'warning' ? (
                <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" strokeWidth={1.5} />
              ) : (
                <Info className="w-4 h-4 text-accent shrink-0 mt-0.5" strokeWidth={1.5} />
              )}
              <p className="flex-1 min-w-0 leading-relaxed whitespace-pre-line break-words">
                {toast.message}
              </p>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                className="text-text-muted hover:text-text-primary p-0.5 rounded transition-colors shrink-0 cursor-pointer"
                aria-label="Fechar aviso"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {/* Imperative Confirm Modal */}
      <ConfirmModal
        isOpen={Boolean(confirmState)}
        title={confirmState?.title || 'Confirmar ação'}
        message={confirmState?.message || ''}
        confirmLabel={confirmState?.confirmLabel || 'Confirmar'}
        cancelLabel={confirmState?.cancelLabel || 'Cancelar'}
        variant={confirmState?.variant || 'warning'}
        onConfirm={() => {
          const resolve = confirmState?.resolve;
          setConfirmState(null);
          resolve?.(true);
        }}
        onCancel={() => {
          const resolve = confirmState?.resolve;
          setConfirmState(null);
          resolve?.(false);
        }}
      />

      {/* Imperative Prompt Modal */}
      <AnimatePresence>
        {promptState && (
          <div className="fixed inset-0 z-[125] flex items-center justify-center p-4 no-print">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="absolute inset-0 bg-black/45 backdrop-blur-xs"
              onClick={() => {
                const resolve = promptState.resolve;
                setPromptState(null);
                resolve(null);
              }}
            />
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="bg-surface w-full max-w-lg rounded-2xl shadow-xl border border-border-subtle overflow-hidden relative z-10"
              role="dialog"
              aria-modal="true"
              aria-label={promptState.title}
            >
              <div className="p-5 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="font-display text-lg font-semibold text-text-primary">
                    {promptState.title}
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      const resolve = promptState.resolve;
                      setPromptState(null);
                      resolve(null);
                    }}
                    className="text-text-muted hover:text-text-primary p-1 rounded-lg transition-colors cursor-pointer"
                    aria-label="Fechar"
                  >
                    <X className="w-4 h-4" strokeWidth={1.5} />
                  </button>
                </div>
                <p className="text-xs sm:text-sm text-text-secondary leading-relaxed">
                  {promptState.message}
                </p>
                <textarea
                  autoFocus
                  rows={5}
                  value={promptValue}
                  onChange={(e) => setPromptValue(e.target.value)}
                  placeholder={promptState.placeholder || 'Cole ou digite o conteúdo aqui'}
                  className="w-full bg-surface-raised/60 border border-border-subtle rounded-xl px-3.5 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:ring-2 focus:ring-accent/15 focus:border-accent outline-none resize-y"
                />
              </div>
              <div className="px-5 py-3.5 bg-surface-raised/50 border-t border-border-subtle flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const resolve = promptState.resolve;
                    setPromptState(null);
                    resolve(null);
                  }}
                  className="h-9 px-4 rounded-lg text-xs font-medium text-text-secondary hover:bg-surface-raised transition-colors cursor-pointer"
                >
                  {promptState.cancelLabel || 'Cancelar'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const resolve = promptState.resolve;
                    const val = promptValue;
                    setPromptState(null);
                    resolve(val);
                  }}
                  className="h-9 px-4 rounded-lg text-xs font-medium bg-accent hover:bg-accent-hover text-white transition-colors cursor-pointer"
                >
                  {promptState.confirmLabel || 'Confirmar'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};
