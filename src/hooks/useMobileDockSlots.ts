import { useState, useEffect, useCallback, useMemo } from 'react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../context/AuthContext';
import {
  ConfigurableNavId,
  DEFAULT_MOBILE_DOCK_SLOTS,
  sanitizeDockSlots,
} from '../config/navigation';

const STORAGE_KEY = 'odonto_mobile_dock_slots';

export type DockSlotTuple = [ConfigurableNavId, ConfigurableNavId, ConfigurableNavId];

function readLocalSlots(): DockSlotTuple {
  if (typeof window === 'undefined') {
    return [...DEFAULT_MOBILE_DOCK_SLOTS] as DockSlotTuple;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [...DEFAULT_MOBILE_DOCK_SLOTS] as DockSlotTuple;
    return sanitizeDockSlots(JSON.parse(raw));
  } catch {
    return [...DEFAULT_MOBILE_DOCK_SLOTS] as DockSlotTuple;
  }
}

export function useMobileDockSlots() {
  const { user } = useAuth();
  const [slots, setSlots] = useState<DockSlotTuple>(readLocalSlots);

  useEffect(() => {
    if (!user) return;

    const userRef = doc(db, 'users', user.uid);
    const unsubscribe = onSnapshot(
      userRef,
      (docSnap) => {
        if (!docSnap.exists()) return;
        const data = docSnap.data();
        if (data.mobileDockSlots) {
          const synced = sanitizeDockSlots(data.mobileDockSlots);
          setSlots((prev) => {
            if (
              prev[0] === synced[0] &&
              prev[1] === synced[1] &&
              prev[2] === synced[2]
            ) {
              return prev;
            }
            try {
              window.localStorage.setItem(STORAGE_KEY, JSON.stringify(synced));
            } catch {
              // Ignore storage quota errors
            }
            return synced;
          });
        }
      },
      (error) => {
        if (
          !error.message.includes('offline') &&
          !error.message.includes('unavailable')
        ) {
          console.error('Error syncing mobile dock slots:', error);
        }
      }
    );

    return () => unsubscribe();
  }, [user]);

  const persistSlots = useCallback(
    async (next: DockSlotTuple) => {
      const sanitized = sanitizeDockSlots(next);
      setSlots(sanitized);

      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitized));
      } catch {
        // Ignore storage quota errors
      }

      if (user) {
        try {
          await setDoc(
            doc(db, 'users', user.uid),
            { mobileDockSlots: sanitized },
            { merge: true }
          );
        } catch (error) {
          // Local storage remains up-to-date when offline
          console.warn('Could not sync mobile dock slots to Firestore:', error);
        }
      }
    },
    [user]
  );

  const placeInSlot = useCallback(
    (targetSlotIndex: 0 | 1 | 2, itemId: ConfigurableNavId) => {
      const current = [...slots] as DockSlotTuple;
      const existingIndex = current.indexOf(itemId);

      if (existingIndex === targetSlotIndex) {
        return;
      }

      if (existingIndex !== -1) {
        const displaced = current[targetSlotIndex];
        current[targetSlotIndex] = itemId;
        current[existingIndex] = displaced;
      } else {
        current[targetSlotIndex] = itemId;
      }

      void persistSlots(current);
    },
    [slots, persistSlots]
  );

  const resetSlots = useCallback(() => {
    void persistSlots([...DEFAULT_MOBILE_DOCK_SLOTS] as DockSlotTuple);
  }, [persistSlots]);

  const isDefault = useMemo(
    () =>
      slots[0] === DEFAULT_MOBILE_DOCK_SLOTS[0] &&
      slots[1] === DEFAULT_MOBILE_DOCK_SLOTS[1] &&
      slots[2] === DEFAULT_MOBILE_DOCK_SLOTS[2],
    [slots]
  );

  return {
    slots,
    placeInSlot,
    resetSlots,
    isDefault,
  };
}
