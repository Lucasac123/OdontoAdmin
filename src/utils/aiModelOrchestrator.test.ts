import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractModelVersion,
  inferModelTier,
  isChatCapableModel,
  parseModelsApiPayload,
  rankModelsForTier,
} from '../../api/_lib/modelClassifier';
import {
  AUTO_MODEL_ID,
  TIER_MODE_IDS,
  detectWebSearchIntent,
  normalizeLegacyGeminiModel,
  resolveStoredGeminiModel,
  selectOptimalGeminiModel,
} from './aiModelOrchestrator';
import {
  clearUniversalCatalogCache,
  detectProviderFromApiKey,
  identifyProviderLive,
  normalizeCustomApiBaseUrl,
  resolveExternalProviderCandidates,
} from './universalModelCatalog';

test('Universal classifier automatically adopts future model generations across any provider', () => {
  const futureGeminiCatalog = parseModelsApiPayload({
    models: [
      { name: 'models/text-embedding-005', supportedGenerationMethods: ['embedContent'] },
      { name: 'models/imagen-4.0-generate-001', supportedGenerationMethods: ['predict'] },
      { name: 'models/gemini-2.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-4.2-flash-lite', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-4.2-flash', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-3.1-pro-preview', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-4.5-pro', supportedGenerationMethods: ['generateContent'] },
    ],
  });

  assert.equal(rankModelsForTier(futureGeminiCatalog, 'lite')[0].id, 'gemini-4.2-flash-lite');
  assert.equal(rankModelsForTier(futureGeminiCatalog, 'balanced')[0].id, 'gemini-4.2-flash');
  assert.equal(rankModelsForTier(futureGeminiCatalog, 'pro')[0].id, 'gemini-4.5-pro');
  assert.equal(
    futureGeminiCatalog.some((m) => m.id === 'text-embedding-005' && isChatCapableModel(m)),
    false
  );
  assert.equal(extractModelVersion('gemini-4.5-pro'), 4.5);
  assert.equal(extractModelVersion('claude-sonnet-4-5-20250929'), 4.5);
});

test('Universal classifier classifies OpenAI, Anthropic, and priced OpenRouter catalogs accurately', () => {
  const openAiFuture = parseModelsApiPayload({
    data: [
      { id: 'whisper-1', created: 1677532384 },
      { id: 'gpt-4o-mini', created: 1721172741 },
      { id: 'gpt-6-mini', created: 1800000000 },
      { id: 'gpt-6', created: 1800000000 },
      { id: 'gpt-6-pro', created: 1800000000 },
    ],
  });
  assert.equal(rankModelsForTier(openAiFuture, 'lite')[0].id, 'gpt-6-mini');
  assert.equal(rankModelsForTier(openAiFuture, 'balanced')[0].id, 'gpt-6');
  assert.equal(rankModelsForTier(openAiFuture, 'pro')[0].id, 'gpt-6-pro');

  const openRouterPriced = parseModelsApiPayload({
    data: [
      {
        id: 'acme/cheap-chat-v2',
        pricing: { prompt: '0.00000010', completion: '0.00000040' },
      },
      {
        id: 'acme/mid-chat-v2',
        pricing: { prompt: '0.00000120', completion: '0.00000400' },
      },
      {
        id: 'acme/frontier-v2',
        pricing: { prompt: '0.00001000', completion: '0.00003000' },
      },
    ],
  });
  assert.equal(inferModelTier(openRouterPriced[0]), 'lite');
  assert.equal(inferModelTier(openRouterPriced[1]), 'balanced');
  assert.equal(inferModelTier(openRouterPriced[2]), 'pro');
  assert.equal(rankModelsForTier(openRouterPriced, 'lite')[0].id, 'acme/cheap-chat-v2');
  assert.equal(rankModelsForTier(openRouterPriced, 'pro')[0].id, 'acme/frontier-v2');
});

test('Auto orchestrator emits universal tier tokens for lite, balanced, and pro tasks', () => {
  const greeting = selectOptimalGeminiModel({
    requestedModel: AUTO_MODEL_ID,
    promptText: 'Oi, bom dia!',
  });
  assert.equal(greeting.model, TIER_MODE_IDS.lite);
  assert.equal(greeting.tier, 'lite');
  assert.equal(greeting.useGoogleSearch, false);
  assert.equal(greeting.thinkingLevel, 'MINIMAL');
  assert.equal(greeting.historyTurns, 4);

  const cfo = selectOptimalGeminiModel({
    requestedModel: AUTO_MODEL_ID,
    promptText: 'Quais as resoluções vigentes do CFO sobre publicidade odontológica em 2026?',
  });
  assert.equal(cfo.model, TIER_MODE_IDS.balanced);
  assert.equal(cfo.tier, 'balanced');
  assert.equal(cfo.useGoogleSearch, true);

  const deepResearch = selectOptimalGeminiModel({
    requestedModel: AUTO_MODEL_ID,
    promptText: 'Profilaxia antibiótica para endocardite infecciosa',
    deepResearch: true,
  });
  assert.equal(deepResearch.model, TIER_MODE_IDS.pro);
  assert.equal(deepResearch.tier, 'pro');
  assert.equal(deepResearch.useGoogleSearch, true);
  assert.equal(deepResearch.thinkingLevel, 'HIGH');
});

test('Pinned token-usage tier modes lock exact tier while respecting smart search', () => {
  const pinnedLite = selectOptimalGeminiModel({
    requestedModel: TIER_MODE_IDS.lite,
    promptText: 'Diagnóstico diferencial complexo com planejamento cirúrgico multidisciplinar.',
    deepResearch: true,
  });
  assert.equal(pinnedLite.model, TIER_MODE_IDS.lite);
  assert.equal(pinnedLite.tier, 'lite');
  assert.equal(pinnedLite.isAuto, false);
  assert.equal(pinnedLite.useGoogleSearch, true);

  const pinnedPro = selectOptimalGeminiModel({
    requestedModel: TIER_MODE_IDS.pro,
    promptText: 'Oi!',
  });
  assert.equal(pinnedPro.model, TIER_MODE_IDS.pro);
  assert.equal(pinnedPro.tier, 'pro');
  assert.equal(pinnedPro.isAuto, false);
  assert.equal(pinnedPro.useGoogleSearch, false);
});

test('Automatic provider detection identifies providers strictly from pasted API keys', async () => {
  assert.equal(detectProviderFromApiKey('AIzaSyD-1234567890abcdefghijk').providerId, 'gemini');
  assert.equal(detectProviderFromApiKey('AQ.Ab8RN6MockVertexKey123456').providerId, 'gemini');
  assert.equal(detectProviderFromApiKey('sk-ant-api03-abcdef1234567890').providerId, 'anthropic');
  assert.equal(detectProviderFromApiKey('sk-or-v1-abcdef1234567890').providerId, 'openrouter');
  assert.equal(detectProviderFromApiKey('sk-proj-abcdef1234567890').providerId, 'openai');
  assert.equal(detectProviderFromApiKey('gsk_abcdef1234567890').providerId, 'groq');
  assert.equal(detectProviderFromApiKey('xai-abcdef1234567890').providerId, 'xai');
  assert.equal(detectProviderFromApiKey('pplx-abcdef1234567890').providerId, 'perplexity');
  assert.equal(detectProviderFromApiKey('fw_abcdef1234567890').providerId, 'fireworks');
  assert.equal(detectProviderFromApiKey('tgp_v1_abcdef1234567890').providerId, 'together');

  // Ambiguous generic `sk-...` resolved via live zero-token /models probe
  clearUniversalCatalogCache();
  const mockProbeFetch: typeof fetch = async (url) => {
    const u = String(url);
    if (u.includes('api.deepseek.com/v1/models')) {
      return new Response(
        JSON.stringify({ data: [{ id: 'deepseek-chat' }, { id: 'deepseek-reasoner' }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 });
  };

  const liveDetected = await identifyProviderLive(
    'sk-0123456789abcdef0123456789abcdef',
    undefined,
    mockProbeFetch
  );
  assert.equal(liveDetected.providerId, 'deepseek');
  assert.equal(liveDetected.providerName, 'DeepSeek');
  assert.equal(liveDetected.confidence, 'high');
});

test('Custom OpenAI-compatible URL normalization blocks unsafe schemes and supports live discovery', async () => {
  assert.equal(normalizeCustomApiBaseUrl('javascript:alert(1)').valid, false);
  assert.equal(normalizeCustomApiBaseUrl('http://evil.example.com/v1').valid, false);
  assert.equal(normalizeCustomApiBaseUrl('http://localhost:11434/v1').valid, true);

  const normalized = normalizeCustomApiBaseUrl('https://api.future-ai.example/v1/chat/completions');
  assert.equal(normalized.valid, true);
  assert.equal(normalized.modelsUrl, 'https://api.future-ai.example/v1/models');
  assert.equal(normalized.chatUrl, 'https://api.future-ai.example/v1/chat/completions');

  clearUniversalCatalogCache();
  const mockCustomFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        data: [
          { id: 'future-nano-1.0' },
          { id: 'future-medium-2.0' },
          { id: 'future-ultra-2.0' },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );

  const liteResolved = await resolveExternalProviderCandidates({
    providerId: 'custom',
    tier: 'lite',
    apiKey: 'any-future-key',
    customBaseUrl: 'https://api.future-ai.example/v1',
    fetchFn: mockCustomFetch,
  });
  assert.equal(liteResolved.discoveredFromApi, true);
  assert.equal(liteResolved.candidates[0], 'future-nano-1.0');

  const proResolved = await resolveExternalProviderCandidates({
    providerId: 'custom',
    tier: 'pro',
    apiKey: 'any-future-key',
    customBaseUrl: 'https://api.future-ai.example/v1',
    fetchFn: mockCustomFetch,
  });
  assert.equal(proResolved.candidates[0], 'future-ultra-2.0');
});

test('Legacy stored models migrate cleanly to universal tier IDs', () => {
  assert.equal(normalizeLegacyGeminiModel('gemini-2.5-flash'), TIER_MODE_IDS.balanced);
  assert.equal(normalizeLegacyGeminiModel('gemini-3.1-pro-preview'), TIER_MODE_IDS.pro);
  assert.equal(normalizeLegacyGeminiModel('gemini-3.1-flash-lite-preview'), TIER_MODE_IDS.lite);
  assert.equal(resolveStoredGeminiModel('auto', 'connectivity_test'), TIER_MODE_IDS.lite);
  assert.equal(resolveStoredGeminiModel('auto', 'protocol_search'), TIER_MODE_IDS.balanced);
  assert.equal(detectWebSearchIntent('Qual o valor da anuidade CRO-SP?'), true);
  assert.equal(detectWebSearchIntent('Qual dente é o 36 na notação FDI?'), false);
});

test('Gemini 4 non-flash codenames classify as pro so balanced tier prioritizes real Flash models', () => {
  assert.equal(inferModelTier({ id: 'gemini-4-argon' }), 'pro');
  assert.equal(inferModelTier({ id: 'gemini-4-carbon' }), 'pro');
  assert.equal(inferModelTier({ id: 'gemini-4-hydrogen' }), 'pro');
  assert.equal(inferModelTier({ id: 'gemini-4-flash' }), 'balanced');

  const catalog = parseModelsApiPayload({
    models: [
      { name: 'models/gemini-4-argon', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-4-carbon', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-3.8-flash-lite', supportedGenerationMethods: ['generateContent'] },
    ],
  });

  assert.equal(rankModelsForTier(catalog, 'balanced')[0].id, 'gemini-3.8-flash');
  assert.equal(rankModelsForTier(catalog, 'lite')[0].id, 'gemini-3.8-flash-lite');
});
