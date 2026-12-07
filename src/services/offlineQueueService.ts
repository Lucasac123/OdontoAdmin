import { auth, db, ensureFirestoreConnected, isBrowserOnline } from '../firebase';
import { collection, doc, setDoc, updateDoc, deleteDoc } from 'firebase/firestore';

export interface OfflineQueueItem {
  id: string;
  action: 'set' | 'update' | 'delete' | 'custom';
  collection: string;
  docId: string;
  data?: any;
  description: string;
  createdAt: number;
  attempts: number;
  lastAttemptAt: number | null;
  lastError: string | null;
  status: 'pending' | 'syncing' | 'failed' | 'completed';
}

export interface LocalSnapshotHeader {
  id: string;
  name: string;
  createdAt: string;
  sizeBytes: number;
  patientCount: number;
  appointmentCount: number;
  totalDocuments: number;
  isAuto: boolean;
}

export interface LocalSnapshot extends LocalSnapshotHeader {
  data: any;
}

const DB_NAME = 'OdontoCloud_DB_v2';
const DB_VERSION = 1;
const QUEUE_STORE = 'offline_queue';
const SNAPSHOTS_STORE = 'local_snapshots';

class OfflineQueueService {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private getDB(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise((resolve, reject) => {
      if (typeof window === 'undefined' || !window.indexedDB) {
        reject(new Error('IndexedDB não suportado neste navegador'));
        return;
      }

      const request = window.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const idb = (event.target as IDBOpenDBRequest).result;
        if (!idb.objectStoreNames.contains(QUEUE_STORE)) {
          const store = idb.createObjectStore(QUEUE_STORE, { keyPath: 'id' });
          store.createIndex('status', 'status', { unique: false });
          store.createIndex('createdAt', 'createdAt', { unique: false });
        }
        if (!idb.objectStoreNames.contains(SNAPSHOTS_STORE)) {
          const snapStore = idb.createObjectStore(SNAPSHOTS_STORE, { keyPath: 'id' });
          snapStore.createIndex('createdAt', 'createdAt', { unique: false });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    return this.dbPromise;
  }

  // --- Queue Methods ---

  async enqueue(item: {
    action: 'set' | 'update' | 'delete' | 'custom';
    collection: string;
    docId: string;
    data?: any;
    description?: string;
  }): Promise<string> {
    const id = `sync_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const fullItem: OfflineQueueItem = {
      id,
      action: item.action,
      collection: item.collection,
      docId: item.docId,
      data: item.data || null,
      description: item.description || `${item.action.toUpperCase()} em ${item.collection}/${item.docId}`,
      createdAt: Date.now(),
      attempts: 0,
      lastAttemptAt: null,
      lastError: null,
      status: 'pending'
    };

    try {
      const db = await this.getDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(QUEUE_STORE, 'readwrite');
        const store = tx.objectStore(QUEUE_STORE);
        const req = store.put(fullItem);
        req.onsuccess = () => resolve(id);
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      console.warn('Erro ao enfileirar no IndexedDB, tentando fallback em localStorage:', e);
      try {
        const list = this.getLocalStorageQueue();
        list.push(fullItem);
        localStorage.setItem('odonto_fallback_queue', JSON.stringify(list));
        return id;
      } catch (err) {
        console.error('Falha crítica ao persistir operação offline:', err);
        return id;
      }
    }
  }

  async getQueue(): Promise<OfflineQueueItem[]> {
    try {
      const db = await this.getDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(QUEUE_STORE, 'readonly');
        const store = tx.objectStore(QUEUE_STORE);
        const req = store.getAll();
        req.onsuccess = () => {
          const list = (req.result || []) as OfflineQueueItem[];
          list.sort((a, b) => a.createdAt - b.createdAt);
          resolve(list);
        };
        req.onerror = () => reject(req.error);
      });
    } catch {
      return this.getLocalStorageQueue();
    }
  }

  async removeItem(id: string): Promise<void> {
    try {
      const db = await this.getDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(QUEUE_STORE, 'readwrite');
        const store = tx.objectStore(QUEUE_STORE);
        const req = store.delete(id);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch {
      const list = this.getLocalStorageQueue().filter(i => i.id !== id);
      localStorage.setItem('odonto_fallback_queue', JSON.stringify(list));
    }
  }

  async updateItem(item: OfflineQueueItem): Promise<void> {
    try {
      const db = await this.getDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(QUEUE_STORE, 'readwrite');
        const store = tx.objectStore(QUEUE_STORE);
        const req = store.put(item);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch {
      const list = this.getLocalStorageQueue().map(i => i.id === item.id ? item : i);
      localStorage.setItem('odonto_fallback_queue', JSON.stringify(list));
    }
  }

  async clearQueue(): Promise<void> {
    try {
      const db = await this.getDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(QUEUE_STORE, 'readwrite');
        const store = tx.objectStore(QUEUE_STORE);
        const req = store.clear();
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch {
      localStorage.removeItem('odonto_fallback_queue');
    }
  }

  async processQueue(): Promise<{ processed: number; failed: number; total: number }> {
    if (!isBrowserOnline() || !auth.currentUser) {
      return { processed: 0, failed: 0, total: 0 };
    }

    const queue = await this.getQueue();
    const pending = queue.filter(item => item.status === 'pending' || item.status === 'failed');
    if (pending.length === 0) {
      return { processed: 0, failed: 0, total: 0 };
    }

    const connected = await ensureFirestoreConnected(auth.currentUser);
    if (!connected) {
      return { processed: 0, failed: 0, total: pending.length };
    }

    let processed = 0;
    let failed = 0;

    for (const item of pending) {
      item.status = 'syncing';
      item.attempts += 1;
      item.lastAttemptAt = Date.now();
      await this.updateItem(item);

      try {
        if (!item.collection || !item.docId) {
          // Operação customizada ou sem ref válida
          await this.removeItem(item.id);
          processed++;
          continue;
        }

        const docRef = doc(db, item.collection, item.docId);

        if (item.action === 'set') {
          await setDoc(docRef, item.data, { merge: true });
        } else if (item.action === 'update') {
          await updateDoc(docRef, item.data);
        } else if (item.action === 'delete') {
          await deleteDoc(docRef);
        }

        // Sucesso: remove da fila
        await this.removeItem(item.id);
        processed++;
      } catch (err: any) {
        console.warn(`Erro ao sincronizar item ${item.id}:`, err);
        failed++;
        item.status = 'failed';
        item.lastError = err?.message || 'Erro de sincronização';
        await this.updateItem(item);
      }
    }

    return { processed, failed, total: pending.length };
  }

  private getLocalStorageQueue(): OfflineQueueItem[] {
    try {
      const data = localStorage.getItem('odonto_fallback_queue');
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  }

  // --- Local Snapshots Methods (IndexedDB Disaster Recovery) ---

  async saveLocalSnapshot(snapshot: {
    name?: string;
    isAuto?: boolean;
    data: any;
    patientCount: number;
    appointmentCount: number;
    totalDocuments: number;
  }): Promise<string> {
    const id = `snap_${Date.now()}`;
    const name = snapshot.name || `Snapshot ${new Date().toLocaleDateString('pt-BR')} ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
    const jsonStr = JSON.stringify(snapshot.data);
    const sizeBytes = new Blob([jsonStr]).size;

    const fullSnapshot: LocalSnapshot = {
      id,
      name,
      createdAt: new Date().toISOString(),
      sizeBytes,
      patientCount: snapshot.patientCount,
      appointmentCount: snapshot.appointmentCount,
      totalDocuments: snapshot.totalDocuments,
      isAuto: !!snapshot.isAuto,
      data: snapshot.data
    };

    const db = await this.getDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SNAPSHOTS_STORE, 'readwrite');
      const store = tx.objectStore(SNAPSHOTS_STORE);
      const req = store.put(fullSnapshot);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });

    // Manter retenção máxima dos últimos 5 snapshots locais para não ocupar espaço excessivo
    await this.pruneOldSnapshots(5);

    return id;
  }

  async listSnapshots(): Promise<LocalSnapshotHeader[]> {
    try {
      const db = await this.getDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(SNAPSHOTS_STORE, 'readonly');
        const store = tx.objectStore(SNAPSHOTS_STORE);
        const req = store.getAll();
        req.onsuccess = () => {
          const list = (req.result || []) as LocalSnapshot[];
          const headers: LocalSnapshotHeader[] = list.map(({ data, ...header }) => header);
          headers.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
          resolve(headers);
        };
        req.onerror = () => reject(req.error);
      });
    } catch {
      return [];
    }
  }

  async getSnapshotData(id: string): Promise<any | null> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(SNAPSHOTS_STORE, 'readonly');
      const store = tx.objectStore(SNAPSHOTS_STORE);
      const req = store.get(id);
      req.onsuccess = () => {
        const snap = req.result as LocalSnapshot | undefined;
        resolve(snap ? snap.data : null);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async deleteSnapshot(id: string): Promise<void> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(SNAPSHOTS_STORE, 'readwrite');
      const store = tx.objectStore(SNAPSHOTS_STORE);
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  private async pruneOldSnapshots(maxKeep: number): Promise<void> {
    try {
      const snapshots = await this.listSnapshots();
      if (snapshots.length > maxKeep) {
        const toDelete = snapshots.slice(maxKeep);
        for (const snap of toDelete) {
          await this.deleteSnapshot(snap.id);
        }
      }
    } catch (e) {
      console.warn('Erro ao podar snapshots antigos:', e);
    }
  }
}

export const offlineQueueService = new OfflineQueueService();
