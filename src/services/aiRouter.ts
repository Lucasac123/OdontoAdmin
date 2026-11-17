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
    defaultModel: 'gemini-2.5-flash',
  },
  groq: {
    id: 'groq',
    name: 'Groq',
    apiKey: '',
    baseUrl: 'https://api.groq.com/openai/v1/chat/completions',
    defaultModel: 'llama-3.3-70b-versatile',
  },
  openai: {
    id: 'openai',
    name: 'OpenAI',
    apiKey: '',
    baseUrl: 'https://api.openai.com/v1/chat/completions',
    defaultModel: 'gpt-4o-mini',
  },
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    apiKey: '',
    baseUrl: 'https://api.deepseek.com/v1/chat/completions',
    defaultModel: 'deepseek-chat',
  },
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic',
    apiKey: '',
    baseUrl: 'https://api.anthropic.com/v1/messages',
    defaultModel: 'claude-3-haiku-20240307',
  }
};

/**
 * Estimates token count based on character ratio (approx. 4 characters per token).
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

/**
 * Calculates estimated tokens for a list of conversation turns.
 */
export function estimateMessagesTokens(messages: any[]): number {
  if (!Array.isArray(messages)) return 0;
  let totalChars = 0;
  for (const msg of messages) {
    if (typeof msg.parts === 'string') {
      totalChars += msg.parts.length;
    } else if (Array.isArray(msg.parts)) {
      for (const part of msg.parts) {
        if (part?.text) totalChars += part.text.length;
        if (part?.inlineData) totalChars += 1000; // Visual token approximation
      }
    }
  }
  return Math.ceil(totalChars / 4);
}

/**
 * Prunes message history using a sliding window strategy:
 * 1. Keeps only the last `maxTurns` messages to avoid unbounded token inflation.
 * 2. Strips heavy base64 inlineData from historical turns prior to the latest message,
 *    substituting with a lightweight diagnostic text marker so past visual context is preserved
 *    without sending multi-megabyte payloads repeatedly.
 */
export function pruneMessagesForTokenEfficiency(messages: any[], maxTurns: number = 6): any[] {
  if (!Array.isArray(messages) || messages.length === 0) return [];
  
  const sliced = messages.length > maxTurns ? messages.slice(-maxTurns) : [...messages];
  const lastIndex = sliced.length - 1;

  return sliced.map((msg, idx) => {
    // Keep latest turn inlineData intact
    if (idx === lastIndex) {
      return msg;
    }

    // Strip heavy base64 fields from historical messages
    if (Array.isArray(msg.parts)) {
      const sanitizedParts = msg.parts.map((p: any) => {
        if (p?.inlineData) {
          const mime = p.inlineData.mimeType || 'exame';
          return { text: `[Anexo de ${mime} odontológico enviado na mensagem anterior]` };
        }
        return p;
      });
      return { ...msg, parts: sanitizedParts };
    }
    return msg;
  });
}

export async function* generateContentRouterStream(
  providersPriority: string[],
  apiKeys: Record<string, string>,
  messages: any[],
  systemInstruction?: string,
  signal?: AbortSignal,
  extraConfig?: any
): AsyncGenerator<{ text: string; [key: string]: any }, void, unknown> {
  // Apply token optimization and sliding window pruning to input messages
  const optimizedMessages = pruneMessagesForTokenEfficiency(messages, 6);

  // Track last provider error for actionable reporting
  let lastProviderError: string | null = null;

  // Try each provider in order
  for (const providerId of providersPriority) {
    // 1. Google Gemini via server-side proxy
    if (providerId === 'gemini') {
      const providerController = new AbortController();
      const abortListener = () => providerController.abort();
      if (signal) signal.addEventListener('abort', abortListener);

      let chunkTimeoutId: NodeJS.Timeout | undefined;
      const resetChunkTimeout = () => {
        if (chunkTimeoutId) clearTimeout(chunkTimeoutId);
        chunkTimeoutId = setTimeout(() => providerController.abort(), 45000);
      };

      try {
        const { generateContentStream } = await import('./gemini');
        const geminiModel = apiKeys['geminiModel'] || PROVIDERS.gemini.defaultModel;

        const geminiConfig: any = {};
        if (systemInstruction) geminiConfig.systemInstruction = systemInstruction;
        if (extraConfig?.tools) geminiConfig.tools = extraConfig.tools;

        const geminiStream = generateContentStream(
          geminiModel,
          optimizedMessages,
          Object.keys(geminiConfig).length > 0 ? geminiConfig : undefined,
          providerController.signal
        );

        resetChunkTimeout();
        let yieldedAny = false;
        for await (const chunk of geminiStream) {
          resetChunkTimeout();
          yieldedAny = true;
          yield chunk;
        }
        if (yieldedAny) {
          return; // Success, exit generator
        }
      } catch (geminiError: any) {
        if (signal?.aborted) throw geminiError;
        lastProviderError = geminiError?.message || String(geminiError);
        console.warn('Gemini provider error in router:', geminiError);
      } finally {
        if (chunkTimeoutId) clearTimeout(chunkTimeoutId);
        if (signal) signal.removeEventListener('abort', abortListener);
      }
      continue;
    }

    // 2. Third-party OpenAI-compatible providers (Groq, OpenAI, DeepSeek, etc.)
    const config = PROVIDERS[providerId];
    if (!config) continue;
    
    const apiKey = apiKeys[providerId];
    if (!apiKey) continue;

    const providerController = new AbortController();
    const abortListener = () => providerController.abort();
    if (signal) signal.addEventListener('abort', abortListener);

    let chunkTimeoutId: NodeJS.Timeout | undefined;
    const resetChunkTimeout = () => {
      if (chunkTimeoutId) clearTimeout(chunkTimeoutId);
      chunkTimeoutId = setTimeout(() => providerController.abort(), 15000);
    };

    try {
      if (providerId === 'anthropic') {
        throw new Error('Anthropic direct API not fully implemented yet in router');
      }

      // Format messages for OpenAI compatibility
      const formattedMessages = [];
      if (systemInstruction) {
        formattedMessages.push({ role: 'system', content: systemInstruction });
      }
      
      for (const msg of optimizedMessages) {
        if (msg.role === 'model') {
          formattedMessages.push({ role: 'assistant', content: msg.parts?.[0]?.text || '' });
        } else {
          const content: any[] = [];
          for (const part of (msg.parts || [])) {
            if (part.text) {
              content.push({ type: 'text', text: part.text });
            } else if (part.inlineData && (providerId === 'openai' || providerId === 'anthropic')) { 
              content.push({
                type: 'image_url',
                image_url: { url: `data:${part.inlineData.mimeType};base64,${part.inlineData.data}` }
              });
            }
          }
          if (content.length === 1 && content[0].type === 'text') {
            formattedMessages.push({ role: 'user', content: content[0].text });
          } else if (content.length > 0) {
            formattedMessages.push({ role: 'user', content: providerId === 'openai' ? content : content[0].text });
          }
        }
      }

      resetChunkTimeout();
      const response = await fetch(config.baseUrl!, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        signal: providerController.signal,
        body: JSON.stringify({
          model: config.defaultModel,
          messages: formattedMessages,
          stream: true,
          temperature: 0.3
        })
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.warn(`Provider ${providerId} failed: ${response.status} ${errorText}`);
        continue;
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error('No reader available');

      const decoder = new TextDecoder();
      let buffer = '';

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
              const chunk = data.choices?.[0]?.delta?.content;
              if (chunk) {
                yield { text: chunk };
              }
            } catch (e) {
              // Ignore incomplete chunks
            }
          }
        }
      }
      
      return; // Success, exit generator

    } catch (error: any) {
      if (signal?.aborted) throw error;
      lastProviderError = error?.message || String(error);
      console.warn(`Provider ${providerId} error:`, error);
    } finally {
      if (chunkTimeoutId) clearTimeout(chunkTimeoutId);
      if (signal) signal.removeEventListener('abort', abortListener);
    }
  }

  throw new Error(lastProviderError || 'Todos os provedores de IA falharam ou nenhuma chave de API válida está disponível.');
}
