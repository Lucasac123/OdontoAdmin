import { CreateWebWorkerMLCEngine, InitProgressReport, WebWorkerMLCEngine } from "@mlc-ai/web-llm";

// Path to the locally bundled Gemma 4 E2B model (served from /models/gemma-4-e2b)
const LOCAL_MODEL_PATH = "/models/gemma-4-e2b";

export const GEMMA4_E2B_MODEL_ID = LOCAL_MODEL_PATH; // Web-LLM will resolve relative URL

class Gemma4E2BService {
  private engine: WebWorkerMLCEngine | null = null;
  private isInitializing = false;
  private initProgressCallback: ((report: InitProgressReport) => void) | null = null;

  setInitProgressCallback(callback: (report: InitProgressReport) => void) {
    this.initProgressCallback = callback;
  }

  async initializeEngine(): Promise<WebWorkerMLCEngine> {
    if (this.engine) return this.engine;
    if (this.isInitializing) {
      while (this.isInitializing) {
        await new Promise((r) => setTimeout(r, 200));
      }
      if (this.engine) return this.engine;
      throw new Error("Failed to initialize Gemma 4 E2B engine.");
    }
    this.isInitializing = true;
    try {
      const worker = new Worker(
        new URL('./webLlmWorker.ts', import.meta.url),
        { type: 'module' }
      );
      this.engine = await CreateWebWorkerMLCEngine(worker, GEMMA4_E2B_MODEL_ID, {
        initProgressCallback: (report) => {
          if (this.initProgressCallback) this.initProgressCallback(report);
        },
        // optional: you can specify a local model URL prefix if needed
        // loadProgressCallback: ...
      });
      return this.engine;
    } finally {
      this.isInitializing = false;
    }
  }

  async generateResponse(prompt: string, systemInstruction?: string, history: { role: string; text: string }[] = []): Promise<string> {
    const engine = await this.initializeEngine();
    const messages: any[] = [];
    let isFirstUser = true;
    for (const msg of history) {
      if (msg.role === "model") {
        const text = msg.text.replace(/^\*\((.*?)\)\*\n\n/, "");
        messages.push({ role: "assistant", content: text });
      } else if (msg.role === "user") {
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

    const reply = await engine.chat.completions.create({
      messages,
      temperature: 0.7,
      max_tokens: 1024,
    });
    if (!reply || !reply.choices || reply.choices.length === 0) {
      throw new Error("Empty response from Gemma 4 E2B model.");
    }
    return reply.choices[0].message.content || "";
  }

  isReady(): boolean { return this.engine !== null; }
}

export const gemma4E2BService = new Gemma4E2BService();
