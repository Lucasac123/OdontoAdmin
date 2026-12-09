/**
 * Dynamic Gemini API Model Catalog Discovery with TTL cache & unhealthy-model cooldown.
 *
 * Queries the live Gemini API `/v1beta/models` catalog for the active key
 * and selects the best available model(s) for a requested token-usage tier
 * (`lite` | `balanced` | `pro`), automatically demoting models that recently
 * returned 404 (retired), 429 (quota), or 503 (high demand) so follow-up calls
 * hit a healthy model immediately.
 */

import { createHash } from 'crypto';
import type { GeminiApiBackend } from './envKeys.js';
import {
  type DiscoveredModel,
  type ModelTier,
  parseModelsApiPayload,
  rankModelsForTier,
} from './modelClassifier.js';

const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const DISCOVERY_TIMEOUT_MS = 1500;
const COOLDOWN_404_MS = 30 * 60 * 1000; // 30 minutes for retired/unavailable models
const COOLDOWN_TRANSIENT_MS = 2 * 60 * 1000; // 2 minutes for 429/503 spikes

interface CatalogCacheEntry {
  fetchedAt: number;
  models: DiscoveredModel[];
}

const catalogCache = new Map<string, CatalogCacheEntry>();
const unhealthyModelUntil = new Map<string, number>();
const retiredModelUntil = new Map<string, number>();
const unhealthyBackendUntil = new Map<string, number>();

export const STATIC_GEMINI_TIER_FALLBACKS: Record<ModelTier, readonly string[]> = {
  lite: [
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-3.6-flash',
    'gemini-3.5-flash',
  ],
  // Balanced order pinned to models verified live with the current AI Studio key
  // (2026-12-09, real panoramic image + JSON schema): gemini-3.5-flash and
  // gemini-3.5-flash-lite respond correctly; gemini-3.6/3.7/3.8-flash and
  // gemini-flash-latest timed out / returned empty candidates from this account.
  balanced: [
    'gemini-3.5-flash',
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-3.6-flash',
    'gemini-3.7-flash',
    'gemini-3.8-flash',
    'gemini-3-flash-preview',
  ],
  pro: [
    'gemini-3.1-pro-preview',
    'gemini-3.6-flash',
    'gemini-3.5-flash',
    'gemini-3.8-flash',
  ],
};

function fingerprintCacheKey(apiKey: string, backend: GeminiApiBackend): string {
  const hash = createHash('sha256').update(apiKey).digest('hex').slice(0, 16);
  return `${backend}:${hash}`;
}

export function clearGeminiCatalogCache(): void {
  catalogCache.clear();
  unhealthyModelUntil.clear();
  retiredModelUntil.clear();
  unhealthyBackendUntil.clear();
}

export function markGeminiBackendUnhealthy(
  apiKey: string,
  backend: GeminiApiBackend,
  ttlMs = 30 * 60 * 1000
): void {
  if (!apiKey) return;
  unhealthyBackendUntil.set(fingerprintCacheKey(apiKey, backend), Date.now() + ttlMs);
}

export function isGeminiBackendUnhealthy(
  apiKey: string,
  backend: GeminiApiBackend
): boolean {
  if (!apiKey) return false;
  const key = fingerprintCacheKey(apiKey, backend);
  const until = unhealthyBackendUntil.get(key) || 0;
  if (until > Date.now()) return true;
  if (until > 0) unhealthyBackendUntil.delete(key);
  return false;
}

export function markGeminiModelUnhealthy(
  apiKey: string,
  backend: GeminiApiBackend,
  model: string,
  status: number
): void {
  if (!apiKey || !model) return;
  const entryKey = `${fingerprintCacheKey(apiKey, backend)}:${model}`;
  if (status === 404) {
    retiredModelUntil.set(entryKey, Date.now() + COOLDOWN_404_MS);
    unhealthyModelUntil.delete(entryKey);
    return;
  }
  unhealthyModelUntil.set(entryKey, Date.now() + COOLDOWN_TRANSIENT_MS);
}

export function sortByModelHealth(
  candidates: string[],
  apiKey: string,
  backend: GeminiApiBackend
): string[] {
  const keyFp = fingerprintCacheKey(apiKey, backend);
  const now = Date.now();
  const healthy: string[] = [];
  const cooling: string[] = [];

  for (const model of candidates) {
    const entryKey = `${keyFp}:${model}`;
    const retiredUntil = retiredModelUntil.get(entryKey) || 0;
    if (retiredUntil > now) {
      continue;
    }
    if (retiredUntil > 0) {
      retiredModelUntil.delete(entryKey);
    }

    const until = unhealthyModelUntil.get(entryKey) || 0;
    if (until > now) {
      cooling.push(model);
    } else {
      if (until > 0) unhealthyModelUntil.delete(entryKey);
      healthy.push(model);
    }
  }

  return [...healthy, ...cooling];
}

export async function discoverGeminiModelsForKey(
  apiKey: string,
  backend: GeminiApiBackend,
  fetchFn: typeof fetch = fetch
): Promise<DiscoveredModel[]> {
  if (backend !== 'gemini-developer' || !apiKey) {
    return [];
  }

  const cacheKey = fingerprintCacheKey(apiKey, backend);
  const cached = catalogCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.models;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DISCOVERY_TIMEOUT_MS);

  try {
    const res = await fetchFn(
      'https://generativelanguage.googleapis.com/v1beta/models?pageSize=100',
      {
        method: 'GET',
        headers: {
          'x-goog-api-key': apiKey,
          'User-Agent': 'aistudio-build',
        },
        signal: controller.signal,
      }
    );

    if (!res.ok) {
      return [];
    }

    const payload = await res.json();
    const models = parseModelsApiPayload(payload);
    if (models.length > 0) {
      catalogCache.set(cacheKey, { fetchedAt: Date.now(), models });
    }
    return models;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function resolveGeminiCandidatesForTier(
  tier: ModelTier,
  apiKey: string,
  backend: GeminiApiBackend,
  fetchFn: typeof fetch = fetch
): Promise<{ candidates: string[]; discoveredFromApi: boolean }> {
  const discovered = await discoverGeminiModelsForKey(apiKey, backend, fetchFn);
  const staticFallbacks = STATIC_GEMINI_TIER_FALLBACKS[tier];

  if (discovered.length > 0) {
    const ranked = rankModelsForTier(discovered, tier, 10).map((r) => r.id);
    if (ranked.length > 0) {
      // Balanced (Diagnostico Visual): proven static models first (the version ranker
      // would otherwise promote unproven newest flashes that time out for this key).
      // Lite/pro: live-catalog ranker first, as before.
      const merged =
        tier === 'balanced'
          ? Array.from(new Set([...staticFallbacks, ...ranked]))
          : Array.from(new Set([...ranked, ...staticFallbacks]));
      return {
        candidates: sortByModelHealth(merged, apiKey, backend),
        discoveredFromApi: true,
      };
    }
  }

  return {
    candidates: sortByModelHealth([...staticFallbacks], apiKey, backend),
    discoveredFromApi: false,
  };
}
