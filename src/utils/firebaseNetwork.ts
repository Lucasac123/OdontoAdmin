export interface FirebaseLikeError {
  code?: unknown;
  message?: unknown;
  name?: unknown;
}

const PERMANENT_ERROR_CODES = new Set([
  'permission-denied',
  'invalid-argument',
  'unauthenticated',
  'failed-precondition',
  'already-exists',
  'not-found',
  'auth/invalid-credential',
  'auth/wrong-password',
  'auth/user-not-found',
  'auth/invalid-email',
  'auth/email-already-in-use',
  'auth/weak-password',
  'auth/operation-not-allowed',
  'auth/unauthorized-domain',
  'auth/user-disabled',
  'auth/requires-recent-login',
  'auth/user-token-expired',
  'auth/invalid-user-token',
]);

const TRANSIENT_ERROR_CODES = new Set([
  'unavailable',
  'deadline-exceeded',
  'aborted',
  'auth/network-request-failed',
  'auth/timeout',
  'auth/internal-error',
]);

const TRANSIENT_MESSAGE_PATTERNS = [
  /auth\/network-request-failed/i,
  /fetching auth token failed/i,
  /could not reach cloud firestore backend/i,
  /client is offline/i,
  /\boffline\b/i,
  /\bunavailable\b/i,
  /network[- ]request[- ]failed/i,
  /failed to fetch/i,
  /networkerror/i,
  /load failed/i,
  /err_internet_disconnected/i,
  /err_network/i,
  /connection failed/i,
  /timed?\s*out/i,
];

export function extractFirebaseErrorCode(error: unknown): string {
  if (!error || typeof error !== 'object') return '';
  const code = (error as FirebaseLikeError).code;
  return typeof code === 'string' ? code.trim().toLowerCase() : '';
}

export function extractFirebaseErrorMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message || '';
  if (error && typeof error === 'object') {
    const msg = (error as FirebaseLikeError).message;
    if (typeof msg === 'string') return msg;
  }
  return String(error ?? '');
}

/**
 * Classifies transient offline / auth-token network errors that should fall back
 * cleanly to Firestore's local cache instead of crashing or spamming error logs.
 */
export function isTransientFirebaseNetworkError(error: unknown): boolean {
  if (!error) return false;

  const code = extractFirebaseErrorCode(error);
  if (code && PERMANENT_ERROR_CODES.has(code)) {
    return false;
  }
  if (code && TRANSIENT_ERROR_CODES.has(code)) {
    return true;
  }

  const message = extractFirebaseErrorMessage(error);
  if (!message) return false;

  return TRANSIENT_MESSAGE_PATTERNS.some((pattern) => pattern.test(message));
}

export type TokenReadinessResult =
  | { status: 'ready'; token: string }
  | { status: 'offline' }
  | { status: 'network-error'; error: unknown }
  | { status: 'auth-error'; error: unknown };

export interface FetchTokenWithRetryOptions {
  isOnline?: () => boolean;
  maxAttempts?: number;
  baseDelayMs?: number;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  if (timeoutMs <= 0) return promise;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const err = new Error(`Auth token check timed out after ${timeoutMs}ms`);
      (err as Error & { code?: string }).code = 'auth/network-request-failed';
      reject(err);
    }, timeoutMs);

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * Verifies / warms up a Firebase Auth ID token before Firestore streams connect.
 * Prevents Firestore's internal PersistentStream from hitting `auth/network-request-failed`
 * and logging unhandled backend connection errors during offline boot or transient blips.
 */
export async function fetchTokenWithRetry(
  getToken: (forceRefresh?: boolean) => Promise<string>,
  options: FetchTokenWithRetryOptions = {}
): Promise<TokenReadinessResult> {
  const {
    isOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
    maxAttempts = 2,
    baseDelayMs = 450,
    timeoutMs = 5000,
    sleep = defaultSleep,
  } = options;

  if (!isOnline()) {
    return { status: 'offline' };
  }

  const attempts = Math.max(1, maxAttempts);
  let lastError: unknown = null;

  for (let attempt = 0; attempt < attempts; attempt++) {
    if (!isOnline()) {
      return { status: 'offline' };
    }

    try {
      const token = await withTimeout(getToken(false), timeoutMs);
      return { status: 'ready', token };
    } catch (error) {
      lastError = error;

      if (!isTransientFirebaseNetworkError(error)) {
        return { status: 'auth-error', error };
      }

      if (attempt < attempts - 1) {
        const delayMs = baseDelayMs * Math.pow(2, attempt);
        await sleep(delayMs);
      }
    }
  }

  return { status: 'network-error', error: lastError };
}

/**
 * Bounded exponential backoff schedule for reconnecting Firestore after a transient
 * auth/network outage (5s -> 10s -> 20s -> 30s cap).
 */
export function getNextReconnectDelayMs(attempt: number, baseMs = 5000, maxMs = 30000): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  return Math.min(maxMs, baseMs * Math.pow(2, safeAttempt));
}
