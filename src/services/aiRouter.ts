export interface AIProviderConfig {
  id: string;
  name: string;
  apiKey: string;
  baseUrl?: string;
  defaultModel: string;
}

export const PROVIDERS: Record<string, AIProviderConfig> = {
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

export async function* generateContentRouterStream(
  providersPriority: string[],
  apiKeys: Record<string, string>,
  messages: any[],
  systemInstruction?: string,
  signal?: AbortSignal
): AsyncGenerator<{ text: string }, void, unknown> {
  // Try each provider in order
  for (const providerId of providersPriority) {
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
        chunkTimeoutId = setTimeout(() => providerController.abort(), 15000); // 15s stall timeout
      };

      try {
        if (providerId === 'gemini') {
          // We will pass Gemini through its own implementation if requested
          const { generateContentStream } = await import('./gemini');
          let geminiModel = 'gemini-2.5-flash';
          if (apiKeys['geminiModel']) geminiModel = apiKeys['geminiModel'];
          
          const geminiStream = generateContentStream(geminiModel, messages, { systemInstruction }, providerController.signal);
          
          resetChunkTimeout();
          for await (const chunk of geminiStream) {
            resetChunkTimeout();
            yield chunk;
          }
          return; // Success, exit generator
        }

        // Format messages for OpenAI compatibility
        const formattedMessages = [];
        if (systemInstruction) {
          formattedMessages.push({ role: 'system', content: systemInstruction });
        }
        
        for (const msg of messages) {
          if (msg.role === 'model') {
            formattedMessages.push({ role: 'assistant', content: msg.parts[0].text });
          } else {
            // Handle image parts for models that support it
            const content: any[] = [];
            for (const part of msg.parts) {
              if (part.text) {
                content.push({ type: 'text', text: part.text });
              } else if (part.inlineData && (providerId === 'openai' || providerId === 'anthropic')) { 
                content.push({
                  type: 'image_url',
                  image_url: { url: `data:${part.inlineData.mimeType};base64,${part.inlineData.data}` }
                });
              }
            }
            // Simplify to text if no images or not supported
            if (content.length === 1 && content[0].type === 'text') {
              formattedMessages.push({ role: 'user', content: content[0].text });
            } else if (content.length > 0) {
              formattedMessages.push({ role: 'user', content: providerId === 'openai' ? content : content[0].text });
            }
          }
        }

        if (providerId === 'anthropic') {
          throw new Error('Anthropic direct API not fully implemented yet in router');
        }

        resetChunkTimeout();
        // OpenAI compatible streaming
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
          continue; // Fallback to next provider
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
                // Ignore parse errors on incomplete chunks
              }
            }
          }
        }
        
        return; // Success, exit generator

      } catch (error: any) {
        if (signal?.aborted) throw error; // User actually aborted
        console.warn(`Provider ${providerId} threw error/stalled:`, error);
        // Continue to fallback
      } finally {
        if (chunkTimeoutId) clearTimeout(chunkTimeoutId);
        if (signal) signal.removeEventListener('abort', abortListener);
      }
    }

  throw new Error('All configured AI providers failed or no API keys are available.');
}
