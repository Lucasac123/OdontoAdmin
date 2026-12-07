import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearAIQuotaMemoryForTests,
  exportQuotaStateForSync,
  extractRateLimitFromHeaders,
  formatQuotaResetCountdown,
  getAIQuotaSnapshot,
  getNextQuotaResetTimestamp,
  mergeRemoteQuotaState,
  parseResetHeaderToTimestamp,
  recordAIQuotaHeaders,
  recordAIQuotaModelRateLimits,
  recordAIQuotaRateLimit,
  recordAIQuotaUsage,
  resetAIQuotaUsage,
  setAIQuotaDailyLimit,
} from './aiQuotaTracker';

test('getNextQuotaResetTimestamp calculates exact America/Los_Angeles midnight across PST and PDT', () => {
  const pstNow = Date.UTC(2026, 11, 7, 17, 34, 22);
  const pstReset = getNextQuotaResetTimestamp('gemini', pstNow);
  assert.equal(pstReset, Date.UTC(2026, 11, 8, 8, 0, 0));

  const pstLate = Date.UTC(2026, 11, 7, 7, 59, 0);
  assert.equal(getNextQuotaResetTimestamp('gemini', pstLate), Date.UTC(2026, 11, 7, 8, 0, 0));

  const pdtNow = Date.UTC(2026, 6, 15, 15, 0, 0);
  const pdtReset = getNextQuotaResetTimestamp('gemini', pdtNow);
  assert.equal(pdtReset, Date.UTC(2026, 6, 16, 7, 0, 0));

  const groqReset = getNextQuotaResetTimestamp('groq', pstNow);
  assert.equal(groqReset, Date.UTC(2026, 11, 8, 0, 0, 0));
});

test('parseResetHeaderToTimestamp parses Go durations, numeric seconds, Unix epochs, and ISO strings', () => {
  const now = 1_796_664_700_000;

  assert.equal(parseResetHeaderToTimestamp('1h2m3s', now), now + (3600 + 120 + 3) * 1000);
  assert.equal(parseResetHeaderToTimestamp('45s', now), now + 45_000);
  assert.equal(parseResetHeaderToTimestamp('500ms', now), now + 500);
  assert.equal(parseResetHeaderToTimestamp('30', now), now + 30_000);
  assert.equal(parseResetHeaderToTimestamp('1796665000', now), 1_796_665_000_000);
  assert.equal(
    parseResetHeaderToTimestamp('2026-12-08T00:00:00Z', now),
    Date.parse('2026-12-08T00:00:00Z')
  );
});

test('recordAIQuotaUsage tracks daily percentage, 60s TPM window, daily rollover, and custom limits', () => {
  clearAIQuotaMemoryForTests();
  const params = { keyMode: 'native' as const, providerId: 'gemini' };
  const t0 = Date.UTC(2026, 11, 7, 17, 0, 0); // 09:00 PST

  // Spending 5,000 tokens in 1 min against 250,000 TPM -> 98% remaining
  const snap1 = recordAIQuotaUsage({
    ...params,
    promptTokens: 3000,
    outputTokens: 2000,
    modelUsed: 'gemini-3.6-flash',
    tier: 'balanced',
    nowMs: t0,
  });
  assert.equal(snap1.remainingPercent, 98);
  assert.equal(snap1.usedTokens, 5000);
  assert.equal(snap1.tokensLastMinute, 5000);
  assert.equal(snap1.requestsLastMinute, 1);

  // 70 seconds later: first event pruned from 60s TPM window, daily usage remains
  const t1 = t0 + 70_000;
  const snap2 = recordAIQuotaUsage({
    ...params,
    totalTokens: 2500,
    tier: 'balanced',
    nowMs: t1,
  });
  assert.equal(snap2.usedTokens, 7500);
  assert.equal(snap2.tokensLastMinute, 2500);
  assert.equal(snap2.requestsLastMinute, 1);
  assert.equal(snap2.requestsToday, 2);

  // Custom daily limit override (100,000 -> 7,500 used => 92% remaining)
  const snap3 = setAIQuotaDailyLimit(params, 100_000, t1);
  assert.equal(snap3.limitTokens, 100_000);
  assert.equal(snap3.isCustomLimit, true);
  assert.equal(snap3.remainingPercent, 92);

  // After LA midnight (2026-12-08T08:05:00Z): daily counters reset to 0 and 100%
  const afterReset = Date.UTC(2026, 11, 8, 8, 5, 0);
  const snap4 = getAIQuotaSnapshot(params, afterReset);
  assert.equal(snap4.usedTokens, 0);
  assert.equal(snap4.requestsToday, 0);
  assert.equal(snap4.remainingPercent, 100);
});

test('recordAIQuotaHeaders overrides percentage until reset expiry, then falls back cleanly', () => {
  clearAIQuotaMemoryForTests();
  const t0 = Date.UTC(2026, 11, 7, 18, 0, 0);
  const params = {
    keyMode: 'custom' as const,
    providerId: 'groq',
    apiKey: 'gsk_test_1234567890',
  };

  recordAIQuotaUsage({ ...params, totalTokens: 10_000, tier: 'balanced', nowMs: t0 });

  const parsedHeaders = extractRateLimitFromHeaders(
    {
      'x-ratelimit-limit-tokens': '6000',
      'x-ratelimit-remaining-tokens': '3000',
      'x-ratelimit-reset-tokens': '30s',
    },
    t0
  );
  assert.ok(parsedHeaders);

  const liveSnap = recordAIQuotaHeaders({
    ...params,
    rateLimit: parsedHeaders,
    modelUsed: 'llama-3.3-70b-versatile',
    nowMs: t0,
  });
  assert.equal(liveSnap.source, 'api-headers');
  assert.equal(liveSnap.remainingPercent, 50);
  assert.equal(liveSnap.resetAt, t0 + 30_000);

  // After 31s, the 30s header expires; TPM still sees 10,000 / 250,000 = 96%
  const afterHeader = getAIQuotaSnapshot(params, t0 + 31_000);
  assert.equal(afterHeader.source, 'tracked');
  assert.equal(afterHeader.limitingFactor, 'tpm');
  assert.equal(afterHeader.remainingPercent, 96);

  // After 61s, the minute window clears and RPD (1/1700 = 99%) takes over
  const afterMinute = getAIQuotaSnapshot(params, t0 + 61_000);
  assert.equal(afterMinute.limitingFactor, 'rpd');
  assert.equal(afterMinute.remainingPercent, 99);
});

test('recordAIQuotaRateLimit shows 0% cooldown until resetAt and clears afterward', () => {
  clearAIQuotaMemoryForTests();
  const t0 = Date.UTC(2026, 11, 7, 18, 0, 0);
  const params = { keyMode: 'native' as const, providerId: 'gemini' };

  const limited = recordAIQuotaRateLimit({
    ...params,
    retryAfterSeconds: 42,
    modelUsed: 'gemini-3.6-flash',
    nowMs: t0,
  });
  assert.equal(limited.isRateLimited, true);
  assert.equal(limited.source, 'api-rate-limit');
  assert.equal(limited.remainingPercent, 0);
  assert.equal(limited.resetAt, t0 + 42_000);

  // After 43s, rate limit clears
  const recovered = getAIQuotaSnapshot(params, t0 + 43_000);
  assert.equal(recovered.isRateLimited, false);
  assert.equal(recovered.source, 'tracked');
  assert.equal(recovered.remainingPercent, 100);

  // Manual reset clears usage and cooldown immediately
  recordAIQuotaRateLimit({ ...params, retryAfterSeconds: 120, nowMs: t0 + 50_000 });
  const cleared = resetAIQuotaUsage(params, t0 + 50_000);
  assert.equal(cleared.isRateLimited, false);
  assert.equal(cleared.remainingPercent, 100);
});

test('Separate tier pools update independently and combine cleanly in auto mode', () => {
  clearAIQuotaMemoryForTests();
  const t0 = Date.UTC(2026, 11, 7, 18, 0, 0);

  // Spend 10 requests in Pro (default RPD 50 -> 40/50 = 80%)
  for (let i = 0; i < 10; i++) {
    recordAIQuotaUsage({
      keyMode: 'native',
      providerId: 'gemini',
      totalTokens: 200,
      modelUsed: 'gemini-3.1-pro-preview',
      tier: 'pro',
      nowMs: t0 + i * 100,
    });
  }

  // Spend 25 requests in Balanced (default RPD 250 -> 225/250 = 90%)
  for (let i = 0; i < 25; i++) {
    recordAIQuotaUsage({
      keyMode: 'native',
      providerId: 'gemini',
      totalTokens: 200,
      modelUsed: 'gemini-2.5-flash',
      tier: 'balanced',
      nowMs: t0 + 1000 + i * 100,
    });
  }

  const afterMinute = t0 + 70_000;
  const proSnap = getAIQuotaSnapshot(
    { keyMode: 'native', providerId: 'gemini', selectedModel: 'tier:pro' },
    afterMinute
  );
  assert.equal(proSnap.activeMode, 'pro');
  assert.equal(proSnap.rpdUsed, 10);
  assert.equal(proSnap.rpdLimit, 50);
  assert.equal(proSnap.remainingPercent, 80);

  const balancedSnap = getAIQuotaSnapshot(
    { keyMode: 'native', providerId: 'gemini', selectedModel: 'tier:balanced' },
    afterMinute
  );
  assert.equal(balancedSnap.activeMode, 'balanced');
  assert.equal(balancedSnap.rpdUsed, 25);
  assert.equal(balancedSnap.rpdLimit, 250);
  assert.equal(balancedSnap.remainingPercent, 90);

  const autoSnap = getAIQuotaSnapshot(
    { keyMode: 'native', providerId: 'gemini', selectedModel: 'auto' },
    afterMinute
  );
  assert.equal(autoSnap.activeMode, 'auto');
  assert.equal(autoSnap.rpdUsed, 35);
  assert.equal(autoSnap.rpdLimit, 1300); // 1000 + 250 + 50
  assert.equal(autoSnap.remainingPercent, 97); // floor(1265 / 1300 * 100)
});

test('Fallback cascade auto-calibrates rate-limited tier while keeping auto mode healthy', () => {
  clearAIQuotaMemoryForTests();
  const t0 = Date.UTC(2026, 11, 7, 18, 0, 0);

  for (let i = 0; i < 10; i++) {
    recordAIQuotaUsage({
      keyMode: 'native',
      providerId: 'gemini',
      totalTokens: 150,
      modelUsed: 'gemini-3.1-pro-preview',
      tier: 'pro',
      nowMs: t0 + i * 100,
    });
  }

  // Primary Pro model hit daily 429, fallback Flash model succeeded
  recordAIQuotaModelRateLimits({
    keyMode: 'native',
    providerId: 'gemini',
    rateLimitedModels: [
      {
        model: 'gemini-3.1-pro-preview',
        tier: 'pro',
        isDailyLimit: true,
        reason: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier',
      },
    ],
    nowMs: t0 + 2000,
  });

  recordAIQuotaUsage({
    keyMode: 'native',
    providerId: 'gemini',
    totalTokens: 150,
    modelUsed: 'gemini-2.5-flash',
    tier: 'balanced',
    nowMs: t0 + 2100,
  });

  const proSnap = getAIQuotaSnapshot(
    { keyMode: 'native', providerId: 'gemini', selectedModel: 'tier:pro' },
    t0 + 70_000
  );
  assert.equal(proSnap.tiers.pro.isCalibrated, true);
  assert.equal(proSnap.tiers.pro.rpdLimit, 10);
  assert.equal(proSnap.remainingPercent, 0);
  assert.equal(proSnap.hasFallbackAvailable, true);

  const autoSnap = getAIQuotaSnapshot(
    { keyMode: 'native', providerId: 'gemini', selectedModel: 'auto' },
    t0 + 70_000
  );
  assert.equal(autoSnap.hasFallbackAvailable, false);
  assert.ok(autoSnap.remainingPercent > 90);
});

test('Upward auto-expansion prevents 0% freeze when API continues responding beyond default RPD', () => {
  clearAIQuotaMemoryForTests();
  const t0 = Date.UTC(2026, 11, 7, 18, 0, 0);

  // Send 50 successful Pro requests (hits default 50 without 429 -> expands to 100)
  for (let i = 0; i < 50; i++) {
    recordAIQuotaUsage({
      keyMode: 'native',
      providerId: 'gemini',
      totalTokens: 100,
      modelUsed: 'gemini-3.1-pro-preview',
      tier: 'pro',
      nowMs: t0 + i * 100,
    });
  }

  const snap = getAIQuotaSnapshot(
    { keyMode: 'native', providerId: 'gemini', selectedModel: 'tier:pro' },
    t0 + 70_000
  );
  assert.equal(snap.tiers.pro.rpdLimit, 100);
  assert.equal(snap.tiers.pro.isCalibrated, true);
  assert.equal(snap.remainingPercent, 50);
});

test('TPM throttling takes precedence over RPD and recovers after 60 seconds', () => {
  clearAIQuotaMemoryForTests();
  const t0 = Date.UTC(2026, 11, 7, 18, 0, 0);

  // Send 150,000 tokens in balanced (TPM limit 250,000 -> 40% remaining)
  recordAIQuotaUsage({
    keyMode: 'native',
    providerId: 'gemini',
    totalTokens: 150_000,
    modelUsed: 'gemini-2.5-flash',
    tier: 'balanced',
    nowMs: t0,
  });

  const throttled = getAIQuotaSnapshot(
    { keyMode: 'native', providerId: 'gemini', selectedModel: 'tier:balanced' },
    t0 + 10_000
  );
  assert.equal(throttled.limitingFactor, 'tpm');
  assert.equal(throttled.resetWindowKind, 'minute');
  assert.equal(throttled.remainingPercent, 40);

  const recovered = getAIQuotaSnapshot(
    { keyMode: 'native', providerId: 'gemini', selectedModel: 'tier:balanced' },
    t0 + 61_000
  );
  assert.equal(recovered.limitingFactor, 'rpd');
  assert.equal(recovered.resetWindowKind, 'daily');
  assert.equal(recovered.remainingPercent, 99);
});

test('exportQuotaStateForSync and mergeRemoteQuotaState perform conflict-free monotonic merges', () => {
  clearAIQuotaMemoryForTests();
  const t0 = Date.UTC(2026, 11, 7, 18, 0, 0);

  // Device A records 2 balanced requests
  recordAIQuotaUsage({
    keyMode: 'native',
    providerId: 'gemini',
    totalTokens: 1000,
    modelUsed: 'gemini-2.5-flash',
    tier: 'balanced',
    nowMs: t0,
  });
  recordAIQuotaUsage({
    keyMode: 'native',
    providerId: 'gemini',
    totalTokens: 1500,
    modelUsed: 'gemini-2.5-flash',
    tier: 'balanced',
    nowMs: t0 + 1000,
  });
  const deviceAPayload = exportQuotaStateForSync(t0 + 1000);

  // Device B starts fresh, records 1 pro request + calibration
  clearAIQuotaMemoryForTests();
  recordAIQuotaUsage({
    keyMode: 'native',
    providerId: 'gemini',
    totalTokens: 500,
    modelUsed: 'gemini-3.1-pro-preview',
    tier: 'pro',
    nowMs: t0 + 2000,
  });

  // Merge Device A into Device B -> combines monotonically
  const didChange = mergeRemoteQuotaState(deviceAPayload, t0 + 3000);
  assert.equal(didChange, true);

  const mergedSnap = getAIQuotaSnapshot(
    { keyMode: 'native', providerId: 'gemini', selectedModel: 'auto' },
    t0 + 70_000
  );
  assert.equal(mergedSnap.tiers.balanced.requestsToday, 2);
  assert.equal(mergedSnap.tiers.pro.requestsToday, 1);
  assert.equal(mergedSnap.usedTokens, 2500); // max(2500, 500)

  // Re-merging identical state must return false (no-op, prevents write loops)
  const secondMerge = mergeRemoteQuotaState(exportQuotaStateForSync(t0 + 70_000), t0 + 70_000);
  assert.equal(secondMerge, false);

  // Newer dailyResetAt on remote resets stale local counters
  const nextCycleTime = Date.UTC(2026, 11, 8, 8, 5, 0);
  clearAIQuotaMemoryForTests();
  recordAIQuotaUsage({
    keyMode: 'native',
    providerId: 'gemini',
    totalTokens: 400,
    modelUsed: 'gemini-2.5-flash',
    tier: 'balanced',
    nowMs: nextCycleTime,
  });
  const freshCyclePayload = exportQuotaStateForSync(nextCycleTime);

  // Put Device A back in older cycle, then merge fresh cycle
  clearAIQuotaMemoryForTests();
  mergeRemoteQuotaState(deviceAPayload, t0 + 3000);
  const rolledChanged = mergeRemoteQuotaState(freshCyclePayload, nextCycleTime);
  assert.equal(rolledChanged, true);
  const afterRollover = getAIQuotaSnapshot(
    { keyMode: 'native', providerId: 'gemini', selectedModel: 'auto' },
    nextCycleTime
  );
  assert.equal(afterRollover.requestsToday, 1);
  assert.equal(afterRollover.usedTokens, 400);
});

test('formatQuotaResetCountdown formats seconds, minutes, and hours cleanly', () => {
  assert.equal(formatQuotaResetCountdown(0), 'Renovando...');
  assert.equal(formatQuotaResetCountdown(42_000), '42s');
  assert.equal(formatQuotaResetCountdown(3 * 60_000 + 15_000, false), '3m 15s');
  assert.equal(formatQuotaResetCountdown(25 * 60_000, true), '25m');
  assert.equal(formatQuotaResetCountdown(13 * 3600_000 + 25 * 60_000, true), '13h 25m');
});
