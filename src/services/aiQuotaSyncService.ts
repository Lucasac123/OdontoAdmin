import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import {
  exportQuotaStateForSync,
  mergeRemoteQuotaState,
  subscribeAIQuota,
} from '../utils/aiQuotaTracker';

const SYNC_DEBOUNCE_MS = 1200;

/**
 * Starts real-time cross-device synchronization of AI quota counters, calibrated RPD limits,
 * and custom token ceilings via `users/{userId}.aiQuotaState`.
 */
export function startAIQuotaFirestoreSync(userId: string | null | undefined): () => void {
  if (!userId) {
    return () => {};
  }

  let disposed = false;
  let isApplyingRemote = false;
  let syncTimer: ReturnType<typeof setTimeout> | null = null;
  const userRef = doc(db, 'users', userId);

  const schedulePush = () => {
    if (disposed || isApplyingRemote) return;
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(async () => {
      syncTimer = null;
      if (disposed) return;
      try {
        const payload = exportQuotaStateForSync();
        await setDoc(userRef, { aiQuotaState: payload }, { merge: true });
      } catch {
        // Silently ignore transient offline or permission errors
      }
    }, SYNC_DEBOUNCE_MS);
  };

  const unsubSnapshot = onSnapshot(
    userRef,
    (snap) => {
      if (disposed) return;
      const remoteState = snap.exists() ? snap.data()?.aiQuotaState : null;
      if (remoteState) {
        isApplyingRemote = true;
        try {
          mergeRemoteQuotaState(remoteState);
        } finally {
          isApplyingRemote = false;
        }
      } else {
        const localPayload = exportQuotaStateForSync();
        if (Object.keys(localPayload.buckets).length > 0) {
          schedulePush();
        }
      }
    },
    () => {
      // Ignore snapshot listener errors (e.g. offline mode)
    }
  );

  const unsubLocal = subscribeAIQuota(() => {
    schedulePush();
  });

  return () => {
    disposed = true;
    if (syncTimer) {
      clearTimeout(syncTimer);
      syncTimer = null;
    }
    unsubSnapshot();
    unsubLocal();
  };
}
