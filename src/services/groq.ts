/**
 * Service to handle Groq API interactions (Llama 3 8B/70B & Whisper).
 */

import { getGroqApiKey as getSecureGroqApiKey } from '../utils/secureEnv';

export class GroqError extends Error {
  code?: string;
  status?: number;
  
  constructor(message: string, code?: string, status?: number) {
    super(message);
    this.name = 'GroqError';
    this.code = code;
    this.status = status;
  }
}

export function getGroqApiKey(): string {
  return getSecureGroqApiKey();
}

export interface ChatMessage {
  role: 'user' | 'model' | 'assistant' | 'system';
  text: string;
}

export class GroqService {
  /**
   * Calls the Groq Chat Completion API and yields response chunks.
   */
  static async *callGroq(
    messages: any[],
    systemInstruction?: string,
    modelName: string = 'llama-3.1-8b-instant'
  ): AsyncGenerator<{ text: string }, void, unknown> {
    const apiKey = getGroqApiKey();
    if (!apiKey) {
      throw new GroqError("Chave de API do Groq não configurada.");
    }

    const payloadMessages: { role: string; content: string }[] = [];
    if (systemInstruction) {
      payloadMessages.push({ role: 'system', content: systemInstruction });
    }

    for (const msg of messages) {
      const isAssistant = msg.role === 'model' || msg.role === 'assistant';
      const role = isAssistant ? 'assistant' : 'user';
      let content = '';
      if (typeof msg.text === 'string') {
        content = msg.text;
      } else if (msg.content) {
        content = msg.content;
      } else if (Array.isArray(msg.parts)) {
        content = msg.parts.map((p: any) => p.text || '').join('\n');
      } else if (typeof msg === 'string') {
        content = msg;
      }
      if (content.trim()) {
        payloadMessages.push({ role, content });
      }
    }

    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: modelName,
        messages: payloadMessages,
        temperature: 0.7,
        stream: true,
      }),
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      const msg = errData?.error?.message || errData?.message || `Erro da API Groq (${res.status})`;
      throw new GroqError(msg, errData?.error?.code, res.status);
    }

    const reader = res.body?.getReader();
    if (!reader) {
      throw new GroqError('Não foi possível inicializar o fluxo de resposta.');
    }

    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data: ') || trimmed === 'data: [DONE]') continue;

        const jsonStr = trimmed.slice(6).trim();
        try {
          const parsed = JSON.parse(jsonStr);
          const text = parsed.choices?.[0]?.delta?.content || '';
          if (text) {
            yield { text };
          }
        } catch (e) {
          // ignore parsing error of incomplete chunk
        }
      }
    }
  }

  /**
   * Transcribes audio using Groq Whisper.
   */
  static async transcribeAudio(base64Data: string, mimeType: string): Promise<string> {
    const apiKey = getGroqApiKey();
    if (!apiKey) {
      throw new GroqError("Chave de API do Groq não configurada de forma segura.");
    }

    // Convert base64 to Blob
    const byteCharacters = atob(base64Data);
    const byteNumbers = new Array(byteCharacters.length);
    for (let i = 0; i < byteCharacters.length; i++) {
      byteNumbers[i] = byteCharacters.charCodeAt(i);
    }
    const byteArray = new Uint8Array(byteNumbers);
    const blob = new Blob([byteArray], { type: mimeType || 'audio/wav' });

    // Determine file extension
    let extension = 'wav';
    if (mimeType.includes('mp3')) extension = 'mp3';
    else if (mimeType.includes('m4a')) extension = 'm4a';
    else if (mimeType.includes('ogg')) extension = 'ogg';
    else if (mimeType.includes('mpeg')) extension = 'mp3';
    else if (mimeType.includes('webm')) extension = 'webm';

    const file = new File([blob], `input.${extension}`, { type: mimeType || 'audio/wav' });

    const formData = new FormData();
    formData.append('file', file);
    formData.append('model', 'whisper-large-v3');

    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
      },
      body: formData,
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      const msg = errData?.error?.message || errData?.message || `Erro de transcrição Groq (${res.status})`;
      throw new GroqError(msg, errData?.error?.code, res.status);
    }

    const data = await res.json();
    return data.text || '';
  }
}

// Keep the existing exported functions for legacy or other components
export async function* generateContentStream(
  model: string,
  contents: any,
  config?: any
): AsyncGenerator<any, void, unknown> {
  const apiKey = getGroqApiKey();
  if (!apiKey) {
    throw new GroqError("Chave de API do Groq não configurada.");
  }

  const groqModel = model.includes('groq') ? model.replace('groq-', '') : 'llama-3.1-8b-instant';

  // Format contents to OpenAI role/content schema
  const messages: { role: string; content: string }[] = [];
  if (config?.systemInstruction) {
    messages.push({ role: 'system', content: config.systemInstruction });
  }

  if (Array.isArray(contents)) {
    for (const msg of contents) {
      const role = msg.role === 'model' || msg.role === 'assistant' ? 'assistant' : 'user';
      let content = '';
      if (Array.isArray(msg.parts)) {
        content = msg.parts.map((p: any) => p.text || '').join('\n');
      } else if (msg.text) {
        content = msg.text;
      }
      if (content.trim()) {
        messages.push({ role, content });
      }
    }
  } else if (typeof contents === 'string') {
    messages.push({ role: 'user', content: contents });
  }

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: groqModel,
      messages,
      temperature: config?.temperature ?? 0.7,
      max_tokens: config?.maxOutputTokens ?? 1024,
      stream: true,
    }),
  });

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    const msg = errData?.error?.message || errData?.message || `Erro da API Groq (${res.status})`;
    throw new GroqError(msg, errData?.error?.code, res.status);
  }

  const reader = res.body?.getReader();
  if (!reader) {
    throw new GroqError('Não foi possível inicializar o fluxo de resposta.');
  }

  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data: ') || trimmed === 'data: [DONE]') continue;
      
      const jsonStr = trimmed.slice(6).trim();
      try {
        const parsed = JSON.parse(jsonStr);
        const text = parsed.choices?.[0]?.delta?.content || '';
        if (text) {
          yield { text };
        }
      } catch (e) {
        // ignore parsing error Of incomplete chunk
      }
    }
  }
}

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
