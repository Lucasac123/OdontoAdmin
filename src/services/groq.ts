/**
 * Service to handle Groq API interactions (Llama 3 8B/70B).
 */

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
  return localStorage.getItem('odontoadmin_groq_api_key') || '';
}

function parseGroqContents(contents: any, systemInstruction?: string): { role: string, content: string }[] {
  const messages: { role: string, content: string }[] = [];
  
  if (systemInstruction) {
    messages.push({ role: 'system', content: systemInstruction });
  }

  if (typeof contents === 'string') {
    messages.push({ role: 'user', content: contents });
    return messages;
  }

  if (Array.isArray(contents)) {
    for (const msg of contents) {
      const role = msg.role === 'model' ? 'assistant' : 'user';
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
  }

  return messages;
}

export async function* generateContentStream(
  model: string,
  contents: any,
  config?: any
): AsyncGenerator<any, void, unknown> {
  const apiKey = getGroqApiKey();
  if (!apiKey) {
    throw new GroqError("Chave de API do Groq não configurada.");
  }

  // Use llama-3.3-70b-versatile as default fast model if not specified
  const groqModel = model.includes('groq') ? model.replace('groq-', '') : 'llama-3.3-70b-versatile';

  const messages = parseGroqContents(contents, config?.systemInstruction);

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
