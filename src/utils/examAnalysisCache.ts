import type { RadiographicExam } from '../data/radiologyMockData';

// v5: bundled local pathology ONNX (/models/dental-pathology.onnx) now ships with the deploy,
// so cached Gemini-only analyses must not mask the new local detections for the same file.
export const CACHE_SCHEMA_VERSION = 'v5';
export const DB_NAME = 'odontoadmin_exam_cache';
export const STORE_NAME = 'analyses';
export const MAX_ENTRIES = 30;
export const TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type CachedExamPayload = Omit<
  RadiographicExam,
  'imageUrl' | 'imageBase64' | 'stlBase64'
>;

export interface ExamCacheEntry {
  key: string;
  exam: CachedExamPayload;
  briefChatReply: string;
  cachedAt: number;
  lastAccessedAt: number;
}

const memoryCache = new Map<string, ExamCacheEntry>();

function fnv1aHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return (
    (h1 >>> 0).toString(16).padStart(8, '0') +
    (h2 >>> 0).toString(16).padStart(8, '0')
  );
}

/**
 * Computes a deterministic SHA-256 hex digest for a base64 string, data URL, Blob, or byte buffer.
 * Falls back to dual 32-bit FNV-1a when WebCrypto subtle digest is unavailable.
 */
export async function computeFileSha256(
  base64OrBlob: string | Blob | ArrayBuffer | Uint8Array
): Promise<string> {
  let bytes: Uint8Array;
  if (typeof base64OrBlob === 'string') {
    const trimmed = base64OrBlob.trim();
    const clean = trimmed.includes(',') ? trimmed.split(',')[1] || '' : trimmed;
    if (typeof TextEncoder !== 'undefined') {
      bytes = new TextEncoder().encode(clean);
    } else {
      bytes = Uint8Array.from(clean, (ch) => ch.charCodeAt(0) & 0xff);
    }
  } else if (base64OrBlob instanceof Uint8Array) {
    bytes = base64OrBlob;
  } else if (base64OrBlob instanceof ArrayBuffer) {
    bytes = new Uint8Array(base64OrBlob);
  } else {
    const ab = await base64OrBlob.arrayBuffer();
    bytes = new Uint8Array(ab);
  }

  try {
    const subtle = typeof globalThis !== 'undefined' ? globalThis.crypto?.subtle : undefined;
    if (subtle) {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const digest = await subtle.digest('SHA-256', copy.buffer);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below
  }

  let str = '';
  for (let i = 0; i < Math.min(bytes.length, 65536); i++) {
    str += String.fromCharCode(bytes[i]);
  }
  return `fnv_${fnv1aHex(str)}_${bytes.length}`;
}

/**
 * Computes a deterministic SHA-256 cache key for an exam payload + model + question + patient context.
 * Falls back to dual 32-bit FNV-1a when WebCrypto subtle digest is unavailable.
 */
export async function computeExamCacheKey(params: {
  imageSignature: string;
  model: string;
  userQuestion?: string;
  patientContext?: string;
  fileType: string;
}): Promise<string> {
  const normalizedQuestion = (params.userQuestion || '').trim().toLowerCase();
  const normalizedContext = (params.patientContext || '').trim().toLowerCase();
  const patientContextHash = normalizedContext ? fnv1aHex(normalizedContext) : 'none';
  const raw = [
    CACHE_SCHEMA_VERSION,
    params.fileType,
    params.model || 'tier:balanced',
    normalizedQuestion,
    patientContextHash,
    params.imageSignature || '',
  ].join('|');

  try {
    const subtle = typeof globalThis !== 'undefined' ? globalThis.crypto?.subtle : undefined;
    if (subtle && typeof TextEncoder !== 'undefined') {
      const bytes = new TextEncoder().encode(raw);
      const digest = await subtle.digest('SHA-256', bytes);
      const arr = Array.from(new Uint8Array(digest));
      const hex = arr.map((b) => b.toString(16).padStart(2, '0')).join('');
      return `${CACHE_SCHEMA_VERSION}:${hex}`;
    }
  } catch {
    // Fallback below
  }

  return `${CACHE_SCHEMA_VERSION}:fnv_${fnv1aHex(raw)}_${raw.length}`;
}

export function stripHeavyExamFields(exam: RadiographicExam): CachedExamPayload {
  const { imageUrl: _url, imageBase64: _b64, stlBase64: _stl, ...rest } = exam;
  return rest;
}

function evictMemoryLru(): void {
  if (memoryCache.size <= MAX_ENTRIES) return;
  const entries = Array.from(memoryCache.values()).sort(
    (a, b) => a.lastAccessedAt - b.lastAccessedAt
  );
  const toRemove = entries.length - MAX_ENTRIES;
  for (let i = 0; i < toRemove; i++) {
    memoryCache.delete(entries[i].key);
  }
}

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet(key: string): Promise<ExamCacheEntry | null> {
  const db = await openCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as ExamCacheEntry) || null);
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onabort = () => db.close();
    } catch {
      try {
        db.close();
      } catch {}
      resolve(null);
    }
  });
}

async function idbPutWithEviction(entry: ExamCacheEntry): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(entry);

      const getAllReq = store.getAll();
      getAllReq.onsuccess = () => {
        const all = (getAllReq.result as ExamCacheEntry[]) || [];
        const now = Date.now();
        const valid: ExamCacheEntry[] = [];
        for (const item of all) {
          if (now - item.cachedAt > TTL_MS) {
            store.delete(item.key);
          } else {
            valid.push(item);
          }
        }
        if (valid.length > MAX_ENTRIES) {
          valid.sort((a, b) => a.lastAccessedAt - b.lastAccessedAt);
          const overflow = valid.length - MAX_ENTRIES;
          for (let i = 0; i < overflow; i++) {
            store.delete(valid[i].key);
          }
        }
      };

      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      try {
        db.close();
      } catch {}
      resolve();
    }
  });
}

async function idbDelete(key: string): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      try {
        db.close();
      } catch {}
      resolve();
    }
  });
}

export async function getCachedExamAnalysis(key: string): Promise<{
  exam: CachedExamPayload;
  briefChatReply: string;
  cachedAt: number;
} | null> {
  if (!key) return null;
  const now = Date.now();

  const mem = memoryCache.get(key);
  if (mem) {
    if (now - mem.cachedAt > TTL_MS) {
      memoryCache.delete(key);
      void idbDelete(key);
      return null;
    }
    mem.lastAccessedAt = now;
    return {
      exam: mem.exam,
      briefChatReply: mem.briefChatReply,
      cachedAt: mem.cachedAt,
    };
  }

  const disk = await idbGet(key);
  if (!disk) return null;
  if (now - disk.cachedAt > TTL_MS) {
    void idbDelete(key);
    return null;
  }

  disk.lastAccessedAt = now;
  memoryCache.set(key, disk);
  evictMemoryLru();
  void idbPutWithEviction(disk);

  return {
    exam: disk.exam,
    briefChatReply: disk.briefChatReply,
    cachedAt: disk.cachedAt,
  };
}

export async function setCachedExamAnalysis(
  key: string,
  payload: { exam: RadiographicExam; briefChatReply: string }
): Promise<void> {
  if (!key) return;
  const now = Date.now();
  const entry: ExamCacheEntry = {
    key,
    exam: stripHeavyExamFields(payload.exam),
    briefChatReply: payload.briefChatReply,
    cachedAt: now,
    lastAccessedAt: now,
  };
  memoryCache.set(key, entry);
  evictMemoryLru();
  await idbPutWithEviction(entry);
}

export async function updateCachedExam(
  key: string,
  exam: RadiographicExam,
  briefChatReply?: string
): Promise<void> {
  if (!key) return;
  const existing = await getCachedExamAnalysis(key);
  const now = Date.now();
  const entry: ExamCacheEntry = {
    key,
    exam: stripHeavyExamFields(exam),
    briefChatReply: briefChatReply ?? existing?.briefChatReply ?? exam.clinicalSummary ?? '',
    cachedAt: existing?.cachedAt ?? now,
    lastAccessedAt: now,
  };
  memoryCache.set(key, entry);
  evictMemoryLru();
  await idbPutWithEviction(entry);
}

export async function clearExamAnalysisCache(): Promise<void> {
  memoryCache.clear();
  const db = await openCacheDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      try {
        db.close();
      } catch {}
      resolve();
    }
  });
}
