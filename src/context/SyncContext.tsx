import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { offlineQueueService, OfflineQueueItem } from '../services/offlineQueueService';
import { checkAndRunAutoBackup } from '../services/backupService';
import { useAuth } from './AuthContext';

export interface ConnectionHealth {
  online: boolean;
  latencyMs: number;
  firestoreOk: boolean;
  checkedAt: Date;
}

interface SyncContextType {
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  lastSyncTime: Date | null;
  lastBackupTime: Date | null;
  syncError: string | null;
  offlineQueue: OfflineQueueItem[];
  connectionHealth: ConnectionHealth | null;
  isDiagnosticsOpen: boolean;
  openDiagnostics: () => void;
  closeDiagnostics: () => void;
  addSyncTask: (
    promise: Promise<any>,
    meta?: {
      collection?: string;
      docId?: string;
      action?: 'set' | 'update' | 'delete';
      data?: any;
      description?: string;
    }
  ) => void;
  forceSyncNow: () => Promise<{ processed: number; failed: number }>;
  testConnection: () => Promise<ConnectionHealth>;
  removeOfflineItem: (id: string) => Promise<void>;
  clearOfflineQueue: () => Promise<void>;
  refreshQueue: () => Promise<void>;
}

const SyncContext = createContext<SyncContextType | undefined>(undefined);

export const SyncProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [isOnline, setIsOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [activeTasks, setActiveTasks] = useState<number>(0);
  const [offlineQueue, setOfflineQueue] = useState<OfflineQueueItem[]>([]);
  const [lastSyncTime, setLastSyncTime] = useState<Date | null>(() => {
    const saved = localStorage.getItem('odonto_last_sync_time');
    return saved ? new Date(saved) : null;
  });
  const [lastBackupTime, setLastBackupTime] = useState<Date | null>(() => {
    const saved = localStorage.getItem('odonto_last_backup_time');
    return saved ? new Date(saved) : null;
  });
  const [syncError, setSyncError] = useState<string | null>(null);
  const [connectionHealth, setConnectionHealth] = useState<ConnectionHealth | null>(null);
  const [isDiagnosticsOpen, setIsDiagnosticsOpen] = useState<boolean>(false);

  const isProcessingQueue = useRef(false);

  const refreshQueue = useCallback(async () => {
    try {
      const queue = await offlineQueueService.getQueue();
      setOfflineQueue(queue);
    } catch (e) {
      console.warn('Erro ao carregar fila offline:', e);
    }
  }, []);

  // Forçar envio imediato da fila
  const forceSyncNow = useCallback(async () => {
    if (isProcessingQueue.current) return { processed: 0, failed: 0 };
    isProcessingQueue.current = true;
    setActiveTasks(prev => prev + 1);
    setSyncError(null);

    try {
      const result = await offlineQueueService.processQueue();
      const now = new Date();
      setLastSyncTime(now);
      localStorage.setItem('odonto_last_sync_time', now.toISOString());

      if (result.failed > 0) {
        setSyncError(`${result.failed} item(ns) falharam na sincronização. Verifique sua conexão.`);
      }
      await refreshQueue();
      return { processed: result.processed, failed: result.failed };
    } catch (err: any) {
      console.error('Falha geral no processador de sincronização:', err);
      setSyncError(err?.message || 'Erro durante a sincronização');
      return { processed: 0, failed: 0 };
    } finally {
      isProcessingQueue.current = false;
      setActiveTasks(prev => Math.max(0, prev - 1));
    }
  }, [refreshQueue]);

  // Testar conexão ativa e latência
  const testConnection = useCallback(async (): Promise<ConnectionHealth> => {
    const start = performance.now();
    let online = navigator.onLine;
    let latencyMs = 0;
    let firestoreOk = true;

    try {
      const res = await fetch('/api/health', { method: 'GET', cache: 'no-store' });
      latencyMs = Math.round(performance.now() - start);
      // Se o endpoint retornou 200 OK, a conexão está 100% ativa
      online = res.ok;
    } catch {
      latencyMs = Math.round(performance.now() - start);
      // Se /api/health falhou por oscilação de rota, usa status nativo do navegador
      online = navigator.onLine;
    }

    const health: ConnectionHealth = {
      online,
      latencyMs,
      firestoreOk,
      checkedAt: new Date()
    };

    setConnectionHealth(health);
    setIsOnline(online);
    return health;
  }, []);

  // Registra task de sincronização com persistência offline automática
  const addSyncTask = useCallback(async (
    promise: Promise<any>,
    meta?: {
      collection?: string;
      docId?: string;
      action?: 'set' | 'update' | 'delete';
      data?: any;
      description?: string;
    }
  ) => {
    setActiveTasks(prev => prev + 1);

    // Se estiver explicitamente offline e tiver metadados, guarda direto na fila persistente
    if (!navigator.onLine && meta && meta.collection && meta.docId && meta.action) {
      try {
        await offlineQueueService.enqueue({
          action: meta.action,
          collection: meta.collection,
          docId: meta.docId,
          data: meta.data,
          description: meta.description
        });
        await refreshQueue();
      } catch (e) {
        console.error('Erro ao registrar na fila offline:', e);
      } finally {
        setActiveTasks(prev => Math.max(0, prev - 1));
      }
      return;
    }

    try {
      // Garantia de timeout de 6s para não prender a interface em "Salvando..."
      const timeoutPromise = new Promise((_, reject) => 
        setTimeout(() => reject(new Error('Tempo limite excedido na gravação')), 6000)
      );
      await Promise.race([promise, timeoutPromise]);
      const now = new Date();
      setLastSyncTime(now);
      localStorage.setItem('odonto_last_sync_time', now.toISOString());
    } catch (error: any) {
      console.error('Background sync error:', error);
      
      // Se a operação falhou e possuímos metadados da mutação, salva na fila offline persistente
      if (meta && meta.collection && meta.docId && meta.action) {
        try {
          await offlineQueueService.enqueue({
            action: meta.action,
            collection: meta.collection,
            docId: meta.docId,
            data: meta.data,
            description: meta.description || `Falha anterior: ${error?.message || 'Erro de rede'}`
          });
          await refreshQueue();
          setSyncError('Item salvo na fila offline para reenvio automático assim que a rede estabilizar.');
        } catch (enqueueErr) {
          console.error('Falha ao enfileirar no IndexedDB após erro de rede:', enqueueErr);
        }
      } else {
        setSyncError(error?.message || 'Erro ao sincronizar operação.');
      }
    } finally {
      setActiveTasks(prev => Math.max(0, prev - 1));
    }
  }, [refreshQueue]);

  const removeOfflineItem = useCallback(async (id: string) => {
    await offlineQueueService.removeItem(id);
    await refreshQueue();
  }, [refreshQueue]);

  const clearOfflineQueue = useCallback(async () => {
    await offlineQueueService.clearQueue();
    await refreshQueue();
  }, [refreshQueue]);

  // Monitoramento de eventos de rede
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      testConnection();
      // Ao reconectar, descarrega a fila pendente automaticamente
      forceSyncNow();
    };

    const handleOffline = () => {
      setIsOnline(false);
      setConnectionHealth(prev => prev ? { ...prev, online: false } : null);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Inicialização da fila
    refreshQueue();
    testConnection();

    // Verificação periódica a cada 60s
    const interval = setInterval(() => {
      if (navigator.onLine) {
        refreshQueue();
        if (offlineQueue.length > 0) {
          forceSyncNow();
        }
      }
    }, 60000);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      clearInterval(interval);
    };
  }, [forceSyncNow, refreshQueue, testConnection, offlineQueue.length]);

  // Checagem de rotina de backup automático no boot
  useEffect(() => {
    const timer = setTimeout(() => {
      checkAndRunAutoBackup(user?.uid).then(ran => {
        if (ran) {
          const now = new Date();
          setLastBackupTime(now);
          localStorage.setItem('odonto_last_backup_time', now.toISOString());
        }
      });
    }, 5000);

    return () => clearTimeout(timer);
  }, [user]);

  // Watchdog de segurança: reseta activeTasks se ficar preso > 0 por mais de 7 segundos
  useEffect(() => {
    if (activeTasks > 0) {
      const timer = setTimeout(() => {
        setActiveTasks(0);
      }, 7000);
      return () => clearTimeout(timer);
    }
  }, [activeTasks]);

  const isSyncing = activeTasks > 0;
  const pendingCount = offlineQueue.length;

  return (
    <SyncContext.Provider
      value={{
        isOnline,
        isSyncing,
        pendingCount,
        lastSyncTime,
        lastBackupTime,
        syncError,
        offlineQueue,
        connectionHealth,
        isDiagnosticsOpen,
        openDiagnostics: () => setIsDiagnosticsOpen(true),
        closeDiagnostics: () => setIsDiagnosticsOpen(false),
        addSyncTask,
        forceSyncNow,
        testConnection,
        removeOfflineItem,
        clearOfflineQueue,
        refreshQueue
      }}
    >
      {children}
    </SyncContext.Provider>
  );
};

export const useSync = () => {
  const context = useContext(SyncContext);
  if (context === undefined) {
    throw new Error('useSync must be used within a SyncProvider');
  }
  return context;
};
