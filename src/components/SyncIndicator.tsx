import React, { useState, useEffect, useRef } from 'react';
import { useSync } from '../context/SyncContext';
import { CloudUpload, Check, WifiOff, Cloud, RefreshCw } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { SyncDiagnosticsModal } from './sync/SyncDiagnosticsModal';

export const SyncIndicator: React.FC<{ variant?: 'header' | 'floating' }> = ({ variant = 'floating' }) => {
  const { isOnline, isSyncing, pendingCount, openDiagnostics } = useSync();
  const [showSaved, setShowSaved] = useState(false);
  const prevSyncing = useRef(isSyncing);

  useEffect(() => {
    if (prevSyncing.current && !isSyncing && isOnline && pendingCount === 0) {
      setShowSaved(true);
      const timer = setTimeout(() => setShowSaved(false), 2500);
      return () => clearTimeout(timer);
    }
    prevSyncing.current = isSyncing;
  }, [isSyncing, isOnline, pendingCount]);

  const isAlwaysActive = !isOnline || pendingCount > 0;
  const isVisible = isAlwaysActive || isSyncing || showSaved;

  return (
    <>
      <AnimatePresence>
        {isVisible && (
          <motion.button
            type="button"
            onClick={openDiagnostics}
            initial={{ opacity: 0, y: variant === 'floating' ? -8 : 0 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: variant === 'floating' ? -8 : 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className={`${
              variant === 'floating'
                ? 'hidden md:flex fixed top-4 right-4 z-40'
                : 'flex items-center'
            } items-center justify-center gap-2 px-3 py-1.5 rounded-lg bg-surface border border-border-subtle text-text-primary shadow-sm hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors cursor-pointer text-xs font-medium tabular-nums`}
            title="Abrir diagnóstico de conexão e fila offline"
          >
            {!isOnline ? (
              <>
                <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                <WifiOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" strokeWidth={1.5} />
                <span>Offline{pendingCount > 0 ? ` (${pendingCount})` : ''}</span>
              </>
            ) : pendingCount > 0 ? (
              <>
                <span className="w-2 h-2 rounded-full bg-accent shrink-0" />
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-accent" strokeWidth={1.5} />
                <span>Sincronizando ({pendingCount})</span>
              </>
            ) : isSyncing ? (
              <>
                <span className="w-2 h-2 rounded-full bg-accent shrink-0" />
                <CloudUpload className="w-3.5 h-3.5 text-accent" strokeWidth={1.5} />
                <span>Salvando</span>
              </>
            ) : showSaved ? (
              <>
                <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} />
                <span>Salvo</span>
              </>
            ) : (
              <>
                <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                <Cloud className="w-3.5 h-3.5 text-text-muted" strokeWidth={1.5} />
                <span>Sincronizado</span>
              </>
            )}
          </motion.button>
        )}
      </AnimatePresence>

      <SyncDiagnosticsModal />
    </>
  );
};
