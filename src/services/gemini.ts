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

export function getApiUrl(path: string): string {
  if (typeof window === 'undefined') return path;
  
  const isCapacitor = window.location.protocol === 'capacitor:' || 
                      (window.location.hostname === 'localhost' && !window.location.port && /android|iphone|ipad/i.test(navigator.userAgent));
  
  if (isCapacitor) {
    const savedOrigin = localStorage.getItem('odontoadmin_server_origin');
    if (savedOrigin) {
      return `${savedOrigin.replace(/\/$/, '')}${path}`;
    }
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
 * Streams content chunk-by-chunk using the server-side endpoint /api/gemini.
 * 
 * @param model Gemini model to use (e.g. 'gemini-2.5-flash')
 * @param contents Request contents
 * @param config Optional configuration
 */
export async function* generateContentStream(
  model: string,
  contents: any,
  config?: any,
  signal?: AbortSignal
): AsyncGenerator<any, void, unknown> {
  // Normalize model ID — remap only truly invalid/fictional preview names
  let normalizedModel = model;
  if (model === 'gemini-3-flash-preview') {
    normalizedModel = 'gemini-2.5-flash';
  } else if (model === 'gemini-3.1-pro-preview') {
    normalizedModel = 'gemini-2.5-pro';
  }

  const customKey = getCustomApiKey();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  
  if (customKey) {
    headers['x-gemini-api-key'] = customKey;
  }

  const res = await fetch(getApiUrl('/api/gemini'), {
    method: 'POST',
    headers,
    signal,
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
      const trimmed = line.trim();
      if (!trimmed || trimmed === 'data: [DONE]' || trimmed === '[DONE]') continue;
      const jsonStr = trimmed.startsWith('data: ') ? trimmed.slice(6) : trimmed;
      try {
        yield JSON.parse(jsonStr);
      } catch (e) {
        // Ignore malformed chunks or non-json lines
      }
    }
  }
}
