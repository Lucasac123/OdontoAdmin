import { auth } from '../firebase';
import {
  type AIQuotaBucketParams,
  type RateLimitedModelReport,
  extractRateLimitFromHeaders,
  parseResetHeaderToTimestamp,
  recordAIQuotaHeaders,
  recordAIQuotaModelRateLimits,
  recordAIQuotaRateLimit,
  recordAIQuotaUsage,
} from '../utils/aiQuotaTracker';
import type { ModelTier } from '../../api/_lib/modelClassifier';

/**
 * Service to handle all Gemini AI interactions.
 * Proxies calls through `/api/gemini` and checks backend readiness via `/api/health`.
 */

export function getCustomApiKey(): string {
  if (typeof window === 'undefined') return '';
  if (localStorage.getItem('odontoadmin_ai_key_mode') === 'native') {
    return '';
  }
  const raw = localStorage.getItem('odontoadmin_custom_gemini_api_key') || '';
  const cleaned = raw
    .replace(/[\r\n\t]+/g, '')
    .trim()
    .replace(/^["'`]+|["'`]+$/g, '')
    .trim();
  if (!cleaned || cleaned === 'undefined' || cleaned === 'null') return '';
  return cleaned;
}

export interface GeminiQuotaErrorInfo {
  retryAfterSeconds?: number;
  isDailyLimit?: boolean;
  reason?: string;
  rateLimitedModels?: RateLimitedModelReport[];
}

export class GeminiError extends Error {
  code?: string;
  status?: number;
  quotaInfo?: GeminiQuotaErrorInfo;

  constructor(
    message: string,
    code?: string,
    status?: number,
    quotaInfo?: GeminiQuotaErrorInfo
  ) {
    super(message);
    this.name = 'GeminiError';
    this.code = code;
    this.status = status;
    this.quotaInfo = quotaInfo;
  }
}

export function getApiUrl(path: string): string {
  if (typeof window === 'undefined') return path;

  const isCapacitor =
    window.location.protocol === 'capacitor:' ||
    (window.location.hostname === 'localhost' &&
      !window.location.port &&
      /android|iphone|ipad/i.test(navigator.userAgent));

  if (isCapacitor) {
    const savedOrigin = (localStorage.getItem('odontoadmin_server_origin') || '').trim();
    if (savedOrigin) {
      return `${savedOrigin.replace(/\/+$/, '')}${path}`;
    }
    const envOrigin = (import.meta.env.VITE_API_BASE_URL || '')
      .trim()
      .replace(/^["']|["']$/g, '')
      .replace(/\/+$/, '');
    if (envOrigin) {
      return `${envOrigin}${path}`;
    }
  }

  return path;
}

export async function checkServerAIHealth(): Promise<{
  ok: boolean;
  geminiConfigured: boolean;
  nativeConfigured: boolean;
  nativeFreeProviders: string[];
  geminiKeySource?: string | null;
  geminiBackend?: string | null;
}> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ok: false, geminiConfigured: false, nativeConfigured: false, nativeFreeProviders: [] };
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(getApiUrl('/api/health'), {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok)
      return { ok: false, geminiConfigured: false, nativeConfigured: false, nativeFreeProviders: [] };
    const data = await res.json();
    const nativeFreeProviders: string[] = Array.isArray(data?.nativeFreeProviders)
      ? data.nativeFreeProviders
      : [];
    return {
      ok: data?.status === 'ok',
      geminiConfigured: Boolean(data?.geminiConfigured),
      nativeConfigured: Boolean(data?.nativeConfigured) || nativeFreeProviders.length > 0,
      nativeFreeProviders,
      geminiKeySource: data?.geminiKeySource ?? null,
      geminiBackend: data?.geminiBackend ?? null,
    };
  } catch {
    return { ok: false, geminiConfigured: false, nativeConfigured: false, nativeFreeProviders: [] };
  }
}

function estimateContentsTokens(contents: any[], systemInstruction?: any): number {
  let totalChars = 0;
  let mediaTokens = 0;

  const inspectParts = (parts: any[]) => {
    for (const part of parts) {
      if (typeof part === 'string') {
        totalChars += part.length;
      } else if (part && typeof part === 'object') {
        if (typeof part.text === 'string') totalChars += part.text.length;
        if (part.inlineData) mediaTokens += 1000;
      }
    }
  };

  if (typeof systemInstruction === 'string') {
    totalChars += systemInstruction.length;
  } else if (Array.isArray(systemInstruction?.parts)) {
    inspectParts(systemInstruction.parts);
  }

  for (const turn of contents || []) {
    if (Array.isArray(turn?.parts)) {
      inspectParts(turn.parts);
    } else if (typeof turn?.text === 'string') {
      totalChars += turn.text.length;
    }
  }

  return Math.ceil(totalChars / 4) + mediaTokens;
}

function normalizeClientContents(contents: any): any[] {
  if (typeof contents === 'string') {
    return [{ role: 'user', parts: [{ text: contents }] }];
  }
  if (Array.isArray(contents)) {
    if (contents.length === 0) return [];
    const hasPartsProp = contents.some(
      (item) => item && typeof item === 'object' && 'parts' in item
    );
    if (!hasPartsProp) {
      return [{ role: 'user', parts: contents }];
    }
    return contents;
  }
  if (contents && typeof contents === 'object') {
    return 'parts' in contents ? [contents] : [{ role: 'user', parts: [contents] }];
  }
  return [];
}

/**
 * Generate content using streaming and compile the complete result.
 */
export async function generateContent(
  model: string,
  contents: any,
  config?: any,
  signal?: AbortSignal,
  onPartialText?: (accumulatedText: string) => void
): Promise<{ text: string }> {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  const configOnPartial =
    config && typeof config.onPartialText === 'function'
      ? (config.onPartialText as (accumulatedText: string) => void)
      : undefined;
  const partialCallback = onPartialText || configOnPartial;

  let forwardConfig = config;
  if (config && typeof config === 'object' && 'onPartialText' in config) {
    const { onPartialText: _ignored, ...restConfig } = config;
    forwardConfig = restConfig;
  }

  let fullText = '';
  const stream = generateContentStream(model, contents, forwardConfig, signal);

  for await (const chunk of stream) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    if (chunk.text) {
      fullText += chunk.text;
      if (partialCallback) {
        try {
          partialCallback(fullText);
        } catch {
          // Non-fatal streaming UI callback error
        }
      }
    }
  }

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  return { text: fullText };
}

/**
 * Streams content chunk-by-chunk using the server-side endpoint /api/gemini.
 */
export async function* generateContentStream(
  model: string,
  contents: any,
  config?: any,
  signal?: AbortSignal
): AsyncGenerator<any, void, unknown> {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new GeminiError(
      'Você está offline. Conecte-se à internet para consultar a inteligência artificial.',
      'OFFLINE',
      0
    );
  }

  const normalizedModel = model;
  const customKey = getCustomApiKey();
  const normalizedContents = normalizeClientContents(contents);
  let sanitizedConfig = config;
  if (config && typeof config === 'object' && 'onPartialText' in config) {
    const { onPartialText: _stripped, ...restConfig } = config;
    sanitizedConfig = restConfig;
  }
  const bucketParams: AIQuotaBucketParams = {
    keyMode: customKey ? 'custom' : 'native',
    providerId: 'gemini',
    ...(customKey ? { apiKey: customKey } : {}),
  };

  await auth.authStateReady().catch(() => {});

  const executeRequest = async (forceRefreshToken: boolean): Promise<Response> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (customKey) {
      headers['x-gemini-api-key'] = customKey;
    }
    const idToken = await auth.currentUser?.getIdToken(forceRefreshToken).catch(() => null);
    if (idToken) {
      headers['Authorization'] = `Bearer ${idToken}`;
    }

    return fetch(getApiUrl('/api/gemini'), {
      method: 'POST',
      headers,
      signal,
      body: JSON.stringify({
        model: normalizedModel,
        contents: normalizedContents,
        config: sanitizedConfig,
      }),
    });
  };

  let res = await executeRequest(false);

  // If Firebase token was stale/expired, force-refresh it once and retry seamlessly
  if (res.status === 401 && auth.currentUser) {
    let previewErr: any = null;
    try {
      const clonedText = await res.clone().text();
      previewErr = clonedText ? JSON.parse(clonedText) : null;
    } catch {}
    if (previewErr?.error?.code === 'UNAUTHORIZED') {
      res = await executeRequest(true);
    }
  }

  if (!res.ok) {
    if (res.status === 413) {
      throw new GeminiError(
        'O arquivo anexado excede o limite máximo de 4,5 MB do servidor. Reduza o tamanho da imagem ou PDF e tente novamente.',
        'PAYLOAD_TOO_LARGE',
        413
      );
    }
    if (res.status === 504) {
      throw new GeminiError(
        'O servidor atingiu o tempo limite de resposta (504). Tente novamente ou simplifique a solicitação.',
        'TIMEOUT_ERROR',
        504
      );
    }

    let errData: any = null;
    let rawText = '';
    try {
      rawText = await res.text();
      errData = rawText ? JSON.parse(rawText) : null;
    } catch {
      errData = null;
    }

    const trimmedRaw = rawText.trim();
    const rawSnippet =
      !errData && trimmedRaw && !trimmedRaw.startsWith('<')
        ? `: ${trimmedRaw.slice(0, 180)}`
        : '';

    const errorMsg =
      errData?.error?.message ||
      errData?.message ||
      `Erro do servidor (HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''})${rawSnippet}`;
    const errorCode = errData?.error?.code || errData?.code;
    const quotaInfo: GeminiQuotaErrorInfo | undefined = errData?.error?.quotaInfo;

    if (res.status === 429 || errorCode === 'RATE_LIMIT') {
      const retryHeaderTs = parseResetHeaderToTimestamp(res.headers.get('retry-after'));
      const retryHeaderSecs =
        retryHeaderTs && retryHeaderTs > Date.now()
          ? Math.ceil((retryHeaderTs - Date.now()) / 1000)
          : undefined;
      recordAIQuotaRateLimit({
        ...bucketParams,
        retryAfterSeconds: quotaInfo?.retryAfterSeconds ?? retryHeaderSecs,
        isDailyLimit: quotaInfo?.isDailyLimit,
        rateLimitedModels: quotaInfo?.rateLimitedModels,
      });
    }

    throw new GeminiError(errorMsg, errorCode, res.status, quotaInfo);
  }

  const reader = res.body?.getReader();
  if (!reader) {
    throw new GeminiError(
      'Não foi possível inicializar o leitor de fluxo de resposta (body vazio).',
      'EMPTY_STREAM',
      502
    );
  }

  const decoder = new TextDecoder();
  let buffer = '';

  const parseChunkOrThrow = (jsonStr: string) => {
    const parsed = JSON.parse(jsonStr);
    if (parsed?.error) {
      throw new GeminiError(
        parsed.error.message || 'Erro durante a geração da resposta.',
        parsed.error.code || 'STREAM_ERROR',
        502
      );
    }
    return parsed;
  };

  let modelUsed: string | undefined;
  let tierUsed: ModelTier | undefined;
  let usedServerFallback = false;
  let latestUsage:
    | { promptTokens: number; outputTokens: number; thoughtsTokens: number; totalTokens: number }
    | undefined;
  let streamedChars = 0;
  let hasFreshHeaders = false;

  const inspectParsedChunk = (parsed: any) => {
    if (parsed?.meta) {
      if (parsed.meta.modelUsed) modelUsed = String(parsed.meta.modelUsed);
      const metaTier = parsed.meta.actualTier || parsed.meta.tierUsed;
      if (metaTier === 'lite' || metaTier === 'balanced' || metaTier === 'pro') {
        tierUsed = metaTier;
      }
      if (parsed.meta.usedServerFallback) usedServerFallback = true;
      const targetBucket: AIQuotaBucketParams = usedServerFallback
        ? { keyMode: 'native', providerId: 'gemini' }
        : bucketParams;
      if (Array.isArray(parsed.meta.rateLimitedModels) && parsed.meta.rateLimitedModels.length > 0) {
        recordAIQuotaModelRateLimits({
          ...targetBucket,
          rateLimitedModels: parsed.meta.rateLimitedModels,
        });
      }
      if (parsed.meta.rateLimit) {
        const rateLimit = extractRateLimitFromHeaders(parsed.meta.rateLimit);
        if (rateLimit) {
          recordAIQuotaHeaders({
            ...targetBucket,
            rateLimit,
            modelUsed,
          });
          hasFreshHeaders = true;
        }
      }
    }
    if (typeof parsed?.text === 'string') {
      streamedChars += parsed.text.length;
    }
    if (parsed?.usage && typeof parsed.usage === 'object') {
      const promptTokens = Math.max(0, Number(parsed.usage.promptTokens || 0) || 0);
      const outputTokens = Math.max(0, Number(parsed.usage.outputTokens || 0) || 0);
      const thoughtsTokens = Math.max(0, Number(parsed.usage.thoughtsTokens || 0) || 0);
      const totalTokens =
        Math.max(0, Number(parsed.usage.totalTokens || 0) || 0) ||
        promptTokens + outputTokens + thoughtsTokens;
      if (totalTokens > 0) {
        latestUsage = { promptTokens, outputTokens, thoughtsTokens, totalTokens };
      }
    }
  };

  try {
    while (true) {
      if (signal?.aborted) {
        try {
          await reader.cancel();
        } catch {}
        throw new DOMException('Aborted', 'AbortError');
      }
      const { done, value } = await reader.read();
      if (done) {
        const trailing = buffer.trim();
        if (trailing && trailing !== 'data: [DONE]' && trailing !== '[DONE]') {
          const jsonStr = trailing.startsWith('data: ') ? trailing.slice(6) : trailing;
          let parsed: any = null;
          try {
            parsed = parseChunkOrThrow(jsonStr);
          } catch (e) {
            if (e instanceof GeminiError) throw e;
          }
          if (parsed) {
            inspectParsedChunk(parsed);
            yield parsed;
          }
        }
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed === 'data: [DONE]' || trimmed === '[DONE]') continue;
        const jsonStr = trimmed.startsWith('data: ') ? trimmed.slice(6) : trimmed;
        let parsed: any = null;
        try {
          parsed = parseChunkOrThrow(jsonStr);
        } catch (e) {
          if (e instanceof GeminiError) throw e;
        }
        if (parsed) {
          inspectParsedChunk(parsed);
          yield parsed;
        }
      }
    }
  } finally {
    const finalBucket: AIQuotaBucketParams = usedServerFallback
      ? { keyMode: 'native', providerId: 'gemini' }
      : bucketParams;
    if (latestUsage && latestUsage.totalTokens > 0) {
      recordAIQuotaUsage({
        ...finalBucket,
        ...latestUsage,
        modelUsed,
        tier: tierUsed,
        hasFreshHeaders,
      });
    } else if (streamedChars > 0) {
      recordAIQuotaUsage({
        ...finalBucket,
        promptTokens: estimateContentsTokens(normalizedContents, config?.systemInstruction),
        outputTokens: Math.ceil(streamedChars / 4),
        modelUsed,
        tier: tierUsed,
        hasFreshHeaders,
      });
    }
    try {
      reader.releaseLock();
    } catch {}
  }
}
