import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import './hooks/usePWAInstall';
import App from './App.tsx';
import './index.css';
import {
  PWA_PERIODIC_UPDATE_MS,
  PWA_RELOAD_STORAGE_KEY,
  createControllerChangeHandler,
  shouldCheckForSwUpdate,
} from './utils/pwaUpdater';

// No page zoom anywhere in the app: pinch gestures either zoom the content a
// component handles itself (radiograph, 3D) or do nothing. iOS Safari ignores
// user-scalable=no in the viewport meta, so also block its proprietary
// gesturestart (page pinch-zoom); component touch handlers still receive touches.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(window.document as any).addEventListener('gesturestart', (e: Event) => e.preventDefault());

// Recover cleanly when a PWA session tries to load a lazy chunk from a superseded deploy
window.addEventListener('vite:preloadError', (event) => {
  const reloadKey = 'odonto_chunk_reload_at';
  const lastReload = Number(sessionStorage.getItem(reloadKey) || '0');
  const now = Date.now();
  if (now - lastReload > 15_000) {
    event.preventDefault();
    sessionStorage.setItem(reloadKey, String(now));
    window.location.reload();
  }
});

// Ensure installed PWAs (Android/iOS/Desktop) immediately detect new Vercel deploys and reload
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const handleControllerChange = createControllerChangeHandler({
    hadInitialController: Boolean(navigator.serviceWorker.controller),
    getLastReloadMs: () => {
      try {
        return Number(sessionStorage.getItem(PWA_RELOAD_STORAGE_KEY) || '0');
      } catch {
        return 0;
      }
    },
    setLastReloadMs: (ts) => {
      try {
        sessionStorage.setItem(PWA_RELOAD_STORAGE_KEY, String(ts));
      } catch {
        // Ignore private browsing storage errors
      }
    },
    reload: () => window.location.reload(),
  });

  navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);

  let lastUpdateCheckAt = 0;

  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;

      const checkForUpdate = () => {
        const now = Date.now();
        if (!shouldCheckForSwUpdate(now, lastUpdateCheckAt, navigator.onLine !== false)) {
          return;
        }
        lastUpdateCheckAt = now;
        void registration.update().catch(() => {
          // Ignore transient network errors during background update checks
        });
      };

      // Check immediately on registration, whenever the PWA returns to foreground, and periodically
      checkForUpdate();
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkForUpdate();
      });
      window.addEventListener('focus', checkForUpdate);
      window.addEventListener('online', checkForUpdate);
      window.setInterval(checkForUpdate, PWA_PERIODIC_UPDATE_MS);
    },
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
