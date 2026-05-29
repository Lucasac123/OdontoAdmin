import { CreateWebWorkerMLCEngine, WebWorkerMLCEngine, InitProgressReport } from "@mlc-ai/web-llm";

// Utilizando o modelo otimizado para WebGPU que atua como o Gemma-4-E2B-it no ambiente web/PWA
export const GEMMA_MODEL_ID = "gemma-2-2b-it-q4f32_1-MLC";

class WebLlmService {
  private engine: WebWorkerMLCEngine | null = null;
  private isInitializing = false;
  private initProgressCallback: ((report: InitProgressReport) => void) | null = null;

  async checkHardwareCompatibility(): Promise<{ compatible: boolean; reason?: string }> {
    if (!navigator.gpu) {
      return { compatible: false, reason: "WebGPU não é suportado neste navegador ou dispositivo." };
    }
    
    try {
      const adapter = await navigator.gpu.requestAdapter();
      if (!adapter) {
        return { compatible: false, reason: "O navegador bloqueou o acesso à GPU (WebGPU). Tente atualizar o Chrome ou ativar 'WebGPU' em chrome://flags." };
      }
      return { compatible: true };
    } catch (e) {
      return { compatible: false, reason: "Erro ao acessar a GPU via navegador. Verifique se o WebGPU está ativado." };
    }
  }

  setInitProgressCallback(callback: (report: InitProgressReport) => void) {
    this.initProgressCallback = callback;
  }

  async initializeEngine(): Promise<WebWorkerMLCEngine> {
    if (this.engine) return this.engine;
    if (this.isInitializing) {
      // Wait for initialization to finish
      while (this.isInitializing) {
        await new Promise(resolve => setTimeout(resolve, 500));
      }
      if (this.engine) return this.engine;
      throw new Error("Falha na inicialização do motor WebLLM.");
    }

    this.isInitializing = true;
    try {
      const hw = await this.checkHardwareCompatibility();
      if (!hw.compatible) {
        throw new Error(hw.reason || "Dispositivo não compatível com WebGPU.");
      }

      const worker = new Worker(
        new URL('./webLlmWorker.ts', import.meta.url),
        { type: 'module' }
      );

      this.engine = await CreateWebWorkerMLCEngine(
        worker,
        GEMMA_MODEL_ID,
        {
          initProgressCallback: (report) => {
            if (this.initProgressCallback) {
              this.initProgressCallback(report);
            }
          }
        }
      );
      return this.engine;
    } finally {
      this.isInitializing = false;
    }
  }

  async generateResponse(
    prompt: string, 
    systemInstruction?: string,
    history: { role: string, text: string }[] = []
  ): Promise<string> {
    const hw = await this.checkHardwareCompatibility();
    if (!hw.compatible) {
      console.warn("WebGPU indisponível, usando IA externa (Gemini 2.5 Flash) como fallback.");
      const { generateContent } = await import('./gemini');
      const contents = history.map(h => ({ role: h.role === 'model' ? 'model' : 'user', parts: [{text: h.text}] }));
      if (systemInstruction) {
         contents.push({ role: 'user', parts: [{text: `ESTRUTURA CLÍNICA DE ASSISTÊNCIA:\n${systemInstruction}\n\nDÚVIDA DO DENTISTA: ${prompt}`}] });
      } else {
         contents.push({ role: 'user', parts: [{text: prompt}] });
      }
      const res = await generateContent('gemini-2.5-flash', contents);
      return res.text;
    }

    if (!this.engine) {
      await this.initializeEngine();
    }

    try {
      const messages: any[] = [];
      let isFirstUser = true;

      for (const msg of history) {
        if (msg.role === 'model') {
          // Remove internal system markers from previous responses
          const text = msg.text.replace(/^\*\(.*?\)\*\n\n/, '');
          messages.push({ role: "assistant", content: text });
        } else if (msg.role === 'user') {
          let content = msg.text;
          if (isFirstUser && systemInstruction) {
            content = `${systemInstruction}\n\n${content}`;
            isFirstUser = false;
          }
          messages.push({ role: "user", content });
        }
      }

      let currentPrompt = prompt;
      if (isFirstUser && systemInstruction) {
          currentPrompt = `${systemInstruction}\n\n${prompt}`;
      }
      messages.push({ role: "user", content: currentPrompt });

      const reply = await this.engine!.chat.completions.create({
        messages: messages,
        temperature: 0.7,
        max_tokens: 1024
      });

      if (!reply || !reply.choices || reply.choices.length === 0) {
        throw new Error("Resposta vazia do modelo local.");
      }

      return reply.choices[0].message.content || "";
    } catch (e: any) {
      console.error("WebLLM generation error:", e);
      throw new Error("Erro na geração de resposta local: " + (e.message || "Desconhecido"));
    }
  }

  async *generateResponseStream(
    prompt: string,
    systemInstruction?: string,
    history: { role: string, text: string }[] = []
  ): AsyncGenerator<{ text: string }, void, unknown> {
    const hw = await this.checkHardwareCompatibility();
    if (!hw.compatible) {
      console.warn("WebGPU indisponível, usando IA externa (Gemini 2.5 Flash) como fallback no streaming.");
      const { generateContentStream: streamGemini } = await import('./gemini');
      const contents = history.map(h => ({ role: h.role === 'model' ? 'model' : 'user', parts: [{text: h.text}] }));
      if (systemInstruction) {
         contents.push({ role: 'user', parts: [{text: `ESTRUTURA CLÍNICA DE ASSISTÊNCIA:\n${systemInstruction}\n\nDÚVIDA DO DENTISTA: ${prompt}`}] });
      } else {
         contents.push({ role: 'user', parts: [{text: prompt}] });
      }
      
      const stream = streamGemini('gemini-2.5-flash', contents);
      for await (const chunk of stream) {
        if (chunk.text) {
          yield { text: chunk.text };
        }
      }
      return;
    }

    if (!this.engine) {
      await this.initializeEngine();
    }

    try {
      const messages: any[] = [];
      let isFirstUser = true;

      for (const msg of history) {
        if (msg.role === 'model') {
          const text = msg.text.replace(/^\*\(.*?\)\*\n\n/, '');
          messages.push({ role: "assistant", content: text });
        } else if (msg.role === 'user') {
          let content = msg.text;
          if (isFirstUser && systemInstruction) {
            content = `${systemInstruction}\n\n${content}`;
            isFirstUser = false;
          }
          messages.push({ role: "user", content });
        }
      }

      let currentPrompt = prompt;
      if (isFirstUser && systemInstruction) {
          currentPrompt = `${systemInstruction}\n\n${prompt}`;
      }
      messages.push({ role: "user", content: currentPrompt });

      const replyStream = await this.engine!.chat.completions.create({
        messages: messages,
        temperature: 0.7,
        max_tokens: 1024,
        stream: true
      });

      for await (const chunk of replyStream) {
        const text = chunk.choices[0]?.delta?.content || "";
        if (text) {
          yield { text };
        }
      }
    } catch (e: any) {
      console.error("WebLLM streaming generation error:", e);
      throw new Error("Erro na geração de resposta local: " + (e.message || "Desconhecido"));
    }
  }

  isReady(): boolean {
    return this.engine !== null;
  }
}

export const webLlmService = new WebLlmService();
