/**
 * Shared Gemini proxy helpers & core execution engine.
 * Used identically by Vercel Serverless Function (`api/gemini.ts`) and local Express server (`server.ts`).
 */

import { verifyFirebaseIdToken, type FirebaseTokenCheckResult } from './verifyFirebaseAuth.js';
import {
  buildGeminiEndpointUrl,
  getGeminiBackendsForKey,
  getServerGeminiKeys,
  sanitizeEnvValue,
} from './envKeys.js';
import {
  type ModelTier,
  inferModelTier,
  modelSupportsThinkingBudget,
  parseTierFromModeId,
} from './modelClassifier.js';
import {
  isGeminiBackendUnhealthy,
  markGeminiBackendUnhealthy,
  markGeminiModelUnhealthy,
  resolveGeminiCandidatesForTier,
  sortByModelHealth,
  STATIC_GEMINI_TIER_FALLBACKS,
} from './geminiCatalog.js';

const ALLOWED_GENERATION_CONFIG_KEYS = new Set([
  'temperature',
  'topP',
  'topK',
  'maxOutputTokens',
  'responseMimeType',
  'responseSchema',
  'stopSequences',
  'thinkingConfig',
  'mediaResolution',
  'seed',
]);

const FALLBACK_MODELS = [
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-3-flash-preview',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-4-hydrogen',
] as const;

export function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

function sanitizeParts(parts: unknown[]): any[] {
  const result: any[] = [];
  for (const part of parts) {
    if (typeof part === 'string') {
      if (part.length > 0) result.push({ text: part });
    } else if (part && typeof part === 'object') {
      if ('text' in part && typeof (part as any).text === 'string' && !(part as any).text && Object.keys(part).length === 1) {
        continue;
      }
      result.push(part);
    }
  }
  return result;
}

/**
 * Normalizes Gemini `contents` into a valid alternating `user` / `model` array:
 * - Converts strings, single part objects, or flat parts arrays into `{ role, parts }[]`.
 * - Drops leading `model` turns (Gemini requires conversations to start with `user`).
 * - Merges consecutive turns with the same role (prevents 400 INVALID_ARGUMENT after error messages are filtered out).
 */
export function normalizeGeminiContents(contents: unknown): any[] {
  let rawTurns: { role: 'user' | 'model'; parts: any[] }[] = [];

  if (typeof contents === 'string') {
    if (contents.trim()) {
      rawTurns = [{ role: 'user', parts: [{ text: contents }] }];
    }
  } else if (Array.isArray(contents)) {
    if (contents.length === 0) return [];
    const hasPartsProp = contents.some(
      (item) => item && typeof item === 'object' && 'parts' in item
    );
    if (!hasPartsProp) {
      const parts = sanitizeParts(contents);
      if (parts.length > 0) {
        rawTurns = [{ role: 'user', parts }];
      }
    } else {
      for (const item of contents) {
        if (item && typeof item === 'object' && Array.isArray((item as any).parts)) {
          const parts = sanitizeParts((item as any).parts);
          if (parts.length > 0) {
            rawTurns.push({
              role: (item as any).role === 'model' ? 'model' : 'user',
              parts,
            });
          }
        } else if (typeof item === 'string' && item.trim()) {
          rawTurns.push({ role: 'user', parts: [{ text: item }] });
        } else if (item && typeof item === 'object') {
          rawTurns.push({ role: 'user', parts: [item] });
        }
      }
    }
  } else if (contents && typeof contents === 'object') {
    const obj = contents as any;
    if (Array.isArray(obj.parts)) {
      const parts = sanitizeParts(obj.parts);
      if (parts.length > 0) {
        rawTurns = [{ role: obj.role === 'model' ? 'model' : 'user', parts }];
      }
    } else {
      rawTurns = [{ role: 'user', parts: [obj] }];
    }
  }

  // Drop leading model turns so conversation always starts with a user turn
  while (rawTurns.length > 0 && rawTurns[0].role === 'model') {
    rawTurns.shift();
  }

  // Merge consecutive turns with the same role (Gemini & Vertex require strict role alternation)
  const merged: { role: 'user' | 'model'; parts: any[] }[] = [];
  for (const turn of rawTurns) {
    const prev = merged[merged.length - 1];
    if (prev && prev.role === turn.role) {
      prev.parts = [...prev.parts, ...turn.parts];
    } else {
      merged.push({ role: turn.role, parts: [...turn.parts] });
    }
  }

  return merged;
}

export function buildGeminiRequestBody(
  contents: unknown,
  genConfig?: Record<string, any>,
  topLevelSystemInstruction?: unknown,
  topLevelTools?: unknown
): Record<string, any> {
  const requestBody: Record<string, any> = {
    contents: normalizeGeminiContents(contents),
  };

  const sysInstruction = genConfig?.systemInstruction ?? topLevelSystemInstruction;
  if (sysInstruction) {
    requestBody.systemInstruction =
      typeof sysInstruction === 'string'
        ? { parts: [{ text: sysInstruction }] }
        : sysInstruction;
  }

  const tools = genConfig?.tools ?? topLevelTools;
  if (Array.isArray(tools) && tools.length > 0) {
    requestBody.tools = tools;
  }

  if (genConfig && typeof genConfig === 'object') {
    const cleanGenConfig: Record<string, any> = {};
    for (const [key, value] of Object.entries(genConfig)) {
      if (ALLOWED_GENERATION_CONFIG_KEYS.has(key) && value !== undefined) {
        cleanGenConfig[key] = value;
      }
    }
    if (Object.keys(cleanGenConfig).length > 0) {
      requestBody.generationConfig = cleanGenConfig;
    }
  }

  return requestBody;
}

export function resolveAutoTierForPayload(
  contents: unknown,
  tools?: unknown,
  systemInstruction?: unknown
): ModelTier {
  const normalizedContents = normalizeGeminiContents(contents);
  let hasInlineMedia = false;
  let lastUserText = '';

  for (const turn of normalizedContents) {
    if (turn.role === 'user') {
      const texts: string[] = [];
      for (const part of turn.parts || []) {
        if (part?.inlineData) hasInlineMedia = true;
        if (typeof part?.text === 'string') texts.push(part.text);
      }
      if (texts.length > 0) {
        lastUserText = texts.join(' ').trim();
      }
    }
  }

  const sysText =
    typeof systemInstruction === 'string'
      ? systemInstruction
      : Array.isArray((systemInstruction as any)?.parts)
        ? (systemInstruction as any).parts.map((p: any) => p?.text || '').join(' ')
        : '';

  const isDeepResearch = /pesquisa\s+profunda|deep\s+research/i.test(sysText);
  const hasTools = Array.isArray(tools) && tools.length > 0;
  const isComplex =
    isDeepResearch ||
    lastUserText.length >= 650 ||
    /(diagn[oó]stico\s+diferencial|planejamento\s+(?:cir[uú]rgico|reabilitador|multidisciplinar)|reabilita[cç][aã]o\s+oral|intera[cç][aã]o\s+medicamentosa|osteonecrose|endocardite)/i.test(
      lastUserText
    );

  if (isComplex) return 'pro';
  if (hasInlineMedia || hasTools || lastUserText.length > 180) return 'balanced';
  return 'lite';
}

export function resolveAutoModelForPayload(
  contents: unknown,
  tools?: unknown,
  systemInstruction?: unknown
): string {
  const tier = resolveAutoTierForPayload(contents, tools, systemInstruction);
  return STATIC_GEMINI_TIER_FALLBACKS[tier][0];
}

export function normalizeModelName(model: string): string {
  const clean = (model || '').trim().replace(/^models\//i, '');
  if (!clean || clean.toLowerCase() === 'auto') return 'gemini-3.6-flash';
  const tier = parseTierFromModeId(clean.toLowerCase());
  if (tier) return STATIC_GEMINI_TIER_FALLBACKS[tier][0];
  // Upgrade retired/deprecated models automatically
  if (
    clean.startsWith('gemini-1.5-') ||
    clean.startsWith('gemini-2.0-') ||
    clean === 'gemini-pro'
  ) {
    return 'gemini-3.6-flash';
  }
  if (clean === 'gemini-2.5-pro') return 'gemini-3.1-pro-preview';
  return clean;
}

export function buildCandidateModels(requestedModel: string): string[] {
  const normalized = normalizeModelName(requestedModel);
  return Array.from(new Set([normalized, ...FALLBACK_MODELS]));
}

export function hasGoogleSearchTool(body: Record<string, any>): boolean {
  if (!Array.isArray(body?.tools)) return false;
  return body.tools.some(
    (t: any) => t && typeof t === 'object' && ('googleSearch' in t || 'google_search' in t)
  );
}

export function stripGoogleSearchTool(body: Record<string, any>): Record<string, any> {
  if (!Array.isArray(body?.tools)) return body;
  const remainingTools = body.tools.filter(
    (t: any) => !(t && typeof t === 'object' && ('googleSearch' in t || 'google_search' in t))
  );
  const next = { ...body };
  if (remainingTools.length > 0) {
    next.tools = remainingTools;
  } else {
    delete next.tools;
  }
  return next;
}

export function adaptRequestBodyForModel(
  baseBody: Record<string, any>,
  modelName: string
): Record<string, any> {
  const adapted: Record<string, any> = { ...baseBody };
  if (!baseBody.generationConfig || typeof baseBody.generationConfig !== 'object') {
    return adapted;
  }

  const genConfig: Record<string, any> = { ...baseBody.generationConfig };
  const isGemini4 = modelName.startsWith('gemini-4');
  const isGemini3 = modelName.startsWith('gemini-3');
  const isPro = modelName.includes('pro');

  // Gemini 4 series rejects deprecated sampling parameters
  if (isGemini4) {
    delete genConfig.temperature;
    delete genConfig.topP;
    delete genConfig.topK;
    delete genConfig.candidateCount;
  }

  if (!modelSupportsThinkingBudget(modelName)) {
    delete genConfig.thinkingConfig;
  } else if (genConfig.thinkingConfig && typeof genConfig.thinkingConfig === 'object') {
    const thinking: Record<string, any> = { ...genConfig.thinkingConfig };

    if (isGemini3 || isGemini4) {
      if (thinking.thinkingLevel === undefined && thinking.thinkingBudget !== undefined) {
        const budget = Number(thinking.thinkingBudget);
        if (isPro || isGemini4) {
          thinking.thinkingLevel = budget <= 1024 ? 'LOW' : budget <= 4096 ? 'MEDIUM' : 'HIGH';
        } else {
          thinking.thinkingLevel =
            budget === 0
              ? 'MINIMAL'
              : budget <= 1024
                ? 'LOW'
                : budget <= 4096
                  ? 'MEDIUM'
                  : 'HIGH';
        }
      }
      const requiresAtLeastLow =
        isPro ||
        isGemini4 ||
        (!modelName.includes('lite') && /^gemini-3\.[7-9]|^gemini-3\.\d{2}/i.test(modelName));
      if (requiresAtLeastLow && String(thinking.thinkingLevel || '').toUpperCase() === 'MINIMAL') {
        thinking.thinkingLevel = 'LOW';
      }
      delete thinking.thinkingBudget;
    } else {
      if (thinking.thinkingBudget === undefined && typeof thinking.thinkingLevel === 'string') {
        const levelMap: Record<string, number> = {
          MINIMAL: 0,
          LOW: 1024,
          MEDIUM: 2048,
          HIGH: 4096,
          XHIGH: 8192,
        };
        const mapped = levelMap[thinking.thinkingLevel.toUpperCase()];
        if (mapped !== undefined) {
          thinking.thinkingBudget = mapped;
        }
      }
      delete thinking.thinkingLevel;
    }

    if (Object.keys(thinking).length > 0) {
      genConfig.thinkingConfig = thinking;
    } else {
      delete genConfig.thinkingConfig;
    }
  }

  if (Object.keys(genConfig).length > 0) {
    adapted.generationConfig = genConfig;
  } else {
    delete adapted.generationConfig;
  }

  return adapted;
}

export function classifyGeminiError(status: number, errBody: any): {
  code: string;
  message: string;
  isGroundingError: boolean;
} {
  const upstreamMsg: string =
    errBody?.error?.message || `Erro da API do Gemini (HTTP ${status})`;
  const lowerMsg = upstreamMsg.toLowerCase();
  const errReason = Array.isArray(errBody?.error?.details)
    ? errBody.error.details
        .map((d: any) => `${d?.reason || ''} ${d?.message || ''}`)
        .join(' ')
    : '';
  const errStatus = String(errBody?.error?.status || '');

  const isGroundingError =
    lowerMsg.includes('grounding') ||
    lowerMsg.includes('google_search') ||
    lowerMsg.includes('googlesearch') ||
    lowerMsg.includes('search retrieval') ||
    lowerMsg.includes('tool use with');

  if (
    status === 403 &&
    /aiplatform\.googleapis\.com|has not been used|is disabled|SERVICE_DISABLED/i.test(
      `${upstreamMsg} ${errReason} ${errStatus}`
    )
  ) {
    return {
      code: 'BACKEND_DISABLED',
      message: 'Endpoint alternativo de IA desabilitado neste projeto. Tente novamente em instantes.',
      isGroundingError: false,
    };
  }

  if (
    status === 401 ||
    (status === 403 && !isGroundingError) ||
    (status === 400 &&
      (lowerMsg.includes('api key') ||
        lowerMsg.includes('api_key_invalid') ||
        lowerMsg.includes('invalid api key')))
  ) {
    return {
      code: 'INVALID_API_KEY',
      message: upstreamMsg,
      isGroundingError: false,
    };
  }

  if (
    status === 503 ||
    /high demand|overloaded|currently experiencing high demand/i.test(lowerMsg)
  ) {
    return {
      code: 'HIGH_DEMAND',
      message:
        'Os servidores da IA estão com alta demanda temporária. Tente novamente em alguns segundos.',
      isGroundingError: false,
    };
  }

  if (status === 429) {
    return {
      code: 'RATE_LIMIT',
      message: isGroundingError
        ? upstreamMsg
        : 'Limite temporário de requisições da IA atingido. Aguarde alguns segundos e tente novamente.',
      isGroundingError,
    };
  }

  if (status === 404) {
    return {
      code: 'MODEL_NOT_FOUND',
      message: upstreamMsg,
      isGroundingError: false,
    };
  }

  if (status === 400) {
    return {
      code: 'INVALID_REQUEST',
      message: upstreamMsg,
      isGroundingError,
    };
  }

  return {
    code: errBody?.error?.code ? String(errBody.error.code) : 'GEMINI_ERROR',
    message: upstreamMsg,
    isGroundingError,
  };
}

export interface GeminiUsageMetadata {
  promptTokens: number;
  outputTokens: number;
  thoughtsTokens: number;
  totalTokens: number;
}

export interface RateLimitedModelEvent {
  model: string;
  tier: ModelTier;
  retryAfterSeconds?: number;
  isDailyLimit?: boolean;
  reason?: string;
}

export interface GeminiQuotaErrorInfo {
  retryAfterSeconds?: number;
  isDailyLimit?: boolean;
  reason?: string;
  rateLimitedModels?: RateLimitedModelEvent[];
}

function parseDurationSeconds(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const msMatch = trimmed.match(/^([\d.]+)\s*ms$/i);
  if (msMatch) {
    const val = Number(msMatch[1]);
    return Number.isFinite(val) && val > 0 ? Math.ceil(val / 1000) : undefined;
  }
  const secMatch = trimmed.match(/^([\d.]+)\s*s$/i);
  if (secMatch) {
    const val = Number(secMatch[1]);
    return Number.isFinite(val) && val > 0 ? Math.ceil(val) : undefined;
  }
  const minMatch = trimmed.match(/^([\d.]+)\s*m$/i);
  if (minMatch) {
    const val = Number(minMatch[1]);
    return Number.isFinite(val) && val > 0 ? Math.ceil(val * 60) : undefined;
  }
  const numeric = Number(trimmed);
  if (Number.isFinite(numeric) && numeric > 0) {
    return Math.ceil(numeric);
  }
  return undefined;
}

export function extractGeminiQuotaErrorInfo(
  headers: Headers,
  errBody: any
): GeminiQuotaErrorInfo | undefined {
  let retryAfterSeconds: number | undefined;

  const retryHeader = headers.get('retry-after');
  if (retryHeader) {
    const numeric = Number(retryHeader.trim());
    if (Number.isFinite(numeric) && numeric > 0) {
      retryAfterSeconds = Math.ceil(numeric);
    } else {
      const parsedDate = Date.parse(retryHeader);
      if (Number.isFinite(parsedDate)) {
        const diff = Math.ceil((parsedDate - Date.now()) / 1000);
        if (diff > 0) retryAfterSeconds = diff;
      }
    }
  }

  const details = Array.isArray(errBody?.error?.details) ? errBody.error.details : [];
  let isDailyLimit = false;
  let reason: string | undefined;

  for (const detail of details) {
    if (!detail || typeof detail !== 'object') continue;
    const typeStr = String(detail['@type'] || '');
    if (typeStr.includes('RetryInfo') && typeof detail.retryDelay === 'string' && !retryAfterSeconds) {
      retryAfterSeconds = parseDurationSeconds(detail.retryDelay);
    }
    if (typeStr.includes('QuotaFailure') && Array.isArray(detail.violations)) {
      for (const v of detail.violations) {
        const combined = [v?.quotaId, v?.quotaMetric, v?.description].filter(Boolean).join(' ');
        if (/(per\s*day|perday|\brpd\b|\btpd\b|daily)/i.test(combined)) {
          isDailyLimit = true;
        }
        if (!reason && (v?.quotaId || v?.quotaMetric)) {
          reason = String(v.quotaId || v.quotaMetric);
        }
      }
    }
  }

  const upstreamMsg = typeof errBody?.error?.message === 'string' ? errBody.error.message : '';
  if (!retryAfterSeconds && upstreamMsg) {
    const msgMatch = upstreamMsg.match(/retry\s+in\s+([\d.]+)\s*(ms|s|m)/i);
    if (msgMatch) {
      retryAfterSeconds = parseDurationSeconds(`${msgMatch[1]}${msgMatch[2]}`);
    }
  }
  if (!isDailyLimit && upstreamMsg && /(per\s*day|perday|\brpd\b|\btpd\b|daily)/i.test(upstreamMsg)) {
    isDailyLimit = true;
  }

  if (retryAfterSeconds === undefined && !isDailyLimit && !reason) {
    return undefined;
  }

  return {
    ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
    ...(isDailyLimit ? { isDailyLimit: true } : {}),
    ...(reason ? { reason } : {}),
  };
}

const UPSTREAM_RATE_LIMIT_HEADER_KEYS = [
  'x-ratelimit-limit-tokens',
  'x-ratelimit-remaining-tokens',
  'x-ratelimit-reset-tokens',
  'x-ratelimit-limit-requests',
  'x-ratelimit-remaining-requests',
  'x-ratelimit-reset-requests',
  'retry-after',
] as const;

export function extractUpstreamRateLimitHeaders(
  headers: Headers
): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const key of UPSTREAM_RATE_LIMIT_HEADER_KEYS) {
    const val = headers.get(key);
    if (val && val.trim()) {
      out[key] = val.trim();
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function extractChunkPayload(
  parsed: any
): {
  text: string;
  groundingMetadata?: any;
  error?: { code: string; message: string };
  blockReason?: string;
  usage?: GeminiUsageMetadata;
} | null {
  if (parsed?.error) {
    return {
      text: '',
      error: {
        code: String(parsed.error.code || 'UPSTREAM_STREAM_ERROR'),
        message: String(parsed.error.message || 'Erro durante o streaming da API Gemini.'),
      },
    };
  }

  const candidate = parsed?.candidates?.[0];
  const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
  let text = '';
  for (const part of parts) {
    if (part && part.thought !== true && typeof part.text === 'string') {
      text += part.text;
    }
  }
  const groundingMetadata = candidate?.groundingMetadata || parsed?.groundingMetadata;
  const blockReason =
    parsed?.promptFeedback?.blockReason ||
    (candidate?.finishReason &&
    !['STOP', 'MAX_TOKENS', 'FINISH_REASON_UNSPECIFIED'].includes(candidate.finishReason)
      ? candidate.finishReason
      : undefined);

  let usage: GeminiUsageMetadata | undefined;
  const rawUsage = parsed?.usageMetadata;
  if (rawUsage && typeof rawUsage === 'object') {
    const promptTokens = Math.max(0, Number(rawUsage.promptTokenCount || 0) || 0);
    const outputTokens = Math.max(0, Number(rawUsage.candidatesTokenCount || 0) || 0);
    const thoughtsTokens = Math.max(0, Number(rawUsage.thoughtsTokenCount || 0) || 0);
    const totalTokens =
      Math.max(0, Number(rawUsage.totalTokenCount || 0) || 0) ||
      promptTokens + outputTokens + thoughtsTokens;
    if (totalTokens > 0) {
      usage = { promptTokens, outputTokens, thoughtsTokens, totalTokens };
    }
  }

  if (!text && !groundingMetadata && !blockReason && !usage) return null;
  const payload: {
    text: string;
    groundingMetadata?: any;
    blockReason?: string;
    usage?: GeminiUsageMetadata;
  } = { text };
  if (groundingMetadata) payload.groundingMetadata = groundingMetadata;
  if (blockReason && !text) payload.blockReason = String(blockReason);
  if (usage) payload.usage = usage;
  return payload;
}

export interface HandleGeminiDependencies {
  fetchImpl?: typeof fetch;
  verifyAuth?: (authHeader: string | null | undefined) => Promise<FirebaseTokenCheckResult>;
  getServerKeys?: () => string[];
  upstreamTimeoutMs?: number;
  transientRetryDelayMs?: number;
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  if (ms <= 0) return Promise.resolve(true);
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function handleGeminiPost(
  request: Request,
  deps: HandleGeminiDependencies = {}
): Promise<Response> {
  const fetchFn = deps.fetchImpl ?? fetch;
  const verifyAuth = deps.verifyAuth ?? verifyFirebaseIdToken;
  const getKeys = deps.getServerKeys ?? (() => getServerGeminiKeys());
  const timeoutMs = deps.upstreamTimeoutMs ?? 45000;
  const reqSignal = request.signal;

  let body: any;
  try {
    body = await request.json();
  } catch {
    return jsonResponse(
      { error: { code: 'INVALID_JSON', message: 'Corpo da requisição JSON inválido.' } },
      400
    );
  }

  if (!body || !body.model || !body.contents) {
    return jsonResponse(
      {
        error: {
          code: 'INVALID_REQUEST',
          message: 'Parâmetros obrigatórios ausentes: model e contents.',
        },
      },
      400
    );
  }

  const customKey = sanitizeEnvValue(request.headers.get('x-gemini-api-key'));
  const authHeader = request.headers.get('authorization');

  let authMs = 0;
  if (!customKey) {
    const authT0 = Date.now();
    const authCheck = await verifyAuth(authHeader);
    authMs = Date.now() - authT0;
    if (!authCheck.ok) {
      return jsonResponse(
        { error: { code: 'UNAUTHORIZED', message: authCheck.message } },
        authCheck.status
      );
    }
  }

  const serverKeys = getKeys();
  const candidateKeys = Array.from(new Set([customKey, ...serverKeys].filter(Boolean)));

  if (candidateKeys.length === 0) {
    return jsonResponse(
      {
        error: {
          code: 'MISSING_API_KEY',
          message:
            'Chave da API do Gemini não configurada no servidor. Configure GEMINI_API_KEY nas Environment Variables do Vercel (e faça um novo Redeploy) ou adicione uma chave nos Ajustes da IA.',
        },
      },
      401
    );
  }

  const rawModel = String(body.model || '').trim().toLowerCase();
  const isAutoRequested = rawModel === 'auto' || rawModel === 'models/auto';
  const explicitTier = parseTierFromModeId(rawModel.replace(/^models\//i, ''));
  const dynamicTier: ModelTier | null = isAutoRequested
    ? resolveAutoTierForPayload(
        body.contents,
        body.config?.tools ?? body.tools,
        body.config?.systemInstruction ?? body.systemInstruction
      )
    : explicitTier;

  const staticNormalizedModel = dynamicTier
    ? STATIC_GEMINI_TIER_FALLBACKS[dynamicTier][0]
    : normalizeModelName(String(body.model));
  const staticCandidateModels = buildCandidateModels(staticNormalizedModel);

  const baseRequestBody = buildGeminiRequestBody(
    body.contents,
    body.config,
    body.systemInstruction,
    body.tools
  );

  if (!Array.isArray(baseRequestBody.contents) || baseRequestBody.contents.length === 0) {
    return jsonResponse(
      { error: { code: 'INVALID_REQUEST', message: 'Conteúdo da mensagem vazio ou inválido.' } },
      400
    );
  }

  const bodyHasSearchTool = hasGoogleSearchTool(baseRequestBody);
  const bodyWithoutSearchTool = bodyHasSearchTool
    ? stripGoogleSearchTool(baseRequestBody)
    : baseRequestBody;

  let lastError: {
    status: number;
    code: string;
    message: string;
    quotaInfo?: GeminiQuotaErrorInfo;
  } | null = null;
  let serverAuthVerified = !customKey;
  const rateLimitedModels: RateLimitedModelEvent[] = [];
  let model400Fallbacks = 0;

  keyLoop: for (let keyIdx = 0; keyIdx < candidateKeys.length; keyIdx++) {
    const apiKey = candidateKeys[keyIdx];
    const hasNextKey = keyIdx < candidateKeys.length - 1;
    const isCustomKeyAttempt = Boolean(customKey) && apiKey === customKey;
    const usedServerFallback = Boolean(customKey) && !isCustomKeyAttempt;

    if (usedServerFallback && !serverAuthVerified) {
      const authCheck = await verifyAuth(authHeader);
      if (!authCheck.ok) {
        return jsonResponse(
          { error: { code: 'UNAUTHORIZED', message: authCheck.message } },
          authCheck.status
        );
      }
      serverAuthVerified = true;
    }

    const allBackends = getGeminiBackendsForKey(apiKey);
    const healthyBackends = allBackends.filter((b) => !isGeminiBackendUnhealthy(apiKey, b));
    const backends = healthyBackends.length > 0 ? healthyBackends : allBackends;
    let keyAcceptedOnDeveloper = false;

    for (let backendIdx = 0; backendIdx < backends.length; backendIdx++) {
      const backend = backends[backendIdx];
      if (backend === 'vertex-express' && keyAcceptedOnDeveloper) {
        continue;
      }
      const hasNextBackend = backendIdx < backends.length - 1;

      let candidateModels = sortByModelHealth(staticCandidateModels, apiKey, backend);
      let primaryModelForMeta = staticNormalizedModel;
      let discoveredFromApi = false;

      let discoveryMs = 0;
      if (dynamicTier) {
        const discT0 = Date.now();
        const dynamicResolved = await resolveGeminiCandidatesForTier(
          dynamicTier,
          apiKey,
          backend,
          fetchFn
        );
        discoveryMs = Date.now() - discT0;
        candidateModels = dynamicResolved.candidates;
        primaryModelForMeta = candidateModels[0] || staticNormalizedModel;
        discoveredFromApi = dynamicResolved.discoveredFromApi;
      }

      for (let transientPass = 0; transientPass < 2; transientPass++) {
        const passModels = transientPass === 0 ? candidateModels : candidateModels.slice(0, 2);
        let sawTransient503 = false;
        let sawNon503Failure = false;

        modelLoop: for (const currentModel of passModels) {
          const toolVariants = bodyHasSearchTool
            ? [
                { body: baseRequestBody, groundingDisabled: false },
                { body: bodyWithoutSearchTool, groundingDisabled: true },
              ]
            : [{ body: baseRequestBody, groundingDisabled: false }];

          for (let variantIdx = 0; variantIdx < toolVariants.length; variantIdx++) {
            const variant = toolVariants[variantIdx];
            const hasWithoutSearchVariant = variantIdx < toolVariants.length - 1;

            if (reqSignal?.aborted) {
              return jsonResponse(
                { error: { code: 'ABORTED', message: 'Requisição cancelada pelo cliente.' } },
                499
              );
            }

            const geminiUrl = buildGeminiEndpointUrl(
              backend,
              currentModel,
              'streamGenerateContent'
            );
            const upstreamAbort = new AbortController();
            const timeoutId = setTimeout(() => upstreamAbort.abort('TIMEOUT'), timeoutMs);
            const onClientAbort = () => upstreamAbort.abort('CLIENT_ABORT');
            reqSignal?.addEventListener('abort', onClientAbort, { once: true });
            const modelRequestBody = adaptRequestBodyForModel(variant.body, currentModel);

            const upstreamT0 = Date.now();
            let geminiResponse: Response;
            try {
              geminiResponse = await fetchFn(geminiUrl, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'x-goog-api-key': apiKey,
                  'User-Agent': 'aistudio-build',
                },
                body: JSON.stringify(modelRequestBody),
                signal: upstreamAbort.signal,
              });
            } catch (networkErr: any) {
              clearTimeout(timeoutId);
              reqSignal?.removeEventListener('abort', onClientAbort);

              if (reqSignal?.aborted) {
                return jsonResponse(
                  { error: { code: 'ABORTED', message: 'Requisição cancelada pelo cliente.' } },
                  499
                );
              }

              const isTimeout =
                networkErr?.name === 'AbortError' || upstreamAbort.signal.reason === 'TIMEOUT';
              sawNon503Failure = true;
              lastError = {
                status: isTimeout ? 504 : 502,
                code: isTimeout ? 'TIMEOUT_ERROR' : 'NETWORK_ERROR',
                message: isTimeout
                  ? `A conexão com o modelo ${currentModel} expirou.`
                  : `Falha ao conectar com a API do Gemini: ${networkErr?.message || 'Erro de rede'}`,
              };
              continue modelLoop;
            }

            clearTimeout(timeoutId);

            if (!geminiResponse.ok) {
              reqSignal?.removeEventListener('abort', onClientAbort);
              let errBody: any = {};
              try {
                errBody = await geminiResponse.json();
              } catch {}

              const classified = classifyGeminiError(geminiResponse.status, errBody);
              if (classified.code === 'BACKEND_DISABLED') {
                markGeminiBackendUnhealthy(apiKey, backend);
                if (!lastError) {
                  lastError = {
                    status: geminiResponse.status,
                    code: classified.code,
                    message: classified.message,
                  };
                }
                sawNon503Failure = true;
                console.warn(
                  `[api/gemini] Backend ${backend} disabled for candidate key #${keyIdx + 1} (403), marking backend unhealthy.`
                );
                break modelLoop;
              }

              if (backend === 'gemini-developer' && classified.code !== 'INVALID_API_KEY') {
                keyAcceptedOnDeveloper = true;
              }

              const quotaInfo =
                geminiResponse.status === 429
                  ? extractGeminiQuotaErrorInfo(geminiResponse.headers, errBody)
                  : undefined;
              lastError = {
                status: geminiResponse.status,
                code: classified.code,
                message: classified.message,
                ...(quotaInfo ? { quotaInfo } : {}),
              };

              if (
                geminiResponse.status === 503 ||
                geminiResponse.status === 502 ||
                geminiResponse.status === 504
              ) {
                sawTransient503 = true;
              } else {
                sawNon503Failure = true;
              }

              if (classified.code === 'INVALID_API_KEY') {
                if (hasNextBackend) {
                  console.warn(
                    `[api/gemini] Key rejected on ${backend} (${geminiResponse.status}), trying alternate endpoint.`
                  );
                  break modelLoop; // try next backend for the same key
                }
                if (hasNextKey) {
                  console.warn(
                    `[api/gemini] Candidate key #${keyIdx + 1} rejected (${geminiResponse.status}), trying next configured key.`
                  );
                  continue keyLoop; // try next server/fallback key
                }
                return jsonResponse({ error: { code: classified.code, message: classified.message } }, geminiResponse.status);
              }

              // If Google Search grounding caused a 400, 403 (grounding permission), or 429 (free-tier grounding quota),
              // immediately retry the SAME model without the googleSearch tool.
              if (
                hasWithoutSearchVariant &&
                (geminiResponse.status === 400 ||
                  geminiResponse.status === 429 ||
                  (geminiResponse.status === 403 && classified.isGroundingError))
              ) {
                console.warn(
                  `[api/gemini] Model ${currentModel} returned ${geminiResponse.status} with googleSearch enabled; retrying without search grounding.`
                );
                continue; // tries variantIdx = 1 (without googleSearch)
              }

              if ([404, 429, 500, 502, 503, 504].includes(geminiResponse.status)) {
                if (
                  geminiResponse.status === 429 &&
                  !rateLimitedModels.some((entry) => entry.model === currentModel)
                ) {
                  rateLimitedModels.push({
                    model: currentModel,
                    tier: inferModelTier({ id: currentModel }),
                    ...(quotaInfo?.retryAfterSeconds !== undefined
                      ? { retryAfterSeconds: quotaInfo.retryAfterSeconds }
                      : {}),
                    ...(quotaInfo?.isDailyLimit ? { isDailyLimit: true } : {}),
                    ...(quotaInfo?.reason ? { reason: quotaInfo.reason } : {}),
                  });
                }
                if ([404, 429, 503].includes(geminiResponse.status)) {
                  markGeminiModelUnhealthy(apiKey, backend, currentModel, geminiResponse.status);
                }
                console.warn(
                  `[api/gemini] Model ${currentModel} on ${backend} returned ${geminiResponse.status}, trying fallback model.`
                );
                continue modelLoop;
              }

              // On non-key 400 after stripping tools: only retry model-specific errors (capped at 2); fail fast on structural 400s
              if (geminiResponse.status === 400) {
                const isModelSpecific400 = /thinking|Interactions API|not supported|deprecated|unknown model/i.test(
                  classified.message
                );
                if (isModelSpecific400 && model400Fallbacks < 2) {
                  model400Fallbacks++;
                  console.warn(
                    `[api/gemini] Model ${currentModel} on ${backend} returned model-specific 400 (${classified.message}), trying fallback model (${model400Fallbacks}/2).`
                  );
                  continue modelLoop;
                }
                return jsonResponse(
                  { error: { code: classified.code, message: classified.message } },
                  400
                );
              }

              return jsonResponse(
                { error: { code: classified.code, message: classified.message } },
                geminiResponse.status
              );
            }

            const upstreamMs = Date.now() - upstreamT0;
            console.info(
              `[api/gemini] ok model=${currentModel} tier=${dynamicTier || inferModelTier({ id: currentModel })} authMs=${authMs} discoveryMs=${discoveryMs} upstreamMs=${upstreamMs} isFallback=${currentModel !== primaryModelForMeta}`
            );

            const reader = geminiResponse.body?.getReader();
            if (!reader) {
              reqSignal?.removeEventListener('abort', onClientAbort);
              sawNon503Failure = true;
              lastError = {
                status: 502,
                code: 'EMPTY_STREAM',
                message: 'Resposta vazia ou formato de stream incompatível da API do Gemini.',
              };
              continue modelLoop;
            }

            const encoder = new TextEncoder();
            const decoder = new TextDecoder();
            const upstreamRateLimit = extractUpstreamRateLimitHeaders(geminiResponse.headers);

            const stream = new ReadableStream({
              async start(controller) {
                let sseBuffer = '';
                let emittedText = false;
                let lastBlockReason: string | undefined;
                let latestUsage: GeminiUsageMetadata | undefined;

                const processSseLine = (rawLine: string) => {
                  const trimmed = rawLine.trim();
                  if (!trimmed || trimmed === 'data: [DONE]' || trimmed === '[DONE]') return;
                  const data = trimmed.startsWith('data: ') ? trimmed.slice(6) : trimmed;
                  try {
                    const parsed = JSON.parse(data);
                    const payload = extractChunkPayload(parsed);
                    if (!payload) return;
                    if (payload.error) {
                      controller.enqueue(
                        encoder.encode(JSON.stringify({ error: payload.error }) + '\n')
                      );
                      return;
                    }
                    if (payload.usage) latestUsage = payload.usage;
                    if (payload.text) emittedText = true;
                    if (payload.blockReason) lastBlockReason = payload.blockReason;
                    if (payload.text || payload.groundingMetadata) {
                      const out: Record<string, any> = {};
                      if (payload.text) out.text = payload.text;
                      if (payload.groundingMetadata) {
                        out.groundingMetadata = payload.groundingMetadata;
                      }
                      controller.enqueue(encoder.encode(JSON.stringify(out) + '\n'));
                    }
                  } catch {
                    // Ignore partial/malformed SSE chunk
                  }
                };

                try {
                  controller.enqueue(
                    encoder.encode(
                      JSON.stringify({
                        meta: {
                          modelUsed: currentModel,
                          tierUsed: dynamicTier || undefined,
                          actualTier: inferModelTier({ id: currentModel }),
                          discoveredFromApi,
                          isFallback: currentModel !== primaryModelForMeta,
                          usedServerFallback,
                          groundingFallback: variant.groundingDisabled,
                          provider: 'gemini',
                          apiBackend: backend,
                          ...(upstreamRateLimit ? { rateLimit: upstreamRateLimit } : {}),
                          ...(rateLimitedModels.length > 0 ? { rateLimitedModels } : {}),
                        },
                      }) + '\n'
                    )
                  );

                  while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;

                    sseBuffer += decoder.decode(value, { stream: true });
                    const lines = sseBuffer.split('\n');
                    sseBuffer = lines.pop() || '';
                    for (const line of lines) {
                      processSseLine(line);
                    }
                  }

                  if (sseBuffer.trim()) {
                    processSseLine(sseBuffer);
                  }

                  if (!emittedText && lastBlockReason) {
                    controller.enqueue(
                      encoder.encode(
                        JSON.stringify({
                          error: {
                            code: 'RESPONSE_BLOCKED',
                            message: `A resposta foi interrompida pelos filtros do modelo (${lastBlockReason}). Reformule a pergunta e tente novamente.`,
                          },
                        }) + '\n'
                      )
                    );
                  }

                  if (latestUsage) {
                    controller.enqueue(
                      encoder.encode(JSON.stringify({ usage: latestUsage }) + '\n')
                    );
                  }
                } catch (streamErr) {
                  if (!reqSignal?.aborted) {
                    console.error('[api/gemini] Streaming error:', streamErr);
                  }
                } finally {
                  reqSignal?.removeEventListener('abort', onClientAbort);
                  try {
                    reader.releaseLock();
                  } catch {}
                  controller.close();
                }
              },
              cancel() {
                upstreamAbort.abort('CLIENT_CANCELLED');
                reqSignal?.removeEventListener('abort', onClientAbort);
              },
            });

            return new Response(stream, {
              status: 200,
              headers: {
                'Content-Type': 'application/x-ndjson',
                'Cache-Control': 'no-cache, no-transform',
                'X-Accel-Buffering': 'no',
              },
            });
          }
        }

        if (
          backend === 'gemini-developer' &&
          transientPass === 0 &&
          sawTransient503 &&
          !sawNon503Failure
        ) {
          const ok = await sleepAbortable(deps.transientRetryDelayMs ?? 900, reqSignal);
          if (!ok) {
            return jsonResponse(
              { error: { code: 'CLIENT_ABORTED', message: 'Requisição cancelada.' } },
              499
            );
          }
          continue;
        }
        break;
      }
    }
  }

  const mergedQuotaInfo: GeminiQuotaErrorInfo | undefined =
    lastError?.quotaInfo || rateLimitedModels.length > 0
      ? {
          ...(lastError?.quotaInfo || {}),
          ...(rateLimitedModels.length > 0 ? { rateLimitedModels } : {}),
        }
      : undefined;

  return jsonResponse(
    {
      error: {
        code: lastError?.code || 'CASCADE_EXHAUSTED',
        message:
          lastError?.message ||
          'Todos os modelos de IA estão temporariamente indisponíveis. Tente novamente em instantes.',
        ...(mergedQuotaInfo ? { quotaInfo: mergedQuotaInfo } : {}),
      },
    },
    lastError?.status || 502
  );
}
