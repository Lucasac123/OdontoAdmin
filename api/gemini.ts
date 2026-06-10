/**
 * Vercel Serverless Function — Proxy para a API do Google Gemini
 * Suporta streaming NDJSON (newline-delimited JSON) para respostas em tempo real.
 * Compatível com Edge Runtime e Node.js Serverless Runtime do Vercel.
 */

export const runtime = 'edge';
export const config = {
  runtime: 'edge',
};

export default async function handler(req: any, res?: any) {
  const isNode = typeof res !== 'undefined' && typeof res.setHeader === 'function';

  const sendNodeJson = (status: number, data: any) => {
    if (typeof res.status === 'function') {
      res.status(status).json(data);
    } else {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(data));
    }
  };

  // 1. Validar Método (Apenas POST é permitido)
  const method = isNode ? req.method : req.method;
  if (method !== 'POST') {
    const errObj = { error: 'Method not allowed' };
    if (isNode) {
      sendNodeJson(405, errObj);
      return;
    } else {
      return new Response(JSON.stringify(errObj), {
        status: 405,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  }

  // 2. Extrair Body
  let body: any;
  if (isNode) {
    body = req.body;
  } else {
    try {
      body = await req.json();
    } catch {
      return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  }

  if (!body) {
    const errObj = { error: 'Corpo da requisição vazio.' };
    if (isNode) {
      sendNodeJson(400, errObj);
      return;
    } else {
      return new Response(JSON.stringify(errObj), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  }

  const { model, contents, config: genConfig } = body || {};

  if (!model || !contents) {
    const errObj = { error: 'Parâmetros obrigatórios ausentes: model e contents.' };
    if (isNode) {
      sendNodeJson(400, errObj);
      return;
    } else {
      return new Response(JSON.stringify(errObj), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  }

  // 3. Determinar a chave da API
  let customKey = '';
  if (isNode) {
    customKey = (req.headers['x-gemini-api-key'] as string) || '';
  } else {
    customKey = req.headers.get('x-gemini-api-key') || '';
  }

  const apiKey = customKey || process.env.GEMINI_API_KEY || '';

  if (!apiKey) {
    const errObj = {
      error: {
        code: 'MISSING_API_KEY',
        message:
          'Chave da API do Gemini não configurada. Adicione sua chave nas configurações da IA ou configure a variável de ambiente GEMINI_API_KEY no Vercel.',
      },
    };
    if (isNode) {
      sendNodeJson(401, errObj);
      return;
    } else {
      return new Response(JSON.stringify(errObj), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  }

  // 4. Normalizar Model ID
  let normalizedModel = model;
  if (model === 'gemini-3-flash-preview') {
    normalizedModel = 'gemini-2.5-flash';
  } else if (model === 'gemini-3.1-pro-preview') {
    normalizedModel = 'gemini-2.5-pro';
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
    const errObj = {
      error: {
        code: isTimeout ? 'TIMEOUT_ERROR' : 'NETWORK_ERROR',
        message: isTimeout
          ? 'A conexão com a API do Gemini expirou (15s). Verifique sua rede.'
          : `Falha ao conectar com a API do Gemini: ${networkErr.message || 'Erro de rede desconhecido'}`,
      },
    };

    if (isNode) {
      sendNodeJson(isTimeout ? 504 : 502, errObj);
      return;
    } else {
      return new Response(JSON.stringify(errObj), {
        status: isTimeout ? 504 : 502,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  }

  // 5. Tratar Erros da API do Gemini
  if (!geminiResponse.ok) {
    let errBody: any = {};
    try {
      errBody = await geminiResponse.json();
    } catch {}

    const message =
      errBody?.error?.message ||
      `Erro da API do Gemini (HTTP ${geminiResponse.status})`;

    const errObj = {
      error: {
        code: errBody?.error?.code || 'GEMINI_ERROR',
        message,
      },
    };

    if (isNode) {
      sendNodeJson(geminiResponse.status, errObj);
      return;
    } else {
      return new Response(JSON.stringify(errObj), {
        status: geminiResponse.status,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  }

  // 6. Preparar Leitor do Stream
  let streamIterator: any = null;
  const bodyStream = geminiResponse.body;
  if (bodyStream) {
    if (typeof (bodyStream as any).getReader === 'function') {
      const reader = (bodyStream as any).getReader();
      streamIterator = {
        async next() {
          return await reader.read();
        },
        release() {
          try {
            reader.releaseLock();
          } catch {}
        },
      };
    } else if ((bodyStream as any)[Symbol.asyncIterator]) {
      const iterator = (bodyStream as any)[Symbol.asyncIterator]();
      streamIterator = {
        async next() {
          const { done, value } = await iterator.next();
          return { done, value };
        },
        release() {},
      };
    }
  }

  if (!streamIterator) {
    const errObj = {
      error: {
        code: 'EMPTY_STREAM',
        message: 'Resposta vazia ou formato de stream incompatível da API do Gemini.',
      },
    };
    if (isNode) {
      sendNodeJson(502, errObj);
      return;
    } else {
      return new Response(JSON.stringify(errObj), {
        status: 502,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  }

  // 7. Processar o Stream
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  if (isNode) {
    // Processamento de Stream para Node.js
    res.setHeader('Content-Type', 'application/x-ndjson');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('X-Accel-Buffering', 'no');

    let sseBuffer = '';
    try {
      while (true) {
        const { done, value } = await streamIterator.next();
        if (done) break;

        const chunkText = typeof value === 'string' ? value : decoder.decode(value, { stream: true });
        sseBuffer += chunkText;

        const lines = sseBuffer.split('\n');
        sseBuffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || trimmed === 'data: [DONE]') continue;

          const data = trimmed.startsWith('data: ') ? trimmed.slice(6) : trimmed;

          try {
            const parsed = JSON.parse(data);
            const text = parsed?.candidates?.[0]?.content?.parts?.[0]?.text || '';
            if (text) {
              res.write(JSON.stringify({ text }) + '\n');
            }
          } catch {
            // Ignorar chunks malformados
          }
        }
      }
    } catch (streamErr) {
      console.error('Streaming error in Node.js path:', streamErr);
    } finally {
      res.end();
      streamIterator.release();
    }
  } else {
    // Processamento de Stream para Edge Runtime
    const edgeStream = new ReadableStream({
      async start(controller) {
        let sseBuffer = '';
        try {
          while (true) {
            const { done, value } = await streamIterator.next();
            if (done) break;

            const chunkText = typeof value === 'string' ? value : decoder.decode(value, { stream: true });
            sseBuffer += chunkText;

            const lines = sseBuffer.split('\n');
            sseBuffer = lines.pop() || '';

            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed || trimmed === 'data: [DONE]') continue;

              const data = trimmed.startsWith('data: ') ? trimmed.slice(6) : trimmed;

              try {
                const parsed = JSON.parse(data);
                const text = parsed?.candidates?.[0]?.content?.parts?.[0]?.text || '';
                if (text) {
                  controller.enqueue(encoder.encode(JSON.stringify({ text }) + '\n'));
                }
              } catch {
                // Ignorar chunks malformados
              }
            }
          }
        } catch (streamErr) {
          console.error('Streaming error in Edge path:', streamErr);
        } finally {
          controller.close();
          streamIterator.release();
        }
      },
    });

    return new Response(edgeStream, {
      status: 200,
      headers: {
        'Content-Type': 'application/x-ndjson',
        'Cache-Control': 'no-cache',
        'X-Accel-Buffering': 'no',
      },
    });
  }
}
