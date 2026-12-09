/**
 * Vercel Serverless Function — proxy dos provedores NATIVOS gratuitos
 * (Mistral, OpenRouter `:free`, OpenCode Zen free) com chaves só no servidor.
 * O cliente envia apenas provider + tier + mensagens; o modelo concreto é
 * escolhido AQUI, somente entre modelos gratuitos classificados por nível:
 * lite=Econômico, balanced=Equilibrado, pro=Avançado. O modo Auto do cliente
 * (aiModelOrchestrator) resolve o tier antes da chamada.
 */
export const maxDuration = 60;

import { sanitizeEnvValue } from './_lib/envKeys.js';
import {
  FREE_NATIVE_PROVIDERS,
  getNativeProviderKey,
  isServerFreeNativeModel,
  type FreeNativeProvider,
  type FreeNativeTier,
} from './_lib/freeNativeCatalog.js';

const TIERS: FreeNativeTier[] = ['lite', 'balanced', 'pro'];
const PROVIDERS = Object.keys(FREE_NATIVE_PROVIDERS) as FreeNativeProvider[];

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function toOpenAIMessages(input: any): any[] {
  const out: any[] = [];
  if (typeof input?.systemInstruction === 'string' && input.systemInstruction.trim()) {
    out.push({ role: 'system', content: input.systemInstruction });
  }
  const messages = Array.isArray(input?.messages) ? input.messages : [];
  for (const msg of messages) {
    const role = msg?.role === 'model' ? 'assistant' : 'user';
    const texts: string[] = [];
    const images: string[] = [];
    if (Array.isArray(msg?.parts)) {
      for (const p of msg.parts) {
        if (typeof p?.text === 'string' && p.text.trim()) texts.push(p.text);
        // Diagnostico Visual: repassa a imagem do exame ao modelo de visao.
        // Sem isto, provedores nativos recebiam so o texto e "diagnosticavam" sem ver a radiografia.
        const inline = p?.inlineData;
        if (inline?.data && typeof inline.data === 'string' && inline.mimeType?.startsWith('image/')) {
          images.push(`data:${inline.mimeType};base64,${inline.data}`);
        }
      }
    } else if (typeof msg?.text === 'string') {
      texts.push(msg.text);
    }
    const text = texts.join('\n').trim();
    if (!text && images.length === 0) continue;
    if (images.length === 0) {
      out.push({ role, content: text });
    } else {
      const content: any[] = [];
      if (text) content.push({ type: 'text', text });
      for (const url of images) content.push({ type: 'image_url', image_url: { url } });
      out.push({ role, content });
    }
  }
  return out;
}

export async function POST(request: Request) {
  let input: any;
  try {
    input = await request.json();
  } catch {
    return json({ error: { code: 'BAD_JSON', message: 'Corpo inválido.' } }, 400);
  }

  const provider = sanitizeEnvValue(input?.provider).toLowerCase() as FreeNativeProvider;
  const tier = (TIERS.includes(input?.tier) ? input.tier : 'balanced') as FreeNativeTier;
  if (!PROVIDERS.includes(provider)) {
    return json(
      { error: { code: 'BAD_PROVIDER', message: 'Provedor nativo não suportado.' } },
      400
    );
  }

  const entry = getNativeProviderKey(provider);
  if (!entry) {
    return json(
      { error: { code: 'NOT_CONFIGURED', message: `Provedor ${provider} não configurado no servidor.` } },
      503
    );
  }

  const spec = FREE_NATIVE_PROVIDERS[provider];
  const models = (spec.models[tier] || []).filter((m) => isServerFreeNativeModel(provider, m));
  const messages = toOpenAIMessages(input);
  if (messages.length === 0) {
    return json({ error: { code: 'EMPTY_MESSAGES', message: 'Nenhuma mensagem enviada.' } }, 400);
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${entry.key}`,
  };
  if (provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://odonto-admin.vercel.app';
    headers['X-Title'] = 'OdontoAdmin';
  }

  let lastError = '';
  for (const model of models) {
    try {
      const res = await fetch(spec.chatUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model,
          messages,
          temperature: typeof input?.temperature === 'number' ? input.temperature : 0.3,
          ...(typeof input?.maxTokens === 'number' ? { max_tokens: input.maxTokens } : {}),
        }),
        signal: AbortSignal.timeout(45000),
      });
      if (!res.ok) {
        lastError = `HTTP ${res.status}`;
        try {
          const body: any = await res.json();
          if (body?.error?.message) lastError = body.error.message;
        } catch {}
        continue;
      }
      const data: any = await res.json().catch(() => null);
      const text = data?.choices?.[0]?.message?.content;
      if (typeof text === 'string' && text.trim()) {
        return json({ text, provider, modelUsed: model, tierUsed: tier });
      }
      lastError = 'Resposta vazia do provedor.';
    } catch (err: any) {
      lastError = err?.message || 'Falha ao chamar o provedor.';
    }
  }

  return json(
    {
      error: {
        code: 'ALL_MODELS_FAILED',
        message: `Nenhum modelo gratuito de ${provider} respondeu (${tier}). ${lastError}`.trim(),
      },
    },
    502
  );
}

export async function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      Vary: 'Origin',
    },
  });
}
