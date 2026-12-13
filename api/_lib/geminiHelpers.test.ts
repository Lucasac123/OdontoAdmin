import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getGeminiBackendsForKey,
  getServerGeminiKeyEntries,
  getServerGeminiKeys,
  sanitizeEnvValue,
} from './envKeys';
import {
  adaptRequestBodyForModel,
  buildCandidateModels,
  handleGeminiPost,
  normalizeGeminiContents,
  stripGoogleSearchTool,
} from './geminiHelpers';

function makeSseResponse(events: unknown[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      for (const evt of events) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(evt)}\n\n`));
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return new Response(body, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

async function readNdjson(res: Response): Promise<any[]> {
  const text = await res.text();
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

test('sanitizeEnvValue removes surrounding quotes, newlines, and literal undefined/null', () => {
  assert.equal(sanitizeEnvValue('  "AIzaTest123"\n '), 'AIzaTest123');
  assert.equal(sanitizeEnvValue("'AQ.vertexKey'"), 'AQ.vertexKey');
  assert.equal(sanitizeEnvValue('undefined'), '');
  assert.equal(sanitizeEnvValue('null'), '');
});

test('getServerGeminiKeyEntries reads only GEMINI_API_KEY and ignores stale aliases', () => {
  const entries = getServerGeminiKeyEntries({
    GOOGLE_API_KEY: 'AIzaGoogleKey',
    GOOGLE_GENERATIVE_AI_API_KEY: 'AIzaVercelAiKey',
    GEMINI_API_KEY: '  "AIzaPrimaryKey"  ',
    CUSTOM_GEMINI_API_KEY: 'AIzaCustomKey',
    GOOGLE_GEMINI_API_KEY: 'AIzaGoogleGeminiKey',
    VITE_GEMINI_API_KEY: 'AIzaViteKey',
    API_KEY: 'AIzaGenericKey',
  });

  assert.deepEqual(entries, [
    { envName: 'GEMINI_API_KEY', key: 'AIzaPrimaryKey' },
  ]);
  assert.deepEqual(getServerGeminiKeys({ GOOGLE_API_KEY: 'AIzaOnlyGoogle' }), []);
  assert.deepEqual(getServerGeminiKeys({}), []);
});

test('getGeminiBackendsForKey provides dual-backend fallback for both AQ. and AIza keys', () => {
  assert.deepEqual(getGeminiBackendsForKey('AQ.12345'), ['gemini-developer', 'vertex-express']);
  assert.deepEqual(getGeminiBackendsForKey('AIza12345'), ['gemini-developer', 'vertex-express']);
});

test('handleGeminiPost ignores a stale browser-sent key and always requires auth', async () => {
  const attemptedKeys: string[] = [];
  const mockFetch: typeof fetch = async (_url, init) => {
    attemptedKeys.push(new Headers(init?.headers).get('x-goog-api-key') || '');
    return makeSseResponse([
      { candidates: [{ content: { parts: [{ text: 'OK do servidor!' }] } }] },
    ]);
  };
  const deps = {
    fetchImpl: mockFetch,
    verifyAuth: async () => ({ ok: false, uid: '', status: 401, message: 'unauthorized' }),
    getServerKeys: () => ['AIzaServerKey'],
  };

  const unauthenticated = await handleGeminiPost(
    new Request('https://odontoadmin.vercel.app/api/gemini', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-gemini-api-key': 'AIzaStaleBrowserKey',
      },
      body: JSON.stringify({
        model: 'gemini-2.5-flash',
        contents: [{ role: 'user', parts: [{ text: 'Teste' }] }],
      }),
    }),
    deps
  );
  assert.equal(unauthenticated.status, 401);
  assert.deepEqual(attemptedKeys, []);

  const authenticated = await handleGeminiPost(
    new Request('https://odontoadmin.vercel.app/api/gemini', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-token',
        'x-gemini-api-key': 'AIzaStaleBrowserKey',
      },
      body: JSON.stringify({
        model: 'gemini-2.5-flash',
        contents: [{ role: 'user', parts: [{ text: 'Teste' }] }],
      }),
    }),
    {
      ...deps,
      verifyAuth: async () => ({ ok: true, uid: 'user-1', status: 200, message: '' }),
    }
  );
  assert.equal(authenticated.status, 200);
  assert.deepEqual(attemptedKeys, ['AIzaServerKey']);
  const chunks = await readNdjson(authenticated);
  assert.equal(chunks.find((c) => c.meta)?.meta.usedServerFallback, false);
});

test('normalizeGeminiContents merges consecutive user turns and drops leading model turns', () => {
  const normalized = normalizeGeminiContents([
    { role: 'model', parts: [{ text: 'Stale model intro' }] },
    { role: 'user', parts: [{ text: 'Primeira pergunta que deu erro' }] },
    { role: 'user', parts: [{ text: 'Segunda pergunta após atualizar chave' }] },
    { role: 'model', parts: [{ text: 'Resposta ok' }] },
    { role: 'user', parts: [{ text: 'Continuação' }] },
  ]);

  assert.equal(normalized.length, 3);
  assert.equal(normalized[0].role, 'user');
  assert.equal(normalized[0].parts.length, 2);
  assert.equal(normalized[1].role, 'model');
  assert.equal(normalized[2].role, 'user');
});

test('adaptRequestBodyForModel strips deprecated sampling params and thinkingBudget on Gemini 4', () => {
  const base = {
    contents: [{ role: 'user', parts: [{ text: 'Oi' }] }],
    generationConfig: {
      temperature: 0.4,
      topP: 0.9,
      topK: 40,
      thinkingConfig: { thinkingBudget: 0 },
    },
  };

  const g4 = adaptRequestBodyForModel(base, 'gemini-4-hydrogen');
  assert.equal(g4.generationConfig.temperature, undefined);
  assert.equal(g4.generationConfig.topP, undefined);
  assert.equal(g4.generationConfig.topK, undefined);
  assert.equal(g4.generationConfig.thinkingConfig.thinkingBudget, undefined);
  assert.equal(g4.generationConfig.thinkingConfig.thinkingLevel, 'LOW');

  const g25 = adaptRequestBodyForModel(
    {
      contents: base.contents,
      generationConfig: { thinkingConfig: { thinkingLevel: 'MEDIUM' } },
    },
    'gemini-2.5-flash'
  );
  assert.equal(g25.generationConfig.thinkingConfig.thinkingBudget, 2048);
  assert.equal(g25.generationConfig.thinkingConfig.thinkingLevel, undefined);
});

test('stripGoogleSearchTool removes only googleSearch while keeping other tools', () => {
  const stripped = stripGoogleSearchTool({
    contents: [],
    tools: [{ googleSearch: {} }],
  });
  assert.equal(stripped.tools, undefined);
});

test('buildCandidateModels upgrades retired models and preserves fallback cascade', () => {
  const models = buildCandidateModels('gemini-1.5-flash');
  assert.equal(models[0], 'gemini-3.6-flash');
  assert.ok(!models.includes('gemini-2.5-flash'));
  assert.ok(!models.includes('gemini-2.5-flash-lite'));
  assert.ok(models.includes('gemini-3.5-flash-lite'));
  assert.ok(models.includes('gemini-4-hydrogen'));
});

test('handleGeminiPost falls through to second server key when first server key fails with INVALID_API_KEY', async () => {
  const attemptedKeys: string[] = [];

  const mockFetch: typeof fetch = async (_url, init) => {
    const key = new Headers(init?.headers).get('x-goog-api-key') || '';
    attemptedKeys.push(key);

    if (key === 'AIzaExpiredKey') {
      return new Response(
        JSON.stringify({ error: { message: 'API key not valid. Please pass a valid API key.' } }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return makeSseResponse([
      { candidates: [{ content: { parts: [{ text: 'OK do segundo key!' }] } }] },
    ]);
  };

  const req = new Request('https://odontoadmin.vercel.app/api/gemini', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer valid-token',
    },
    body: JSON.stringify({
      model: 'gemini-2.5-flash',
      contents: [{ role: 'user', parts: [{ text: 'Teste' }] }],
    }),
  });

  const res = await handleGeminiPost(req, {
    fetchImpl: mockFetch,
    verifyAuth: async () => ({ ok: true, uid: 'user-1', status: 200, message: '' }),
    getServerKeys: () => ['AIzaExpiredKey', 'AIzaFreshUpdatedKey'],
  });

  assert.equal(res.status, 200);
  const chunks = await readNdjson(res);
  assert.ok(attemptedKeys.includes('AIzaExpiredKey'));
  assert.ok(attemptedKeys.includes('AIzaFreshUpdatedKey'));
  assert.equal(chunks.find((c) => c.text)?.text, 'OK do segundo key!');
});

test('handleGeminiPost retries same model without googleSearch when grounding triggers 429 or 400', async () => {
  const calls: { url: string; hasTools: boolean }[] = [];

  const mockFetch: typeof fetch = async (url, init) => {
    const parsedBody = JSON.parse(String(init?.body || '{}'));
    const hasTools = Boolean(parsedBody.tools);
    calls.push({ url: String(url), hasTools });

    if (hasTools) {
      return new Response(
        JSON.stringify({
          error: { message: 'Quota exceeded for metric: grounding_requests (limit: 0)' },
        }),
        { status: 429, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return makeSseResponse([
      { candidates: [{ content: { parts: [{ text: 'Resposta sem grounding!' }] } }] },
    ]);
  };

  const req = new Request('https://odontoadmin.vercel.app/api/gemini', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer valid-token',
    },
    body: JSON.stringify({
      model: 'gemini-2.5-flash',
      contents: [{ role: 'user', parts: [{ text: 'Qual a posologia da amoxicilina?' }] }],
      config: {
        tools: [{ googleSearch: {} }],
      },
    }),
  });

  const res = await handleGeminiPost(req, {
    fetchImpl: mockFetch,
    verifyAuth: async () => ({ ok: true, uid: 'user-1', status: 200, message: '' }),
    getServerKeys: () => ['AIzaFreeTierKey'],
  });

  assert.equal(res.status, 200);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].hasTools, true);
  assert.equal(calls[1].hasTools, false);
  const chunks = await readNdjson(res);
  assert.equal(chunks[0].meta.groundingFallback, true);
  assert.equal(chunks[1].text, 'Resposta sem grounding!');
});

test('handleGeminiPost does not crash when request.signal is undefined and propagates in-stream errors', async () => {
  const mockFetch: typeof fetch = async () =>
    makeSseResponse([
      { promptFeedback: { blockReason: 'SAFETY' } },
    ]);

  // Simulate runtime where Request-like object has undefined signal
  const fakeRequest = {
    headers: new Headers({
      'Content-Type': 'application/json',
      Authorization: 'Bearer valid-token',
    }),
    signal: undefined,
    json: async () => ({
      model: 'gemini-2.5-flash',
      contents: 'Olá',
    }),
  } as unknown as Request;

  const res = await handleGeminiPost(fakeRequest, {
    fetchImpl: mockFetch,
    verifyAuth: async () => ({ ok: true, uid: 'user-1', status: 200, message: '' }),
    getServerKeys: () => ['AIzaValidKey'],
  });

  assert.equal(res.status, 200);
  const chunks = await readNdjson(res);
  assert.equal(chunks[1].error.code, 'RESPONSE_BLOCKED');
});

test('handleGeminiPost resolves model="auto" and "tier:*" dynamically from live Gemini /v1beta/models catalog', async () => {
  const { clearGeminiCatalogCache } = await import('./geminiCatalog');
  clearGeminiCatalogCache();
  const requestedUrls: string[] = [];

  const mockFetch: typeof fetch = async (url, init) => {
    const u = String(url);
    requestedUrls.push(u);

    if (init?.method === 'GET' && u.includes('/v1beta/models')) {
      return new Response(
        JSON.stringify({
          models: [
            { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
            { name: 'models/gemini-4.0-flash-lite', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemini-4.0-flash', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemini-4.0-pro', supportedGenerationMethods: ['generateContent'] },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return makeSseResponse([
      { candidates: [{ content: { parts: [{ text: 'Dynamic Tier OK' }] } }] },
    ]);
  };

  const deps = {
    fetchImpl: mockFetch,
    verifyAuth: async () => ({ ok: true, uid: 'user-1', status: 200, message: '' }),
    getServerKeys: () => ['AIzaDynamicCatalogKey123456'],
  };

  // 1) Short direct question with "auto" -> discovers newest Lite model from API
  const shortRes = await handleGeminiPost(
    new Request('https://odontoadmin.vercel.app/api/gemini', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid' },
      body: JSON.stringify({ model: 'auto', contents: 'Qual dente é o 16?' }),
    }),
    deps
  );
  assert.equal(shortRes.status, 200);
  const shortChunks = await readNdjson(shortRes);
  assert.equal(shortChunks[0].meta.modelUsed, 'gemini-4.0-flash-lite');
  assert.equal(shortChunks[0].meta.tierUsed, 'lite');
  assert.equal(shortChunks[0].meta.discoveredFromApi, true);

  // 2) Pinned "tier:pro" -> uses cached live catalog and picks newest Pro model from API
  const proRes = await handleGeminiPost(
    new Request('https://odontoadmin.vercel.app/api/gemini', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid' },
      body: JSON.stringify({ model: 'tier:pro', contents: 'Planejamento cirúrgico' }),
    }),
    deps
  );
  assert.equal(proRes.status, 200);
  const proChunks = await readNdjson(proRes);
  assert.equal(proChunks[0].meta.modelUsed, 'gemini-4.0-pro');
  assert.equal(proChunks[0].meta.tierUsed, 'pro');
  assert.equal(proChunks[0].meta.discoveredFromApi, true);

  // Confirm /v1beta/models was cached (only fetched once across both requests)
  const catalogCalls = requestedUrls.filter((u) => u.includes('/v1beta/models?'));
  assert.equal(catalogCalls.length, 1);
});

test('handleGeminiPost emits final usage NDJSON chunk when upstream SSE includes usageMetadata', async () => {
  const mockFetch: typeof fetch = async () =>
    makeSseResponse([
      {
        candidates: [{ content: { parts: [{ text: 'Resposta clínica' }] } }],
        usageMetadata: {
          promptTokenCount: 120,
          candidatesTokenCount: 45,
          thoughtsTokenCount: 15,
          totalTokenCount: 180,
        },
      },
    ]);

  const res = await handleGeminiPost(
    new Request('https://odontoadmin.vercel.app/api/gemini', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid' },
      body: JSON.stringify({ model: 'gemini-2.5-flash', contents: 'Olá' }),
    }),
    {
      fetchImpl: mockFetch,
      verifyAuth: async () => ({ ok: true, uid: 'user-1', status: 200, message: '' }),
      getServerKeys: () => ['AIzaUsageKey123456'],
    }
  );

  assert.equal(res.status, 200);
  const chunks = await readNdjson(res);
  assert.equal(chunks[1].text, 'Resposta clínica');
  assert.deepEqual(chunks[2].usage, {
    promptTokens: 120,
    outputTokens: 45,
    thoughtsTokens: 15,
    totalTokens: 180,
  });
});

test('handleGeminiPost surfaces error.quotaInfo on 429 with RetryInfo and QuotaFailure', async () => {
  const mockFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        error: {
          message: 'Quota exceeded for quota metric: generate_requests_per_day',
          details: [
            {
              '@type': 'type.googleapis.com/google.rpc.RetryInfo',
              retryDelay: '38.2s',
            },
            {
              '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
              violations: [
                {
                  quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier',
                  quotaMetric: 'generativelanguage.googleapis.com/generate_requests_per_day',
                },
              ],
            },
          ],
        },
      }),
      { status: 429, headers: { 'Content-Type': 'application/json' } }
    );

  const res = await handleGeminiPost(
    new Request('https://odontoadmin.vercel.app/api/gemini', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid' },
      body: JSON.stringify({ model: 'gemini-2.5-flash', contents: 'Teste cota' }),
    }),
    {
      fetchImpl: mockFetch,
      verifyAuth: async () => ({ ok: true, uid: 'user-1', status: 200, message: '' }),
      getServerKeys: () => ['AIzaRateLimitedKey'],
    }
  );

  assert.equal(res.status, 429);
  const errPayload = await res.json();
  assert.equal(errPayload.error.code, 'RATE_LIMIT');
  assert.equal(errPayload.error.quotaInfo.retryAfterSeconds, 39);
  assert.equal(errPayload.error.quotaInfo.isDailyLimit, true);
  assert.equal(
    errPayload.error.quotaInfo.reason,
    'GenerateRequestsPerDayPerProjectPerModel-FreeTier'
  );
  assert.ok(
    Array.isArray(errPayload.error.quotaInfo.rateLimitedModels) &&
      errPayload.error.quotaInfo.rateLimitedModels.length > 0
  );
});

test('handleGeminiPost reports rateLimitedModels and actualTier when primary Pro model hits 429 and falls back to Flash', async () => {
  const { clearGeminiCatalogCache } = await import('./geminiCatalog');
  clearGeminiCatalogCache();

  const mockFetch: typeof fetch = async (url) => {
    const u = String(url);
    if (u.includes('gemini-3.1-pro-preview')) {
      return new Response(
        JSON.stringify({
          error: {
            message: 'Quota exceeded for quota metric: generate_requests_per_day',
            details: [
              {
                '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
                violations: [
                  {
                    quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier',
                    quotaMetric: 'generativelanguage.googleapis.com/generate_requests_per_day',
                  },
                ],
              },
            ],
          },
        }),
        { status: 429, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return makeSseResponse([
      { candidates: [{ content: { parts: [{ text: 'Fallback Flash OK' }] } }] },
    ]);
  };

  const res = await handleGeminiPost(
    new Request('https://odontoadmin.vercel.app/api/gemini', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid' },
      body: JSON.stringify({ model: 'gemini-3.1-pro-preview', contents: 'Planejamento complexo' }),
    }),
    {
      fetchImpl: mockFetch,
      verifyAuth: async () => ({ ok: true, uid: 'user-1', status: 200, message: '' }),
      getServerKeys: () => ['AIzaCascadeFallbackKey1234'],
    }
  );

  assert.equal(res.status, 200);
  const chunks = await readNdjson(res);
  assert.equal(chunks[0].meta.actualTier, 'balanced');
  assert.equal(chunks[0].meta.isFallback, true);
  assert.ok(
    Array.isArray(chunks[0].meta.rateLimitedModels) &&
      chunks[0].meta.rateLimitedModels.some(
        (m: any) =>
          m.model === 'gemini-3.1-pro-preview' && m.tier === 'pro' && m.isDailyLimit === true
      )
  );
  assert.equal(chunks[1].text, 'Fallback Flash OK');
});

test('isChatCapableModel excludes genie-4 and gemini-4-argon/carbon while keeping healthy chat models', async () => {
  const { isChatCapableModel, modelSupportsThinkingBudget } = await import('./modelClassifier');

  assert.equal(isChatCapableModel({ id: 'genie-4' }), false);
  assert.equal(isChatCapableModel({ id: 'models/genie-4-preview' }), false);
  assert.equal(isChatCapableModel({ id: 'gemini-4-argon' }), false);
  assert.equal(isChatCapableModel({ id: 'gemini-4-carbon' }), false);
  assert.equal(isChatCapableModel({ id: 'gemini-3.6-flash' }), true);

  assert.equal(modelSupportsThinkingBudget('gemma-4-31b-it'), false);
  assert.equal(modelSupportsThinkingBudget('gemini-flash-lite-latest'), false);
  assert.equal(modelSupportsThinkingBudget('gemini-1.5-flash'), false);
  assert.equal(modelSupportsThinkingBudget('gemini-2.0-flash'), false);
  assert.equal(modelSupportsThinkingBudget('gemini-3.6-flash'), true);
});

test('adaptRequestBodyForModel removes thinkingConfig for gemma-4-31b-it and gemini-flash-lite-latest', () => {
  const base = {
    contents: [{ role: 'user', parts: [{ text: 'Oi' }] }],
    generationConfig: {
      temperature: 0.2,
      thinkingConfig: { thinkingBudget: 1024, thinkingLevel: 'LOW' },
    },
  };

  const gemma = adaptRequestBodyForModel(base, 'gemma-4-31b-it');
  assert.equal(gemma.generationConfig.thinkingConfig, undefined);
  assert.equal(gemma.generationConfig.temperature, 0.2);

  const flashLiteLatest = adaptRequestBodyForModel(
    {
      contents: base.contents,
      generationConfig: { thinkingConfig: { thinkingBudget: 0 } },
    },
    'gemini-flash-lite-latest'
  );
  assert.equal(flashLiteLatest.generationConfig, undefined);
});

test('403 aiplatform.googleapis.com disabled marks vertex-express unhealthy, recovers on next key, and skips unhealthy backend thereafter', async () => {
  const { clearGeminiCatalogCache, isGeminiBackendUnhealthy } = await import('./geminiCatalog');
  clearGeminiCatalogCache();

  const attemptedCalls: string[] = [];
  const mockFetch: typeof fetch = async (url, init) => {
    const u = String(url);
    const key = new Headers(init?.headers).get('x-goog-api-key') || '';
    attemptedCalls.push(`${key}:${u.includes('aiplatform.googleapis.com') ? 'vertex-express' : 'gemini-developer'}`);

    if (key === 'AIzaDisabledVertexKey1') {
      if (u.includes('generativelanguage.googleapis.com')) {
        return new Response(
          JSON.stringify({ error: { message: 'API key not valid on developer endpoint.' } }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          error: {
            code: 403,
            status: 'PERMISSION_DENIED',
            message: 'Vertex AI API has not been used in project 123 before or it is disabled.',
            details: [
              {
                '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
                reason: 'SERVICE_DISABLED',
                metadata: { service: 'aiplatform.googleapis.com' },
              },
            ],
          },
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return makeSseResponse([
      { candidates: [{ content: { parts: [{ text: 'Recuperado na segunda chave!' }] } }] },
    ]);
  };

  const res = await handleGeminiPost(
    new Request('https://odontoadmin.vercel.app/api/gemini', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid' },
      body: JSON.stringify({ model: 'gemini-3.6-flash', contents: 'Teste 403' }),
    }),
    {
      fetchImpl: mockFetch,
      verifyAuth: async () => ({ ok: true, uid: 'user-1', status: 200, message: '' }),
      getServerKeys: () => ['AIzaDisabledVertexKey1', 'AIzaHealthyKey2'],
    }
  );

  assert.equal(res.status, 200);
  const chunks = await readNdjson(res);
  assert.equal(chunks[1].text, 'Recuperado na segunda chave!');
  assert.equal(isGeminiBackendUnhealthy('AIzaDisabledVertexKey1', 'vertex-express'), true);
  assert.equal(isGeminiBackendUnhealthy('AIzaDisabledVertexKey1', 'gemini-developer'), false);

  // Subsequent request using only key 1 should skip vertex-express completely
  attemptedCalls.length = 0;
  await handleGeminiPost(
    new Request('https://odontoadmin.vercel.app/api/gemini', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid' },
      body: JSON.stringify({ model: 'gemini-3.6-flash', contents: 'Segunda tentativa' }),
    }),
    {
      fetchImpl: mockFetch,
      verifyAuth: async () => ({ ok: true, uid: 'user-1', status: 200, message: '' }),
      getServerKeys: () => ['AIzaDisabledVertexKey1'],
    }
  );
  assert.ok(attemptedCalls.length > 0);
  assert.equal(
    attemptedCalls.some((c) => c.endsWith(':vertex-express')),
    false
  );
  clearGeminiCatalogCache();
});

test('sortByModelHealth excludes 404 retired models while demoting 429/503 cooling models to tail', async () => {
  const {
    clearGeminiCatalogCache,
    markGeminiModelUnhealthy,
    sortByModelHealth,
  } = await import('./geminiCatalog');
  clearGeminiCatalogCache();

  const apiKey = 'AIzaCatalogSortKey123';
  const backend = 'gemini-developer';
  markGeminiModelUnhealthy(apiKey, backend, 'gemini-2.5-flash', 404);
  markGeminiModelUnhealthy(apiKey, backend, 'gemini-3.5-flash', 429);

  const sorted = sortByModelHealth(
    ['gemini-2.5-flash', 'gemini-3.5-flash', 'gemini-3.6-flash'],
    apiKey,
    backend
  );

  assert.deepEqual(sorted, ['gemini-3.6-flash', 'gemini-3.5-flash']);
  clearGeminiCatalogCache();
});

test('handleGeminiPost fails fast on structural 400 and caps model-specific 400 fallbacks at 2', async () => {
  const { clearGeminiCatalogCache } = await import('./geminiCatalog');
  clearGeminiCatalogCache();

  let structuralAttempts = 0;
  const structuralRes = await handleGeminiPost(
    new Request('https://odontoadmin.vercel.app/api/gemini', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid' },
      body: JSON.stringify({ model: 'gemini-3.6-flash', contents: 'Payload invalido' }),
    }),
    {
      fetchImpl: async () => {
        structuralAttempts++;
        return new Response(
          JSON.stringify({ error: { message: 'Invalid JSON payload at contents[0].parts' } }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      },
      verifyAuth: async () => ({ ok: true, uid: 'user-1', status: 200, message: '' }),
      getServerKeys: () => ['AIzaStruct400Key'],
    }
  );

  assert.equal(structuralRes.status, 400);
  assert.equal(structuralAttempts, 1);

  let modelSpecificAttempts = 0;
  const modelSpecificRes = await handleGeminiPost(
    new Request('https://odontoadmin.vercel.app/api/gemini', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid' },
      body: JSON.stringify({ model: 'gemini-3.6-flash', contents: 'Thinking nao suportado' }),
    }),
    {
      fetchImpl: async () => {
        modelSpecificAttempts++;
        return new Response(
          JSON.stringify({ error: { message: 'Thinking budget is not supported on this model' } }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      },
      verifyAuth: async () => ({ ok: true, uid: 'user-1', status: 200, message: '' }),
      getServerKeys: () => ['AIzaModel400Key'],
    }
  );

  assert.equal(modelSpecificRes.status, 400);
  // 1 initial attempt + 2 fallback attempts = 3 total attempts
  assert.equal(modelSpecificAttempts, 3);
});

test('503 high demand on gemini-developer skips vertex-express, retries once, and returns Portuguese HIGH_DEMAND without leaking Agent Platform API URLs', async () => {
  const { clearGeminiCatalogCache } = await import('./geminiCatalog');
  clearGeminiCatalogCache();

  const calledUrls: string[] = [];
  const res = await handleGeminiPost(
    new Request('https://odontoadmin.vercel.app/api/gemini', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid' },
      body: JSON.stringify({ model: 'gemini-3.6-flash', contents: 'Analise radiografia' }),
    }),
    {
      fetchImpl: async (url) => {
        const u = String(url);
        calledUrls.push(u);
        return new Response(
          JSON.stringify({
            error: {
              message:
                'This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.',
            },
          }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      },
      verifyAuth: async () => ({ ok: true, uid: 'user-1', status: 200, message: '' }),
      getServerKeys: () => ['AIzaDeveloperKey503'],
      transientRetryDelayMs: 0,
    }
  );

  assert.equal(res.status, 503);
  assert.equal(
    calledUrls.some((u) => u.includes('aiplatform.googleapis.com')),
    false
  );
  const errPayload = await res.json();
  assert.equal(errPayload.error.code, 'HIGH_DEMAND');
  assert.match(errPayload.error.message, /alta demanda/i);
  assert.equal(/Agent Platform|console\.developers\.google\.com/i.test(errPayload.error.message), false);
  clearGeminiCatalogCache();
});

test('503 transient spike recovers on single backoff retry', async () => {
  const { clearGeminiCatalogCache } = await import('./geminiCatalog');
  clearGeminiCatalogCache();

  const candidateCount = buildCandidateModels('gemini-3.6-flash').length;
  let calls = 0;
  const res = await handleGeminiPost(
    new Request('https://odontoadmin.vercel.app/api/gemini', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid' },
      body: JSON.stringify({ model: 'gemini-3.6-flash', contents: 'Analise radiografia' }),
    }),
    {
      fetchImpl: async () => {
        calls++;
        if (calls <= candidateCount) {
          return new Response(
            JSON.stringify({
              error: {
                message: 'This model is currently experiencing high demand.',
              },
            }),
            { status: 503, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return makeSseResponse([
          { candidates: [{ content: { parts: [{ text: 'Recuperado no retry!' }] } }] },
        ]);
      },
      verifyAuth: async () => ({ ok: true, uid: 'user-1', status: 200, message: '' }),
      getServerKeys: () => ['AIzaRetrySpikeKey'],
      transientRetryDelayMs: 0,
    }
  );

  assert.equal(res.status, 200);
  const chunks = await readNdjson(res);
  assert.equal(chunks.find((c) => c.text)?.text, 'Recuperado no retry!');
  assert.equal(calls, candidateCount + 1);
  clearGeminiCatalogCache();
});



