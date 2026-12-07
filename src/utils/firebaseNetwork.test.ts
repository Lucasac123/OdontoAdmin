import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isTransientFirebaseNetworkError,
  fetchTokenWithRetry,
  getNextReconnectDelayMs,
} from './firebaseNetwork';

test('classifies Firestore auth/network-request-failed and offline errors as transient', () => {
  assert.equal(
    isTransientFirebaseNetworkError({
      code: 'unknown',
      message: 'Fetching auth token failed: Firebase: Error (auth/network-request-failed).',
    }),
    true
  );
  assert.equal(
    isTransientFirebaseNetworkError({
      code: 'auth/network-request-failed',
      message: 'Firebase: Error (auth/network-request-failed).',
    }),
    true
  );
  assert.equal(
    isTransientFirebaseNetworkError({
      code: 'unavailable',
      message: 'Failed to get document because the client is offline.',
    }),
    true
  );
  assert.equal(
    isTransientFirebaseNetworkError(new TypeError('Failed to fetch')),
    true
  );
});

test('does not classify permission or credential errors as transient network errors', () => {
  assert.equal(
    isTransientFirebaseNetworkError({
      code: 'permission-denied',
      message: 'Missing or insufficient permissions.',
    }),
    false
  );
  assert.equal(
    isTransientFirebaseNetworkError({
      code: 'auth/wrong-password',
      message: 'Firebase: Error (auth/wrong-password).',
    }),
    false
  );
  assert.equal(
    isTransientFirebaseNetworkError({
      code: 'auth/user-token-expired',
      message: 'The user credential is no longer valid.',
    }),
    false
  );
});

test('fetchTokenWithRetry returns offline immediately without invoking getToken', async () => {
  let calls = 0;
  const result = await fetchTokenWithRetry(
    async () => {
      calls++;
      return 'tok';
    },
    { isOnline: () => false }
  );

  assert.equal(result.status, 'offline');
  assert.equal(calls, 0);
});

test('fetchTokenWithRetry retries once on transient auth/network-request-failed and recovers', async () => {
  let calls = 0;
  const delays: number[] = [];

  const result = await fetchTokenWithRetry(
    async () => {
      calls++;
      if (calls === 1) {
        const err = new Error('Firebase: Error (auth/network-request-failed).');
        (err as Error & { code?: string }).code = 'auth/network-request-failed';
        throw err;
      }
      return 'fresh-token';
    },
    {
      isOnline: () => true,
      maxAttempts: 2,
      baseDelayMs: 100,
      sleep: async (ms) => {
        delays.push(ms);
      },
    }
  );

  assert.equal(result.status, 'ready');
  if (result.status === 'ready') {
    assert.equal(result.token, 'fresh-token');
  }
  assert.equal(calls, 2);
  assert.deepEqual(delays, [100]);
});

test('fetchTokenWithRetry stops retrying on permanent auth errors', async () => {
  let calls = 0;
  const result = await fetchTokenWithRetry(
    async () => {
      calls++;
      const err = new Error('Token expired');
      (err as Error & { code?: string }).code = 'auth/user-token-expired';
      throw err;
    },
    {
      isOnline: () => true,
      maxAttempts: 3,
      sleep: async () => {},
    }
  );

  assert.equal(result.status, 'auth-error');
  assert.equal(calls, 1);
});

test('getNextReconnectDelayMs caps exponential backoff cleanly', () => {
  assert.equal(getNextReconnectDelayMs(0), 5000);
  assert.equal(getNextReconnectDelayMs(1), 10000);
  assert.equal(getNextReconnectDelayMs(2), 20000);
  assert.equal(getNextReconnectDelayMs(3), 30000);
  assert.equal(getNextReconnectDelayMs(10), 30000);
});
