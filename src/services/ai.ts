import { GoogleGenAI } from "@google/genai";

const getAIClient = () => {
  const apiKey = (
    process.env.GEMINI_API_KEY ||
    process.env.CUSTOM_GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.GOOGLE_GEMINI_API_KEY ||
    process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
    process.env.VITE_GEMINI_API_KEY ||
    process.env.API_KEY ||
    ''
  )
    .replace(/[\r\n\t]+/g, '')
    .trim()
    .replace(/^["'`]+|["'`]+$/g, '')
    .trim();
  return new GoogleGenAI({
    apiKey,
    ...(apiKey.startsWith('AQ.') ? { vertexai: true } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
};

export async function getTextResponse(prompt: string): Promise<string> {
  const ai = getAIClient();
  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash",
    contents: prompt,
  });
  return response.text || "";
}

export async function getAudioResponse(audioBase64: string, prompt?: string): Promise<string> {
  const ai = getAIClient();
  const cleanAudio = audioBase64.replace(/^data:audio\/[a-z0-9]+;base64,/, '');
  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash",
    contents: [
      {
        inlineData: {
          mimeType: "audio/mp3",
          data: cleanAudio,
        },
      },
      prompt || "Transcreva e responda ao áudio fornecido.",
    ],
  });
  return response.text || "";
}

export async function analyzeImage(imageBase64: string, prompt?: string): Promise<string> {
  const ai = getAIClient();
  const cleanBase64 = imageBase64.replace(/^data:image\/[a-z0-9]+;base64,/, '');
  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash",
    contents: [
      {
        inlineData: {
          mimeType: "image/jpeg",
          data: cleanBase64,
        },
      },
      prompt || "Analise clinicamente esta imagem odontológica.",
    ],
  });
  return response.text || "";
}
