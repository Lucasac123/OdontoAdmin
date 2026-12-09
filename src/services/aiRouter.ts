import {
  type ModelTier,
  parseTierFromModeId,
} from '../../api/_lib/modelClassifier';
import {
  BUILTIN_PROVIDER_ENDPOINTS,
  isFreeNativeProvider,
  normalizeCustomApiBaseUrl,
  resolveExternalProviderCandidates,
} from '../utils/universalModelCatalog';
import {
  type AIQuotaBucketParams,
  extractRateLimitFromHeaders,
  recordAIQuotaHeaders,
  recordAIQuotaRateLimit,
  recordAIQuotaUsage,
} from '../utils/aiQuotaTracker';

export interface AIProviderConfig {
  id: string;
  name: string;
  apiKey: string;
  baseUrl?: string;
  defaultModel: string;
}

export const PROVIDERS: Record<string, AIProviderConfig> = {
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    apiKey: '',
    defaultModel: 'tier:balanced',
  },
  ...Object.fromEntries(
    Object.values(BUILTIN_PROVIDER_ENDPOINTS).map((meta) => [
      meta.id,
      {
        id: meta.id,
        name: meta.name,
        apiKey: '',
        baseUrl: meta.chatUrl,
        defaultModel: '',
      },
    ])
  ),
  custom: {
    id: 'custom',
    name: 'API Compatível (OpenAI)',
    apiKey: '',
    baseUrl: '',
    defaultModel: '',
  },
};

export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

export function estimateMessagesTokens(messages: any[]): number {
  if (!Array.isArray(messages)) return 0;
  let totalChars = 0;
  for (const msg of messages) {
    if (typeof msg.parts === 'string') {
      totalChars += msg.parts.length;
    } else if (Array.isArray(msg.parts)) {
      for (const part of msg.parts) {
        if (part?.text) totalChars += part.text.length;
        if (part?.inlineData) totalChars += 1000;
      }
    } else if (typeof msg.text === 'string') {
      totalChars += msg.text.length;
    }
  }
  return Math.ceil(totalChars / 4);
}

/**
 * Sliding window pruning:
 * Keeps only the last `maxTurns` messages and strips inlineData from older turns.
 */
export function pruneMessagesForTokenEfficiency(messages: any[], maxTurns = 8): any[] {
  if (!Array.isArray(messages) || messages.length === 0) return [];

  const sliced = messages.length > maxTurns ? messages.slice(-maxTurns) : [...messages];
  const lastIndex = sliced.length - 1;

  return sliced.map((msg, idx) => {
    if (idx === lastIndex) {
      return msg;
    }

    if (Array.isArray(msg.parts)) {
      const sanitizedParts = msg.parts.map((p: any) => {
        if (p?.inlineData) {
          const mime = p.inlineData.mimeType || 'exame';
          return { text: `[Anexo de ${mime} enviado na mensagem anterior]` };
        }
        return p;
      });
      return { ...msg, parts: sanitizedParts };
    }
    return msg;
  });
}

class ProviderRequestError extends Error {
  status?: number;
  code?: string;

  constructor(message: string, status?: number, code?: string) {
    super(message);
    this.name = 'ProviderRequestError';
    this.status = status;
    this.code = code;
  }
}

function buildOpenAIMessages(optimizedMessages: any[], systemInstruction?: string, supportImages = false) {
  const formattedMessages: any[] = [];
  if (systemInstruction) {
    formattedMessages.push({ role: 'system', content: systemInstruction });
  }

  for (const msg of optimizedMessages) {
    if (msg.role === 'model') {
      const text = Array.isArray(msg.parts)
        ? msg.parts.map((p: any) => p?.text || '').join('')
        : '';
      if (text.trim()) {
        formattedMessages.push({ role: 'assistant', content: text });
      }
    } else {
      const content: any[] = [];
      for (const part of msg.parts || []) {
        if (part?.text) {
          content.push({ type: 'text', text: part.text });
        } else if (part?.inlineData && supportImages && part.inlineData.mimeType?.startsWith('image/')) {
          content.push({
            type: 'image_url',
            image_url: { url: `data:${part.inlineData.mimeType};base64,${part.inlineData.data}` },
          });
        }
      }
      if (content.length === 1 && content[0].type === 'text') {
        formattedMessages.push({ role: 'user', content: content[0].text });
      } else if (content.length > 0) {
        formattedMessages.push({
          role: 'user',
          content: supportImages ? content : content.filter((c) => c.type === 'text').map((c) => c.text).join('\n'),
        });
      }
    }
  }
  return formattedMessages;
}

function buildAnthropicMessages(optimizedMessages: any[]) {
  const formattedMessages: any[] = [];
  for (const msg of optimizedMessages) {
    const role = msg.role === 'model' ? 'assistant' : 'user';
    const blocks: any[] = [];
    for (const part of msg.parts || []) {
      if (part?.text) {
        blocks.push({ type: 'text', text: part.text });
      } else if (
        part?.inlineData &&
        role === 'user' &&
        part.inlineData.mimeType?.startsWith('image/')
      ) {
        blocks.push({
          type: 'image',
          source: {
            type: 'base64',
            media_type: part.inlineData.mimeType,
            data: part.inlineData.data,
          },
        });
      }
    }
    if (blocks.length > 0) {
      formattedMessages.push({ role, content: blocks });
    }
  }
  return formattedMessages;
}

async function* streamAnthropicMessages(
  apiKey: string,
  model: string,
  optimizedMessages: any[],
  systemInstruction: string | undefined,
  signal: AbortSignal,
  resetChunkTimeout: () => void,
  tier: ModelTier = 'balanced'
): AsyncGenerator<{ text: string; [key: string]: any }, void, unknown> {
  const bucketParams: AIQuotaBucketParams = {
    keyMode: 'custom',
    providerId: 'anthropic',
    apiKey,
  };
  const anthropicMessages = buildAnthropicMessages(optimizedMessages);
  const res = await fetch(PROVIDERS.anthropic.baseUrl!, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    signal,
    body: JSON.stringify({
      model,
      max_tokens: 4096,
      stream: true,
      ...(systemInstruction ? { system: systemInstruction } : {}),
      messages: anthropicMessages,
    }),
  });

  const rateLimit = extractRateLimitFromHeaders(res.headers);

  if (!res.ok) {
    if (res.status === 429) {
      recordAIQuotaRateLimit({
        ...bucketParams,
        retryAfterSeconds: rateLimit?.retryAfterSeconds,
        resetAt: rateLimit?.resetAt,
        modelUsed: model,
        tier,
      });
    }
    const errBody = await res.json().catch(() => ({}));
    const msg = errBody?.error?.message || `Erro da API Anthropic (HTTP ${res.status})`;
    throw new ProviderRequestError(msg, res.status, errBody?.error?.type);
  }

  let hasFreshHeaders = false;
  if (rateLimit) {
    recordAIQuotaHeaders({
      ...bucketParams,
      rateLimit,
      modelUsed: model,
    });
    hasFreshHeaders = true;
  }

  const reader = res.body?.getReader();
  if (!reader) {
    throw new ProviderRequestError('Stream vazio da API Anthropic.', 502);
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let promptTokens = 0;
  let outputTokens = 0;
  let streamedChars = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      resetChunkTimeout();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data: ')) continue;
        const jsonStr = trimmed.slice(6);
        if (jsonStr === '[DONE]') continue;
        try {
          const evt = JSON.parse(jsonStr);
          if (evt.type === 'message_start' && evt.message?.usage) {
            const inputTok = Number(evt.message.usage.input_tokens || 0) || 0;
            if (inputTok > 0) promptTokens = inputTok;
          } else if (evt.type === 'message_delta' && evt.usage) {
            const outTok = Number(evt.usage.output_tokens || 0) || 0;
            if (outTok > 0) outputTokens = outTok;
          }
          if (evt.type === 'content_block_delta' && evt.delta?.type === 'text_delta' && evt.delta?.text) {
            streamedChars += evt.delta.text.length;
            yield { text: evt.delta.text };
          }
        } catch {
          // Ignore partial chunks
        }
      }
    }
  } finally {
    if (promptTokens > 0 || outputTokens > 0 || streamedChars > 0) {
      const fallbackPrompt =
        promptTokens > 0
          ? promptTokens
          : estimateMessagesTokens(optimizedMessages) + estimateTokens(systemInstruction || '');
      const fallbackOutput = outputTokens > 0 ? outputTokens : Math.ceil(streamedChars / 4);
      recordAIQuotaUsage({
        ...bucketParams,
        promptTokens: fallbackPrompt,
        outputTokens: fallbackOutput,
        modelUsed: model,
        tier,
        hasFreshHeaders,
      });
    }
    try {
      reader.releaseLock();
    } catch {}
  }
}

function resolveRequestedTier(extraConfig?: any, geminiModelHint?: string): ModelTier {
  if (
    extraConfig?.modelTier === 'lite' ||
    extraConfig?.modelTier === 'balanced' ||
    extraConfig?.modelTier === 'pro'
  ) {
    return extraConfig.modelTier;
  }
  const fromHint = parseTierFromModeId((geminiModelHint || '').trim().toLowerCase());
  if (fromHint) return fromHint;
  const lower = (geminiModelHint || '').toLowerCase();
  if (/\b(lite|mini|nano|haiku)\b|flash-?lite/i.test(lower)) return 'lite';
  if (/\b(pro|opus|reasoner)\b/i.test(lower)) return 'pro';
  return 'balanced';
}

export async function* generateContentRouterStream(
  providersPriority: string[],
  apiKeys: Record<string, string>,
  messages: any[],
  systemInstruction?: string,
  signal?: AbortSignal,
  extraConfig?: any
): AsyncGenerator<{ text: string; [key: string]: any }, void, unknown> {
  const maxHistoryTurns =
    typeof extraConfig?.maxHistoryTurns === 'number' && extraConfig.maxHistoryTurns > 0
      ? extraConfig.maxHistoryTurns
      : 8;
  const optimizedMessages = pruneMessagesForTokenEfficiency(messages, maxHistoryTurns);
  const activeTier = resolveRequestedTier(extraConfig, apiKeys['geminiModel']);

  let lastError: any = null;

  for (let providerIndex = 0; providerIndex < providersPriority.length; providerIndex++) {
    const providerId = providersPriority[providerIndex];
    const isFallbackProvider = providerIndex > 0;

    if (providerId === 'gemini') {
      const providerController = new AbortController();
      const abortListener = () => providerController.abort();
      if (signal) signal.addEventListener('abort', abortListener);

      let chunkTimeoutId: ReturnType<typeof setTimeout> | undefined;
      const resetChunkTimeout = () => {
        if (chunkTimeoutId) clearTimeout(chunkTimeoutId);
        chunkTimeoutId = setTimeout(() => providerController.abort(), 50000);
      };

      try {
        const { generateContentStream } = await import('./gemini');
        const geminiModel = apiKeys['geminiModel'] || `tier:${activeTier}`;

        const geminiConfig: any = {};
        if (systemInstruction) geminiConfig.systemInstruction = systemInstruction;
        if (extraConfig?.tools) geminiConfig.tools = extraConfig.tools;
        if (extraConfig?.maxOutputTokens) geminiConfig.maxOutputTokens = extraConfig.maxOutputTokens;
        if (extraConfig?.temperature !== undefined) geminiConfig.temperature = extraConfig.temperature;
        if (extraConfig?.thinkingConfig) geminiConfig.thinkingConfig = extraConfig.thinkingConfig;
        if (!geminiConfig.tools) {
          if (extraConfig?.responseMimeType) geminiConfig.responseMimeType = extraConfig.responseMimeType;
          if (extraConfig?.responseSchema) geminiConfig.responseSchema = extraConfig.responseSchema;
        }

        const geminiStream = generateContentStream(
          geminiModel,
          optimizedMessages,
          Object.keys(geminiConfig).length > 0 ? geminiConfig : undefined,
          providerController.signal
        );

        resetChunkTimeout();
        let yieldedContent = false;
        for await (const chunk of geminiStream) {
          resetChunkTimeout();
          if (chunk?.text || chunk?.groundingMetadata) {
            yieldedContent = true;
          }
          yield chunk;
        }
        if (yieldedContent) {
          return;
        }
      } catch (geminiError: any) {
        if (signal?.aborted) throw geminiError;
        lastError = geminiError;
        console.warn('Gemini provider error in router:', geminiError);
      } finally {
        if (chunkTimeoutId) clearTimeout(chunkTimeoutId);
        if (signal) signal.removeEventListener('abort', abortListener);
      }
      continue;
    }

    const config = PROVIDERS[providerId];
    if (!config) continue;

    const apiKey = (apiKeys[providerId] || '').trim();

    // Modo NATIVO GRÁTIS do servidor: sem chave no navegador, o proxy
    // /api/native-ai usa a chave do servidor e SOMENTE modelos gratuitos
    // classificados no nível (lite=Econômico, balanced=Equilibrado, pro=Avançado).
    // O tier já vem resolvido pelo modo Auto (aiModelOrchestrator) ou pela escolha manual.
    if (!apiKey && providerId !== 'gemini' && isFreeNativeProvider(providerId)) {
      try {
        const { getApiUrl } = await import('./gemini');
        const res = await fetch(getApiUrl('/api/native-ai'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: providerId,
            tier: activeTier,
            messages: optimizedMessages,
            systemInstruction,
            ...(extraConfig?.temperature !== undefined ? { temperature: extraConfig.temperature } : {}),
          }),
          signal,
        });
        const data: any = await res.json().catch(() => null);
        if (!res.ok || typeof data?.text !== 'string' || !data.text.trim()) {
          throw new ProviderRequestError(
            data?.error?.message || `Provedor nativo ${providerId} indisponível (HTTP ${res.status}).`,
            res.status
          );
        }
        yield {
          text: '',
          meta: {
            provider: providerId,
            modelUsed: data.modelUsed || '',
            tierUsed: data.tierUsed || activeTier,
            isFallback: isFallbackProvider,
          },
        };
        yield { text: data.text };
        return;
      } catch (nativeError: any) {
        if (signal?.aborted) throw nativeError;
        lastError = nativeError;
        console.warn(`Native free provider ${providerId} error:`, nativeError);
        continue;
      }
    }
    const customBaseUrl = (apiKeys['customBaseUrl'] || '').trim();
    const customModelOverride = (apiKeys['customModel'] || '').trim();

    if (providerId === 'custom') {
      const normalizedCustom = normalizeCustomApiBaseUrl(customBaseUrl);
      if (!normalizedCustom.valid) {
        continue;
      }
      // Allow keyless requests only for local endpoints (e.g., Ollama / LM Studio on localhost)
      const isLocal = normalizedCustom.baseUrl.startsWith('http://');
      if (!apiKey && !isLocal) {
        continue;
      }
    } else if (!apiKey) {
      continue;
    }

    const providerController = new AbortController();
    const abortListener = () => providerController.abort();
    if (signal) signal.addEventListener('abort', abortListener);

    let chunkTimeoutId: ReturnType<typeof setTimeout> | undefined;
    const resetChunkTimeout = () => {
      if (chunkTimeoutId) clearTimeout(chunkTimeoutId);
      chunkTimeoutId = setTimeout(() => providerController.abort(), 35000);
    };

    try {
      resetChunkTimeout();

      // Dynamically discover & rank live models from the provider's `/models` API for the active tier
      const resolved = await resolveExternalProviderCandidates({
        providerId,
        tier: activeTier,
        apiKey,
        customBaseUrl: providerId === 'custom' ? customBaseUrl : undefined,
        explicitModel: providerId === 'custom' ? customModelOverride : undefined,
      });

      const candidateModels =
        resolved.candidates.length > 0
          ? resolved.candidates.slice(0, 3)
          : config.defaultModel
            ? [config.defaultModel]
            : [];

      if (candidateModels.length === 0) {
        throw new ProviderRequestError(
          `Nenhum modelo de chat encontrado na API ${config.name}. Verifique a URL base ou informe um modelo opcional.`,
          404
        );
      }

      const targetChatUrl = resolved.chatUrl || config.baseUrl!;
      const endpointMeta = (BUILTIN_PROVIDER_ENDPOINTS as Record<string, any>)[providerId];
      const supportsImages = Boolean(endpointMeta?.supportsImages);

      for (let mIdx = 0; mIdx < candidateModels.length; mIdx++) {
        const candidateModel = candidateModels[mIdx];
        const hasNextCandidate = mIdx < candidateModels.length - 1;

        try {
          if (resolved.protocol === 'anthropic') {
            let yieldedAnthropic = false;
            for await (const chunk of streamAnthropicMessages(
              apiKey,
              candidateModel,
              optimizedMessages,
              systemInstruction,
              providerController.signal,
              resetChunkTimeout,
              activeTier
            )) {
              if (!yieldedAnthropic) {
                yield {
                  text: '',
                  meta: {
                    provider: 'anthropic',
                    modelUsed: candidateModel,
                    tierUsed: activeTier,
                    discoveredFromApi: resolved.discoveredFromApi,
                    isFallback: isFallbackProvider || mIdx > 0,
                  },
                };
              }
              yieldedAnthropic = true;
              yield chunk;
            }
            if (yieldedAnthropic) return;
            continue;
          }

          const formattedMessages = buildOpenAIMessages(
            optimizedMessages,
            systemInstruction,
            supportsImages
          );

          const headers: Record<string, string> = {
            'Content-Type': 'application/json',
          };
          if (apiKey) {
            headers['Authorization'] = `Bearer ${apiKey}`;
          }

          const isReasoningModel = /\b(o[1-9]|reasoner|r1)\b/i.test(candidateModel);
          const payload: Record<string, any> = {
            model: candidateModel,
            messages: formattedMessages,
            stream: true,
          };
          if (!isReasoningModel) {
            payload.temperature = extraConfig?.temperature ?? 0.3;
          }
          if (extraConfig?.maxOutputTokens) {
            payload.max_tokens = extraConfig.maxOutputTokens;
          }
          if (extraConfig?.responseMimeType === 'application/json') {
            payload.response_format = { type: 'json_object' };
          }

          const bucketParams: AIQuotaBucketParams = {
            keyMode: 'custom',
            providerId,
            ...(apiKey ? { apiKey } : {}),
            ...(providerId === 'custom' && customBaseUrl ? { customBaseUrl } : {}),
          };

          const response = await fetch(targetChatUrl, {
            method: 'POST',
            headers,
            signal: providerController.signal,
            body: JSON.stringify(payload),
          });

          const rateLimit = extractRateLimitFromHeaders(response.headers);

          if (!response.ok) {
            if (response.status === 429) {
              recordAIQuotaRateLimit({
                ...bucketParams,
                retryAfterSeconds: rateLimit?.retryAfterSeconds,
                resetAt: rateLimit?.resetAt,
                modelUsed: candidateModel,
                tier: activeTier,
              });
            }
            const errBody = await response.json().catch(() => null);
            const errMsg =
              errBody?.error?.message ||
              errBody?.message ||
              `Erro no provedor ${config.name} (HTTP ${response.status})`;
            const err = new ProviderRequestError(errMsg, response.status, errBody?.error?.code);
            // Auth error (401/403) won't be fixed by trying another model on the same key
            if (response.status === 401 || response.status === 403 || !hasNextCandidate) {
              throw err;
            }
            console.warn(
              `[aiRouter] Model ${candidateModel} on ${providerId} returned ${response.status}, trying next ranked model.`
            );
            lastError = err;
            continue;
          }

          let hasFreshHeaders = false;
          if (rateLimit) {
            recordAIQuotaHeaders({
              ...bucketParams,
              rateLimit,
              modelUsed: candidateModel,
            });
            hasFreshHeaders = true;
          }

          const reader = response.body?.getReader();
          if (!reader) {
            throw new ProviderRequestError('Stream vazio do provedor.', 502);
          }

          yield {
            text: '',
            meta: {
              provider: providerId,
              modelUsed: candidateModel,
              tierUsed: activeTier,
              discoveredFromApi: resolved.discoveredFromApi,
              isFallback: isFallbackProvider || mIdx > 0,
            },
          };

          const decoder = new TextDecoder();
          let buffer = '';
          let streamedChars = 0;
          let exactUsage:
            | { promptTokens: number; outputTokens: number; totalTokens: number }
            | undefined;

          try {
            while (true) {
              const { done, value } = await reader.read();
              resetChunkTimeout();
              if (done) break;

              buffer += decoder.decode(value, { stream: true });
              const lines = buffer.split('\n');
              buffer = lines.pop() || '';

              for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed || trimmed === 'data: [DONE]') continue;

                if (trimmed.startsWith('data: ')) {
                  try {
                    const data = JSON.parse(trimmed.slice(6));
                    const usageObj = data.usage || data.x_groq?.usage;
                    if (usageObj && typeof usageObj === 'object') {
                      const promptTokens = Math.max(0, Number(usageObj.prompt_tokens || 0) || 0);
                      const outputTokens = Math.max(0, Number(usageObj.completion_tokens || 0) || 0);
                      const totalTokens =
                        Math.max(0, Number(usageObj.total_tokens || 0) || 0) ||
                        promptTokens + outputTokens;
                      if (totalTokens > 0) {
                        exactUsage = { promptTokens, outputTokens, totalTokens };
                      }
                    }
                    const chunk = data.choices?.[0]?.delta?.content;
                    if (chunk) {
                      streamedChars += chunk.length;
                      yield { text: chunk };
                    }
                  } catch {
                    // Ignore incomplete chunks
                  }
                }
              }
            }
          } finally {
            if (exactUsage && exactUsage.totalTokens > 0) {
              recordAIQuotaUsage({
                ...bucketParams,
                ...exactUsage,
                modelUsed: candidateModel,
                tier: activeTier,
                hasFreshHeaders,
              });
            } else if (streamedChars > 0) {
              recordAIQuotaUsage({
                ...bucketParams,
                promptTokens:
                  estimateMessagesTokens(optimizedMessages) +
                  estimateTokens(systemInstruction || ''),
                outputTokens: Math.ceil(streamedChars / 4),
                modelUsed: candidateModel,
                tier: activeTier,
                hasFreshHeaders,
              });
            }
            try {
              reader.releaseLock();
            } catch {}
          }

          return;
        } catch (candidateErr: any) {
          if (signal?.aborted) throw candidateErr;
          if (
            !hasNextCandidate ||
            candidateErr?.status === 401 ||
            candidateErr?.status === 403
          ) {
            throw candidateErr;
          }
          lastError = candidateErr;
        }
      }
    } catch (error: any) {
      if (signal?.aborted) throw error;
      lastError = error;
      console.warn(`Provider ${providerId} error:`, error);
    } finally {
      if (chunkTimeoutId) clearTimeout(chunkTimeoutId);
      if (signal) signal.removeEventListener('abort', abortListener);
    }
  }

  if (lastError instanceof Error) {
    throw lastError;
  }
  throw new Error(
    'Todos os provedores de IA falharam ou nenhuma chave de API válida está disponível.'
  );
}
