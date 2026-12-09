/**
 * Catálogo NATIVO gratuito (servidor): somente modelos gratuitos / cotas gratuitas.
 * Espelho enxuto de `FREE_NATIVE_PROVIDER_IDS` em src/utils/universalModelCatalog.ts,
 * consumido por api/native-ai.ts para que o navegador nunca precise da chave do servidor.
 */
import { sanitizeEnvValue } from './envKeys.js';

export type FreeNativeTier = 'lite' | 'balanced' | 'pro';
export type FreeNativeProvider = 'mistral' | 'openrouter' | 'opencode';

export const FREE_NATIVE_PROVIDERS: Record<
  FreeNativeProvider,
  { chatUrl: string; envNames: string[]; models: Record<FreeNativeTier, string[]> }
> = {
  mistral: {
    chatUrl: 'https://api.mistral.ai/v1/chat/completions',
    envNames: ['MISTRAL_API_KEY'],
    models: {
      lite: ['ministral-3b-latest', 'mistral-small-latest'],
      balanced: ['mistral-small-latest', 'mistral-medium-latest'],
      pro: ['mistral-medium-latest', 'mistral-large-latest'],
    },
  },
  openrouter: {
    chatUrl: 'https://openrouter.ai/api/v1/chat/completions',
    envNames: ['OPENROUTER_API_KEY'],
    models: {
      lite: [
        'google/gemini-2.5-flash-lite-preview:free',
        'meta-llama/llama-3.3-70b-instruct:free',
        'deepseek/deepseek-chat-v3-0324:free',
      ],
      balanced: [
        'google/gemini-2.5-flash:free',
        'qwen/qwen3-235b-a22b:free',
        'meta-llama/llama-3.3-70b-instruct:free',
      ],
      pro: [
        'deepseek/deepseek-r1:free',
        'google/gemini-2.5-pro:free',
        'qwen/qwen3-235b-a22b:free',
      ],
    },
  },
  opencode: {
    chatUrl: 'https://opencode.ai/inference/openai/v1/chat/completions',
    envNames: ['OPENCODE_API_KEY', 'OPENCODE_ZEN_API_KEY'],
    models: {
      lite: ['mimo-v2.6-flash-free', 'deepseek-v4.1-flash-free', 'hy4-flash-free'],
      balanced: ['big-pickle', 'nemotron-3.5-lightning-free', 'flint-40b-free'],
      pro: [
        'nemotron-3.5-super-vl-free',
        'tidepool-alpha-free',
        'seaglass-alpha-free',
        'iceman-free',
        'subq-savant-1.4-free',
      ],
    },
  },
};

/** Reforço no servidor: OpenRouter nativo nunca chama modelo sem `:free`. */
export function isServerFreeNativeModel(provider: string, modelId: string): boolean {
  const id = (modelId || '').trim().toLowerCase();
  if (!id) return false;
  if (provider === 'openrouter') return id.endsWith(':free') || id.endsWith('-free');
  return true;
}

export function getNativeProviderKey(
  provider: FreeNativeProvider
): { key: string; envName: string } | null {
  for (const envName of FREE_NATIVE_PROVIDERS[provider].envNames) {
    const key = sanitizeEnvValue(process.env[envName]);
    if (key) return { key, envName };
  }
  return null;
}

export function getConfiguredNativeProviders(): FreeNativeProvider[] {
  return (Object.keys(FREE_NATIVE_PROVIDERS) as FreeNativeProvider[]).filter(
    (p) => getNativeProviderKey(p) !== null
  );
}
