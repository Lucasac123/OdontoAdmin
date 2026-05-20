import { GoogleGenAI } from '@google/genai';

/**
 * API route for Gemini AI interactions.
 * This file lives under `src/pages/api/gemini.ts` and is executed as a standard
 * Node.js serverless function (no edge runtime) to allow longer execution times
 * required for streaming responses.
 */
export default async function handler(req: Request) {
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }

  try {
    const customApiKey = req.headers.get('x-gemini-api-key');
    const apiKey =
      customApiKey && customApiKey.trim() !== ''
        ? customApiKey
        : process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY;

    // Validate API key (dummy key check retained from original implementation)
    const dummyKey = 'AIzaSyAMYaNxkyY58-u0tPBUNPt1mnRMWyAXbk8';
    if (!apiKey || apiKey.trim() === '' || apiKey === dummyKey) {
      return new Response(
        JSON.stringify({
          error: {
            code: 'GEMINI_API_KEY_NOT_CONFIGURED',
            message:
              'Chave de API do Gemini não configurada. Por favor, adicione sua própria chave de API do Gemini nas configurações do assistente de IA ou configure a variável de ambiente GEMINI_API_KEY.',
          },
        }),
        {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }

    const body = await req.json();
    let model = body.model;
    // Normalize obsolete model identifiers to the current stable model
    if (!model || model === 'gemini-3-flash-preview' || model === 'gemini-3.1-pro-preview') {
      model = 'gemini-2.5-flash';
    }

    const ai = new GoogleGenAI({ apiKey });
    const responseStream = await ai.models.generateContentStream({
      model,
      contents: body.contents,
      config: body.config,
    });

    const encoder = new TextEncoder();
    const readable = new ReadableStream({
      async start(controller) {
        try {
          for await (const chunk of responseStream) {
            controller.enqueue(encoder.encode(JSON.stringify(chunk) + '\n'));
          }
          controller.close();
        } catch (error) {
          controller.error(error);
        }
      },
    });

    return new Response(readable, {
      headers: {
        'Content-Type': 'application/x-ndjson',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      },
    });
  } catch (error: any) {
    console.error('Gemini API Error:', error);
    return new Response(
      JSON.stringify({ error: { message: error.message || String(error) } }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }
}
