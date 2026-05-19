import { GoogleGenAI } from '@google/genai';

export const config = {
  runtime: 'edge', 
};

export default async function handler(req: Request) {
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }
  
  try {
    const apiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || "AIzaSyAMYaNxkyY58-u0tPBUNPt1mnRMWyAXbk8";
    if (!apiKey) {
      return new Response(JSON.stringify({ error: { message: "GEMINI_API_KEY not configured on server" } }), { status: 500 });
    }
    
    const body = await req.json();
    const ai = new GoogleGenAI({ apiKey });
    
    const responseStream = await ai.models.generateContentStream({
      model: body.model,
      contents: body.contents,
      config: body.config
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
      }
    });
    
    return new Response(readable, {
      headers: {
        'Content-Type': 'application/x-ndjson',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
      }
    });
    
  } catch (error: any) {
    console.error("Gemini API Error:", error);
    return new Response(JSON.stringify({ error: { message: error.message || String(error) } }), { 
      status: 500, 
      headers: { 'Content-Type': 'application/json' } 
    });
  }
}
