import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FREE_NATIVE_PROVIDER_IDS,
  PROVIDER_TIER_FALLBACKS,
  isFreeNativeModelId,
  isFreeNativeProvider,
} from './universalModelCatalog';

test('modo nativo gratuito inclui Gemini, Mistral, OpenRouter e OpenCode', () => {
  assert.deepEqual([...FREE_NATIVE_PROVIDER_IDS], ['gemini', 'mistral', 'openrouter', 'opencode']);
  assert.equal(isFreeNativeProvider('opencode'), true);
  assert.equal(isFreeNativeProvider('openai'), false);
});

test('OpenRouter nativo: somente modelos :free em todos os níveis', () => {
  for (const tier of ['lite', 'balanced', 'pro'] as const) {
    const models = PROVIDER_TIER_FALLBACKS.openrouter[tier];
    assert.ok(models.length > 0, tier);
    assert.ok(models.every((m) => isFreeNativeModelId('openrouter', m)), tier);
  }
  assert.equal(isFreeNativeModelId('openrouter', 'openai/gpt-4o'), false);
  assert.equal(
    isFreeNativeModelId('openrouter', 'algum/modelo', {
      promptPricePerToken: 0,
      completionPricePerToken: 0,
    }),
    true
  );
});

test('OpenCode nativo: somente modelos free conhecidos', () => {
  for (const tier of ['lite', 'balanced', 'pro'] as const) {
    const models = PROVIDER_TIER_FALLBACKS.opencode[tier];
    assert.ok(models.length > 0, tier);
    assert.ok(models.every((m) => isFreeNativeModelId('opencode', m)), tier);
  }
  assert.equal(isFreeNativeModelId('opencode', 'big-pickle'), true);
  assert.equal(isFreeNativeModelId('opencode', 'claude-sonnet-4-5'), false);
});
