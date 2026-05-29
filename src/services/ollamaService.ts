import axios from 'axios';

/**
 * Simple wrapper around Ollama's HTTP API.
 * Expects Ollama server to be running locally on port 11434.
 */
export interface OllamaChatRequest {
  model: string; // model identifier e.g., "gemma:4b-it"
  messages: { role: string; content: string }[]; // OpenAI‑compatible messages
  stream?: boolean;
}

export interface OllamaChatResponse {
  model: string;
  created_at: string;
  message: { role: string; content: string };
  done: boolean;
}

export class OllamaService {
  private baseUrl: string;
  private model: string;

  constructor(model: string, baseUrl: string = 'http://localhost:11434') {
    this.model = model;
    this.baseUrl = baseUrl;
  }

  /**
   * Send a chat completion request to Ollama.
   */
  async generate(request: OllamaChatRequest): Promise<OllamaChatResponse> {
    const payload = {
      model: this.model,
      messages: request.messages,
      stream: false,
    };
    const response = await axios.post<OllamaChatResponse>(
      `${this.baseUrl}/api/chat`,
      payload,
      { headers: { 'Content-Type': 'application/json' } }
    );
    return response.data;
  }

  /**
   * Stream generation – yields each partial message.
   */
  async *stream(request: OllamaChatRequest): AsyncGenerator<string, void, unknown> {
    const payload = {
      model: this.model,
      messages: request.messages,
      stream: true,
    };
    const response = await axios.post(`${this.baseUrl}/api/chat`, payload, {
      responseType: 'stream',
      headers: { 'Content-Type': 'application/json' },
    });
    const reader = response.data.getReader();
    const decoder = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = decoder.decode(value);
      // Ollama streams JSON lines; parse each line.
      for (const line of chunk.split('\n')) {
        if (!line.trim()) continue;
        try {
          const data = JSON.parse(line);
          if (data.message?.content) yield data.message.content;
        } catch (_) {
          // ignore malformed lines
        }
      }
    }
  }
}

// Export a singleton configured via environment variable
export const ollamaService = new OllamaService(
  import.meta.env.VITE_OLLAMA_MODEL || 'gemma:4b-it'
);
