import React, { useState } from 'react';
import { useSync } from '../../context/SyncContext';
import { confirmDialog } from '../../context/ToastContext';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Wifi, WifiOff, RefreshCw, Trash2, CheckCircle2, AlertTriangle, 
  Clock, Database, Activity, X, HardDrive, ShieldCheck, ArrowRight
} from 'lucide-react';

export const SyncDiagnosticsModal: React.FC = () => {
  const {
    isOnline,
    isSyncing,
    pendingCount,
    lastSyncTime,
    lastBackupTime,
    offlineQueue,
    connectionHealth,
    isDiagnosticsOpen,
    closeDiagnostics,
    forceSyncNow,
    testConnection,
    removeOfflineItem,
    clearOfflineQueue
  } = useSync();

  const [isTesting, setIsTesting] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);

  if (!isDiagnosticsOpen) return null;

  const handleTestConnection = async () => {
    setIsTesting(true);
    setSyncFeedback(null);
    try {
      const health = await testConnection();
      if (health.online) {
        setSyncFeedback(`Conexão ativa! Latência: ${health.latencyMs}ms`);
      } else {
        setSyncFeedback('Servidor inalcançável no momento.');
      }
    } catch {
      setSyncFeedback('Erro ao testar conectividade.');
    } finally {
      setIsTesting(false);
    }
  };

  const handleForceSync = async () => {
    setSyncFeedback(null);
    const result = await forceSyncNow();
    if (result.processed > 0) {
      setSyncFeedback(`${result.processed} item(ns) sincronizado(s) com sucesso!`);
    } else if (result.failed > 0) {
      setSyncFeedback(`${result.failed} item(ns) falharam. Verifique sua rede.`);
    } else {
      setSyncFeedback('Nenhum item pendente na fila para sincronizar.');
    }
  };

  const handleClearAll = async () => {
    if (await confirmDialog({
      title: 'Limpar fila offline',
      message: 'Tem certeza que deseja limpar toda a fila offline? Operações não salvas serão descartadas.',
      confirmLabel: 'Limpar fila',
      variant: 'danger',
    })) {
      await clearOfflineQueue();
      setSyncFeedback('Fila offline limpa.');
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl shadow-2xl max-w-2xl w-full overflow-hidden flex flex-col max-h-[90vh]"
        >
          {/* Header */}
          <div className="p-6 border-b border-zinc-150 dark:border-zinc-800 flex items-center justify-between bg-zinc-50/50 dark:bg-zinc-850/50">
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-2xl flex items-center justify-center ${
                isOnline 
                  ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800' 
                  : 'bg-rose-50 dark:bg-rose-950 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800'
              }`}>
                {isOnline ? <Wifi className="w-5 h-5" /> : <WifiOff className="w-5 h-5" />}
              </div>
              <div>
                <h3 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
                  Diagnóstico de Sincronização & Rede
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Monitoramento em tempo real do banco de dados e fila offline
                </p>
              </div>
            </div>
            <button
              onClick={closeDiagnostics}
              className="p-2 rounded-xl text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Body */}
          <div className="p-6 overflow-y-auto space-y-6 flex-1">
            
            {/* Status Grid Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              
              {/* Card Conexão */}
              <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200 dark:border-zinc-800">
                <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block mb-1">
                  Status da Rede
                </span>
                <div className="flex items-center gap-1.5">
                  <div className={`w-2 h-2 rounded-full ${isOnline ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                  <span className="text-sm font-bold text-zinc-800 dark:text-zinc-200">
                    {isOnline ? 'Online' : 'Desconectado'}
                  </span>
                </div>
                <span className="text-[11px] text-zinc-400 mt-1 block">
                  {connectionHealth?.latencyMs ? `${connectionHealth.latencyMs}ms de latência` : 'Rede monitorada'}
                </span>
              </div>

              {/* Card Fila Offline */}
              <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200 dark:border-zinc-800">
                <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block mb-1">
                  Fila Offline
                </span>
                <div className="flex items-center gap-1.5">
                  <Database className="w-4 h-4 text-indigo-500" />
                  <span className="text-sm font-bold text-zinc-800 dark:text-zinc-200">
                    {pendingCount} {pendingCount === 1 ? 'item' : 'itens'}
                  </span>
                </div>
                <span className="text-[11px] text-zinc-400 mt-1 block">
                  {pendingCount === 0 ? 'Tudo salvo' : 'Aguardando envio'}
                </span>
              </div>

              {/* Card Último Sync */}
              <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200 dark:border-zinc-800">
                <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block mb-1">
                  Último Sync
                </span>
                <div className="flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-amber-500" />
                  <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200 truncate">
                    {lastSyncTime ? lastSyncTime.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : 'Recentemente'}
                  </span>
                </div>
                <span className="text-[11px] text-zinc-400 mt-1 block truncate">
                  {lastSyncTime ? lastSyncTime.toLocaleDateString('pt-BR') : 'Hoje'}
                </span>
              </div>

              {/* Card Backup */}
              <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200 dark:border-zinc-800">
                <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block mb-1">
                  Último Backup
                </span>
                <div className="flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-500" />
                  <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200 truncate">
                    {lastBackupTime ? lastBackupTime.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : 'Automático'}
                  </span>
                </div>
                <span className="text-[11px] text-zinc-400 mt-1 block truncate">
                  {lastBackupTime ? lastBackupTime.toLocaleDateString('pt-BR') : 'Configurado'}
                </span>
              </div>
            </div>

            {/* Ações Rápidas */}
            <div className="flex flex-wrap gap-2.5 items-center">
              <button
                onClick={handleTestConnection}
                disabled={isTesting}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-750 text-xs font-semibold text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Activity className={`w-3.5 h-3.5 ${isTesting ? 'animate-spin' : ''}`} />
                {isTesting ? 'Testando Conexão...' : 'Testar Conexão Agora'}
              </button>

              <button
                onClick={handleForceSync}
                disabled={isSyncing || pendingCount === 0}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 shadow-sm"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                {isSyncing ? 'Sincronizando...' : 'Forçar Sincronização'}
              </button>

              {pendingCount > 0 && (
                <button
                  onClick={handleClearAll}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-medium transition-colors cursor-pointer ml-auto"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Limpar Fila
                </button>
              )}
            </div>

            {/* Feedback Message */}
            {syncFeedback && (
              <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-850 text-xs font-medium text-indigo-700 dark:text-indigo-300 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-indigo-500" />
                <span>{syncFeedback}</span>
              </div>
            )}

            {/* Tabela de Itens Pendentes na Fila Offline */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-zinc-500 uppercase tracking-wider">
                  Fila Persistente Offline ({pendingCount})
                </h4>
                <span className="text-[11px] text-zinc-400">
                  Armazenamento local seguro (IndexedDB)
                </span>
              </div>

              {pendingCount === 0 ? (
                <div className="p-6 rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 text-center bg-zinc-50/50 dark:bg-zinc-850/20">
                  <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2 opacity-80" />
                  <p className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">
                    Fila totalmente sincronizada!
                  </p>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Não há alterações pendentes. Todas as fichas, evoluções e agendas estão salvas.
                  </p>
                </div>
              ) : (
                <div className="border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden divide-y divide-zinc-150 dark:divide-zinc-800">
                  {offlineQueue.map((item) => (
                    <div key={item.id} className="p-3.5 flex items-center justify-between gap-3 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-850/50 transition-colors">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                            item.action === 'set' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' :
                            item.action === 'update' ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300' :
                            'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                          }`}>
                            {item.action}
                          </span>
                          <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 truncate">
                            {item.description}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 text-[11px] text-zinc-400 mt-1">
                          <span>Coleção: {item.collection}</span>
                          <span>Tentativas: {item.attempts}</span>
                          {item.lastError && (
                            <span className="text-rose-500 truncate max-w-[200px]" title={item.lastError}>
                              Erro: {item.lastError}
                            </span>
                          )}
                        </div>
                      </div>

                      <button
                        onClick={() => removeOfflineItem(item.id)}
                        className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                        title="Descartar item da fila"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

          </div>

          {/* Footer */}
          <div className="p-4 border-t border-zinc-150 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-850/50 flex items-center justify-between">
            <span className="text-xs text-zinc-400 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
              Proteção contra oscilação de internet ativa
            </span>

            <button
              onClick={closeDiagnostics}
              className="px-4 py-2 rounded-xl bg-zinc-200 dark:bg-zinc-700 hover:bg-zinc-300 dark:hover:bg-zinc-650 text-xs font-semibold text-zinc-800 dark:text-zinc-200 transition-colors cursor-pointer"
            >
              Fechar
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
