export const PWA_RELOAD_STORAGE_KEY = 'odonto_sw_reload_at';
export const PWA_RELOAD_COOLDOWN_MS = 15_000;
export const PWA_UPDATE_CHECK_THROTTLE_MS = 30_000;
export const PWA_PERIODIC_UPDATE_MS = 5 * 60 * 1000;

/**
 * Guards against reload loops when a new Service Worker takes control.
 */
export function shouldAutoReloadForSwUpdate(
  nowMs: number,
  lastReloadMs: number,
  cooldownMs: number = PWA_RELOAD_COOLDOWN_MS
): boolean {
  if (!Number.isFinite(nowMs)) return false;
  if (!Number.isFinite(lastReloadMs) || lastReloadMs <= 0) return true;
  return nowMs - lastReloadMs >= cooldownMs;
}

/**
 * Throttles foreground/focus/online Service Worker update checks so resuming a PWA
 * checks immediately without spamming `/sw.js` on rapid tab switches.
 */
export function shouldCheckForSwUpdate(
  nowMs: number,
  lastCheckMs: number,
  isOnline: boolean,
  minIntervalMs: number = PWA_UPDATE_CHECK_THROTTLE_MS
): boolean {
  if (!isOnline) return false;
  if (!Number.isFinite(lastCheckMs) || lastCheckMs <= 0) return true;
  return nowMs - lastCheckMs >= minIntervalMs;
}

export interface SwControllerReloadOptions {
  hadInitialController: boolean;
  getNow?: () => number;
  getLastReloadMs?: () => number;
  setLastReloadMs?: (ts: number) => void;
  reload: () => void;
}

/**
 * Creates a `controllerchange` listener that reloads the app ONCE when an existing
 * Service Worker is replaced by a newer deployed version (skipping first-ever SW install).
 */
export function createControllerChangeHandler(options: SwControllerReloadOptions): () => void {
  let triggered = false;
  const getNow = options.getNow ?? (() => Date.now());
  const getLastReloadMs = options.getLastReloadMs ?? (() => 0);
  const setLastReloadMs = options.setLastReloadMs ?? (() => {});

  return () => {
    if (!options.hadInitialController || triggered) return;
    const now = getNow();
    if (!shouldAutoReloadForSwUpdate(now, getLastReloadMs())) return;
    triggered = true;
    setLastReloadMs(now);
    options.reload();
  };
}
