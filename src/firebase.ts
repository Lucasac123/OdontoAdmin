import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type User } from 'firebase/auth';
import { 
  initializeFirestore, 
  getFirestore, 
  addDoc, 
  collection, 
  deleteDoc, 
  doc, 
  getDoc,
  setDoc,
  getDocFromCache,
  getDocFromServer,
  enableNetwork,
  disableNetwork,
  Firestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import configFromJson from '../firebase-applet-config.json';
import {
  fetchTokenWithRetry,
  getNextReconnectDelayMs,
  isTransientFirebaseNetworkError,
} from './utils/firebaseNetwork';

export { getDocFromCache, isTransientFirebaseNetworkError };

const getEnvVar = (val: string | undefined, fallback: string) => {
  if (!val) return fallback;
  const cleaned = val.trim().replace(/^["']|["']$/g, '').trim();
  if (!cleaned || cleaned === 'undefined' || cleaned === 'null') return fallback;
  return cleaned;
};

const envProjectId = getEnvVar(import.meta.env.VITE_FIREBASE_PROJECT_ID, '');
const isCustomProject = Boolean(envProjectId && envProjectId !== configFromJson.projectId);
const defaultDatabaseId = isCustomProject
  ? '(default)'
  : (configFromJson as { firestoreDatabaseId?: string }).firestoreDatabaseId || '(default)';

// Use Vercel/Vite environment overrides if explicitly provided, otherwise use firebase-applet-config.json
const firebaseConfig = {
  apiKey: getEnvVar(import.meta.env.VITE_FIREBASE_API_KEY, configFromJson.apiKey),
  authDomain: getEnvVar(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN, configFromJson.authDomain),
  projectId: getEnvVar(import.meta.env.VITE_FIREBASE_PROJECT_ID, configFromJson.projectId),
  storageBucket: getEnvVar(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET, configFromJson.storageBucket),
  messagingSenderId: getEnvVar(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID, configFromJson.messagingSenderId),
  appId: getEnvVar(import.meta.env.VITE_FIREBASE_APP_ID, configFromJson.appId),
  firestoreDatabaseId: getEnvVar(import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID, defaultDatabaseId),
};

const app = initializeApp(firebaseConfig);
const firestoreDatabaseId =
  firebaseConfig.firestoreDatabaseId === '(default)' ? undefined : firebaseConfig.firestoreDatabaseId;

// Initialize Firestore with auto-detected long polling (fixes stalled WebChannel writes in iframes/mobile networks),
// ignoreUndefinedProperties (prevents write crashes), and persistent IndexedDB cache with safe fallbacks.
let dbInstance: Firestore;
try {
  dbInstance = initializeFirestore(
    app,
    {
      experimentalAutoDetectLongPolling: true,
      ignoreUndefinedProperties: true,
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    },
    firestoreDatabaseId
  );
} catch {
  try {
    dbInstance = initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
        ignoreUndefinedProperties: true,
        localCache: memoryLocalCache(),
      },
      firestoreDatabaseId
    );
  } catch {
    dbInstance = getFirestore(app, firestoreDatabaseId);
  }
}

export const db = dbInstance;

export const firebaseProjectId = firebaseConfig.projectId;
export const firebaseFirestoreDatabaseId = firebaseConfig.firestoreDatabaseId;
export const firebaseOAuthClientId = getEnvVar(
  import.meta.env.VITE_GOOGLE_OAUTH_CLIENT_ID,
  (configFromJson as { oAuthClientId?: string }).oAuthClientId || ''
);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
export const storage = getStorage(app);
// Cap default 10-minute upload retry backoff so unavailable/misconfigured buckets fail fast
storage.maxUploadRetryTime = 5000;
storage.maxOperationRetryTime = 5000;

// --- Firestore Network & Auth-Token Lifecycle ---
let firestoreNetworkPaused = false;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectAttempt = 0;
let inFlightConnectPromise: Promise<boolean> | null = null;

export const isBrowserOnline = (): boolean =>
  typeof navigator === 'undefined' ? true : navigator.onLine !== false;

export const isFirestoreNetworkActive = (): boolean => !firestoreNetworkPaused && isBrowserOnline();

function clearReconnectTimer() {
  if (reconnectTimer !== null) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function scheduleFirestoreReconnect() {
  if (typeof window === 'undefined' || reconnectTimer !== null) return;
  const delayMs = getNextReconnectDelayMs(reconnectAttempt);
  reconnectAttempt += 1;

  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (!isBrowserOnline()) return;
    void ensureFirestoreConnected(auth.currentUser);
  }, delayMs);
}

/**
 * Switches Firestore into local-cache-only mode while offline or when Firebase Auth
 * token endpoints cannot be reached, preventing repeated `auth/network-request-failed` errors.
 */
export async function pauseFirestoreNetwork(scheduleRecovery = false): Promise<void> {
  if (!firestoreNetworkPaused) {
    firestoreNetworkPaused = true;
    try {
      await disableNetwork(db);
    } catch {
      // Ignore if Firestore is already terminating or disabled
    }
  }

  if (scheduleRecovery && isBrowserOnline()) {
    scheduleFirestoreReconnect();
  }
}

/**
 * Verifies network & Firebase Auth token availability before enabling Firestore's
 * backend connection. When offline or when token refresh hits `auth/network-request-failed`,
 * pauses Firestore network cleanly so IndexedDB persistent cache serves data without errors.
 */
export async function ensureFirestoreConnected(targetUser?: User | null): Promise<boolean> {
  if (!isBrowserOnline()) {
    await pauseFirestoreNetwork(false);
    return false;
  }

  if (inFlightConnectPromise) {
    return inFlightConnectPromise;
  }

  inFlightConnectPromise = (async () => {
    const activeUser = targetUser !== undefined ? targetUser : auth.currentUser;

    if (activeUser) {
      const tokenCheck = await fetchTokenWithRetry(
        (forceRefresh) => activeUser.getIdToken(forceRefresh),
        {
          isOnline: isBrowserOnline,
          maxAttempts: 2,
          baseDelayMs: 450,
          timeoutMs: 5000,
        }
      );

      if (tokenCheck.status === 'offline') {
        await pauseFirestoreNetwork(false);
        return false;
      }

      if (tokenCheck.status === 'network-error') {
        await pauseFirestoreNetwork(true);
        return false;
      }
    }

    clearReconnectTimer();
    reconnectAttempt = 0;

    if (firestoreNetworkPaused) {
      try {
        await enableNetwork(db);
        firestoreNetworkPaused = false;
      } catch (err) {
        if (isTransientFirebaseNetworkError(err)) {
          await pauseFirestoreNetwork(true);
          return false;
        }
      }
    }

    return true;
  })().finally(() => {
    inFlightConnectPromise = null;
  });

  return inFlightConnectPromise;
}

if (typeof window !== 'undefined') {
  if (!isBrowserOnline()) {
    void pauseFirestoreNetwork(false);
  }

  window.addEventListener('offline', () => {
    clearReconnectTimer();
    void pauseFirestoreNetwork(false);
  });

  window.addEventListener('online', () => {
    clearReconnectTimer();
    reconnectAttempt = 0;
    void auth.authStateReady().then(() => ensureFirestoreConnected(auth.currentUser));
  });

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && firestoreNetworkPaused && isBrowserOnline()) {
        clearReconnectTimer();
        reconnectAttempt = 0;
        void ensureFirestoreConnected(auth.currentUser);
      }
    });
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string;
    email?: string | null;
    emailVerified?: boolean;
    isAnonymous?: boolean;
    tenantId?: string | null;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

export async function moveToTrash(collectionName: string, docId: string, data?: any) {
  if (!auth.currentUser) return;
  
  let itemData = data;
  if (!itemData) {
    const docSnap = await getDoc(doc(db, collectionName, docId));
    if (docSnap.exists()) {
      itemData = docSnap.data();
    }
  }

  if (!itemData) return;

  // Use a deterministic ID to prevent duplicates if called multiple times
  const trashId = `${collectionName}_${docId}`;

  // Find a good display name based on common fields
  const displayName = 
    itemData.name || 
    itemData.title || 
    itemData.patientName || 
    itemData.description || 
    itemData.procedure ||
    itemData.prosthesisType ||
    (itemData.content ? (itemData.content.length > 50 ? itemData.content.substring(0, 47) + '...' : itemData.content) : null) ||
    'Item sem nome';

  await setDoc(doc(db, 'trash', trashId), {
    dentistId: auth.currentUser.uid,
    originalCollection: collectionName,
    originalId: docId,
    data: itemData,
    displayName,
    deletedAt: new Date().toISOString()
  });
  await deleteDoc(doc(db, collectionName, docId));
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errorMessage = error instanceof Error ? error.message : String(error);
  
  // If it's a transient offline or auth-token network error, fall back quietly to local cache
  if (isTransientFirebaseNetworkError(error)) {
    void pauseFirestoreNetwork(isBrowserOnline());
    console.warn('Firestore operando temporariamente em modo offline/cache local.');
    return;
  }

  const errInfo: FirestoreErrorInfo = {
    error: errorMessage,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  };
  
  console.error('Firestore Error: ', JSON.stringify(errInfo));
}
