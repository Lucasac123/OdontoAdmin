import { auth } from '../firebase';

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

export class GeminiError extends Error {
  code?: string;
  status?: number;

  constructor(message: string, code?: string, status?: number) {
    super(message);
    this.name = 'GeminiError';
    this.code = code;
    this.status = status;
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
  geminiKeySource?: string | null;
  geminiBackend?: string | null;
}> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ok: false, geminiConfigured: false };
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
    if (!res.ok) return { ok: false, geminiConfigured: false };
    const data = await res.json();
    return {
      ok: data?.status === 'ok',
      geminiConfigured: Boolean(data?.geminiConfigured),
      geminiKeySource: data?.geminiKeySource ?? null,
      geminiBackend: data?.geminiBackend ?? null,
    };
  } catch {
    return { ok: false, geminiConfigured: false };
  }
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
  config?: any
): Promise<{ text: string }> {
  let fullText = '';
  const stream = generateContentStream(model, contents, config);

  for await (const chunk of stream) {
    if (chunk.text) {
      fullText += chunk.text;
    }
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
        config,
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
    throw new GeminiError(errorMsg, errorCode, res.status);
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

  try {
    while (true) {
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
          if (parsed) yield parsed;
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
        if (parsed) yield parsed;
      }
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {}
  }
}
