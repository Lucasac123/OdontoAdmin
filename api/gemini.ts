/**
 * Vercel Serverless Function (Node.js Fluid Compute) — Proxy para a API do Google Gemini
 * Suporta streaming NDJSON (newline-delimited JSON) para respostas em tempo real.
 */

export const maxDuration = 300;

import { verifyFirebaseIdToken } from './_lib/verifyFirebaseAuth.js';
import {
  buildGeminiEndpointUrl,
  getGeminiBackendsForKey,
  getServerGeminiKeys,
  sanitizeEnvValue,
} from './_lib/envKeys.js';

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
]);

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

export function normalizeGeminiContents(contents: unknown): any[] {
  if (typeof contents === 'string') {
    return [{ role: 'user', parts: [{ text: contents }] }];
  }
  if (Array.isArray(contents)) {
    if (contents.length === 0) return [];
    const hasPartsProp = contents.some((item) => item && typeof item === 'object' && 'parts' in item);
    if (!hasPartsProp) {
      return [{ role: 'user', parts: contents }];
    }
    return contents.map((item) => {
      if (item && typeof item === 'object' && Array.isArray(item.parts)) {
        return {
          role: item.role === 'model' ? 'model' : 'user',
          parts: item.parts,
        };
      }
      if (typeof item === 'string') {
        return { role: 'user', parts: [{ text: item }] };
      }
      return { role: 'user', parts: [item] };
    });
  }
  if (contents && typeof contents === 'object') {
    const obj = contents as any;
    if (Array.isArray(obj.parts)) {
      return [{ role: obj.role === 'model' ? 'model' : 'user', parts: obj.parts }];
    }
    return [{ role: 'user', parts: [obj] }];
  }
  return [];
}

export function buildGeminiRequestBody(
  contents: unknown,
  genConfig?: Record<string, any>,
  topLevelSystemInstruction?: unknown,
  topLevelTools?: unknown
) {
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
  if (tools) {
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

export function normalizeModelName(model: string): string {
  const clean = (model || '').trim();
  if (clean === 'gemini-2.5-pro') return 'gemini-3.1-pro-preview';
  if (clean === 'gemini-2.5-flash-lite') return 'gemini-3.1-flash-lite-preview';
  return clean || 'gemini-2.5-flash';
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
  adapted.generationConfig = genConfig;

  if (genConfig.thinkingConfig && typeof genConfig.thinkingConfig === 'object') {
    const thinking: Record<string, any> = { ...genConfig.thinkingConfig };
    const isGemini3 = modelName.startsWith('gemini-3');
    const isPro = modelName.includes('pro');

    if (isGemini3) {
      if (thinking.thinkingLevel === undefined && thinking.thinkingBudget !== undefined) {
        const budget = Number(thinking.thinkingBudget);
        if (isPro) {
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
      if (isPro && thinking.thinkingLevel === 'MINIMAL') {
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
        };
        const mapped = levelMap[thinking.thinkingLevel.toUpperCase()];
        if (mapped !== undefined) {
          thinking.thinkingBudget = mapped;
        }
      }
      delete thinking.thinkingLevel;
    }

    genConfig.thinkingConfig = thinking;
  }

  return adapted;
}

function classifyGeminiError(status: number, errBody: any) {
  const upstreamMsg: string =
    errBody?.error?.message || `Erro da API do Gemini (HTTP ${status})`;
  const lowerMsg = upstreamMsg.toLowerCase();

  if (
    status === 401 ||
    status === 403 ||
    (status === 400 && (lowerMsg.includes('api key') || lowerMsg.includes('api_key_invalid')))
  ) {
    return {
      code: 'INVALID_API_KEY',
      message: upstreamMsg,
    };
  }
  if (status === 429) {
    return {
      code: 'RATE_LIMIT',
      message: upstreamMsg,
    };
  }
  if (status === 400) {
    return {
      code: 'INVALID_REQUEST',
      message: upstreamMsg,
    };
  }
  return {
    code: errBody?.error?.code ? String(errBody.error.code) : 'GEMINI_ERROR',
    message: upstreamMsg,
  };
}

function extractChunkPayload(parsed: any): { text: string; groundingMetadata?: any } | null {
  const candidate = parsed?.candidates?.[0];
  const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
  let text = '';
  for (const part of parts) {
    if (part && part.thought !== true && typeof part.text === 'string') {
      text += part.text;
    }
  }
  const groundingMetadata = candidate?.groundingMetadata || parsed?.groundingMetadata;
  if (!text && !groundingMetadata) return null;
  const payload: { text: string; groundingMetadata?: any } = { text };
  if (groundingMetadata) payload.groundingMetadata = groundingMetadata;
  return payload;
}

export async function OPTIONS(request: Request) {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-gemini-api-key',
    Vary: 'Origin',
  };
  const origin = request.headers.get('origin');
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) {
        headers['Access-Control-Allow-Origin'] = origin;
      }
    } catch {
      // Ignore invalid origin header
    }
  }
  return new Response(null, {
    status: 204,
    headers,
  });
}

export async function POST(request: Request) {
  try {
    return await handleGeminiPost(request);
  } catch (err: any) {
    console.error('[api/gemini] Unhandled error in POST:', err);
    return jsonResponse(
      {
        error: {
          code: 'INTERNAL_ERROR',
          message: err?.message || 'Erro interno ao processar requisição da IA.',
        },
      },
      500
    );
  }
}

async function handleGeminiPost(request: Request) {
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
      { error: { code: 'INVALID_REQUEST', message: 'Parâmetros obrigatórios ausentes: model e contents.' } },
      400
    );
  }

  const customKey = sanitizeEnvValue(request.headers.get('x-gemini-api-key'));
  const authHeader = request.headers.get('authorization');

  if (!customKey) {
    const authCheck = await verifyFirebaseIdToken(authHeader);
    if (!authCheck.ok) {
      return jsonResponse(
        { error: { code: 'UNAUTHORIZED', message: authCheck.message } },
        authCheck.status
      );
    }
  }

  const serverKeys = getServerGeminiKeys();
  const candidateKeys = Array.from(new Set([customKey, ...serverKeys].filter(Boolean)));

  if (candidateKeys.length === 0) {
    return jsonResponse(
      {
        error: {
          code: 'MISSING_API_KEY',
          message:
            'Chave da API do Gemini não configurada. Adicione sua chave nas Configurações da IA ou configure a variável de ambiente GEMINI_API_KEY no Vercel.',
        },
      },
      401
    );
  }

  const normalizedModel = normalizeModelName(String(body.model));
  const candidateModels = Array.from(
    new Set([
      normalizedModel,
      'gemini-2.5-flash',
      'gemini-3.1-flash-lite-preview',
      'gemini-3-flash-preview',
    ])
  );

  const requestBody = buildGeminiRequestBody(
    body.contents,
    body.config,
    body.systemInstruction,
    body.tools
  );

  if (!Array.isArray(requestBody.contents) || requestBody.contents.length === 0) {
    return jsonResponse(
      { error: { code: 'INVALID_REQUEST', message: 'Conteúdo da mensagem vazio ou inválido.' } },
      400
    );
  }

  let lastError: { status: number; code: string; message: string } | null = null;

  keyLoop: for (let keyIdx = 0; keyIdx < candidateKeys.length; keyIdx++) {
    const apiKey = candidateKeys[keyIdx];
    const isCustomKeyAttempt = Boolean(customKey) && apiKey === customKey;
    const hasServerFallback = serverKeys.length > 0 && isCustomKeyAttempt;
    const usedServerFallback = Boolean(customKey) && !isCustomKeyAttempt;

    if (usedServerFallback) {
      const authCheck = await verifyFirebaseIdToken(authHeader);
      if (!authCheck.ok) {
        return jsonResponse(
          { error: { code: 'UNAUTHORIZED', message: authCheck.message } },
          authCheck.status
        );
      }
    }

    const backends = getGeminiBackendsForKey(apiKey);

    for (let backendIdx = 0; backendIdx < backends.length; backendIdx++) {
      const backend = backends[backendIdx];
      const hasNextBackend = backendIdx < backends.length - 1;

      for (const currentModel of candidateModels) {
        if (request.signal.aborted) {
          return jsonResponse(
            { error: { code: 'ABORTED', message: 'Requisição cancelada pelo cliente.' } },
            499
          );
        }

        const geminiUrl = buildGeminiEndpointUrl(backend, currentModel, 'streamGenerateContent');
        const upstreamAbort = new AbortController();
        const timeoutId = setTimeout(() => upstreamAbort.abort('TIMEOUT'), 45000);
        const onClientAbort = () => upstreamAbort.abort('CLIENT_ABORT');
        request.signal.addEventListener('abort', onClientAbort, { once: true });
        const modelRequestBody = adaptRequestBodyForModel(requestBody, currentModel);

        let geminiResponse: Response;
        try {
          geminiResponse = await fetch(geminiUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
            },
            body: JSON.stringify(modelRequestBody),
            signal: upstreamAbort.signal,
          });
        } catch (networkErr: any) {
          clearTimeout(timeoutId);
          request.signal.removeEventListener('abort', onClientAbort);

          if (request.signal.aborted) {
            return jsonResponse(
              { error: { code: 'ABORTED', message: 'Requisição cancelada pelo cliente.' } },
              499
            );
          }

          const isTimeout =
            networkErr?.name === 'AbortError' || upstreamAbort.signal.reason === 'TIMEOUT';
          lastError = {
            status: isTimeout ? 504 : 502,
            code: isTimeout ? 'TIMEOUT_ERROR' : 'NETWORK_ERROR',
            message: isTimeout
              ? `A conexão com o modelo ${currentModel} expirou (45s).`
              : `Falha ao conectar com a API do Gemini: ${networkErr?.message || 'Erro de rede'}`,
          };
          continue;
        }

        clearTimeout(timeoutId);

        if (!geminiResponse.ok) {
          request.signal.removeEventListener('abort', onClientAbort);
          let errBody: any = {};
          try {
            errBody = await geminiResponse.json();
          } catch {}

          const classified = classifyGeminiError(geminiResponse.status, errBody);
          lastError = {
            status: geminiResponse.status,
            code: classified.code,
            message: classified.message,
          };

          if (classified.code === 'INVALID_API_KEY') {
            if (hasNextBackend) {
              console.warn(
                `[api/gemini] Key rejected on ${backend} (${geminiResponse.status}), trying alternate endpoint.`
              );
              break; // try next backend for the same key
            }
            if (hasServerFallback) {
              console.warn(
                `[api/gemini] Custom key failed (${geminiResponse.status}), falling back to server key.`
              );
              continue keyLoop;
            }
            return jsonResponse({ error: classified }, geminiResponse.status);
          }

          if ([404, 429, 500, 502, 503, 504].includes(geminiResponse.status)) {
            console.warn(
              `[api/gemini] Model ${currentModel} on ${backend} returned ${geminiResponse.status}, trying fallback model.`
            );
            continue;
          }

          return jsonResponse({ error: classified }, geminiResponse.status);
        }

        const reader = geminiResponse.body?.getReader();
        if (!reader) {
          request.signal.removeEventListener('abort', onClientAbort);
          lastError = {
            status: 502,
            code: 'EMPTY_STREAM',
            message: 'Resposta vazia ou formato de stream incompatível da API do Gemini.',
          };
          continue;
        }

        const encoder = new TextEncoder();
        const decoder = new TextDecoder();

        const stream = new ReadableStream({
          async start(controller) {
            let sseBuffer = '';
            try {
              controller.enqueue(
                encoder.encode(
                  JSON.stringify({
                    meta: {
                      modelUsed: currentModel,
                      isFallback: currentModel !== normalizedModel,
                      usedServerFallback,
                      provider: 'gemini',
                      apiBackend: backend,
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
                const trimmed = line.trim();
                if (!trimmed || trimmed === 'data: [DONE]') continue;
                const data = trimmed.startsWith('data: ') ? trimmed.slice(6) : trimmed;
                try {
                  const parsed = JSON.parse(data);
                  const payload = extractChunkPayload(parsed);
                  if (payload) {
                    controller.enqueue(encoder.encode(JSON.stringify(payload) + '\n'));
                  }
                } catch {
                  // Ignore partial/malformed SSE chunk
                }
              }
            }

            // Flush any trailing line left in sseBuffer
            const trailing = sseBuffer.trim();
            if (trailing && trailing !== 'data: [DONE]') {
              const data = trailing.startsWith('data: ') ? trailing.slice(6) : trailing;
              try {
                const parsed = JSON.parse(data);
                const payload = extractChunkPayload(parsed);
                if (payload) {
                  controller.enqueue(encoder.encode(JSON.stringify(payload) + '\n'));
                }
              } catch {
                // Ignore incomplete trailing data
              }
            }
          } catch (streamErr) {
            if (!request.signal.aborted) {
              console.error('[api/gemini] Streaming error:', streamErr);
            }
          } finally {
            request.signal.removeEventListener('abort', onClientAbort);
            try {
              reader.releaseLock();
            } catch {}
            controller.close();
          }
        },
        cancel() {
          upstreamAbort.abort('CLIENT_CANCELLED');
          request.signal.removeEventListener('abort', onClientAbort);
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
  }

  return jsonResponse(
    {
      error: {
        code: lastError?.code || 'CASCADE_EXHAUSTED',
        message:
          lastError?.message ||
          'Todos os modelos de IA estão temporariamente indisponíveis. Tente novamente em instantes.',
      },
    },
    lastError?.status || 502
  );
}
