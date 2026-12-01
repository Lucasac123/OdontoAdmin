import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  variant?: 'danger' | 'warning' | 'info';
  isLoading?: boolean;
  errorMessage?: string | null;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen,
  title,
  message,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  onConfirm,
  onCancel,
  variant = 'danger',
  isLoading = false,
  errorMessage = null,
}) => {
  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[125] flex items-center justify-center p-4 no-print">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="absolute inset-0 bg-black/45 backdrop-blur-xs"
            onClick={isLoading ? undefined : onCancel}
          />
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="bg-surface w-full max-w-md rounded-2xl shadow-xl border border-border-subtle overflow-hidden relative z-10"
            role="dialog"
            aria-modal="true"
            aria-label={title}
          >
            <div className="p-5">
              <div className="flex items-start gap-3.5">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    variant === 'danger'
                      ? 'bg-red-500/10 text-red-600 dark:text-red-400'
                      : variant === 'warning'
                        ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                        : 'bg-accent/10 text-accent'
                  }`}
                >
                  <AlertTriangle className="w-5 h-5" strokeWidth={1.5} />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="font-display text-lg font-semibold text-text-primary mb-1">
                    {title}
                  </h3>
                  <p className="text-sm text-text-secondary leading-relaxed whitespace-pre-line">
                    {message}
                  </p>
                </div>
                {!isLoading && (
                  <button
                    type="button"
                    onClick={onCancel}
                    className="text-text-muted hover:text-text-primary p-1 rounded-lg transition-colors cursor-pointer"
                    aria-label="Fechar"
                  >
                    <X className="w-4 h-4" strokeWidth={1.5} />
                  </button>
                )}
              </div>
              {errorMessage && (
                <div className="mt-4 p-3 bg-red-500/10 border border-red-500/20 rounded-xl flex items-center gap-2 text-red-600 dark:text-red-400 text-xs font-medium">
                  <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                  <p>{errorMessage}</p>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 bg-surface-raised/50 border-t border-border-subtle flex flex-col-reverse sm:flex-row gap-2 justify-end">
              <button
                type="button"
                onClick={onCancel}
                disabled={isLoading}
                className="h-9 px-4 rounded-lg text-xs font-medium text-text-secondary hover:bg-surface-raised transition-colors disabled:opacity-50 cursor-pointer"
              >
                {cancelLabel}
              </button>
              <button
                type="button"
                onClick={onConfirm}
                disabled={isLoading}
                className={`h-9 px-4 rounded-lg text-xs font-medium text-white transition-colors flex items-center justify-center gap-2 cursor-pointer ${
                  variant === 'danger'
                    ? 'bg-red-600 hover:bg-red-700'
                    : variant === 'warning'
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-accent hover:bg-accent-hover'
                } disabled:opacity-70`}
              >
                {isLoading && (
                  <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                )}
                {confirmLabel}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
