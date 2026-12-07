/**
 * AI API Token Quota & Renewal Countdown Tracker.
 *
 * Combines:
 * 1. Exact API token counts (`usageMetadata` from Gemini, `usage` from Anthropic/OpenAI/Groq)
 *    with character-based fallback when a stream is aborted before reporting usage.
 * 2. Model/Tier-aware RPD & TPM pools (`lite` | `balanced` | `pro` | `auto`), matching
 *    Google AI Studio's per-model-family quotas and automatic fallback cascades.
 * 3. Upward auto-expansion (never freezes at 0% while API still responds) and
 *    429 auto-calibration (learns real RPD caps from daily QuotaFailure errors).
 * 4. Conflict-free state export & merge for cross-device Firestore synchronization.
 * 5. Official daily quota renewal schedules:
 *    - Google Gemini: 00:00 Pacific Time (`America/Los_Angeles`, DST-aware)
 *    - Other providers: 00:00 UTC
 */

import {
  type ModelTier,
  inferModelTier,
  parseTierFromModeId,
} from '../../api/_lib/modelClassifier';

export const AI_QUOTA_STORAGE_KEY = 'odontoadmin_ai_quota_v1';
export const AI_QUOTA_UPDATED_EVENT = 'odontoadmin:ai-quota-updated';

export type AIQuotaKeyMode = 'native' | 'custom';
export type AIQuotaSource = 'api-headers' | 'api-rate-limit' | 'tracked';
export type AIQuotaMode = 'auto' | ModelTier;
export type AIQuotaLimitingFactor = 'rpd' | 'tpm' | 'tokens' | 'api-headers' | 'rate-limit';

export interface AIQuotaBucketParams {
  keyMode: AIQuotaKeyMode;
  providerId: string;
  apiKey?: string;
  customBaseUrl?: string;
  selectedModel?: string;
}

export interface RateLimitedModelReport {
  model: string;
  tier?: ModelTier;
  retryAfterSeconds?: number;
  isDailyLimit?: boolean;
  reason?: string;
}

export interface ParsedRateLimitHeaders {
  limitTokens?: number;
  remainingTokens?: number;
  resetTokensAt?: number;
  limitRequests?: number;
  remainingRequests?: number;
  resetRequestsAt?: number;
  retryAfterSeconds?: number;
  resetAt?: number;
}

export interface TierQuotaSnapshot {
  tier: ModelTier;
  label: string;
  requestsToday: number;
  rpdLimit: number;
  remainingRpd: number;
  remainingPercent: number;
  tokensToday: number;
  tokensLastMinute: number;
  tpmLimit: number;
  isExhausted: boolean;
  isCalibrated: boolean;
  lastModelUsed?: string;
}

export interface AIQuotaSnapshot {
  bucketId: string;
  providerId: string;
  keyMode: AIQuotaKeyMode;
  activeMode: AIQuotaMode;
  limitingFactor: AIQuotaLimitingFactor;
  remainingPercent: number;
  usedTokens: number;
  limitTokens: number;
  remainingTokens: number;
  requestsToday: number;
  rpdUsed: number;
  rpdLimit: number;
  rpdRemaining: number;
  tokensLastMinute: number;
  requestsLastMinute: number;
  tpmLimitTokens: number;
  resetAt: number;
  resetWindowKind: 'daily' | 'minute' | 'api';
  resetRuleLabel: string;
  source: AIQuotaSource;
  isRateLimited: boolean;
  lastModelUsed?: string;
  lastUpdatedAt?: number;
  isCustomLimit: boolean;
  defaultLimitTokens: number;
  tiers: Record<ModelTier, TierQuotaSnapshot>;
  hasFallbackAvailable: boolean;
}

interface MinuteUsageEvent {
  ts: number;
  tokens: number;
}

interface StoredApiRateLimit {
  limitTokens?: number;
  remainingTokens?: number;
  limitRequests?: number;
  remainingRequests?: number;
  resetAt: number;
  updatedAt: number;
  isRateLimited: boolean;
  windowKind: 'minute' | 'daily' | 'api';
}

interface StoredTierQuotaState {
  requestsToday: number;
  tokensToday: number;
  calibratedRpdLimit?: number;
  calibratedAt?: number;
  dailyExhaustedUntil?: number;
  minuteExhaustedUntil?: number;
  minuteEvents: MinuteUsageEvent[];
  lastModelUsed?: string;
}

interface StoredQuotaBucket {
  bucketId: string;
  providerId: string;
  keyMode: AIQuotaKeyMode;
  dailyTokensUsed: number;
  dailyRequests: number;
  dailyResetAt: number;
  customDailyLimit?: number;
  customLimitUpdatedAt?: number;
  learnedDailyTokenLimit?: number;
  manualResetAt?: number;
  minuteEvents: MinuteUsageEvent[];
  apiRateLimit?: StoredApiRateLimit;
  tiers: Record<ModelTier, StoredTierQuotaState>;
  lastModelUsed?: string;
  lastUpdatedAt?: number;
}

interface StoredQuotaStore {
  version: 1;
  buckets: Record<string, StoredQuotaBucket>;
}

export interface SyncedTierQuotaState {
  requestsToday: number;
  tokensToday: number;
  calibratedRpdLimit?: number;
  calibratedAt?: number;
  dailyExhaustedUntil?: number;
  minuteExhaustedUntil?: number;
  lastModelUsed?: string;
}

export interface SyncedQuotaBucket {
  bucketId: string;
  providerId: string;
  keyMode: AIQuotaKeyMode;
  dailyTokensUsed: number;
  dailyRequests: number;
  dailyResetAt: number;
  customDailyLimit?: number;
  customLimitUpdatedAt?: number;
  learnedDailyTokenLimit?: number;
  manualResetAt?: number;
  apiRateLimit?: StoredApiRateLimit;
  tiers: Record<ModelTier, SyncedTierQuotaState>;
  lastModelUsed?: string;
  lastUpdatedAt?: number;
}

export interface SyncedQuotaPayload {
  version: 1;
  updatedAt: number;
  buckets: Record<string, SyncedQuotaBucket>;
}

const ALL_TIERS: readonly ModelTier[] = ['lite', 'balanced', 'pro'];
const TIER_LABELS: Record<ModelTier, string> = {
  lite: 'Econômico',
  balanced: 'Equilibrado',
  pro: 'Avançado',
};

const RPD_EXPANSION_STEPS = [20, 50, 100, 250, 500, 1000, 1500, 2500, 5000, 10000];
const TOKEN_EXPANSION_STEPS = [
  100_000,
  250_000,
  500_000,
  1_000_000,
  2_000_000,
  5_000_000,
  10_000_000,
  25_000_000,
  50_000_000,
];

const MIN_DAILY_LIMIT = 10_000;
const MAX_DAILY_LIMIT = 100_000_000;
const MINUTE_WINDOW_MS = 60_000;

let memoryStore: StoredQuotaStore = { version: 1, buckets: {} };

function fnv1aHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

export function buildQuotaBucketId(params: AIQuotaBucketParams): string {
  const provider = (params.providerId || 'gemini').trim().toLowerCase() || 'gemini';
  if (params.keyMode === 'native') {
    return 'native:gemini';
  }
  const secretSource = (params.apiKey || params.customBaseUrl || 'default').trim();
  return `custom:${provider}:${fnv1aHash(secretSource || 'default')}`;
}

export function getDefaultDailyTokenLimit(providerId: string): number {
  const normalized = (providerId || '').trim().toLowerCase();
  switch (normalized) {
    case 'gemini':
      return 250_000;
    case 'groq':
      return 500_000;
    case 'openai':
    case 'anthropic':
    case 'openrouter':
    case 'deepseek':
      return 1_000_000;
    default:
      return 500_000;
  }
}

export function getDefaultTierLimits(
  providerId: string,
  tier: ModelTier
): { rpd: number; tpm: number } {
  const normalized = (providerId || '').trim().toLowerCase();
  if (normalized === 'gemini') {
    switch (tier) {
      case 'lite':
        return { rpd: 1000, tpm: 250_000 };
      case 'balanced':
        return { rpd: 250, tpm: 250_000 };
      case 'pro':
        return { rpd: 50, tpm: 125_000 };
    }
  }
  switch (tier) {
    case 'lite':
      return { rpd: 1000, tpm: 250_000 };
    case 'balanced':
      return { rpd: 500, tpm: 250_000 };
    case 'pro':
      return { rpd: 200, tpm: 150_000 };
  }
}

function nextExpandedRpdLimit(usedRequests: number): number {
  for (const step of RPD_EXPANSION_STEPS) {
    if (step > usedRequests) return step;
  }
  return Math.ceil(usedRequests * 1.5);
}

function nextExpandedTokenLimit(usedTokens: number): number {
  for (const step of TOKEN_EXPANSION_STEPS) {
    if (step > usedTokens) return step;
  }
  return Math.ceil(usedTokens * 1.5);
}

function createEmptyTierState(): StoredTierQuotaState {
  return {
    requestsToday: 0,
    tokensToday: 0,
    minuteEvents: [],
  };
}

function createEmptyTiersRecord(): Record<ModelTier, StoredTierQuotaState> {
  return {
    lite: createEmptyTierState(),
    balanced: createEmptyTierState(),
    pro: createEmptyTierState(),
  };
}

interface ZoneDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function getTimeZoneDateParts(tsMs: number, timeZone: string): ZoneDateParts {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = dtf.formatToParts(new Date(tsMs));
  const map: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = Number(part.value);
    }
  }
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour: map.hour === 24 ? 0 : map.hour,
    minute: map.minute,
    second: map.second,
  };
}

function getNextUtcMidnight(nowMs: number): number {
  const d = new Date(nowMs);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0);
}

/**
 * Computes the exact epoch ms when the provider's daily quota resets:
 * - Google Gemini: 00:00 Pacific Time (`America/Los_Angeles`, DST-aware)
 * - Other providers: 00:00 UTC
 */
export function getNextQuotaResetTimestamp(providerId: string, nowMs = Date.now()): number {
  const normalized = (providerId || '').trim().toLowerCase();
  if (normalized !== 'gemini') {
    return getNextUtcMidnight(nowMs);
  }

  try {
    const laNow = getTimeZoneDateParts(nowMs, 'America/Los_Angeles');
    const targetWallUtc = Date.UTC(laNow.year, laNow.month - 1, laNow.day + 1, 0, 0, 0, 0);

    const p1 = getTimeZoneDateParts(targetWallUtc, 'America/Los_Angeles');
    const p1WallUtc = Date.UTC(p1.year, p1.month - 1, p1.day, p1.hour, p1.minute, p1.second, 0);
    const pass1 = targetWallUtc + (targetWallUtc - p1WallUtc);

    const p2 = getTimeZoneDateParts(pass1, 'America/Los_Angeles');
    const p2WallUtc = Date.UTC(p2.year, p2.month - 1, p2.day, p2.hour, p2.minute, p2.second, 0);
    const pass2 = pass1 + (targetWallUtc - p2WallUtc);

    if (Number.isFinite(pass2) && pass2 > nowMs) {
      return pass2;
    }
    return getNextUtcMidnight(nowMs);
  } catch {
    return getNextUtcMidnight(nowMs);
  }
}

export function getResetRuleLabel(
  providerId: string,
  windowKind: 'daily' | 'minute' | 'api'
): string {
  if (windowKind === 'minute') return 'Janela por minuto (TPM/RPM)';
  if (windowKind === 'api') return 'Janela da API';
  return (providerId || '').trim().toLowerCase() === 'gemini'
    ? '00:00 PT (Google)'
    : '00:00 UTC';
}

/**
 * Parses rate-limit reset headers into an epoch timestamp in milliseconds.
 * Supports Go durations ("1h2m3.5s", "45s", "500ms"), plain seconds ("30"),
 * Unix epoch seconds/ms, ISO-8601 strings, and HTTP-Date strings.
 */
export function parseResetHeaderToTimestamp(
  raw: string | null | undefined,
  nowMs = Date.now()
): number | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  const goDurationRe =
    /^(?:(\d+(?:\.\d+)?)d)?(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m(?!s))?(?:(\d+(?:\.\d+)?)s)?(?:(\d+(?:\.\d+)?)ms)?$/i;
  const goMatch = trimmed.match(goDurationRe);
  if (goMatch && (goMatch[1] || goMatch[2] || goMatch[3] || goMatch[4] || goMatch[5])) {
    const days = Number(goMatch[1] || 0);
    const hours = Number(goMatch[2] || 0);
    const mins = Number(goMatch[3] || 0);
    const secs = Number(goMatch[4] || 0);
    const ms = Number(goMatch[5] || 0);
    const totalMs = (days * 86400 + hours * 3600 + mins * 60 + secs) * 1000 + ms;
    if (Number.isFinite(totalMs) && totalMs > 0) {
      return nowMs + Math.ceil(totalMs);
    }
  }

  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num <= 0) return undefined;
    if (num >= 1e12) return Math.round(num);
    if (num >= 1e9) return Math.round(num * 1000);
    return nowMs + Math.ceil(num * 1000);
  }

  const parsedDate = Date.parse(trimmed);
  if (Number.isFinite(parsedDate) && parsedDate > 0) {
    return parsedDate;
  }

  return undefined;
}

function getHeaderCaseInsensitive(
  headers: Headers | Record<string, string | null | undefined>,
  name: string
): string | null {
  if (typeof (headers as Headers).get === 'function') {
    return (headers as Headers).get(name);
  }
  const target = name.toLowerCase();
  const record = headers as Record<string, string | null | undefined>;
  for (const [k, v] of Object.entries(record)) {
    if (k.toLowerCase() === target && v != null) {
      return String(v);
    }
  }
  return null;
}

function parseNonNegativeInt(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const num = Number(raw.trim());
  if (!Number.isFinite(num) || num < 0) return undefined;
  return Math.floor(num);
}

export function extractRateLimitFromHeaders(
  headers: Headers | Record<string, string | null | undefined> | null | undefined,
  nowMs = Date.now()
): ParsedRateLimitHeaders | undefined {
  if (!headers) return undefined;

  const limitTokens =
    parseNonNegativeInt(getHeaderCaseInsensitive(headers, 'x-ratelimit-limit-tokens')) ??
    parseNonNegativeInt(getHeaderCaseInsensitive(headers, 'anthropic-ratelimit-tokens-limit')) ??
    parseNonNegativeInt(getHeaderCaseInsensitive(headers, 'anthropic-ratelimit-input-tokens-limit'));

  const remainingTokens =
    parseNonNegativeInt(getHeaderCaseInsensitive(headers, 'x-ratelimit-remaining-tokens')) ??
    parseNonNegativeInt(getHeaderCaseInsensitive(headers, 'anthropic-ratelimit-tokens-remaining')) ??
    parseNonNegativeInt(
      getHeaderCaseInsensitive(headers, 'anthropic-ratelimit-input-tokens-remaining')
    );

  const resetTokensAt =
    parseResetHeaderToTimestamp(
      getHeaderCaseInsensitive(headers, 'x-ratelimit-reset-tokens'),
      nowMs
    ) ??
    parseResetHeaderToTimestamp(
      getHeaderCaseInsensitive(headers, 'anthropic-ratelimit-tokens-reset'),
      nowMs
    ) ??
    parseResetHeaderToTimestamp(
      getHeaderCaseInsensitive(headers, 'anthropic-ratelimit-input-tokens-reset'),
      nowMs
    );

  const limitRequests =
    parseNonNegativeInt(getHeaderCaseInsensitive(headers, 'x-ratelimit-limit-requests')) ??
    parseNonNegativeInt(getHeaderCaseInsensitive(headers, 'anthropic-ratelimit-requests-limit'));

  const remainingRequests =
    parseNonNegativeInt(getHeaderCaseInsensitive(headers, 'x-ratelimit-remaining-requests')) ??
    parseNonNegativeInt(
      getHeaderCaseInsensitive(headers, 'anthropic-ratelimit-requests-remaining')
    );

  const resetRequestsAt =
    parseResetHeaderToTimestamp(
      getHeaderCaseInsensitive(headers, 'x-ratelimit-reset-requests'),
      nowMs
    ) ??
    parseResetHeaderToTimestamp(
      getHeaderCaseInsensitive(headers, 'anthropic-ratelimit-requests-reset'),
      nowMs
    );

  const retryAfterRaw = getHeaderCaseInsensitive(headers, 'retry-after');
  const retryAfterTs = parseResetHeaderToTimestamp(retryAfterRaw, nowMs);
  const retryAfterSeconds =
    retryAfterTs && retryAfterTs > nowMs
      ? Math.ceil((retryAfterTs - nowMs) / 1000)
      : undefined;

  const resetAt = resetTokensAt ?? resetRequestsAt ?? retryAfterTs;

  if (
    limitTokens === undefined &&
    remainingTokens === undefined &&
    limitRequests === undefined &&
    remainingRequests === undefined &&
    resetAt === undefined &&
    retryAfterSeconds === undefined
  ) {
    return undefined;
  }

  return {
    ...(limitTokens !== undefined ? { limitTokens } : {}),
    ...(remainingTokens !== undefined ? { remainingTokens } : {}),
    ...(resetTokensAt !== undefined ? { resetTokensAt } : {}),
    ...(limitRequests !== undefined ? { limitRequests } : {}),
    ...(remainingRequests !== undefined ? { remainingRequests } : {}),
    ...(resetRequestsAt !== undefined ? { resetRequestsAt } : {}),
    ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
    ...(resetAt !== undefined ? { resetAt } : {}),
  };
}

function readStore(): StoredQuotaStore {
  if (typeof window === 'undefined' || !window.localStorage) {
    return memoryStore;
  }
  try {
    const raw = window.localStorage.getItem(AI_QUOTA_STORAGE_KEY);
    if (!raw) return { version: 1, buckets: {} };
    const parsed = JSON.parse(raw);
    if (parsed && parsed.version === 1 && parsed.buckets && typeof parsed.buckets === 'object') {
      return parsed as StoredQuotaStore;
    }
  } catch {
    // Ignore corrupted storage
  }
  return { version: 1, buckets: {} };
}

function dispatchQuotaUpdated(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(AI_QUOTA_UPDATED_EVENT));
  } catch {
    // Ignore in environments without CustomEvent
  }
}

function writeStore(store: StoredQuotaStore, emitEvent = true): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    memoryStore = store;
    return;
  }
  try {
    window.localStorage.setItem(AI_QUOTA_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore quota errors
  }
  if (emitEvent) {
    dispatchQuotaUpdated();
  }
}

function ensureTiersNormalized(bucket: StoredQuotaBucket): void {
  if (!bucket.tiers || typeof bucket.tiers !== 'object') {
    bucket.tiers = createEmptyTiersRecord();
    return;
  }
  for (const tier of ALL_TIERS) {
    const t = bucket.tiers[tier];
    if (!t || typeof t !== 'object') {
      bucket.tiers[tier] = createEmptyTierState();
    } else {
      if (typeof t.requestsToday !== 'number' || !Number.isFinite(t.requestsToday)) {
        t.requestsToday = 0;
      }
      if (typeof t.tokensToday !== 'number' || !Number.isFinite(t.tokensToday)) {
        t.tokensToday = 0;
      }
      if (!Array.isArray(t.minuteEvents)) {
        t.minuteEvents = [];
      }
    }
  }
}

function rollBucketWindow(bucket: StoredQuotaBucket, nowMs: number): StoredQuotaBucket {
  ensureTiersNormalized(bucket);

  if (!bucket.dailyResetAt || nowMs >= bucket.dailyResetAt) {
    bucket.dailyTokensUsed = 0;
    bucket.dailyRequests = 0;
    bucket.dailyResetAt = getNextQuotaResetTimestamp(bucket.providerId, nowMs);
    for (const tier of ALL_TIERS) {
      bucket.tiers[tier].requestsToday = 0;
      bucket.tiers[tier].tokensToday = 0;
      bucket.tiers[tier].dailyExhaustedUntil = undefined;
    }
  }

  const cutoff = nowMs - MINUTE_WINDOW_MS;
  if (Array.isArray(bucket.minuteEvents)) {
    bucket.minuteEvents = bucket.minuteEvents.filter(
      (ev) => ev && typeof ev.ts === 'number' && ev.ts > cutoff
    );
  } else {
    bucket.minuteEvents = [];
  }

  for (const tier of ALL_TIERS) {
    const tierState = bucket.tiers[tier];
    tierState.minuteEvents = tierState.minuteEvents.filter(
      (ev) => ev && typeof ev.ts === 'number' && ev.ts > cutoff
    );
    if (tierState.dailyExhaustedUntil && nowMs >= tierState.dailyExhaustedUntil) {
      tierState.dailyExhaustedUntil = undefined;
    }
    if (tierState.minuteExhaustedUntil && nowMs >= tierState.minuteExhaustedUntil) {
      tierState.minuteExhaustedUntil = undefined;
    }
  }

  if (bucket.apiRateLimit && nowMs >= bucket.apiRateLimit.resetAt) {
    bucket.apiRateLimit = undefined;
  }

  return bucket;
}

function ensureBucket(
  store: StoredQuotaStore,
  params: AIQuotaBucketParams,
  nowMs: number
): StoredQuotaBucket {
  const bucketId = buildQuotaBucketId(params);
  const providerId = (params.providerId || 'gemini').trim().toLowerCase() || 'gemini';
  let bucket = store.buckets[bucketId];

  if (!bucket) {
    bucket = {
      bucketId,
      providerId,
      keyMode: params.keyMode,
      dailyTokensUsed: 0,
      dailyRequests: 0,
      dailyResetAt: getNextQuotaResetTimestamp(providerId, nowMs),
      minuteEvents: [],
      tiers: createEmptyTiersRecord(),
    };
    store.buckets[bucketId] = bucket;
  } else {
    bucket.providerId = providerId;
    bucket.keyMode = params.keyMode;
  }

  return rollBucketWindow(bucket, nowMs);
}

function resolveTierFromModelOrFallback(
  tier: ModelTier | undefined,
  modelUsed: string | undefined
): ModelTier {
  if (tier === 'lite' || tier === 'balanced' || tier === 'pro') return tier;
  if (modelUsed && modelUsed.trim()) {
    const parsed = parseTierFromModeId(modelUsed.trim().toLowerCase());
    if (parsed) return parsed;
    return inferModelTier({ id: modelUsed.trim() });
  }
  return 'balanced';
}

function resolveActiveMode(selectedModel?: string): AIQuotaMode {
  const clean = (selectedModel || '').trim().toLowerCase();
  if (!clean || clean === 'auto') return 'auto';
  const parsed = parseTierFromModeId(clean);
  if (parsed) return parsed;
  return inferModelTier({ id: clean });
}

export function clearAIQuotaMemoryForTests(): void {
  memoryStore = { version: 1, buckets: {} };
}

export function recordAIQuotaUsage(
  params: AIQuotaBucketParams & {
    promptTokens?: number;
    outputTokens?: number;
    thoughtsTokens?: number;
    totalTokens?: number;
    modelUsed?: string;
    tier?: ModelTier;
    hasFreshHeaders?: boolean;
    nowMs?: number;
  }
): AIQuotaSnapshot {
  const nowMs = params.nowMs ?? Date.now();
  const store = readStore();
  const bucket = ensureBucket(store, params, nowMs);
  const effectiveTier = resolveTierFromModelOrFallback(params.tier, params.modelUsed);

  const computedTotal = Math.max(
    0,
    Math.round(
      params.totalTokens ??
        (params.promptTokens || 0) +
          (params.outputTokens || 0) +
          (params.thoughtsTokens || 0)
    )
  );

  bucket.dailyTokensUsed += computedTotal;
  bucket.dailyRequests += 1;
  bucket.minuteEvents.push({ ts: nowMs, tokens: computedTotal });
  if (params.modelUsed) {
    bucket.lastModelUsed = params.modelUsed;
  }
  bucket.lastUpdatedAt = nowMs;

  const tierState = bucket.tiers[effectiveTier];
  tierState.requestsToday += 1;
  tierState.tokensToday += computedTotal;
  tierState.minuteEvents.push({ ts: nowMs, tokens: computedTotal });
  tierState.dailyExhaustedUntil = undefined;
  tierState.minuteExhaustedUntil = undefined;
  if (params.modelUsed) {
    tierState.lastModelUsed = params.modelUsed;
  }

  // Upward auto-expansion: never freeze at 0% if the upstream API is still accepting requests
  const currentTierRpd =
    tierState.calibratedRpdLimit ?? getDefaultTierLimits(bucket.providerId, effectiveTier).rpd;
  if (tierState.requestsToday >= currentTierRpd) {
    tierState.calibratedRpdLimit = nextExpandedRpdLimit(tierState.requestsToday);
    tierState.calibratedAt = nowMs;
  }

  if (!bucket.customDailyLimit) {
    const currentTokenLimit =
      bucket.learnedDailyTokenLimit ?? getDefaultDailyTokenLimit(bucket.providerId);
    if (bucket.dailyTokensUsed >= currentTokenLimit) {
      bucket.learnedDailyTokenLimit = nextExpandedTokenLimit(bucket.dailyTokensUsed);
    }
  }

  if (
    !params.hasFreshHeaders &&
    bucket.apiRateLimit &&
    !bucket.apiRateLimit.isRateLimited &&
    bucket.apiRateLimit.remainingTokens !== undefined &&
    computedTotal > 0 &&
    nowMs - bucket.apiRateLimit.updatedAt > 5000
  ) {
    bucket.apiRateLimit.remainingTokens = Math.max(
      0,
      bucket.apiRateLimit.remainingTokens - computedTotal
    );
    bucket.apiRateLimit.updatedAt = nowMs;
  }

  writeStore(store);
  return computeSnapshot(bucket, nowMs, params.selectedModel);
}

function applyModelRateLimitReports(
  bucket: StoredQuotaBucket,
  reports: RateLimitedModelReport[],
  nowMs: number
): void {
  for (const report of reports) {
    if (!report) continue;
    const tier = resolveTierFromModelOrFallback(report.tier, report.model);
    const tierState = bucket.tiers[tier];
    if (report.isDailyLimit) {
      tierState.dailyExhaustedUntil = bucket.dailyResetAt;
      if (tierState.requestsToday >= 3) {
        tierState.calibratedRpdLimit = tierState.requestsToday;
        tierState.calibratedAt = nowMs;
      }
    } else {
      const cooldownMs =
        report.retryAfterSeconds && report.retryAfterSeconds > 0
          ? report.retryAfterSeconds * 1000
          : MINUTE_WINDOW_MS;
      const nextUntil = nowMs + cooldownMs;
      if (!tierState.minuteExhaustedUntil || nextUntil > tierState.minuteExhaustedUntil) {
        tierState.minuteExhaustedUntil = nextUntil;
      }
    }
  }
}

export function recordAIQuotaModelRateLimits(
  params: AIQuotaBucketParams & {
    rateLimitedModels: RateLimitedModelReport[];
    nowMs?: number;
  }
): AIQuotaSnapshot {
  const nowMs = params.nowMs ?? Date.now();
  const store = readStore();
  const bucket = ensureBucket(store, params, nowMs);

  applyModelRateLimitReports(bucket, params.rateLimitedModels, nowMs);
  bucket.lastUpdatedAt = nowMs;

  writeStore(store);
  return computeSnapshot(bucket, nowMs, params.selectedModel);
}

export function recordAIQuotaHeaders(
  params: AIQuotaBucketParams & {
    rateLimit: ParsedRateLimitHeaders;
    modelUsed?: string;
    nowMs?: number;
  }
): AIQuotaSnapshot {
  const nowMs = params.nowMs ?? Date.now();
  const store = readStore();
  const bucket = ensureBucket(store, params, nowMs);
  const { rateLimit } = params;

  if (params.modelUsed) {
    bucket.lastModelUsed = params.modelUsed;
  }
  bucket.lastUpdatedAt = nowMs;

  const hasTokenQuota =
    rateLimit.limitTokens !== undefined &&
    rateLimit.limitTokens > 0 &&
    rateLimit.remainingTokens !== undefined;
  const hasRequestQuota =
    rateLimit.limitRequests !== undefined &&
    rateLimit.limitRequests > 0 &&
    rateLimit.remainingRequests !== undefined;

  if (hasTokenQuota || hasRequestQuota) {
    const rawReset =
      rateLimit.resetTokensAt ??
      rateLimit.resetRequestsAt ??
      rateLimit.resetAt ??
      nowMs + MINUTE_WINDOW_MS;
    const resetAt = rawReset > nowMs ? rawReset : nowMs + MINUTE_WINDOW_MS;
    const windowKind: 'minute' | 'daily' | 'api' =
      resetAt - nowMs <= 120_000
        ? 'minute'
        : resetAt - nowMs >= 6 * 3600 * 1000
          ? 'daily'
          : 'api';

    bucket.apiRateLimit = {
      ...(rateLimit.limitTokens !== undefined ? { limitTokens: rateLimit.limitTokens } : {}),
      ...(rateLimit.remainingTokens !== undefined
        ? { remainingTokens: rateLimit.remainingTokens }
        : {}),
      ...(rateLimit.limitRequests !== undefined ? { limitRequests: rateLimit.limitRequests } : {}),
      ...(rateLimit.remainingRequests !== undefined
        ? { remainingRequests: rateLimit.remainingRequests }
        : {}),
      resetAt,
      updatedAt: nowMs,
      isRateLimited:
        (rateLimit.remainingTokens !== undefined && rateLimit.remainingTokens <= 0) ||
        (rateLimit.remainingRequests !== undefined && rateLimit.remainingRequests <= 0),
      windowKind,
    };
  }

  writeStore(store);
  return computeSnapshot(bucket, nowMs, params.selectedModel);
}

export function recordAIQuotaRateLimit(
  params: AIQuotaBucketParams & {
    retryAfterSeconds?: number;
    resetAt?: number;
    isDailyLimit?: boolean;
    modelUsed?: string;
    tier?: ModelTier;
    rateLimitedModels?: RateLimitedModelReport[];
    nowMs?: number;
  }
): AIQuotaSnapshot {
  const nowMs = params.nowMs ?? Date.now();
  const store = readStore();
  const bucket = ensureBucket(store, params, nowMs);

  if (params.modelUsed) {
    bucket.lastModelUsed = params.modelUsed;
  }
  bucket.lastUpdatedAt = nowMs;

  if (Array.isArray(params.rateLimitedModels) && params.rateLimitedModels.length > 0) {
    applyModelRateLimitReports(bucket, params.rateLimitedModels, nowMs);
  } else if (params.tier || params.modelUsed) {
    const effectiveTier = resolveTierFromModelOrFallback(params.tier, params.modelUsed);
    applyModelRateLimitReports(
      bucket,
      [
        {
          model: params.modelUsed || effectiveTier,
          tier: effectiveTier,
          retryAfterSeconds: params.retryAfterSeconds,
          isDailyLimit: params.isDailyLimit,
        },
      ],
      nowMs
    );
  }

  let resetAt: number;
  let windowKind: 'minute' | 'daily' | 'api' = 'minute';

  if (params.resetAt && params.resetAt > nowMs) {
    resetAt = params.resetAt;
    windowKind = resetAt - nowMs <= 120_000 ? 'minute' : params.isDailyLimit ? 'daily' : 'api';
  } else if (params.retryAfterSeconds && params.retryAfterSeconds > 0) {
    resetAt = nowMs + params.retryAfterSeconds * 1000;
    windowKind = params.retryAfterSeconds <= 120 ? 'minute' : params.isDailyLimit ? 'daily' : 'api';
  } else if (params.isDailyLimit) {
    resetAt = getNextQuotaResetTimestamp(bucket.providerId, nowMs);
    windowKind = 'daily';
  } else {
    resetAt = nowMs + MINUTE_WINDOW_MS;
    windowKind = 'minute';
  }

  const defaultLimit =
    bucket.customDailyLimit ??
    bucket.learnedDailyTokenLimit ??
    getDefaultDailyTokenLimit(bucket.providerId);
  bucket.apiRateLimit = {
    limitTokens: bucket.apiRateLimit?.limitTokens ?? defaultLimit,
    remainingTokens: 0,
    resetAt,
    updatedAt: nowMs,
    isRateLimited: true,
    windowKind,
  };

  writeStore(store);
  return computeSnapshot(bucket, nowMs, params.selectedModel);
}

export function setAIQuotaDailyLimit(
  params: AIQuotaBucketParams,
  dailyLimitTokens: number | null,
  nowMs = Date.now()
): AIQuotaSnapshot {
  const store = readStore();
  const bucket = ensureBucket(store, params, nowMs);

  if (dailyLimitTokens === null || !Number.isFinite(dailyLimitTokens) || dailyLimitTokens <= 0) {
    delete bucket.customDailyLimit;
  } else {
    bucket.customDailyLimit = Math.min(
      MAX_DAILY_LIMIT,
      Math.max(MIN_DAILY_LIMIT, Math.round(dailyLimitTokens))
    );
  }
  bucket.customLimitUpdatedAt = nowMs;
  bucket.lastUpdatedAt = nowMs;

  writeStore(store);
  return computeSnapshot(bucket, nowMs, params.selectedModel);
}

export function resetAIQuotaUsage(
  params: AIQuotaBucketParams,
  nowMs = Date.now()
): AIQuotaSnapshot {
  const store = readStore();
  const bucket = ensureBucket(store, params, nowMs);
  bucket.dailyTokensUsed = 0;
  bucket.dailyRequests = 0;
  bucket.minuteEvents = [];
  bucket.apiRateLimit = undefined;
  bucket.learnedDailyTokenLimit = undefined;
  bucket.dailyResetAt = getNextQuotaResetTimestamp(bucket.providerId, nowMs);
  bucket.manualResetAt = nowMs;
  bucket.lastUpdatedAt = nowMs;

  for (const tier of ALL_TIERS) {
    bucket.tiers[tier] = {
      requestsToday: 0,
      tokensToday: 0,
      minuteEvents: [],
      ...(bucket.tiers[tier]?.calibratedRpdLimit !== undefined
        ? { calibratedRpdLimit: bucket.tiers[tier].calibratedRpdLimit }
        : {}),
      ...(bucket.tiers[tier]?.calibratedAt !== undefined
        ? { calibratedAt: bucket.tiers[tier].calibratedAt }
        : {}),
    };
  }

  writeStore(store);
  return computeSnapshot(bucket, nowMs, params.selectedModel);
}

function clampPercentFromRemaining(remaining: number, limit: number): number {
  if (limit <= 0) return 100;
  if (remaining <= 0) return 0;
  if (remaining >= limit) return 100;
  return Math.min(99, Math.max(1, Math.floor((remaining / limit) * 100)));
}

function buildTierSnapshots(
  bucket: StoredQuotaBucket,
  nowMs: number
): Record<ModelTier, TierQuotaSnapshot> {
  const result = {} as Record<ModelTier, TierQuotaSnapshot>;
  for (const tier of ALL_TIERS) {
    const state = bucket.tiers[tier];
    const defaults = getDefaultTierLimits(bucket.providerId, tier);
    const rpdLimit = state.calibratedRpdLimit ?? defaults.rpd;
    const tpmLimit = defaults.tpm;
    const isDailyExhausted = Boolean(
      state.dailyExhaustedUntil && state.dailyExhaustedUntil > nowMs
    );
    const isMinuteExhausted = Boolean(
      state.minuteExhaustedUntil && state.minuteExhaustedUntil > nowMs
    );
    const tokensLastMinute = state.minuteEvents.reduce((acc, ev) => acc + ev.tokens, 0);
    const remainingRpd = isDailyExhausted ? 0 : Math.max(0, rpdLimit - state.requestsToday);
    const rpdPct = isDailyExhausted
      ? 0
      : state.requestsToday === 0
        ? 100
        : clampPercentFromRemaining(remainingRpd, rpdLimit);
    const tpmPct = isMinuteExhausted
      ? 0
      : tokensLastMinute === 0
        ? 100
        : clampPercentFromRemaining(Math.max(0, tpmLimit - tokensLastMinute), tpmLimit);

    result[tier] = {
      tier,
      label: TIER_LABELS[tier],
      requestsToday: state.requestsToday,
      rpdLimit,
      remainingRpd,
      remainingPercent: Math.min(rpdPct, tpmPct),
      tokensToday: state.tokensToday,
      tokensLastMinute,
      tpmLimit,
      isExhausted: isDailyExhausted || isMinuteExhausted,
      isCalibrated: Boolean(state.calibratedRpdLimit),
      ...(state.lastModelUsed ? { lastModelUsed: state.lastModelUsed } : {}),
    };
  }
  return result;
}

function getOldestMinuteEventReset(events: MinuteUsageEvent[], nowMs: number): number {
  if (!events || events.length === 0) return nowMs + MINUTE_WINDOW_MS;
  let oldest = events[0].ts;
  for (const ev of events) {
    if (ev.ts < oldest) oldest = ev.ts;
  }
  return Math.max(nowMs + 1000, oldest + MINUTE_WINDOW_MS);
}

function computeSnapshot(
  bucket: StoredQuotaBucket,
  nowMs: number,
  selectedModel?: string
): AIQuotaSnapshot {
  ensureTiersNormalized(bucket);
  const defaultLimitTokens = getDefaultDailyTokenLimit(bucket.providerId);
  const limitTokens =
    bucket.customDailyLimit ?? bucket.learnedDailyTokenLimit ?? defaultLimitTokens;
  const tokensLastMinute = bucket.minuteEvents.reduce((acc, ev) => acc + ev.tokens, 0);
  const requestsLastMinute = bucket.minuteEvents.length;
  const activeMode = resolveActiveMode(selectedModel);
  const tiers = buildTierSnapshots(bucket, nowMs);

  const combinedRpdLimit =
    tiers.lite.rpdLimit + tiers.balanced.rpdLimit + tiers.pro.rpdLimit;
  const combinedRpdUsed =
    tiers.lite.requestsToday + tiers.balanced.requestsToday + tiers.pro.requestsToday;
  const combinedRpdRemaining =
    tiers.lite.remainingRpd + tiers.balanced.remainingRpd + tiers.pro.remainingRpd;

  const activeTierDefaults =
    activeMode === 'auto'
      ? getDefaultTierLimits(bucket.providerId, 'balanced')
      : getDefaultTierLimits(bucket.providerId, activeMode);

  const activeApi =
    bucket.apiRateLimit && bucket.apiRateLimit.resetAt > nowMs
      ? bucket.apiRateLimit
      : undefined;

  if (activeApi?.isRateLimited) {
    return {
      bucketId: bucket.bucketId,
      providerId: bucket.providerId,
      keyMode: bucket.keyMode,
      activeMode,
      limitingFactor: 'rate-limit',
      remainingPercent: 0,
      usedTokens: bucket.dailyTokensUsed,
      limitTokens: activeApi.limitTokens ?? limitTokens,
      remainingTokens: 0,
      requestsToday: bucket.dailyRequests,
      rpdUsed: activeMode === 'auto' ? combinedRpdUsed : tiers[activeMode].requestsToday,
      rpdLimit: activeMode === 'auto' ? combinedRpdLimit : tiers[activeMode].rpdLimit,
      rpdRemaining: 0,
      tokensLastMinute,
      requestsLastMinute,
      tpmLimitTokens: activeTierDefaults.tpm,
      resetAt: activeApi.resetAt,
      resetWindowKind: activeApi.windowKind,
      resetRuleLabel: getResetRuleLabel(bucket.providerId, activeApi.windowKind),
      source: 'api-rate-limit',
      isRateLimited: true,
      lastModelUsed: bucket.lastModelUsed,
      lastUpdatedAt: bucket.lastUpdatedAt,
      isCustomLimit: Boolean(bucket.customDailyLimit),
      defaultLimitTokens,
      tiers,
      hasFallbackAvailable: false,
    };
  }

  if (
    activeApi &&
    activeApi.limitTokens !== undefined &&
    activeApi.limitTokens > 0 &&
    activeApi.remainingTokens !== undefined
  ) {
    const apiRemaining = Math.max(0, activeApi.remainingTokens);
    const apiLimit = activeApi.limitTokens;
    return {
      bucketId: bucket.bucketId,
      providerId: bucket.providerId,
      keyMode: bucket.keyMode,
      activeMode,
      limitingFactor: 'api-headers',
      remainingPercent: clampPercentFromRemaining(apiRemaining, apiLimit),
      usedTokens: Math.max(0, apiLimit - apiRemaining),
      limitTokens: apiLimit,
      remainingTokens: apiRemaining,
      requestsToday: bucket.dailyRequests,
      rpdUsed: activeMode === 'auto' ? combinedRpdUsed : tiers[activeMode].requestsToday,
      rpdLimit: activeMode === 'auto' ? combinedRpdLimit : tiers[activeMode].rpdLimit,
      rpdRemaining: activeMode === 'auto' ? combinedRpdRemaining : tiers[activeMode].remainingRpd,
      tokensLastMinute,
      requestsLastMinute,
      tpmLimitTokens: apiLimit,
      resetAt: activeApi.resetAt,
      resetWindowKind: activeApi.windowKind,
      resetRuleLabel: getResetRuleLabel(bucket.providerId, activeApi.windowKind),
      source: 'api-headers',
      isRateLimited: false,
      lastModelUsed: bucket.lastModelUsed,
      lastUpdatedAt: bucket.lastUpdatedAt,
      isCustomLimit: Boolean(bucket.customDailyLimit),
      defaultLimitTokens,
      tiers,
      hasFallbackAvailable: false,
    };
  }

  const remainingTokens = Math.max(0, limitTokens - bucket.dailyTokensUsed);
  const customTokenPct = bucket.customDailyLimit
    ? bucket.dailyTokensUsed === 0
      ? 100
      : clampPercentFromRemaining(remainingTokens, bucket.customDailyLimit)
    : undefined;

  if (activeMode !== 'auto') {
    const tierSnap = tiers[activeMode];
    const tierState = bucket.tiers[activeMode];
    const isDailyExhausted = Boolean(
      tierState.dailyExhaustedUntil && tierState.dailyExhaustedUntil > nowMs
    );
    const isMinuteExhausted = Boolean(
      tierState.minuteExhaustedUntil && tierState.minuteExhaustedUntil > nowMs
    );

    const rpdPct = isDailyExhausted
      ? 0
      : tierSnap.requestsToday === 0
        ? 100
        : clampPercentFromRemaining(tierSnap.remainingRpd, tierSnap.rpdLimit);
    const tpmPct = isMinuteExhausted
      ? 0
      : tierSnap.tokensLastMinute === 0
        ? 100
        : clampPercentFromRemaining(
            Math.max(0, tierSnap.tpmLimit - tierSnap.tokensLastMinute),
            tierSnap.tpmLimit
          );

    const hasFallbackAvailable =
      tierSnap.isExhausted &&
      ALL_TIERS.some(
        (t) => t !== activeMode && !tiers[t].isExhausted && tiers[t].remainingPercent > 0
      );

    let limitingFactor: AIQuotaLimitingFactor = 'rpd';
    let remainingPercent = rpdPct;
    let resetWindowKind: 'daily' | 'minute' | 'api' = 'daily';
    let resetAt = bucket.dailyResetAt;

    if (isMinuteExhausted || tpmPct < rpdPct) {
      limitingFactor = 'tpm';
      remainingPercent = tpmPct;
      resetWindowKind = 'minute';
      resetAt = isMinuteExhausted
        ? tierState.minuteExhaustedUntil!
        : getOldestMinuteEventReset(tierState.minuteEvents, nowMs);
    } else if (customTokenPct !== undefined && customTokenPct < rpdPct) {
      limitingFactor = 'tokens';
      remainingPercent = customTokenPct;
      resetWindowKind = 'daily';
      resetAt = bucket.dailyResetAt;
    }

    return {
      bucketId: bucket.bucketId,
      providerId: bucket.providerId,
      keyMode: bucket.keyMode,
      activeMode,
      limitingFactor,
      remainingPercent,
      usedTokens: bucket.dailyTokensUsed,
      limitTokens,
      remainingTokens,
      requestsToday: bucket.dailyRequests,
      rpdUsed: tierSnap.requestsToday,
      rpdLimit: tierSnap.rpdLimit,
      rpdRemaining: tierSnap.remainingRpd,
      tokensLastMinute: tierSnap.tokensLastMinute,
      requestsLastMinute: tierState.minuteEvents.length,
      tpmLimitTokens: tierSnap.tpmLimit,
      resetAt,
      resetWindowKind,
      resetRuleLabel: getResetRuleLabel(bucket.providerId, resetWindowKind),
      source: 'tracked',
      isRateLimited: false,
      lastModelUsed: bucket.lastModelUsed,
      lastUpdatedAt: bucket.lastUpdatedAt,
      isCustomLimit: Boolean(bucket.customDailyLimit),
      defaultLimitTokens,
      tiers,
      hasFallbackAvailable,
    };
  }

  // Auto mode: combine all 3 tier RPD pools + overall per-minute TPM pressure
  const allTiersExhausted =
    tiers.lite.isExhausted && tiers.balanced.isExhausted && tiers.pro.isExhausted;
  const combinedRpdPct = allTiersExhausted
    ? 0
    : combinedRpdUsed === 0
      ? 100
      : clampPercentFromRemaining(combinedRpdRemaining, combinedRpdLimit);

  const autoTpmLimit = activeTierDefaults.tpm;
  const autoTpmPct =
    tokensLastMinute === 0
      ? 100
      : clampPercentFromRemaining(Math.max(0, autoTpmLimit - tokensLastMinute), autoTpmLimit);

  let limitingFactor: AIQuotaLimitingFactor = 'rpd';
  let remainingPercent = combinedRpdPct;
  let resetWindowKind: 'daily' | 'minute' | 'api' = 'daily';
  let resetAt = bucket.dailyResetAt;

  if (autoTpmPct < combinedRpdPct) {
    limitingFactor = 'tpm';
    remainingPercent = autoTpmPct;
    resetWindowKind = 'minute';
    resetAt = getOldestMinuteEventReset(bucket.minuteEvents, nowMs);
  } else if (customTokenPct !== undefined && customTokenPct < combinedRpdPct) {
    limitingFactor = 'tokens';
    remainingPercent = customTokenPct;
    resetWindowKind = 'daily';
    resetAt = bucket.dailyResetAt;
  }

  return {
    bucketId: bucket.bucketId,
    providerId: bucket.providerId,
    keyMode: bucket.keyMode,
    activeMode: 'auto',
    limitingFactor,
    remainingPercent,
    usedTokens: bucket.dailyTokensUsed,
    limitTokens,
    remainingTokens,
    requestsToday: bucket.dailyRequests,
    rpdUsed: combinedRpdUsed,
    rpdLimit: combinedRpdLimit,
    rpdRemaining: combinedRpdRemaining,
    tokensLastMinute,
    requestsLastMinute,
    tpmLimitTokens: autoTpmLimit,
    resetAt,
    resetWindowKind,
    resetRuleLabel: getResetRuleLabel(bucket.providerId, resetWindowKind),
    source: 'tracked',
    isRateLimited: false,
    lastModelUsed: bucket.lastModelUsed,
    lastUpdatedAt: bucket.lastUpdatedAt,
    isCustomLimit: Boolean(bucket.customDailyLimit),
    defaultLimitTokens,
    tiers,
    hasFallbackAvailable: false,
  };
}

export function getAIQuotaSnapshot(
  params: AIQuotaBucketParams,
  nowMs = Date.now()
): AIQuotaSnapshot {
  const store = readStore();
  const existingId = buildQuotaBucketId(params);
  const existing = store.buckets[existingId];

  if (!existing) {
    const providerId = (params.providerId || 'gemini').trim().toLowerCase() || 'gemini';
    const tempBucket: StoredQuotaBucket = {
      bucketId: existingId,
      providerId,
      keyMode: params.keyMode,
      dailyTokensUsed: 0,
      dailyRequests: 0,
      dailyResetAt: getNextQuotaResetTimestamp(providerId, nowMs),
      minuteEvents: [],
      tiers: createEmptyTiersRecord(),
    };
    return computeSnapshot(tempBucket, nowMs, params.selectedModel);
  }

  const cloned: StoredQuotaBucket = {
    ...existing,
    minuteEvents: Array.isArray(existing.minuteEvents) ? [...existing.minuteEvents] : [],
    tiers: {
      lite: {
        ...(existing.tiers?.lite || createEmptyTierState()),
        minuteEvents: [...(existing.tiers?.lite?.minuteEvents || [])],
      },
      balanced: {
        ...(existing.tiers?.balanced || createEmptyTierState()),
        minuteEvents: [...(existing.tiers?.balanced?.minuteEvents || [])],
      },
      pro: {
        ...(existing.tiers?.pro || createEmptyTierState()),
        minuteEvents: [...(existing.tiers?.pro?.minuteEvents || [])],
      },
    },
  };
  const rolled = rollBucketWindow(cloned, nowMs);
  return computeSnapshot(rolled, nowMs, params.selectedModel);
}

/**
 * Exports a compact, JSON-safe snapshot of quota state (omitting ephemeral minute events)
 * for cross-device Firestore synchronization.
 */
export function exportQuotaStateForSync(nowMs = Date.now()): SyncedQuotaPayload {
  const store = readStore();
  const syncedBuckets: Record<string, SyncedQuotaBucket> = {};

  for (const [id, rawBucket] of Object.entries(store.buckets)) {
    const bucket = rollBucketWindow(
      {
        ...rawBucket,
        minuteEvents: Array.isArray(rawBucket.minuteEvents) ? [...rawBucket.minuteEvents] : [],
        tiers: {
          lite: { ...(rawBucket.tiers?.lite || createEmptyTierState()), minuteEvents: [] },
          balanced: { ...(rawBucket.tiers?.balanced || createEmptyTierState()), minuteEvents: [] },
          pro: { ...(rawBucket.tiers?.pro || createEmptyTierState()), minuteEvents: [] },
        },
      },
      nowMs
    );

    const syncedTiers = {} as Record<ModelTier, SyncedTierQuotaState>;
    for (const tier of ALL_TIERS) {
      const t = bucket.tiers[tier];
      syncedTiers[tier] = {
        requestsToday: t.requestsToday,
        tokensToday: t.tokensToday,
        ...(t.calibratedRpdLimit !== undefined ? { calibratedRpdLimit: t.calibratedRpdLimit } : {}),
        ...(t.calibratedAt !== undefined ? { calibratedAt: t.calibratedAt } : {}),
        ...(t.dailyExhaustedUntil && t.dailyExhaustedUntil > nowMs
          ? { dailyExhaustedUntil: t.dailyExhaustedUntil }
          : {}),
        ...(t.minuteExhaustedUntil && t.minuteExhaustedUntil > nowMs
          ? { minuteExhaustedUntil: t.minuteExhaustedUntil }
          : {}),
        ...(t.lastModelUsed ? { lastModelUsed: t.lastModelUsed } : {}),
      };
    }

    syncedBuckets[id] = {
      bucketId: bucket.bucketId,
      providerId: bucket.providerId,
      keyMode: bucket.keyMode,
      dailyTokensUsed: bucket.dailyTokensUsed,
      dailyRequests: bucket.dailyRequests,
      dailyResetAt: bucket.dailyResetAt,
      ...(bucket.customDailyLimit !== undefined
        ? { customDailyLimit: bucket.customDailyLimit }
        : {}),
      ...(bucket.customLimitUpdatedAt !== undefined
        ? { customLimitUpdatedAt: bucket.customLimitUpdatedAt }
        : {}),
      ...(bucket.learnedDailyTokenLimit !== undefined
        ? { learnedDailyTokenLimit: bucket.learnedDailyTokenLimit }
        : {}),
      ...(bucket.manualResetAt !== undefined ? { manualResetAt: bucket.manualResetAt } : {}),
      ...(bucket.apiRateLimit && bucket.apiRateLimit.resetAt > nowMs
        ? { apiRateLimit: bucket.apiRateLimit }
        : {}),
      tiers: syncedTiers,
      ...(bucket.lastModelUsed ? { lastModelUsed: bucket.lastModelUsed } : {}),
      ...(bucket.lastUpdatedAt !== undefined ? { lastUpdatedAt: bucket.lastUpdatedAt } : {}),
    };
  }

  return {
    version: 1,
    updatedAt: nowMs,
    buckets: syncedBuckets,
  };
}

function hydrateRemoteBucket(remote: SyncedQuotaBucket, nowMs: number): StoredQuotaBucket {
  const tiers = createEmptyTiersRecord();
  for (const tier of ALL_TIERS) {
    const rt = remote.tiers?.[tier];
    if (rt && typeof rt === 'object') {
      tiers[tier] = {
        requestsToday: Number(rt.requestsToday || 0) || 0,
        tokensToday: Number(rt.tokensToday || 0) || 0,
        ...(rt.calibratedRpdLimit !== undefined ? { calibratedRpdLimit: rt.calibratedRpdLimit } : {}),
        ...(rt.calibratedAt !== undefined ? { calibratedAt: rt.calibratedAt } : {}),
        ...(rt.dailyExhaustedUntil !== undefined ? { dailyExhaustedUntil: rt.dailyExhaustedUntil } : {}),
        ...(rt.minuteExhaustedUntil !== undefined ? { minuteExhaustedUntil: rt.minuteExhaustedUntil } : {}),
        minuteEvents: [],
        ...(rt.lastModelUsed ? { lastModelUsed: rt.lastModelUsed } : {}),
      };
    }
  }
  const hydrated: StoredQuotaBucket = {
    bucketId: remote.bucketId,
    providerId: remote.providerId || 'gemini',
    keyMode: remote.keyMode || 'native',
    dailyTokensUsed: Number(remote.dailyTokensUsed || 0) || 0,
    dailyRequests: Number(remote.dailyRequests || 0) || 0,
    dailyResetAt:
      Number(remote.dailyResetAt || 0) ||
      getNextQuotaResetTimestamp(remote.providerId || 'gemini', nowMs),
    ...(remote.customDailyLimit !== undefined ? { customDailyLimit: remote.customDailyLimit } : {}),
    ...(remote.customLimitUpdatedAt !== undefined
      ? { customLimitUpdatedAt: remote.customLimitUpdatedAt }
      : {}),
    ...(remote.learnedDailyTokenLimit !== undefined
      ? { learnedDailyTokenLimit: remote.learnedDailyTokenLimit }
      : {}),
    ...(remote.manualResetAt !== undefined ? { manualResetAt: remote.manualResetAt } : {}),
    ...(remote.apiRateLimit ? { apiRateLimit: remote.apiRateLimit } : {}),
    minuteEvents: [],
    tiers,
    ...(remote.lastModelUsed ? { lastModelUsed: remote.lastModelUsed } : {}),
    ...(remote.lastUpdatedAt !== undefined ? { lastUpdatedAt: remote.lastUpdatedAt } : {}),
  };
  return rollBucketWindow(hydrated, nowMs);
}

/**
 * Conflict-free monotonic merge of remote Firestore quota state into local storage.
 * Returns `true` only if local state actually changed (prevents sync write loops).
 */
export function mergeRemoteQuotaState(remote: any, nowMs = Date.now()): boolean {
  if (!remote || remote.version !== 1 || !remote.buckets || typeof remote.buckets !== 'object') {
    return false;
  }

  const store = readStore();
  let changed = false;

  for (const [id, rawRemoteBucket] of Object.entries(
    remote.buckets as Record<string, SyncedQuotaBucket>
  )) {
    if (!rawRemoteBucket || typeof rawRemoteBucket !== 'object') continue;
    const remoteBucket = hydrateRemoteBucket({ ...rawRemoteBucket, bucketId: id }, nowMs);
    const existingLocal = store.buckets[id];

    if (!existingLocal) {
      store.buckets[id] = remoteBucket;
      changed = true;
      continue;
    }

    const localBucket = rollBucketWindow(existingLocal, nowMs);
    const prevSnapshotJson = JSON.stringify({
      dailyTokensUsed: localBucket.dailyTokensUsed,
      dailyRequests: localBucket.dailyRequests,
      dailyResetAt: localBucket.dailyResetAt,
      customDailyLimit: localBucket.customDailyLimit,
      learnedDailyTokenLimit: localBucket.learnedDailyTokenLimit,
      manualResetAt: localBucket.manualResetAt,
      tiers: localBucket.tiers,
      apiRateLimit: localBucket.apiRateLimit,
      lastModelUsed: localBucket.lastModelUsed,
    });

    if (remoteBucket.dailyResetAt > localBucket.dailyResetAt) {
      // Remote has already rolled over to a newer cycle
      localBucket.dailyTokensUsed = remoteBucket.dailyTokensUsed;
      localBucket.dailyRequests = remoteBucket.dailyRequests;
      localBucket.dailyResetAt = remoteBucket.dailyResetAt;
      localBucket.learnedDailyTokenLimit = remoteBucket.learnedDailyTokenLimit;
      for (const tier of ALL_TIERS) {
        const rt = remoteBucket.tiers[tier];
        const lt = localBucket.tiers[tier];
        lt.requestsToday = rt.requestsToday;
        lt.tokensToday = rt.tokensToday;
        lt.dailyExhaustedUntil = rt.dailyExhaustedUntil;
        lt.minuteExhaustedUntil = rt.minuteExhaustedUntil;
        if ((rt.calibratedAt || 0) > (lt.calibratedAt || 0)) {
          lt.calibratedRpdLimit = rt.calibratedRpdLimit;
          lt.calibratedAt = rt.calibratedAt;
        }
        if (rt.lastModelUsed) lt.lastModelUsed = rt.lastModelUsed;
      }
    } else if (remoteBucket.dailyResetAt === localBucket.dailyResetAt) {
      const remoteManualReset = remoteBucket.manualResetAt || 0;
      const localManualReset = localBucket.manualResetAt || 0;
      const localUpdated = localBucket.lastUpdatedAt || 0;
      const remoteUpdated = remoteBucket.lastUpdatedAt || 0;

      if (remoteManualReset > localManualReset && remoteManualReset > localUpdated) {
        localBucket.dailyTokensUsed = remoteBucket.dailyTokensUsed;
        localBucket.dailyRequests = remoteBucket.dailyRequests;
        localBucket.learnedDailyTokenLimit = remoteBucket.learnedDailyTokenLimit;
        localBucket.manualResetAt = remoteManualReset;
        localBucket.apiRateLimit = remoteBucket.apiRateLimit;
        for (const tier of ALL_TIERS) {
          const rt = remoteBucket.tiers[tier];
          localBucket.tiers[tier] = {
            ...rt,
            minuteEvents: localBucket.tiers[tier].minuteEvents,
          };
        }
      } else if (!(localManualReset > remoteUpdated)) {
        localBucket.dailyTokensUsed = Math.max(
          localBucket.dailyTokensUsed,
          remoteBucket.dailyTokensUsed
        );
        localBucket.dailyRequests = Math.max(
          localBucket.dailyRequests,
          remoteBucket.dailyRequests
        );
        if (
          remoteBucket.learnedDailyTokenLimit &&
          (!localBucket.learnedDailyTokenLimit ||
            remoteBucket.learnedDailyTokenLimit > localBucket.learnedDailyTokenLimit)
        ) {
          localBucket.learnedDailyTokenLimit = remoteBucket.learnedDailyTokenLimit;
        }

        for (const tier of ALL_TIERS) {
          const lt = localBucket.tiers[tier];
          const rt = remoteBucket.tiers[tier];
          lt.requestsToday = Math.max(lt.requestsToday, rt.requestsToday);
          lt.tokensToday = Math.max(lt.tokensToday, rt.tokensToday);
          if (
            rt.dailyExhaustedUntil &&
            (!lt.dailyExhaustedUntil || rt.dailyExhaustedUntil > lt.dailyExhaustedUntil)
          ) {
            lt.dailyExhaustedUntil = rt.dailyExhaustedUntil;
          }
          if (
            rt.minuteExhaustedUntil &&
            (!lt.minuteExhaustedUntil || rt.minuteExhaustedUntil > lt.minuteExhaustedUntil)
          ) {
            lt.minuteExhaustedUntil = rt.minuteExhaustedUntil;
          }
          if ((rt.calibratedAt || 0) > (lt.calibratedAt || 0)) {
            lt.calibratedRpdLimit = rt.calibratedRpdLimit;
            lt.calibratedAt = rt.calibratedAt;
          }
          if (rt.lastModelUsed && remoteUpdated > localUpdated) {
            lt.lastModelUsed = rt.lastModelUsed;
          }
        }
      }
    }

    if ((remoteBucket.customLimitUpdatedAt || 0) > (localBucket.customLimitUpdatedAt || 0)) {
      localBucket.customDailyLimit = remoteBucket.customDailyLimit;
      localBucket.customLimitUpdatedAt = remoteBucket.customLimitUpdatedAt;
    }

    if (
      remoteBucket.apiRateLimit &&
      remoteBucket.apiRateLimit.resetAt > nowMs &&
      (!localBucket.apiRateLimit ||
        remoteBucket.apiRateLimit.updatedAt > localBucket.apiRateLimit.updatedAt)
    ) {
      localBucket.apiRateLimit = remoteBucket.apiRateLimit;
    }

    if (
      remoteBucket.lastModelUsed &&
      (remoteBucket.lastUpdatedAt || 0) > (localBucket.lastUpdatedAt || 0)
    ) {
      localBucket.lastModelUsed = remoteBucket.lastModelUsed;
    }

    if ((remoteBucket.lastUpdatedAt || 0) > (localBucket.lastUpdatedAt || 0)) {
      localBucket.lastUpdatedAt = remoteBucket.lastUpdatedAt;
    }

    const nextSnapshotJson = JSON.stringify({
      dailyTokensUsed: localBucket.dailyTokensUsed,
      dailyRequests: localBucket.dailyRequests,
      dailyResetAt: localBucket.dailyResetAt,
      customDailyLimit: localBucket.customDailyLimit,
      learnedDailyTokenLimit: localBucket.learnedDailyTokenLimit,
      manualResetAt: localBucket.manualResetAt,
      tiers: localBucket.tiers,
      apiRateLimit: localBucket.apiRateLimit,
      lastModelUsed: localBucket.lastModelUsed,
    });

    if (nextSnapshotJson !== prevSnapshotJson) {
      changed = true;
    }
  }

  if (changed) {
    // Do not emit AI_QUOTA_UPDATED_EVENT unconditionally inside writeStore?
    // UI listeners need to refresh, while sync service guards against remote echoes via isApplyingRemote.
    writeStore(store, true);
  }

  return changed;
}

export function formatQuotaResetCountdown(msRemaining: number, compact = false): string {
  if (!Number.isFinite(msRemaining) || msRemaining <= 0) {
    return 'Renovando...';
  }
  if (msRemaining < 60_000) {
    const secs = Math.max(1, Math.ceil(msRemaining / 1000));
    return `${secs}s`;
  }
  const totalSeconds = Math.ceil(msRemaining / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  if (!compact || minutes < 5) {
    return `${minutes}m ${seconds}s`;
  }
  return `${minutes}m`;
}

export function formatQuotaTokenCount(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens < 0) return '0';
  if (tokens >= 1_000_000) {
    return `${(tokens / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}M`;
  }
  if (tokens >= 10_000) {
    return `${Math.round(tokens / 1000).toLocaleString('pt-BR')}k`;
  }
  return Math.round(tokens).toLocaleString('pt-BR');
}

export function subscribeAIQuota(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onCustom = () => callback();
  const onStorage = (e: StorageEvent) => {
    if (!e.key || e.key === AI_QUOTA_STORAGE_KEY) {
      callback();
    }
  };
  window.addEventListener(AI_QUOTA_UPDATED_EVENT, onCustom);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(AI_QUOTA_UPDATED_EVENT, onCustom);
    window.removeEventListener('storage', onStorage);
  };
}
