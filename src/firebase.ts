import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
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
  Firestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import configFromJson from '../firebase-applet-config.json';

export { getDocFromCache };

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
  
  // If it's an offline error, we don't want to crash the app or spam errors
  if (errorMessage.includes('offline') || errorMessage.includes('unavailable')) {
    console.warn('Firestore is offline or unavailable. Some features may not work.');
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
