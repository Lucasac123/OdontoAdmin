import { createChatCompletion } from "@mlc-ai/web-llm";
// Node v18+ provides global fetch; no need to import.

const GROQ_API_KEY = process.env.GROQ_API_KEY || process.env.CUSTOM_GROQ_API_KEY || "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";
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || process.env.CUSTOM_GEMINI_API_KEY;

// Helper to check if Gemma model files exist
function gemmaAvailable(): boolean {
  const modelPath = "public/models"; // folder with model files
  const fs = require("fs");
  return (
    fs.existsSync(`${modelPath}/model.safetensors`) &&
    fs.existsSync(`${modelPath}/config.json`)
  );
}

// Lazy-loaded singleton for Gemma engine
let gemmaEngine: any = null;
async function loadGemma() {
  if (!gemmaEngine) {
    const engine = await createChatCompletion({
      // Adjust model identifier as appropriate for local files
      model: "gemma-2b-it",
      model_path: "public/models",
    });
    gemmaEngine = engine;
  }
  return gemmaEngine;
}

export async function getTextResponse(prompt: string): Promise<string> {
  // Try Gemma locally first
  if (gemmaAvailable()) {
    try {
      const engine = await loadGemma();
      const result = await engine.generate(prompt);
      return result;
    } catch (e) {
      console.warn("Gemma failed, falling back to Groq", e);
    }
  }
  // Groq fallback
  if (GROQ_API_KEY) {
    try {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${GROQ_API_KEY}`,
        },
        body: JSON.stringify({
          model: "mixtral-8x7b-32768",
          messages: [{ role: "user", content: prompt }],
        }),
      });
      const json = await res.json();
      return json.choices?.[0]?.message?.content || "";
    } catch (e) {
      console.warn("Groq failed, falling back to Gemini", e);
    }
  }
  // Final fallback to Gemini (text)
  return getGeminiText(prompt);
}

async function getGeminiText(prompt: string): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-pro:generateContent?key=${GEMINI_API_KEY}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
    }),
  });
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text || "";
}

export async function getAudioResponse(audioBase64: string, transcriptPrompt: string): Promise<string> {
  // Audio processing is delegated to Groq if available; otherwise Gemini (not implemented here)
  if (GROQ_API_KEY) {
    try {
      // Placeholder: actual audio transcription requires multipart/form-data handling
      // This is a stub to illustrate fallback flow.
      // In a real implementation you would send the audio to Groq's transcription endpoint.
      return "[Audio transcription via Groq not implemented in demo]";
    } catch (e) {
      console.warn("Groq audio transcription failed, falling back to Gemini", e);
    }
  }
  return "[Audio processing fallback not available]";
}

export async function analyzeImage(imageBase64: string): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-pro-vision:generateContent?key=${GEMINI_API_KEY}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{
        role: "user",
        parts: [{ inlineData: { mimeType: "image/png", data: imageBase64 } }],
      }],
    }),
  });
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text || "";
}
