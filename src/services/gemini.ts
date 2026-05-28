import { webLlmService } from './webLlm';

export function getCustomApiKey(): string {
  return '';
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

function parseGeminiContents(contents: any): {
  prompt: string;
  systemInstruction?: string;
  history: { role: 'user' | 'model'; text: string }[];
} {
  let prompt = '';
  let systemInstruction: string | undefined = undefined;
  const history: { role: 'user' | 'model'; text: string }[] = [];

  if (typeof contents === 'string') {
    prompt = contents;
    return { prompt, history };
  }

  if (Array.isArray(contents)) {
    const hasRoles = contents.some(c => c.role !== undefined);

    if (!hasRoles) {
      const textParts: string[] = [];
      for (const part of contents) {
        if (typeof part === 'string') {
          textParts.push(part);
        } else if (part.text) {
          textParts.push(part.text);
        } else if (part.inlineData) {
          textParts.push("\n[Nota: Imagem anexada - Operando em modo offline local]");
        }
      }
      prompt = textParts.join('\n');
      return { prompt, history };
    }

    const historyEntries = contents.slice(0, -1);
    const lastMsg = contents[contents.length - 1];

    for (const entry of historyEntries) {
      const role = entry.role === 'model' ? 'model' : 'user';
      const textParts: string[] = [];
      if (Array.isArray(entry.parts)) {
        for (const p of entry.parts) {
          if (p.text) textParts.push(p.text);
        }
      }
      history.push({ role, text: textParts.join('\n') });
    }

    const lastParts: string[] = [];
    if (lastMsg && Array.isArray(lastMsg.parts)) {
      for (const p of lastMsg.parts) {
        if (p.text) {
          let textVal = p.text;
          const systemMarker = "ESTRUTURA CLÍNICA DE ASSISTÊNCIA:\n";
          if (textVal.includes(systemMarker)) {
            const parts = textVal.split("\n\nDÚVIDA DO DENTISTA: ");
            if (parts.length > 1) {
              systemInstruction = parts[0].replace("ESTRUTURA CLÍNICA DE ASSISTÊNCIA:\n", "");
              textVal = parts[1];
            } else {
              systemInstruction = textVal;
              textVal = "Analise o contexto.";
            }
          }
          lastParts.push(textVal);
        } else if (p.inlineData) {
          lastParts.push("\n[Nota: Imagem anexada]");
        }
      }
    }
    prompt = lastParts.join('\n');
  }

  return { prompt, systemInstruction, history };
}

export async function generateContent(
  model: string,
  contents: any,
  config?: any
): Promise<{ text: string }> {
  try {
    const { prompt, systemInstruction, history } = parseGeminiContents(contents);
    const text = await webLlmService.generateResponse(prompt, systemInstruction, history);
    return { text };
  } catch (e: any) {
    throw new GeminiError(e.message || "Erro na geração local Gemma 4 E2B");
  }
}

export async function* generateContentStream(
  model: string,
  contents: any,
  config?: any
): AsyncGenerator<any, void, unknown> {
  try {
    const { prompt, systemInstruction, history } = parseGeminiContents(contents);
    const stream = webLlmService.generateResponseStream(prompt, systemInstruction, history);
    
    for await (const chunk of stream) {
      yield { text: chunk.text };
    }
  } catch (e: any) {
    throw new GeminiError(e.message || "Erro no fluxo de geração local Gemma 4 E2B");
  }
}
