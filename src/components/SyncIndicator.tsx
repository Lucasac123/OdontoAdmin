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

  // Se estiver offline ou tiver itens pendentes na fila, sempre permanece acessível para o dentista
  const isAlwaysActive = !isOnline || pendingCount > 0;
  const isVisible = isAlwaysActive || isSyncing || showSaved;

  return (
    <>
      <AnimatePresence>
        {isVisible && (
          <motion.button
            type="button"
            onClick={openDiagnostics}
            initial={{ opacity: 0, y: variant === 'floating' ? -20 : 0, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: variant === 'floating' ? -20 : 0, scale: 0.9 }}
            className={`${
              variant === 'floating' 
                ? 'hidden md:flex fixed top-4 right-4 z-40' 
                : 'flex items-center'
            } flex items-center justify-center gap-2 px-3 py-1.5 rounded-full shadow-lg transition-all cursor-pointer text-xs font-bold ${
              !isOnline
                ? 'bg-amber-600 text-white hover:bg-amber-700'
                : pendingCount > 0
                ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                : isSyncing
                ? 'bg-indigo-600 text-white'
                : 'bg-emerald-600 text-white'
            }`}
            title="Clique para abrir Diagnóstico de Conexão e Fila Offline"
          >
            {!isOnline ? (
              <>
                <WifiOff className="w-3.5 h-3.5 animate-pulse" />
                <span>Offline {pendingCount > 0 ? `(${pendingCount})` : ''}</span>
              </>
            ) : pendingCount > 0 ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Sincronizando ({pendingCount})</span>
              </>
            ) : isSyncing ? (
              <>
                <CloudUpload className="w-3.5 h-3.5 animate-bounce" />
                <span>Salvando...</span>
              </>
            ) : showSaved ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Salvo</span>
              </>
            ) : (
              <>
                <Cloud className="w-3.5 h-3.5" />
                <span>Sincronizado</span>
              </>
            )}
          </motion.button>
        )}
      </AnimatePresence>

      {/* Modal global de diagnóstico */}
      <SyncDiagnosticsModal />
    </>
  );
};
