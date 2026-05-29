export interface InferenceResult {
  text: string;
}

/**
 * Placeholder implementation for Gemma 4 E2B‑IT inference using WebAssembly.
 * The real implementation will load `gemma.wasm` and the model weights at runtime.
 * For now it returns a simple echo of the prompt so the UI continues to work.
 */
export async function generateGemmaResponse(
  prompt: string,
  systemInstruction?: string,
  history?: { role: string; text: string }[]
): Promise<InferenceResult> {
  console.warn('[Gemma] Inference not yet implemented – returning placeholder response');
  // Simple placeholder: just echo the prompt with a prefix.
  const responseText = `[Gemma placeholder] ${prompt}`;
  return { text: responseText };
}

/**
 * Placeholder streaming version – yields a single chunk with the same placeholder text.
 */
export async function* generateGemmaResponseStream(
  prompt: string,
  systemInstruction?: string,
  history?: { role: string; text: string }[]
): AsyncGenerator<{ text: string }, void, unknown> {
  const result = await generateGemmaResponse(prompt, systemInstruction, history);
  yield { text: result.text };
}
