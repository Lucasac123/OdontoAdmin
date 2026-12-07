/**
 * Vercel Serverless Function (Node.js Fluid Compute) — Proxy para a API do Google Gemini
 * Suporta streaming NDJSON (newline-delimited JSON) para respostas em tempo real.
 */

export const maxDuration = 300;

import { handleGeminiPost, jsonResponse } from './_lib/geminiHelpers.js';

export async function OPTIONS(request: Request) {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-gemini-api-key',
    Vary: 'Origin',
  };
  const origin = request.headers.get('origin');
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) {
        headers['Access-Control-Allow-Origin'] = origin;
      }
    } catch {
      // Ignore invalid origin header
    }
  }
  return new Response(null, {
    status: 204,
    headers,
  });
}

export async function POST(request: Request) {
  try {
    return await handleGeminiPost(request);
  } catch (err: any) {
    console.error('[api/gemini] Unhandled error in POST:', err);
    return jsonResponse(
      {
        error: {
          code: 'INTERNAL_ERROR',
          message: err?.message || 'Erro interno ao processar requisição da IA.',
        },
      },
      500
    );
  }
}
