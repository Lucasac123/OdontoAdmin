/**
 * Service to handle all Gemini AI interactions.
 * It proxies all calls through the backend `/api/gemini` endpoint
 * and appends the custom API key from localStorage if present.
 */

// Retrieve custom API key from localStorage
export function getCustomApiKey(): string {
  return localStorage.getItem('odontoadmin_custom_gemini_api_key') || '';
}

// Custom error class for Gemini operations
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

/**
 * Resolves the backend server API URL dynamically for all deployment environments.
 * It detects if the app is running in a mobile Capacitor webview container and
 * delegates relative fetch routes to the correct hosted backend.
 */
export function getApiUrl(path: string): string {
  if (typeof window === 'undefined') return path;
  
  const isCapacitor = window.location.protocol === 'capacitor:' || 
                      (window.location.hostname === 'localhost' && !window.location.port && /android|iphone|ipad/i.test(navigator.userAgent));
  
  if (isCapacitor) {
    const savedOrigin = localStorage.getItem('odontoadmin_server_origin');
    if (savedOrigin) {
      return `${savedOrigin.replace(/\/$/, '')}${path}`;
    }
    // Fallback default dev/prod Cloud Run environment host
    return `https://ais-dev-lk7thysw5ywefzdqe6bhnz-134581723884.us-east5.run.app${path}`;
  }
  
  return path;
}

/**
 * Generate content using streaming and compile the complete result.
 * Ideal drop-in replacement for non-streaming ai.models.generateContent.
 * 
 * @param model Gemini model to use (e.g. 'gemini-2.5-flash')
 * @param contents Request contents (array of parts/inlineData or prompt string)
 * @param config Optional configuration like responseMimeType or responseSchema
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
 * Streams content directly from Google AI Studio REST streaming endpoint to bypass
 * CORS and serverless timeouts under Vercel/Capacitor when a custom key is entered.
 */
async function* streamDirectFromGoogle(
  model: string,
  contents: any,
  config?: any,
  apiKey?: string
): AsyncGenerator<any, void, unknown> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?key=${apiKey}&alt=sse`;
  
  // Standardize REST body structure matching Google API
  const body: any = {
    contents: Array.isArray(contents) 
      ? contents.map(c => {
          if (c.role && c.parts) {
            return {
              role: c.role === 'model' ? 'model' : 'user',
              parts: c.parts.map((p: any) => p.inlineData ? p : { text: p.text || String(p) })
            };
          }
          return { parts: [{ text: c.text || String(c) }] };
        })
      : [{ parts: [{ text: String(contents) }] }]
  };
  
  if (config) {
    body.generationConfig = {
      temperature: config.temperature,
      topK: config.topK,
      topP: config.topP,
      maxOutputTokens: config.maxOutputTokens,
      responseMimeType: config.responseMimeType,
      responseSchema: config.responseSchema,
    };
    if (config.tools) {
      body.tools = config.tools;
    }
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    const msg = errData?.error?.message || errData?.message || `Erro da API Google (${res.status})`;
    throw new GeminiError(msg, errData?.error?.code, res.status);
  }

  const reader = res.body?.getReader();
  if (!reader) {
    throw new GeminiError('Não foi possível inicializar o leitor de fluxo de resposta (body vazio).');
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
      if (!trimmed.startsWith('data:')) continue;
      
      const jsonStr = trimmed.slice(5).trim();
      try {
        const parsed = JSON.parse(jsonStr);
        const text = parsed.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const functionCalls = parsed.candidates?.[0]?.content?.parts?.[0]?.functionCalls;
        
        yield {
          text,
          candidates: parsed.candidates,
          functionCalls
        };
      } catch (e) {
        // ignore parsing error Of incomplete chunk
      }
    }
  }
}

/**
 * Streams content chunk-by-chunk using the server-side endpoint /api/gemini.
 * 
 * @param model Gemini model to use (e.g. 'gemini-2.5-flash')
 * @param contents Request contents
 * @param config Optional configuration
 */
export async function* generateContentStream(
  model: string,
  contents: any,
  config?: any
): AsyncGenerator<any, void, unknown> {
  // Normalize model ID if needed
  let normalizedModel = model;
  if (model === 'gemini-3-flash-preview' || model === 'gemini-3.1-pro-preview') {
    normalizedModel = 'gemini-2.5-flash';
  }

  const customKey = getCustomApiKey();
  
  // If custom API key is input, run direct client streaming bypassing backend limitations
  if (customKey && customKey.trim() !== '') {
    yield* streamDirectFromGoogle(normalizedModel, contents, config, customKey);
    return;
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  const res = await fetch(getApiUrl('/api/gemini'), {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: normalizedModel,
      contents,
      config,
    }),
  });

  if (!res.ok) {
    let errData: any;
    try {
      errData = await res.json();
    } catch (e) {
      throw new GeminiError(`HTTP ${res.status}: ${res.statusText}`, undefined, res.status);
    }
    
    const errorMsg = errData?.error?.message || errData?.message || `Erro do servidor (Status ${res.status})`;
    const errorCode = errData?.error?.code || errData?.code;
    throw new GeminiError(errorMsg, errorCode, res.status);
  }

  const reader = res.body?.getReader();
  if (!reader) {
    throw new GeminiError('Não foi possível inicializar o leitor de fluxo de resposta (body vazio).');
  }

  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      if (buffer.trim()) {
        try {
          yield JSON.parse(buffer);
        } catch (e) {
          // ignore parsing error of incomplete final chunk
        }
      }
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      if (line.trim() === '') continue;
      try {
        yield JSON.parse(line);
      } catch (e) {
        console.error('Erro ao analisar chunk da resposta:', line);
      }
    }
  }
}
