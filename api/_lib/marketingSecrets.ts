import * as crypto from 'node:crypto';
import { sanitizeEnvValue } from './envKeys.js';
import {
  fsGetDoc,
  fsQueryByField,
  fsSetDoc,
  isFirestoreAdminConfigured,
} from './firestoreRest.js';

export type CredentialSource = 'app' | 'vercel' | 'missing';

export interface MarketingIntegrationDoc {
  dentistId: string;
  evolution?: {
    apiUrl?: string;
    apiKeyEnc?: string;
    instance?: string;
  };
  metaWhatsApp?: {
    phoneNumberId?: string;
    wabaId?: string;
    wabaName?: string;
    displayPhoneNumber?: string;
    verifiedName?: string;
    webhookSubscribed?: boolean;
    accessTokenEnc?: string;
    verifyTokenEnc?: string;
  };
  /** Top-level indexed fields for zero-config global Meta webhook routing */
  metaWhatsAppPhoneNumberId?: string;
  metaInstagramAccountId?: string;
  metaFacebookPageId?: string;
  zapi?: {
    instanceId?: string;
    tokenEnc?: string;
    clientTokenEnc?: string;
  };
  instagramMeta?: {
    instagramAccountId?: string;
    facebookPageId?: string;
    accessTokenEnc?: string;
    username?: string;
  };
  fishAudio?: {
    apiKeyEnc?: string;
    voiceId?: string;
    voiceName?: string;
  };
  geminiVoice?: {
    voiceId?: string;
    displayName?: string;
    createdAt?: string;
  };
  canvaMcp?: {
    accessTokenEnc?: string;
    refreshTokenEnc?: string;
    expiresAt?: string;
    displayName?: string;
    connectedAt?: string;
  };
  webhookSecretEnc?: string;
  updatedAt: string;
}

export interface ResolvedWhatsAppCredentials {
  evolution: {
    apiUrl: string;
    apiKey: string;
    instance: string;
    ready: boolean;
    source: CredentialSource;
  };
  meta: {
    phoneNumberId: string;
    wabaId: string;
    wabaName: string;
    displayPhoneNumber: string;
    verifiedName: string;
    webhookSubscribed: boolean;
    accessToken: string;
    verifyToken: string;
    ready: boolean;
    source: CredentialSource;
  };
  zapi: {
    instanceId: string;
    token: string;
    clientToken: string;
    ready: boolean;
    source: CredentialSource;
  };
  webhookSecret: string;
  webhookSecretSource: CredentialSource;
}

export interface ResolvedSocialCredentials {
  instagramAccountId: string;
  facebookPageId: string;
  accessToken: string;
  username?: string;
  ready: boolean;
  source: CredentialSource;
}

export interface ResolvedFishAudioCredentials {
  apiKey: string;
  voiceId: string;
  voiceName?: string;
  ready: boolean;
  source: CredentialSource;
}

const COLLECTION = 'marketing_integrations';
const ENC_PREFIX = 'v1:';

function getEncryptionSeed(env: Record<string, string | undefined> = process.env): string {
  return (
    sanitizeEnvValue(env.MARKETING_CONFIG_ENCRYPTION_KEY) ||
    sanitizeEnvValue(env.CRON_SECRET) ||
    sanitizeEnvValue(env.WHATSAPP_WEBHOOK_SECRET)
  );
}

export function isEncryptionConfigured(
  env: Record<string, string | undefined> = process.env
): boolean {
  return getEncryptionSeed(env).length > 0;
}

function deriveAesKey(
  env: Record<string, string | undefined> = process.env
): Buffer {
  const seed = getEncryptionSeed(env);
  if (!seed) {
    throw new Error(
      'MARKETING_CONFIG_ENCRYPTION_KEY (ou CRON_SECRET) não configurada na Vercel para criptografar credenciais.'
    );
  }
  return crypto.createHash('sha256').update(seed, 'utf8').digest();
}

export function encryptSecret(
  plaintext: string,
  env: Record<string, string | undefined> = process.env
): string {
  const clean = plaintext.trim();
  if (!clean) return '';
  const key = deriveAesKey(env);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString('base64url')}.${authTag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptSecret(
  ciphertext?: string | null,
  env: Record<string, string | undefined> = process.env
): string {
  if (!ciphertext || typeof ciphertext !== 'string') return '';
  const trimmed = ciphertext.trim();
  if (!trimmed) return '';
  if (!trimmed.startsWith(ENC_PREFIX)) return '';
  const payload = trimmed.slice(ENC_PREFIX.length);
  const parts = payload.split('.');
  if (parts.length !== 3) return '';

  try {
    const key = deriveAesKey(env);
    const iv = Buffer.from(parts[0], 'base64url');
    const authTag = Buffer.from(parts[1], 'base64url');
    const encrypted = Buffer.from(parts[2], 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

export function maskSecret(value?: string | null): string {
  const clean = typeof value === 'string' ? value.trim() : '';
  if (!clean) return '';
  if (clean.length <= 4) return '••••';
  return `••••${clean.slice(-4)}`;
}

export async function loadClinicIntegrations(
  dentistId?: string
): Promise<MarketingIntegrationDoc | null> {
  const cleanId = (dentistId || '').trim();
  if (!cleanId || !isFirestoreAdminConfigured()) {
    return null;
  }
  try {
    return await fsGetDoc<MarketingIntegrationDoc>(COLLECTION, cleanId);
  } catch (err) {
    console.warn('[marketingSecrets] Failed to load clinic integrations:', err);
    return null;
  }
}

export async function saveClinicIntegrations(
  dentistId: string,
  patch: Partial<MarketingIntegrationDoc>
): Promise<void> {
  const cleanId = dentistId.trim();
  if (!cleanId) {
    throw new Error('dentistId obrigatório para salvar integrações.');
  }
  if (!isFirestoreAdminConfigured()) {
    throw new Error(
      'FIREBASE_SERVICE_ACCOUNT_JSON não configurado na Vercel. Adicione a conta de serviço para salvar credenciais no app.'
    );
  }
  const normalizedPatch: Partial<MarketingIntegrationDoc> = { ...patch };
  if (patch.metaWhatsApp !== undefined) {
    normalizedPatch.metaWhatsAppPhoneNumberId = (
      patch.metaWhatsApp?.phoneNumberId || ''
    ).trim();
  }
  if (patch.instagramMeta !== undefined) {
    normalizedPatch.metaInstagramAccountId = (
      patch.instagramMeta?.instagramAccountId || ''
    ).trim();
    normalizedPatch.metaFacebookPageId = (
      patch.instagramMeta?.facebookPageId || ''
    ).trim();
  }

  await fsSetDoc(
    COLLECTION,
    cleanId,
    {
      ...normalizedPatch,
      dentistId: cleanId,
      updatedAt: new Date().toISOString(),
    },
    true
  );
}

export async function findDentistIdByMetaIdentifiers(params: {
  phoneNumberId?: string;
  instagramAccountId?: string;
  facebookPageId?: string;
}): Promise<string> {
  if (!isFirestoreAdminConfigured()) return '';

  const cleanPhoneId = (params.phoneNumberId || '').trim();
  if (cleanPhoneId) {
    try {
      const byTopLevel = await fsQueryByField<MarketingIntegrationDoc>(
        COLLECTION,
        'metaWhatsAppPhoneNumberId',
        cleanPhoneId
      );
      if (byTopLevel[0]?.dentistId || byTopLevel[0]?.id) {
        return byTopLevel[0].dentistId || byTopLevel[0].id;
      }
      const byNested = await fsQueryByField<MarketingIntegrationDoc>(
        COLLECTION,
        'metaWhatsApp.phoneNumberId',
        cleanPhoneId
      );
      if (byNested[0]?.dentistId || byNested[0]?.id) {
        return byNested[0].dentistId || byNested[0].id;
      }
    } catch (err) {
      console.warn('[marketingSecrets] Failed phoneNumberId lookup:', err);
    }
  }

  const cleanIgId = (params.instagramAccountId || '').trim();
  if (cleanIgId) {
    try {
      const byIgTop = await fsQueryByField<MarketingIntegrationDoc>(
        COLLECTION,
        'metaInstagramAccountId',
        cleanIgId
      );
      if (byIgTop[0]?.dentistId || byIgTop[0]?.id) {
        return byIgTop[0].dentistId || byIgTop[0].id;
      }
      const byIgNested = await fsQueryByField<MarketingIntegrationDoc>(
        COLLECTION,
        'instagramMeta.instagramAccountId',
        cleanIgId
      );
      if (byIgNested[0]?.dentistId || byIgNested[0]?.id) {
        return byIgNested[0].dentistId || byIgNested[0].id;
      }
    } catch (err) {
      console.warn('[marketingSecrets] Failed instagramAccountId lookup:', err);
    }
  }

  const cleanFbId = (params.facebookPageId || '').trim();
  if (cleanFbId) {
    try {
      const byFbTop = await fsQueryByField<MarketingIntegrationDoc>(
        COLLECTION,
        'metaFacebookPageId',
        cleanFbId
      );
      if (byFbTop[0]?.dentistId || byFbTop[0]?.id) {
        return byFbTop[0].dentistId || byFbTop[0].id;
      }
      const byFbNested = await fsQueryByField<MarketingIntegrationDoc>(
        COLLECTION,
        'instagramMeta.facebookPageId',
        cleanFbId
      );
      if (byFbNested[0]?.dentistId || byFbNested[0]?.id) {
        return byFbNested[0].dentistId || byFbNested[0].id;
      }
    } catch (err) {
      console.warn('[marketingSecrets] Failed facebookPageId lookup:', err);
    }
  }

  return '';
}

export function resolveWhatsAppCredentialsFromDoc(
  doc: MarketingIntegrationDoc | null,
  env: Record<string, string | undefined> = process.env,
  fallbackBotWebhookSecret?: string
): ResolvedWhatsAppCredentials {
  // Evolution API
  const appEvoUrl = (doc?.evolution?.apiUrl || '').trim().replace(/\/+$/, '');
  const appEvoKey = decryptSecret(doc?.evolution?.apiKeyEnc, env);
  const appEvoInstance = (doc?.evolution?.instance || '').trim();

  const envEvoUrl = sanitizeEnvValue(env.EVOLUTION_API_URL).replace(/\/+$/, '');
  const envEvoKey = sanitizeEnvValue(env.EVOLUTION_API_KEY);
  const envEvoInstance = sanitizeEnvValue(env.EVOLUTION_INSTANCE);

  const evoUrl = appEvoUrl || envEvoUrl;
  const evoKey = appEvoKey || envEvoKey;
  const evoInstance = appEvoInstance || envEvoInstance;
  const evoHasApp = Boolean(appEvoUrl && appEvoKey && appEvoInstance);
  const evoHasEnv = Boolean(envEvoUrl && envEvoKey && envEvoInstance);
  const evoReady = Boolean(evoUrl && evoKey && evoInstance);
  const evoSource: CredentialSource = evoHasApp
    ? 'app'
    : evoReady && evoHasEnv
      ? 'vercel'
      : evoReady
        ? 'app'
        : 'missing';

  // Meta WhatsApp Cloud API
  const appMetaPhone = (doc?.metaWhatsApp?.phoneNumberId || '').trim();
  const appMetaWabaId = (doc?.metaWhatsApp?.wabaId || '').trim();
  const appMetaWabaName = (doc?.metaWhatsApp?.wabaName || '').trim();
  const appMetaDisplayPhone = (doc?.metaWhatsApp?.displayPhoneNumber || '').trim();
  const appMetaVerifiedName = (doc?.metaWhatsApp?.verifiedName || '').trim();
  const appMetaWebhookSubscribed = Boolean(doc?.metaWhatsApp?.webhookSubscribed);
  const appMetaToken = decryptSecret(doc?.metaWhatsApp?.accessTokenEnc, env);
  const appMetaVerify = decryptSecret(doc?.metaWhatsApp?.verifyTokenEnc, env);

  const envMetaPhone = sanitizeEnvValue(env.WHATSAPP_PHONE_NUMBER_ID);
  const envMetaToken = sanitizeEnvValue(env.WHATSAPP_ACCESS_TOKEN);
  const envMetaVerify = sanitizeEnvValue(env.WHATSAPP_VERIFY_TOKEN);

  const metaPhone = appMetaPhone || envMetaPhone;
  const metaToken = appMetaToken || envMetaToken;
  const metaVerify = appMetaVerify || envMetaVerify;
  const metaHasApp = Boolean(appMetaPhone && appMetaToken);
  const metaHasEnv = Boolean(envMetaPhone && envMetaToken);
  const metaReady = Boolean(metaPhone && metaToken);
  const metaSource: CredentialSource = metaHasApp
    ? 'app'
    : metaReady && metaHasEnv
      ? 'vercel'
      : metaReady
        ? 'app'
        : 'missing';

  // Z-API
  const appZapiId = (doc?.zapi?.instanceId || '').trim();
  const appZapiToken = decryptSecret(doc?.zapi?.tokenEnc, env);
  const appZapiClient = decryptSecret(doc?.zapi?.clientTokenEnc, env);

  const envZapiId = sanitizeEnvValue(env.ZAPI_INSTANCE_ID);
  const envZapiToken = sanitizeEnvValue(env.ZAPI_TOKEN);
  const envZapiClient = sanitizeEnvValue(env.ZAPI_CLIENT_TOKEN);

  const zapiId = appZapiId || envZapiId;
  const zapiToken = appZapiToken || envZapiToken;
  const zapiClient = appZapiClient || envZapiClient;
  const zapiHasApp = Boolean(appZapiId && appZapiToken);
  const zapiHasEnv = Boolean(envZapiId && envZapiToken);
  const zapiReady = Boolean(zapiId && zapiToken);
  const zapiSource: CredentialSource = zapiHasApp
    ? 'app'
    : zapiReady && zapiHasEnv
      ? 'vercel'
      : zapiReady
        ? 'app'
        : 'missing';

  // Webhook secret
  const appWebhookSecret = decryptSecret(doc?.webhookSecretEnc, env);
  const legacyBotSecret = (fallbackBotWebhookSecret || '').trim();
  const envWebhookSecret = sanitizeEnvValue(env.WHATSAPP_WEBHOOK_SECRET);
  const webhookSecret = appWebhookSecret || legacyBotSecret || envWebhookSecret;
  const webhookSecretSource: CredentialSource =
    appWebhookSecret || legacyBotSecret
      ? 'app'
      : envWebhookSecret
        ? 'vercel'
        : 'missing';

  return {
    evolution: {
      apiUrl: evoUrl,
      apiKey: evoKey,
      instance: evoInstance,
      ready: evoReady,
      source: evoSource,
    },
    meta: {
      phoneNumberId: metaPhone,
      wabaId: appMetaWabaId,
      wabaName: appMetaWabaName,
      displayPhoneNumber: appMetaDisplayPhone,
      verifiedName: appMetaVerifiedName,
      webhookSubscribed: appMetaWebhookSubscribed,
      accessToken: metaToken,
      verifyToken: metaVerify,
      ready: metaReady,
      source: metaSource,
    },
    zapi: {
      instanceId: zapiId,
      token: zapiToken,
      clientToken: zapiClient,
      ready: zapiReady,
      source: zapiSource,
    },
    webhookSecret,
    webhookSecretSource,
  };
}

export async function resolveWhatsAppCredentials(
  dentistId?: string,
  fallbackBotWebhookSecret?: string
): Promise<ResolvedWhatsAppCredentials> {
  const doc = await loadClinicIntegrations(dentistId);
  return resolveWhatsAppCredentialsFromDoc(
    doc,
    process.env,
    fallbackBotWebhookSecret
  );
}

export function resolveSocialCredentialsFromDoc(
  doc: MarketingIntegrationDoc | null,
  env: Record<string, string | undefined> = process.env
): ResolvedSocialCredentials {
  const appIgId = (doc?.instagramMeta?.instagramAccountId || '').trim();
  const appFbId = (doc?.instagramMeta?.facebookPageId || '').trim();
  const appToken = decryptSecret(doc?.instagramMeta?.accessTokenEnc, env);
  const appUsername = (doc?.instagramMeta?.username || '').trim() || undefined;

  const envIgId = sanitizeEnvValue(env.META_INSTAGRAM_ACCOUNT_ID);
  const envFbId = sanitizeEnvValue(env.META_FACEBOOK_PAGE_ID);
  const envToken = sanitizeEnvValue(env.META_INSTAGRAM_ACCESS_TOKEN);

  const instagramAccountId = appIgId || envIgId;
  const facebookPageId = appFbId || envFbId;
  const accessToken = appToken || envToken;
  const ready = Boolean(instagramAccountId && accessToken);
  const source: CredentialSource =
    appIgId && appToken
      ? 'app'
      : ready && envIgId && envToken
        ? 'vercel'
        : ready
          ? 'app'
          : 'missing';

  return {
    instagramAccountId,
    facebookPageId,
    accessToken,
    username: appUsername,
    ready,
    source,
  };
}

export async function resolveSocialCredentials(
  dentistId: string
): Promise<ResolvedSocialCredentials> {
  const doc = await loadClinicIntegrations(dentistId);
  return resolveSocialCredentialsFromDoc(doc, process.env);
}

export function resolveFishAudioCredentialsFromDoc(
  doc: MarketingIntegrationDoc | null,
  env: Record<string, string | undefined> = process.env
): ResolvedFishAudioCredentials {
  const appKey = decryptSecret(doc?.fishAudio?.apiKeyEnc, env);
  const appVoiceId = (doc?.fishAudio?.voiceId || '').trim();
  const appVoiceName = (doc?.fishAudio?.voiceName || '').trim() || undefined;

  const envKey = sanitizeEnvValue(env.FISH_AUDIO_API_KEY);
  const envVoiceId = sanitizeEnvValue(env.FISH_AUDIO_VOICE_ID);

  const apiKey = appKey || envKey;
  const voiceId = appVoiceId || envVoiceId;
  const ready = Boolean(apiKey);
  const source: CredentialSource = appKey
    ? 'app'
    : apiKey && envKey
      ? 'vercel'
      : 'missing';

  return {
    apiKey,
    voiceId,
    voiceName: appVoiceName,
    ready,
    source,
  };
}

export async function resolveFishAudioCredentials(
  dentistId: string
): Promise<ResolvedFishAudioCredentials> {
  const doc = await loadClinicIntegrations(dentistId);
  return resolveFishAudioCredentialsFromDoc(doc, process.env);
}

export async function resolveGeminiVoiceProfile(
  dentistId: string
): Promise<{ voiceId: string; displayName: string; createdAt: string } | null> {
  const doc = await loadClinicIntegrations(dentistId);
  if (!doc?.geminiVoice?.voiceId) return null;
  return {
    voiceId: doc.geminiVoice.voiceId,
    displayName: doc.geminiVoice.displayName || 'Minha Voz (Gemini)',
    createdAt: doc.geminiVoice.createdAt || doc.updatedAt || new Date().toISOString(),
  };
}

export interface ResolvedCanvaMcpCredentials {
  accessToken: string;
  refreshToken: string;
  expiresAt?: string;
  displayName?: string;
  connectedAt?: string;
  ready: boolean;
}

export async function resolveCanvaMcpCredentials(
  dentistId: string
): Promise<ResolvedCanvaMcpCredentials | null> {
  const doc = await loadClinicIntegrations(dentistId);
  if (!doc?.canvaMcp?.accessTokenEnc) return null;
  const accessToken = decryptSecret(doc.canvaMcp.accessTokenEnc);
  if (!accessToken) return null;
  const refreshToken = decryptSecret(doc.canvaMcp.refreshTokenEnc);
  return {
    accessToken,
    refreshToken,
    expiresAt: doc.canvaMcp.expiresAt,
    displayName: doc.canvaMcp.displayName,
    connectedAt: doc.canvaMcp.connectedAt,
    ready: true,
  };
}

export async function saveCanvaMcpCredentials(
  dentistId: string,
  payload: {
    accessToken: string;
    refreshToken?: string;
    expiresAt?: string;
    displayName?: string;
  }
): Promise<void> {
  const now = new Date().toISOString();
  await saveClinicIntegrations(dentistId, {
    canvaMcp: {
      accessTokenEnc: encryptSecret(payload.accessToken),
      ...(payload.refreshToken
        ? { refreshTokenEnc: encryptSecret(payload.refreshToken) }
        : {}),
      ...(payload.expiresAt ? { expiresAt: payload.expiresAt } : {}),
      ...(payload.displayName ? { displayName: payload.displayName.slice(0, 120) } : {}),
      connectedAt: now,
    },
  });
}

export async function clearCanvaMcpCredentials(dentistId: string): Promise<void> {
  await saveClinicIntegrations(dentistId, {
    canvaMcp: {
      accessTokenEnc: '',
      refreshTokenEnc: '',
      expiresAt: '',
      displayName: '',
      connectedAt: '',
    },
  });
}
