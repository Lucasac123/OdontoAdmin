/**
 * Vercel Serverless Function — Proxy para a API do Google Gemini
 * Suporta streaming NDJSON (newline-delimited JSON) para respostas em tempo real.
 */

export const config = {
  runtime: 'edge',
};

export default async function handler(req: Request) {
  // Apenas POST é permitido
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const { model, contents, config: genConfig } = body;

  if (!model || !contents) {
    return new Response(
      JSON.stringify({ error: 'Parâmetros obrigatórios ausentes: model e contents.' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  // Determina a chave da API: header customizado → variável de ambiente
  const customKey = (req.headers as any).get?.('x-gemini-api-key') || '';
  const apiKey = customKey || process.env.GEMINI_API_KEY || '';

  if (!apiKey) {
    return new Response(
      JSON.stringify({
        error: {
          code: 'MISSING_API_KEY',
          message:
            'Chave da API do Gemini não configurada. Adicione sua chave nas configurações da IA ou configure a variável de ambiente GEMINI_API_KEY no Vercel.',
        },
      }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  // Normalize model ID to real models supported by the Google Gemini API
  let normalizedModel = model;
  if (model === 'gemini-2.5-flash' || model === 'gemini-3-flash-preview' || model === 'gemini-2.0-flash') {
    normalizedModel = 'gemini-1.5-flash';
  } else if (model === 'gemini-2.5-pro' || model === 'gemini-3.1-pro-preview') {
    normalizedModel = 'gemini-1.5-pro';
  }

  const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${normalizedModel}:streamGenerateContent?key=${apiKey}&alt=sse`;

  const requestBody: any = { contents };
  if (genConfig) {
    requestBody.generationConfig = genConfig;
  }

  const proxyAbort = new AbortController();
  const proxyTimeout = setTimeout(() => proxyAbort.abort(), 15000);

  let geminiResponse: Response;
  try {
    geminiResponse = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
      signal: proxyAbort.signal,
    });
    clearTimeout(proxyTimeout);
  } catch (networkErr: any) {
    clearTimeout(proxyTimeout);
    const isTimeout = networkErr.name === 'AbortError';
    return new Response(
      JSON.stringify({
        error: {
          code: isTimeout ? 'TIMEOUT_ERROR' : 'NETWORK_ERROR',
          message: isTimeout
            ? 'A conexão com a API do Gemini expirou (15s). Verifique sua rede.'
            : `Falha ao conectar com a API do Gemini: ${networkErr.message || 'Erro de rede desconhecido'}`,
        },
      }),
      {
        status: isTimeout ? 504 : 502,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }

  if (!geminiResponse.ok) {
    let errBody: any = {};
    try {
      errBody = await geminiResponse.json();
    } catch {}

    const message =
      errBody?.error?.message ||
      `Erro da API do Gemini (HTTP ${geminiResponse.status})`;

    return new Response(
      JSON.stringify({ error: { code: errBody?.error?.code || 'GEMINI_ERROR', message } }),
      {
        status: geminiResponse.status,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }

  // Transforma o SSE stream do Gemini em NDJSON para o cliente
  const geminiReader = geminiResponse.body?.getReader();
  if (!geminiReader) {
    return new Response(
      JSON.stringify({ error: { code: 'EMPTY_STREAM', message: 'Resposta vazia da API do Gemini.' } }),
      { status: 502, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  const stream = new ReadableStream({
    async start(controller) {
      let sseBuffer = '';
      try {
        while (true) {
          const { done, value } = await geminiReader.read();
          if (done) break;

          sseBuffer += decoder.decode(value, { stream: true });
          const lines = sseBuffer.split('\n');
          sseBuffer = lines.pop() || '';

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed || trimmed === 'data: [DONE]') continue;

            // SSE lines start with "data: "
            const data = trimmed.startsWith('data: ') ? trimmed.slice(6) : trimmed;

            try {
              const parsed = JSON.parse(data);
              const text =
                parsed?.candidates?.[0]?.content?.parts?.[0]?.text || '';
              if (text) {
                controller.enqueue(encoder.encode(JSON.stringify({ text }) + '\n'));
              }
            } catch {
              // Ignore malformed chunks
            }
          }
        }
      } catch (streamErr) {
        console.error('Streaming error:', streamErr);
      } finally {
        controller.close();
        geminiReader.releaseLock();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'application/x-ndjson',
      'Cache-Control': 'no-cache',
      'X-Accel-Buffering': 'no',
    },
  });
}
