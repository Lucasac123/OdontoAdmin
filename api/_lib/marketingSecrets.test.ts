import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decryptSecret,
  encryptSecret,
  isEncryptionConfigured,
  MarketingIntegrationDoc,
  maskSecret,
  resolveFishAudioCredentialsFromDoc,
  resolveSocialCredentialsFromDoc,
  resolveWhatsAppCredentialsFromDoc,
} from './marketingSecrets';

const TEST_ENV: Record<string, string | undefined> = {
  MARKETING_CONFIG_ENCRYPTION_KEY: 'test-encryption-key-32-chars-minimum-odonto',
  EVOLUTION_API_URL: 'https://evo.vercel-fallback.example/',
  EVOLUTION_API_KEY: 'vercel-evo-key-1234',
  EVOLUTION_INSTANCE: 'vercel-instance',
  WHATSAPP_WEBHOOK_SECRET: 'vercel-webhook-secret-9999',
  META_INSTAGRAM_ACCOUNT_ID: '17841400000000001',
  META_INSTAGRAM_ACCESS_TOKEN: 'ig-vercel-token-5678',
  FISH_AUDIO_API_KEY: 'fish-vercel-key-8888',
  FISH_AUDIO_VOICE_ID: 'fish-voice-vercel-1',
};

test('encryptSecret / decryptSecret round-trip with AES-256-GCM', () => {
  assert.equal(isEncryptionConfigured(TEST_ENV), true);

  const secret = 'eaA-secret-token-odontoadmin-2026';
  const encrypted = encryptSecret(secret, TEST_ENV);
  assert.ok(encrypted.startsWith('v1:'), 'encrypted payload should start with v1:');
  assert.ok(!encrypted.includes(secret), 'ciphertext must not leak plaintext');

  const decrypted = decryptSecret(encrypted, TEST_ENV);
  assert.equal(decrypted, secret);

  // Wrong key should return empty string cleanly without throwing
  const wrongKeyDecrypted = decryptSecret(encrypted, {
    MARKETING_CONFIG_ENCRYPTION_KEY: 'completely-different-key',
  });
  assert.equal(wrongKeyDecrypted, '');
});

test('maskSecret hides everything except last 4 chars', () => {
  assert.equal(maskSecret(''), '');
  assert.equal(maskSecret('1234'), '••••');
  assert.equal(maskSecret('sk_live_abc123456789'), '••••6789');
});

test('resolveWhatsAppCredentialsFromDoc prioritizes app config over Vercel env fallback', () => {
  const emptyDocResult = resolveWhatsAppCredentialsFromDoc(null, TEST_ENV);
  assert.equal(emptyDocResult.evolution.ready, true);
  assert.equal(emptyDocResult.evolution.source, 'vercel');
  assert.equal(emptyDocResult.evolution.apiUrl, 'https://evo.vercel-fallback.example');
  assert.equal(emptyDocResult.webhookSecret, 'vercel-webhook-secret-9999');
  assert.equal(emptyDocResult.webhookSecretSource, 'vercel');

  const appDoc: MarketingIntegrationDoc = {
    dentistId: 'dentist-1',
    evolution: {
      apiUrl: 'https://evo.clinica-app.example/',
      apiKeyEnc: encryptSecret('app-evo-key-abcd', TEST_ENV),
      instance: 'clinica-app',
    },
    webhookSecretEnc: encryptSecret('app-webhook-secret-1111', TEST_ENV),
    updatedAt: new Date().toISOString(),
  };

  const appOverrideResult = resolveWhatsAppCredentialsFromDoc(appDoc, TEST_ENV);
  assert.equal(appOverrideResult.evolution.ready, true);
  assert.equal(appOverrideResult.evolution.source, 'app');
  assert.equal(appOverrideResult.evolution.apiUrl, 'https://evo.clinica-app.example');
  assert.equal(appOverrideResult.evolution.apiKey, 'app-evo-key-abcd');
  assert.equal(appOverrideResult.evolution.instance, 'clinica-app');
  assert.equal(appOverrideResult.webhookSecret, 'app-webhook-secret-1111');
  assert.equal(appOverrideResult.webhookSecretSource, 'app');
});

test('resolveSocialCredentialsFromDoc falls back to Vercel when app doc is empty', () => {
  const vercelSocial = resolveSocialCredentialsFromDoc(null, TEST_ENV);
  assert.equal(vercelSocial.ready, true);
  assert.equal(vercelSocial.source, 'vercel');
  assert.equal(vercelSocial.instagramAccountId, '17841400000000001');
  assert.equal(vercelSocial.accessToken, 'ig-vercel-token-5678');

  const appDoc: MarketingIntegrationDoc = {
    dentistId: 'dentist-1',
    instagramMeta: {
      instagramAccountId: '17849999999999999',
      facebookPageId: '99887766',
      accessTokenEnc: encryptSecret('ig-app-token-wxyz', TEST_ENV),
      username: 'clinica.sorriso',
    },
    updatedAt: new Date().toISOString(),
  };

  const appSocial = resolveSocialCredentialsFromDoc(appDoc, TEST_ENV);
  assert.equal(appSocial.ready, true);
  assert.equal(appSocial.source, 'app');
  assert.equal(appSocial.instagramAccountId, '17849999999999999');
  assert.equal(appSocial.accessToken, 'ig-app-token-wxyz');
  assert.equal(appSocial.username, 'clinica.sorriso');
});

test('resolveFishAudioCredentialsFromDoc prioritizes app secrets over Vercel env', () => {
  const fromVercel = resolveFishAudioCredentialsFromDoc(null, TEST_ENV);
  assert.equal(fromVercel.ready, true);
  assert.equal(fromVercel.source, 'vercel');
  assert.equal(fromVercel.apiKey, 'fish-vercel-key-8888');
  assert.equal(fromVercel.voiceId, 'fish-voice-vercel-1');

  const appDoc: MarketingIntegrationDoc = {
    dentistId: 'dentist-1',
    fishAudio: {
      apiKeyEnc: encryptSecret('fish-app-key-9999', TEST_ENV),
      voiceId: 'fish-voice-app-42',
      voiceName: 'Dra. Marina',
    },
    updatedAt: new Date().toISOString(),
  };

  const fromApp = resolveFishAudioCredentialsFromDoc(appDoc, TEST_ENV);
  assert.equal(fromApp.ready, true);
  assert.equal(fromApp.source, 'app');
  assert.equal(fromApp.apiKey, 'fish-app-key-9999');
  assert.equal(fromApp.voiceId, 'fish-voice-app-42');
  assert.equal(fromApp.voiceName, 'Dra. Marina');
});
