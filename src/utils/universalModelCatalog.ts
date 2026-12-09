/**
 * Universal Client-Side Provider Auto-Detection, Model Discovery & Tier Resolver.
 *
 * Automatically identifies the AI provider from ANY pasted API key (Google Gemini,
 * OpenAI, Anthropic, Groq, DeepSeek, OpenRouter, xAI, Mistral, Perplexity, Together,
 * Fireworks, Cerebras, Hugging Face, Nvidia, or ANY custom OpenAI-compatible API),
 * queries its live `/models` catalog, and selects the freshest models for the active
 * token-usage tier (`lite` | `balanced` | `pro`).
 */

import {
  type DiscoveredModel,
  type ModelTier,
  parseModelsApiPayload,
  rankModelsForTier,
} from '../../api/_lib/modelClassifier';

const CLIENT_CATALOG_TTL_MS = 15 * 60 * 1000; // 15 minutes
const CLIENT_DISCOVERY_TIMEOUT_MS = 5000;

export type UniversalProviderId =
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'groq'
  | 'deepseek'
  | 'openrouter'
  | 'xai'
  | 'mistral'
  | 'perplexity'
  | 'together'
  | 'fireworks'
  | 'cerebras'
  | 'huggingface'
  | 'nvidia'
  | 'opencode'
  | 'custom';

export interface ProviderEndpointMeta {
  id: UniversalProviderId;
  name: string;
  modelsUrl: string;
  chatUrl: string;
  protocol: 'gemini' | 'openai' | 'anthropic';
  supportsImages?: boolean;
}

export interface DetectedProviderResult {
  providerId: UniversalProviderId;
  providerName: string;
  confidence: 'high' | 'ambiguous' | 'unknown';
  needsProbe: boolean;
}

interface ProviderCatalogCacheEntry {
  fetchedAt: number;
  models: DiscoveredModel[];
}

const providerCatalogCache = new Map<string, ProviderCatalogCacheEntry>();

export const BUILTIN_PROVIDER_ENDPOINTS: Record<
  Exclude<UniversalProviderId, 'gemini' | 'custom'>,
  ProviderEndpointMeta
> = {
  openai: {
    id: 'openai',
    name: 'OpenAI',
    modelsUrl: 'https://api.openai.com/v1/models',
    chatUrl: 'https://api.openai.com/v1/chat/completions',
    protocol: 'openai',
    supportsImages: true,
  },
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic',
    modelsUrl: 'https://api.anthropic.com/v1/models',
    chatUrl: 'https://api.anthropic.com/v1/messages',
    protocol: 'anthropic',
    supportsImages: true,
  },
  groq: {
    id: 'groq',
    name: 'Groq',
    modelsUrl: 'https://api.groq.com/openai/v1/models',
    chatUrl: 'https://api.groq.com/openai/v1/chat/completions',
    protocol: 'openai',
  },
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    modelsUrl: 'https://api.deepseek.com/v1/models',
    chatUrl: 'https://api.deepseek.com/v1/chat/completions',
    protocol: 'openai',
  },
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter',
    modelsUrl: 'https://openrouter.ai/api/v1/models',
    chatUrl: 'https://openrouter.ai/api/v1/chat/completions',
    protocol: 'openai',
    supportsImages: true,
  },
  xai: {
    id: 'xai',
    name: 'xAI (Grok)',
    modelsUrl: 'https://api.x.ai/v1/models',
    chatUrl: 'https://api.x.ai/v1/chat/completions',
    protocol: 'openai',
    supportsImages: true,
  },
  mistral: {
    id: 'mistral',
    name: 'Mistral AI',
    modelsUrl: 'https://api.mistral.ai/v1/models',
    chatUrl: 'https://api.mistral.ai/v1/chat/completions',
    protocol: 'openai',
  },
  perplexity: {
    id: 'perplexity',
    name: 'Perplexity',
    modelsUrl: 'https://api.perplexity.ai/models',
    chatUrl: 'https://api.perplexity.ai/chat/completions',
    protocol: 'openai',
  },
  together: {
    id: 'together',
    name: 'Together AI',
    modelsUrl: 'https://api.together.xyz/v1/models',
    chatUrl: 'https://api.together.xyz/v1/chat/completions',
    protocol: 'openai',
  },
  fireworks: {
    id: 'fireworks',
    name: 'Fireworks AI',
    modelsUrl: 'https://api.fireworks.ai/inference/v1/models',
    chatUrl: 'https://api.fireworks.ai/inference/v1/chat/completions',
    protocol: 'openai',
  },
  cerebras: {
    id: 'cerebras',
    name: 'Cerebras',
    modelsUrl: 'https://api.cerebras.ai/v1/models',
    chatUrl: 'https://api.cerebras.ai/v1/chat/completions',
    protocol: 'openai',
  },
  huggingface: {
    id: 'huggingface',
    name: 'Hugging Face',
    modelsUrl: 'https://router.huggingface.co/v1/models',
    chatUrl: 'https://router.huggingface.co/v1/chat/completions',
    protocol: 'openai',
  },
  nvidia: {
    id: 'nvidia',
    name: 'NVIDIA NIM',
    modelsUrl: 'https://integrate.api.nvidia.com/v1/models',
    chatUrl: 'https://integrate.api.nvidia.com/v1/chat/completions',
    protocol: 'openai',
  },
  opencode: {
    id: 'opencode',
    name: 'OpenCode (grátis)',
    modelsUrl: 'https://opencode.ai/inference/openai/v1/models',
    chatUrl: 'https://opencode.ai/inference/openai/v1/chat/completions',
    protocol: 'openai',
  },
};

/**
 * Provedores NATIVOS gratuitos do OdontoAdmin (modo "Grátis do servidor").
 * Apenas modelos gratuitos / cotas gratuitas entram aqui: Gemini (free tier),
 * Mistral (Experiment/free tier), OpenRouter (modelos `:free`) e
 * OpenCode Zen (modelos free). Nenhum modelo pago é usado no modo nativo.
 */
export const FREE_NATIVE_PROVIDER_IDS = ['gemini', 'mistral', 'openrouter', 'opencode'] as const;
export type FreeNativeProviderId = (typeof FREE_NATIVE_PROVIDER_IDS)[number];

export function isFreeNativeProvider(providerId: string): providerId is FreeNativeProviderId {
  return (FREE_NATIVE_PROVIDER_IDS as readonly string[]).includes(providerId);
}

/** Modelos gratuitos conhecidos do OpenCode Zen (chat/completions). */
export const OPENCODE_FREE_MODELS: Record<ModelTier, string[]> = {
  lite: ['mimo-v2.6-flash-free', 'deepseek-v4.1-flash-free', 'hy4-flash-free'],
  balanced: ['big-pickle', 'nemotron-3.5-lightning-free', 'flint-40b-free'],
  pro: [
    'nemotron-3.5-super-vl-free',
    'tidepool-alpha-free',
    'seaglass-alpha-free',
    'iceman-free',
    'subq-savant-1.4-free',
  ],
};

/**
 * Aceita somente modelo GRATUITO para os provedores nativos.
 * - OpenRouter: id termina em `:free`/`-free` ou preço zero.
 * - OpenCode: está na lista free conhecida ou termina em `-free` (exceto big-pickle).
 * - Mistral: cota gratuita (Experiment) — sem marcador no id, aceita os modelos
 *   classificados da lista estática; a descoberta ao vivo é filtrada por preço zero quando houver.
 */
export function isFreeNativeModelId(
  providerId: string,
  modelId: string,
  model?: { promptPricePerToken?: number; completionPricePerToken?: number }
): boolean {
  const id = (modelId || '').trim().toLowerCase();
  if (!id) return false;
  const zeroPrice =
    model?.promptPricePerToken === 0 && model?.completionPricePerToken === 0;
  if (providerId === 'openrouter') {
    return id.endsWith(':free') || id.endsWith('-free') || zeroPrice;
  }
  if (providerId === 'opencode') {
    const known = Object.values(OPENCODE_FREE_MODELS).flat();
    return known.includes(id) || id.endsWith('-free') || zeroPrice;
  }
  if (providerId === 'mistral') {
    // Cota gratuita (Experiment): sem marcador `:free` no id; a lista estática
    // classificada é a fonte da verdade e preço zero, quando houver, também passa.
    return true;
  }
  return true;
}

export const PROVIDER_TIER_FALLBACKS: Record<string, Record<ModelTier, string[]>> = {
  openai: {
    lite: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4.1-nano'],
    balanced: ['gpt-4o', 'gpt-4.1', 'gpt-4o-mini'],
    pro: ['o3', 'o1', 'gpt-4.1', 'gpt-4o'],
  },
  anthropic: {
    lite: ['claude-3-5-haiku-latest', 'claude-haiku-4-5', 'claude-3-haiku-20240307'],
    balanced: ['claude-sonnet-4-5', 'claude-3-7-sonnet-latest', 'claude-3-5-sonnet-latest'],
    pro: ['claude-opus-4-1', 'claude-sonnet-4-5', 'claude-3-7-sonnet-latest'],
  },
  groq: {
    lite: ['llama-3.1-8b-instant', 'llama-3.3-70b-versatile'],
    balanced: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
    pro: ['llama-3.3-70b-versatile', 'deepseek-r1-distill-llama-70b'],
  },
  deepseek: {
    lite: ['deepseek-chat'],
    balanced: ['deepseek-chat'],
    pro: ['deepseek-reasoner', 'deepseek-chat'],
  },
  openrouter: {
    // SOMENTE modelos gratuitos do OpenRouter (sufixo :free)
    lite: [
      'google/gemini-2.5-flash-lite-preview:free',
      'meta-llama/llama-3.3-70b-instruct:free',
      'deepseek/deepseek-chat-v3-0324:free',
    ],
    balanced: [
      'google/gemini-2.5-flash:free',
      'qwen/qwen3-235b-a22b:free',
      'meta-llama/llama-3.3-70b-instruct:free',
    ],
    pro: [
      'deepseek/deepseek-r1:free',
      'google/gemini-2.5-pro:free',
      'qwen/qwen3-235b-a22b:free',
    ],
  },
  xai: {
    lite: ['grok-3-mini', 'grok-2-mini'],
    balanced: ['grok-3', 'grok-2-latest'],
    pro: ['grok-3', 'grok-2-latest'],
  },
  mistral: {
    // Cotas gratuitas (Experiment tier): leve -> intermediário -> capaz
    lite: ['ministral-3b-latest', 'mistral-small-latest'],
    balanced: ['mistral-small-latest', 'mistral-medium-latest'],
    pro: ['mistral-medium-latest', 'mistral-large-latest'],
  },
  opencode: OPENCODE_FREE_MODELS,
  perplexity: {
    lite: ['sonar'],
    balanced: ['sonar-pro', 'sonar'],
    pro: ['sonar-reasoning-pro', 'sonar-pro'],
  },
  together: {
    lite: ['meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo'],
    balanced: ['meta-llama/Llama-3.3-70B-Instruct-Turbo'],
    pro: ['deepseek-ai/DeepSeek-R1', 'meta-llama/Llama-3.3-70B-Instruct-Turbo'],
  },
  fireworks: {
    lite: ['accounts/fireworks/models/llama-v3p1-8b-instruct'],
    balanced: ['accounts/fireworks/models/llama-v3p3-70b-instruct'],
    pro: ['accounts/fireworks/models/deepseek-r1', 'accounts/fireworks/models/llama-v3p3-70b-instruct'],
  },
  cerebras: {
    lite: ['llama3.1-8b'],
    balanced: ['llama-3.3-70b'],
    pro: ['llama-3.3-70b'],
  },
  huggingface: {
    lite: ['Qwen/Qwen2.5-7B-Instruct'],
    balanced: ['Qwen/Qwen2.5-72B-Instruct'],
    pro: ['deepseek-ai/DeepSeek-R1'],
  },
  nvidia: {
    lite: ['meta/llama-3.1-8b-instruct'],
    balanced: ['meta/llama-3.3-70b-instruct'],
    pro: ['deepseek-ai/deepseek-r1'],
  },
};

export function getProviderDisplayName(
  providerId: string | null | undefined,
  customBaseUrl?: string
): string {
  if (!providerId) return 'Personalizado';
  if (providerId === 'gemini') return 'Google Gemini';
  if (providerId === 'custom') {
    if (customBaseUrl) {
      try {
        const host = new URL(customBaseUrl.trim()).hostname.replace(/^api\./i, '');
        if (host) return `API (${host})`;
      } catch {}
    }
    return 'API Compatível (OpenAI)';
  }
  const meta = BUILTIN_PROVIDER_ENDPOINTS[providerId as Exclude<UniversalProviderId, 'gemini' | 'custom'>];
  return meta?.name || 'Personalizado';
}

/**
 * Validates and normalizes a user-supplied OpenAI-compatible API base URL.
 * Allows `https://...` everywhere and `http://localhost` / `http://127.0.0.1` for local LLMs.
 * Rejects unsafe schemes (`javascript:`, `data:`, `file:`, non-local `http:`).
 */
export function normalizeCustomApiBaseUrl(rawUrl: string): {
  valid: boolean;
  baseUrl: string;
  chatUrl: string;
  modelsUrl: string;
  error?: string;
} {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, baseUrl: '', chatUrl: '', modelsUrl: '', error: 'Informe a URL base da API.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, baseUrl: '', chatUrl: '', modelsUrl: '', error: 'URL da API inválida.' };
  }

  const isLocalHost =
    parsed.hostname === 'localhost' ||
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname === '[::1]';

  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocalHost)) {
    return {
      valid: false,
      baseUrl: '',
      chatUrl: '',
      modelsUrl: '',
      error: 'Use HTTPS (ou http://localhost para modelos locais como Ollama/LM Studio).',
    };
  }

  const cleanPath = parsed.pathname
    .replace(/\/+$/, '')
    .replace(/\/chat\/completions$/i, '')
    .replace(/\/models$/i, '');

  const normalizedBase = `${parsed.origin}${cleanPath}`;
  return {
    valid: true,
    baseUrl: normalizedBase,
    chatUrl: `${normalizedBase}/chat/completions`,
    modelsUrl: `${normalizedBase}/models`,
  };
}

/**
 * Instant, deterministic provider detection from any pasted API key.
 * Returns `confidence: 'high'` when the prefix uniquely identifies the provider,
 * `'ambiguous'` when multiple providers share a prefix (e.g. `sk-` for OpenAI/DeepSeek),
 * or `'unknown'` when live probing or a custom base URL is needed.
 */
export function detectProviderFromApiKey(
  rawApiKey: string,
  customBaseUrl?: string
): DetectedProviderResult {
  const key = (rawApiKey || '').trim().replace(/^["'`]+|["'`]+$/g, '').trim();

  if (customBaseUrl && normalizeCustomApiBaseUrl(customBaseUrl).valid) {
    return {
      providerId: 'custom',
      providerName: getProviderDisplayName('custom', customBaseUrl),
      confidence: 'high',
      needsProbe: false,
    };
  }

  if (!key) {
    return {
      providerId: 'custom',
      providerName: '',
      confidence: 'unknown',
      needsProbe: false,
    };
  }

  // Google Gemini Developer (`AIza...`) or Vertex AI Express (`AQ....`)
  if (/^AIza[0-9A-Za-z_-]{20,}$/.test(key) || /^AQ\.[0-9A-Za-z._-]{15,}$/.test(key)) {
    return { providerId: 'gemini', providerName: 'Google Gemini', confidence: 'high', needsProbe: false };
  }

  // Anthropic (`sk-ant-...`)
  if (/^sk-ant-/i.test(key)) {
    return { providerId: 'anthropic', providerName: 'Anthropic', confidence: 'high', needsProbe: false };
  }

  // OpenRouter (`sk-or-...`)
  if (/^sk-or-/i.test(key)) {
    return { providerId: 'openrouter', providerName: 'OpenRouter', confidence: 'high', needsProbe: false };
  }

  // OpenAI scoped keys (`sk-proj-...`, `sk-svcacct-...`, `sk-admin-...`)
  if (/^sk-(?:proj|svcacct|admin|live|none)-/i.test(key)) {
    return { providerId: 'openai', providerName: 'OpenAI', confidence: 'high', needsProbe: false };
  }

  // Groq (`gsk_...`)
  if (/^gsk_/i.test(key)) {
    return { providerId: 'groq', providerName: 'Groq', confidence: 'high', needsProbe: false };
  }

  // xAI / Grok (`xai-...`)
  if (/^xai-/i.test(key)) {
    return { providerId: 'xai', providerName: 'xAI (Grok)', confidence: 'high', needsProbe: false };
  }

  // Perplexity (`pplx-...`)
  if (/^pplx-/i.test(key)) {
    return { providerId: 'perplexity', providerName: 'Perplexity', confidence: 'high', needsProbe: false };
  }

  // Fireworks AI (`fw_...`)
  if (/^fw_/i.test(key)) {
    return { providerId: 'fireworks', providerName: 'Fireworks AI', confidence: 'high', needsProbe: false };
  }

  // Together AI (`tgp_v1_...`)
  if (/^tgp_v1_/i.test(key)) {
    return { providerId: 'together', providerName: 'Together AI', confidence: 'high', needsProbe: false };
  }

  // Cerebras (`csk-...`)
  if (/^csk-/i.test(key)) {
    return { providerId: 'cerebras', providerName: 'Cerebras', confidence: 'high', needsProbe: false };
  }

  // Hugging Face (`hf_...`)
  if (/^hf_/i.test(key)) {
    return { providerId: 'huggingface', providerName: 'Hugging Face', confidence: 'high', needsProbe: false };
  }

  // NVIDIA NIM (`nvapi-...`)
  if (/^nvapi-/i.test(key)) {
    return { providerId: 'nvidia', providerName: 'NVIDIA NIM', confidence: 'high', needsProbe: false };
  }

  // Generic `sk-...`: shared by DeepSeek, legacy OpenAI, Moonshot, etc.
  if (/^sk-[0-9A-Za-z_-]{16,}$/i.test(key)) {
    // DeepSeek keys are typically 32-char lowercase hex after `sk-` (`sk-[0-9a-f]{32}`)
    const isHex32 = /^sk-[0-9a-f]{32}$/.test(key);
    return {
      providerId: isHex32 ? 'deepseek' : 'openai',
      providerName: isHex32 ? 'DeepSeek' : 'OpenAI',
      confidence: 'ambiguous',
      needsProbe: true,
    };
  }

  return {
    providerId: 'custom',
    providerName: '',
    confidence: 'unknown',
    needsProbe: key.length >= 20,
  };
}

function makeClientCacheKey(providerId: string, modelsUrl: string, apiKey: string): string {
  // Non-reversible FNV-1a fingerprint (never stores raw API key in cache key)
  let hash = 2166136261;
  for (let i = 0; i < apiKey.length; i++) {
    hash ^= apiKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${providerId}|${modelsUrl}|${(hash >>> 0).toString(16)}`;
}

export function clearUniversalCatalogCache(): void {
  providerCatalogCache.clear();
}

export async function discoverExternalProviderModels(
  providerId: string,
  apiKey: string,
  customBaseUrl?: string,
  fetchFn: typeof fetch = fetch
): Promise<{
  models: DiscoveredModel[];
  chatUrl: string;
  protocol: 'openai' | 'anthropic';
  ok: boolean;
}> {
  let modelsUrl = '';
  let chatUrl = '';
  let protocol: 'openai' | 'anthropic' = 'openai';

  if (providerId === 'custom') {
    const normalized = normalizeCustomApiBaseUrl(customBaseUrl || '');
    if (!normalized.valid) {
      return { models: [], chatUrl: '', protocol: 'openai', ok: false };
    }
    modelsUrl = normalized.modelsUrl;
    chatUrl = normalized.chatUrl;
  } else {
    const preset =
      BUILTIN_PROVIDER_ENDPOINTS[providerId as Exclude<UniversalProviderId, 'gemini' | 'custom'>];
    if (!preset) {
      return { models: [], chatUrl: '', protocol: 'openai', ok: false };
    }
    modelsUrl = preset.modelsUrl;
    chatUrl = preset.chatUrl;
    protocol = preset.protocol === 'anthropic' ? 'anthropic' : 'openai';
  }

  const cacheKey = makeClientCacheKey(providerId, modelsUrl, apiKey || '');
  const cached = providerCatalogCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < CLIENT_CATALOG_TTL_MS) {
    return { models: cached.models, chatUrl, protocol, ok: true };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CLIENT_DISCOVERY_TIMEOUT_MS);

  try {
    const headers: Record<string, string> = {};
    if (protocol === 'anthropic') {
      headers['x-api-key'] = apiKey;
      headers['anthropic-version'] = '2023-06-01';
      headers['anthropic-dangerous-direct-browser-access'] = 'true';
    } else if (apiKey) {
      headers['Authorization'] = `Bearer ${apiKey}`;
    }

    const res = await fetchFn(modelsUrl, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });

    if (!res.ok) {
      return { models: [], chatUrl, protocol, ok: false };
    }

    const payload = await res.json();
    const models = parseModelsApiPayload(payload);
    if (models.length > 0) {
      providerCatalogCache.set(cacheKey, { fetchedAt: Date.now(), models });
    }
    return { models, chatUrl, protocol, ok: true };
  } catch {
    return { models: [], chatUrl, protocol, ok: false };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Live zero-token provider identification for ambiguous or unlabeled API keys
 * (e.g., distinguishing DeepSeek vs OpenAI on `sk-...`, or detecting Mistral keys).
 */
export async function identifyProviderLive(
  rawApiKey: string,
  customBaseUrl?: string,
  fetchFn: typeof fetch = fetch
): Promise<DetectedProviderResult> {
  const initial = detectProviderFromApiKey(rawApiKey, customBaseUrl);
  if (initial.confidence === 'high' || !initial.needsProbe) {
    return initial;
  }

  const key = rawApiKey.trim().replace(/^["'`]+|["'`]+$/g, '').trim();
  const probeOrder: Exclude<UniversalProviderId, 'gemini' | 'custom'>[] = /^sk-/i.test(key)
    ? ['openai', 'deepseek', 'mistral']
    : ['mistral', 'openai', 'deepseek'];

  const results = await Promise.all(
    probeOrder.map(async (candidateId) => {
      const check = await discoverExternalProviderModels(candidateId, key, undefined, fetchFn);
      return check.ok ? candidateId : null;
    })
  );

  const matched = results.find((id): id is Exclude<UniversalProviderId, 'gemini' | 'custom'> =>
    Boolean(id)
  );
  if (matched) {
    return {
      providerId: matched,
      providerName: getProviderDisplayName(matched),
      confidence: 'high',
      needsProbe: false,
    };
  }

  return initial;
}

export async function resolveExternalProviderCandidates(params: {
  providerId: string;
  tier: ModelTier;
  apiKey: string;
  customBaseUrl?: string;
  explicitModel?: string;
  fetchFn?: typeof fetch;
}): Promise<{
  candidates: string[];
  chatUrl: string;
  protocol: 'openai' | 'anthropic';
  discoveredFromApi: boolean;
}> {
  const { providerId, tier, apiKey, customBaseUrl, explicitModel, fetchFn = fetch } = params;
  const discovery = await discoverExternalProviderModels(
    providerId,
    apiKey,
    customBaseUrl,
    fetchFn
  );
  const fallbacks = PROVIDER_TIER_FALLBACKS[providerId]?.[tier] || [];

  const byId = new Map(discovery.models.map((m) => [m.id, m]));
  const ranked = (discovery.models.length > 0
    ? rankModelsForTier(discovery.models, tier, 5).map((r) => r.id)
    : []
  ).filter((id) => !isFreeNativeProvider(providerId) || isFreeNativeModelId(providerId, id, byId.get(id)));

  const combined = Array.from(
    new Set([
      ...(explicitModel && explicitModel.trim() ? [explicitModel.trim()] : []),
      ...ranked,
      ...fallbacks.filter((id) => !isFreeNativeProvider(providerId) || isFreeNativeModelId(providerId, id)),
    ])
  );

  return {
    candidates: combined,
    chatUrl: discovery.chatUrl,
    protocol: discovery.protocol,
    discoveredFromApi: ranked.length > 0,
  };
}
