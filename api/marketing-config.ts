import * as crypto from 'node:crypto';
import type { WhatsAppBotConfig } from '../src/types.js';
import { mergeWhatsAppBotConfig } from '../src/utils/whatsappScheduling.js';
import {
  getServerGeminiKeyEntries,
  hasServerGeminiKey,
  isVertexExpressApiKey,
  sanitizeEnvValue,
} from './_lib/envKeys.js';
import {
  fsGetDoc,
  isFirestoreAdminConfigured,
} from './_lib/firestoreRest.js';
import {
  encryptSecret,
  isEncryptionConfigured,
  loadClinicIntegrations,
  maskSecret,
  resolveFishAudioCredentialsFromDoc,
  resolveSocialCredentialsFromDoc,
  resolveWhatsAppCredentialsFromDoc,
  saveClinicIntegrations,
  type MarketingIntegrationDoc,
} from './_lib/marketingSecrets.js';
import { verifyFirebaseIdToken } from './_lib/verifyFirebaseAuth.js';
import { handleStudioReferencePost } from './_lib/studioReference.js';

export const maxDuration = 30;

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

function getRequestOrigin(request: Request): string {
  try {
    const url = new URL(request.url);
    const forwardedProto = request.headers.get('x-forwarded-proto');
    const forwardedHost = request.headers.get('x-forwarded-host');
    if (forwardedHost) {
      return `${forwardedProto || 'https'}://${forwardedHost}`;
    }
    return url.origin;
  } catch {
    return 'https://seu-dominio.vercel.app';
  }
}

function buildMissingVercelEnvTemplate(status: {
  geminiReady: boolean;
  firebaseAdminReady: boolean;
  blobReady: boolean;
  cronSecretReady: boolean;
  webhookSecretReady: boolean;
  verifyTokenReady: boolean;
  encryptionReady: boolean;
}): string {
  const lines: string[] = [];
  if (!status.geminiReady) {
    lines.push('GEMINI_API_KEY=COLE_SUA_CHAVE_GEMINI_AQUI');
  }
  if (!status.firebaseAdminReady) {
    lines.push(
      'FIREBASE_SERVICE_ACCOUNT_JSON={"type":"service_account","project_id":"...","private_key":"...","client_email":"..."}'
    );
  }
  if (!status.blobReady) {
    lines.push('BLOB_READ_WRITE_TOKEN=CONECTE_VERCEL_BLOB_NO_PAINEL_STORAGE');
  }
  if (!status.cronSecretReady) {
    lines.push('CRON_SECRET=GERE_UM_SEGREDO_ALEATORIO');
  }
  if (!status.webhookSecretReady) {
    lines.push('WHATSAPP_WEBHOOK_SECRET=GERE_UM_SEGREDO_ALEATORIO');
  }
  if (!status.verifyTokenReady) {
    lines.push('WHATSAPP_VERIFY_TOKEN=GERE_UM_SEGREDO_ALEATORIO');
  }
  if (!status.encryptionReady) {
    lines.push('MARKETING_CONFIG_ENCRYPTION_KEY=GERE_UM_SEGREDO_HEX_32_BYTES');
  }
  return lines.join('\n');
}

export async function GET(request: Request) {
  try {
    const authCheck = await verifyFirebaseIdToken(
      request.headers.get('authorization')
    );
    if (!authCheck.ok) {
      return jsonResponse({ error: authCheck.message }, authCheck.status);
    }

    const uid = authCheck.uid;
    const origin = getRequestOrigin(request);
    const firestoreAdminReady = isFirestoreAdminConfigured();

    let botConfig: WhatsAppBotConfig = mergeWhatsAppBotConfig(null);
    if (firestoreAdminReady) {
      const userDoc = await fsGetDoc<Record<string, any>>('users', uid).catch(
        () => null
      );
      if (userDoc?.whatsappBotConfig) {
        botConfig = mergeWhatsAppBotConfig(userDoc.whatsappBotConfig);
      }
    }

    const doc = await loadClinicIntegrations(uid);
    const waCreds = resolveWhatsAppCredentialsFromDoc(
      doc,
      process.env,
      botConfig.webhookSecret
    );
    const socialCreds = resolveSocialCredentialsFromDoc(doc, process.env);
    const fishCreds = resolveFishAudioCredentialsFromDoc(doc, process.env);

    const geminiKeyEntries = getServerGeminiKeyEntries();
    const geminiReady = hasServerGeminiKey();
    const blobReady = Boolean(
      sanitizeEnvValue(process.env.BLOB_READ_WRITE_TOKEN)
    );
    const cronSecretReady = Boolean(
      sanitizeEnvValue(process.env.CRON_SECRET) ||
        sanitizeEnvValue(process.env.WHATSAPP_CRON_SECRET)
    );
    const webhookSecretReady = Boolean(waCreds.webhookSecret);
    const verifyTokenReady = Boolean(waCreds.meta.verifyToken);
    const encryptionReady = isEncryptionConfigured();

    const secretQuery = waCreds.webhookSecret
      ? `&secret=${encodeURIComponent(waCreds.webhookSecret)}`
      : '';
    const webhookUrls = {
      evolution: `${origin}/api/whatsapp-webhook?dentistId=${encodeURIComponent(uid)}&provider=evolution${secretQuery}`,
      meta: `${origin}/api/whatsapp-webhook?dentistId=${encodeURIComponent(uid)}&provider=meta${secretQuery}`,
      zapi: `${origin}/api/whatsapp-webhook?dentistId=${encodeURIComponent(uid)}&provider=zapi${secretQuery}`,
    };
    const cronSecretForUrl =
      sanitizeEnvValue(process.env.WHATSAPP_CRON_SECRET) ||
      sanitizeEnvValue(process.env.CRON_SECRET) ||
      waCreds.webhookSecret ||
      'SEU_SEGREDO_CRON';
    const cronUrl = `${origin}/api/whatsapp-reminders?dentistId=${encodeURIComponent(uid)}&secret=${encodeURIComponent(cronSecretForUrl)}`;

    const missingVercelEnvTemplate = buildMissingVercelEnvTemplate({
      geminiReady,
      firebaseAdminReady: firestoreAdminReady,
      blobReady,
      cronSecretReady,
      webhookSecretReady,
      verifyTokenReady,
      encryptionReady,
    });

    return jsonResponse({
      ok: true,
      serverChecklist: {
        gemini: {
          ready: geminiReady,
          envVars: ['GEMINI_API_KEY'],
          source: geminiKeyEntries[0]?.envName || null,
          backend: geminiKeyEntries[0]
            ? isVertexExpressApiKey(geminiKeyEntries[0].key)
              ? 'vertex-express'
              : 'gemini-developer'
            : null,
          description:
            'Alimenta a Atendente IA, Geração de Imagens/Vídeos e Voz IA.',
        },
        firebaseAdmin: {
          ready: firestoreAdminReady,
          envVars: ['FIREBASE_SERVICE_ACCOUNT_JSON'],
          description:
            'Permite que o webhook e as automações leiam/gravem sua Agenda e salvem chaves criptografadas no app.',
        },
        blobStorage: {
          ready: blobReady,
          envVars: ['BLOB_READ_WRITE_TOKEN'],
          description:
            'Armazena vídeos, imagens IA e narrações com URL pública para o Estúdio e Instagram.',
        },
        cronSecret: {
          ready: cronSecretReady,
          envVars: ['CRON_SECRET'],
          description:
            'Autentica os disparos automáticos de lembretes 24h e publicações agendadas.',
        },
        webhookSecret: {
          ready: webhookSecretReady,
          envVars: ['WHATSAPP_WEBHOOK_SECRET'],
          description: 'Protege o endpoint do webhook contra chamadas externas.',
        },
        verifyToken: {
          ready: verifyTokenReady,
          envVars: ['WHATSAPP_VERIFY_TOKEN'],
          description: 'Token de verificação exigido pela Meta Cloud API.',
        },
        encryptionKey: {
          ready: encryptionReady,
          envVars: ['MARKETING_CONFIG_ENCRYPTION_KEY'],
          description:
            'Criptografa (AES-256-GCM) credenciais salvas diretamente pelo app.',
        },
      },
      providers: {
        evolution: {
          ready: waCreds.evolution.ready,
          source: waCreds.evolution.source,
          apiUrl: waCreds.evolution.apiUrl,
          instance: waCreds.evolution.instance,
          apiKeyMasked: maskSecret(waCreds.evolution.apiKey),
        },
        metaWhatsApp: {
          ready: waCreds.meta.ready,
          source: waCreds.meta.source,
          phoneNumberId: waCreds.meta.phoneNumberId,
          accessTokenMasked: maskSecret(waCreds.meta.accessToken),
          verifyTokenMasked: maskSecret(waCreds.meta.verifyToken),
        },
        zapi: {
          ready: waCreds.zapi.ready,
          source: waCreds.zapi.source,
          instanceId: waCreds.zapi.instanceId,
          tokenMasked: maskSecret(waCreds.zapi.token),
          clientTokenMasked: maskSecret(waCreds.zapi.clientToken),
        },
        instagramMeta: {
          ready: socialCreds.ready,
          source: socialCreds.source,
          instagramAccountId: socialCreds.instagramAccountId,
          facebookPageId: socialCreds.facebookPageId,
          username: socialCreds.username || '',
          accessTokenMasked: maskSecret(socialCreds.accessToken),
        },
        fishAudio: {
          ready: fishCreds.ready,
          source: fishCreds.source,
          voiceId: fishCreds.voiceId,
          voiceName: fishCreds.voiceName || '',
          apiKeyMasked: maskSecret(fishCreds.apiKey),
        },
        geminiVoice: {
          ready: Boolean(doc?.geminiVoice?.voiceId),
          voiceId: doc?.geminiVoice?.voiceId || '',
          displayName: doc?.geminiVoice?.displayName || '',
          createdAt: doc?.geminiVoice?.createdAt || '',
        },
      },
      webhookSecretMasked: maskSecret(waCreds.webhookSecret),
      webhookSecretSource: waCreds.webhookSecretSource,
      webhookUrls,
      cronUrl,
      missingVercelEnvTemplate,
    });
  } catch (err: any) {
    console.error('[api/marketing-config] GET error:', err);
    return jsonResponse(
      { error: err?.message || 'Erro ao carregar diagnóstico de marketing.' },
      500
    );
  }
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  if (
    url.searchParams.get('route') === 'studio-reference' ||
    url.pathname.endsWith('/studio-reference')
  ) {
    return await handleStudioReferencePost(request);
  }

  try {
    const authCheck = await verifyFirebaseIdToken(
      request.headers.get('authorization')
    );
    if (!authCheck.ok) {
      return jsonResponse({ error: authCheck.message }, authCheck.status);
    }

    const uid = authCheck.uid;
    const body = (await request.json().catch(() => ({}))) as Record<
      string,
      any
    >;
    const action = String(body?.action || '').trim();

    if (action === 'generate_secret') {
      return jsonResponse({
        ok: true,
        secret: crypto.randomBytes(24).toString('base64url'),
      });
    }

    if (action === 'save') {
      if (!isFirestoreAdminConfigured()) {
        return jsonResponse(
          {
            error:
              'Para salvar chaves pelo app, adicione primeiro FIREBASE_SERVICE_ACCOUNT_JSON nas variáveis de ambiente da Vercel e faça Redeploy.',
          },
          503
        );
      }

      const existingDoc = (await loadClinicIntegrations(uid)) || {
        dentistId: uid,
        updatedAt: new Date().toISOString(),
      };
      const patch: Partial<MarketingIntegrationDoc> = {};

      if (body.evolution && typeof body.evolution === 'object') {
        if (body.evolution.clear) {
          patch.evolution = {};
        } else {
          const prev = existingDoc.evolution || {};
          const nextApiUrl =
            typeof body.evolution.apiUrl === 'string'
              ? body.evolution.apiUrl.trim().replace(/\/+$/, '')
              : prev.apiUrl;
          const nextInstance =
            typeof body.evolution.instance === 'string'
              ? body.evolution.instance.trim()
              : prev.instance;
          const rawApiKey =
            typeof body.evolution.apiKey === 'string'
              ? body.evolution.apiKey.trim()
              : '';
          patch.evolution = {
            apiUrl: nextApiUrl || '',
            instance: nextInstance || '',
            apiKeyEnc: rawApiKey
              ? encryptSecret(rawApiKey)
              : prev.apiKeyEnc || '',
          };
        }
      }

      if (body.metaWhatsApp && typeof body.metaWhatsApp === 'object') {
        if (body.metaWhatsApp.clear) {
          patch.metaWhatsApp = {};
        } else {
          const prev = existingDoc.metaWhatsApp || {};
          const nextPhoneId =
            typeof body.metaWhatsApp.phoneNumberId === 'string'
              ? body.metaWhatsApp.phoneNumberId.trim()
              : prev.phoneNumberId;
          const rawToken =
            typeof body.metaWhatsApp.accessToken === 'string'
              ? body.metaWhatsApp.accessToken.trim()
              : '';
          const rawVerify =
            typeof body.metaWhatsApp.verifyToken === 'string'
              ? body.metaWhatsApp.verifyToken.trim()
              : '';
          patch.metaWhatsApp = {
            phoneNumberId: nextPhoneId || '',
            accessTokenEnc: rawToken
              ? encryptSecret(rawToken)
              : prev.accessTokenEnc || '',
            verifyTokenEnc: rawVerify
              ? encryptSecret(rawVerify)
              : prev.verifyTokenEnc || '',
          };
        }
      }

      if (body.zapi && typeof body.zapi === 'object') {
        if (body.zapi.clear) {
          patch.zapi = {};
        } else {
          const prev = existingDoc.zapi || {};
          const nextId =
            typeof body.zapi.instanceId === 'string'
              ? body.zapi.instanceId.trim()
              : prev.instanceId;
          const rawToken =
            typeof body.zapi.token === 'string' ? body.zapi.token.trim() : '';
          const rawClientToken =
            typeof body.zapi.clientToken === 'string'
              ? body.zapi.clientToken.trim()
              : '';
          patch.zapi = {
            instanceId: nextId || '',
            tokenEnc: rawToken ? encryptSecret(rawToken) : prev.tokenEnc || '',
            clientTokenEnc: rawClientToken
              ? encryptSecret(rawClientToken)
              : prev.clientTokenEnc || '',
          };
        }
      }

      if (body.instagramMeta && typeof body.instagramMeta === 'object') {
        if (body.instagramMeta.clear) {
          patch.instagramMeta = {};
        } else {
          const prev = existingDoc.instagramMeta || {};
          const nextIgId =
            typeof body.instagramMeta.instagramAccountId === 'string'
              ? body.instagramMeta.instagramAccountId.trim()
              : prev.instagramAccountId;
          const nextFbId =
            typeof body.instagramMeta.facebookPageId === 'string'
              ? body.instagramMeta.facebookPageId.trim()
              : prev.facebookPageId;
          const rawToken =
            typeof body.instagramMeta.accessToken === 'string'
              ? body.instagramMeta.accessToken.trim()
              : '';
          patch.instagramMeta = {
            instagramAccountId: nextIgId || '',
            facebookPageId: nextFbId || '',
            username:
              typeof body.instagramMeta.username === 'string'
                ? body.instagramMeta.username.trim()
                : prev.username || '',
            accessTokenEnc: rawToken
              ? encryptSecret(rawToken)
              : prev.accessTokenEnc || '',
          };
        }
      }

      if (body.fishAudio && typeof body.fishAudio === 'object') {
        if (body.fishAudio.clear) {
          patch.fishAudio = {};
        } else {
          const prev = existingDoc.fishAudio || {};
          const rawKey =
            typeof body.fishAudio.apiKey === 'string'
              ? body.fishAudio.apiKey.trim()
              : '';
          const nextVoiceId =
            typeof body.fishAudio.voiceId === 'string'
              ? body.fishAudio.voiceId.trim()
              : prev.voiceId;
          const nextVoiceName =
            typeof body.fishAudio.voiceName === 'string'
              ? body.fishAudio.voiceName.trim()
              : prev.voiceName;
          patch.fishAudio = {
            apiKeyEnc: rawKey ? encryptSecret(rawKey) : prev.apiKeyEnc || '',
            voiceId: nextVoiceId || '',
            voiceName: nextVoiceName || '',
          };
        }
      }

      if (typeof body.webhookSecret === 'string' && body.webhookSecret.trim()) {
        patch.webhookSecretEnc = encryptSecret(body.webhookSecret.trim());
      }

      await saveClinicIntegrations(uid, patch);
      return jsonResponse({
        ok: true,
        message: 'Credenciais salvas e criptografadas com sucesso no servidor.',
      });
    }

    if (action === 'test_provider') {
      const provider = String(body?.provider || '').trim();
      const doc = await loadClinicIntegrations(uid);
      const waCreds = resolveWhatsAppCredentialsFromDoc(doc, process.env);
      const socialCreds = resolveSocialCredentialsFromDoc(doc, process.env);
      const fishCreds = resolveFishAudioCredentialsFromDoc(doc, process.env);

      if (provider === 'evolution') {
        const apiUrl = (
          String(body?.credentials?.apiUrl || '') || waCreds.evolution.apiUrl
        )
          .trim()
          .replace(/\/+$/, '');
        const apiKey = (
          String(body?.credentials?.apiKey || '') || waCreds.evolution.apiKey
        ).trim();
        const instance = (
          String(body?.credentials?.instance || '') || waCreds.evolution.instance
        ).trim();

        if (!apiUrl || !apiKey || !instance) {
          return jsonResponse(
            {
              ok: false,
              error:
                'Preencha URL da Evolution API, API Key e Nome da Instância.',
            },
            400
          );
        }

        const stateRes = await fetch(
          `${apiUrl}/instance/connectionState/${encodeURIComponent(instance)}`,
          { headers: { apikey: apiKey } }
        );
        const stateText = await stateRes.text().catch(() => '');
        if (!stateRes.ok) {
          return jsonResponse(
            {
              ok: false,
              error: `Evolution HTTP ${stateRes.status}: ${stateText.slice(0, 200)}`,
            },
            502
          );
        }
        const stateJson = (() => {
          try {
            return JSON.parse(stateText);
          } catch {
            return {};
          }
        })();
        const state =
          stateJson?.instance?.state || stateJson?.state || 'unknown';

        let qrBase64: string | undefined;
        let pairingCode: string | undefined;
        if (state !== 'open') {
          const connectRes = await fetch(
            `${apiUrl}/instance/connect/${encodeURIComponent(instance)}`,
            { headers: { apikey: apiKey } }
          ).catch(() => null);
          if (connectRes?.ok) {
            const connectJson = await connectRes.json().catch(() => ({}));
            qrBase64 =
              typeof connectJson?.base64 === 'string'
                ? connectJson.base64
                : typeof connectJson?.qrcode?.base64 === 'string'
                  ? connectJson.qrcode.base64
                  : undefined;
            pairingCode =
              typeof connectJson?.pairingCode === 'string'
                ? connectJson.pairingCode
                : undefined;
          }
        }

        return jsonResponse({
          ok: true,
          connected: state === 'open',
          state,
          qrBase64,
          pairingCode,
          message:
            state === 'open'
              ? `Instância "${instance}" conectada e pronta para enviar/receber!`
              : `Instância encontrada (status: ${state}). Escaneie o QR Code para conectar o WhatsApp.`,
        });
      }

      if (provider === 'meta') {
        const phoneNumberId = (
          String(body?.credentials?.phoneNumberId || '') ||
          waCreds.meta.phoneNumberId
        ).trim();
        const accessToken = (
          String(body?.credentials?.accessToken || '') ||
          waCreds.meta.accessToken
        ).trim();

        if (!phoneNumberId || !accessToken) {
          return jsonResponse(
            {
              ok: false,
              error: 'Informe o Phone Number ID e o Access Token da Meta.',
            },
            400
          );
        }

        const res = await fetch(
          `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}?fields=display_phone_number,verified_name`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return jsonResponse(
            {
              ok: false,
              error:
                data?.error?.message || `Meta Graph API HTTP ${res.status}`,
            },
            502
          );
        }
        return jsonResponse({
          ok: true,
          connected: true,
          displayPhone: data?.display_phone_number || '',
          verifiedName: data?.verified_name || '',
          message: `Número oficial verificado: ${data?.display_phone_number || phoneNumberId}${
            data?.verified_name ? ` (${data.verified_name})` : ''
          }.`,
        });
      }

      if (provider === 'zapi') {
        const instanceId = (
          String(body?.credentials?.instanceId || '') || waCreds.zapi.instanceId
        ).trim();
        const token = (
          String(body?.credentials?.token || '') || waCreds.zapi.token
        ).trim();
        const clientToken = (
          String(body?.credentials?.clientToken || '') ||
          waCreds.zapi.clientToken
        ).trim();

        if (!instanceId || !token) {
          return jsonResponse(
            { ok: false, error: 'Informe Instance ID e Token da Z-API.' },
            400
          );
        }

        const headers: Record<string, string> = {};
        if (clientToken) headers['Client-Token'] = clientToken;
        const res = await fetch(
          `https://api.z-api.io/instances/${encodeURIComponent(instanceId)}/token/${encodeURIComponent(token)}/status`,
          { headers }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return jsonResponse(
            { ok: false, error: data?.error || `Z-API HTTP ${res.status}` },
            502
          );
        }
        return jsonResponse({
          ok: true,
          connected: Boolean(data?.connected),
          message: data?.connected
            ? 'Instância Z-API conectada!'
            : `Z-API respondeu (connected: ${String(data?.connected)}).`,
        });
      }

      if (provider === 'instagram') {
        const igId = (
          String(body?.credentials?.instagramAccountId || '') ||
          socialCreds.instagramAccountId
        ).trim();
        const accessToken = (
          String(body?.credentials?.accessToken || '') ||
          socialCreds.accessToken
        ).trim();

        if (!igId || !accessToken) {
          return jsonResponse(
            {
              ok: false,
              error:
                'Informe o Instagram Business Account ID e o Access Token.',
            },
            400
          );
        }

        const res = await fetch(
          `https://graph.facebook.com/v21.0/${encodeURIComponent(igId)}?fields=id,username,name,profile_picture_url`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return jsonResponse(
            {
              ok: false,
              error:
                data?.error?.message ||
                `Meta Instagram Graph HTTP ${res.status}`,
            },
            502
          );
        }

        if (data?.username && isFirestoreAdminConfigured()) {
          await saveClinicIntegrations(uid, {
            instagramMeta: {
              ...(doc?.instagramMeta || {}),
              instagramAccountId: igId,
              username: String(data.username),
            },
          }).catch(() => {});
        }

        return jsonResponse({
          ok: true,
          connected: true,
          username: data?.username || '',
          name: data?.name || '',
          message: `Instagram conectado: @${data?.username || igId}`,
        });
      }

      if (provider === 'fish_audio') {
        const apiKey = (
          String(body?.credentials?.apiKey || '') || fishCreds.apiKey
        ).trim();
        const voiceId = (
          String(body?.credentials?.voiceId || '') || fishCreds.voiceId
        ).trim();

        if (!apiKey) {
          return jsonResponse(
            { ok: false, error: 'Informe sua Fish Audio API Key.' },
            400
          );
        }

        const endpoint = voiceId
          ? `https://api.fish.audio/model/${encodeURIComponent(voiceId)}`
          : 'https://api.fish.audio/model?self=true&page_size=10';
        const res = await fetch(endpoint, {
          headers: { Authorization: `Bearer ${apiKey}` },
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return jsonResponse(
            {
              ok: false,
              error:
                data?.message ||
                data?.detail ||
                `Fish Audio HTTP ${res.status}`,
            },
            502
          );
        }

        const models = Array.isArray(data?.items)
          ? data.items.map((m: any) => ({
              id: String(m._id || m.id || ''),
              title: String(m.title || 'Voz sem nome'),
            }))
          : data?._id || data?.id
            ? [
                {
                  id: String(data._id || data.id),
                  title: String(data.title || 'Voz selecionada'),
                },
              ]
            : [];

        return jsonResponse({
          ok: true,
          connected: true,
          models,
          message:
            models.length > 0
              ? `Fish Audio conectado! ${models.length} modelo(s) de voz disponível(is).`
              : 'Fish Audio conectado! Chave válida (envie sua amostra ou informe o Reference ID da voz).',
        });
      }

      return jsonResponse({ error: `Provedor inválido: ${provider}` }, 400);
    }

    if (action === 'register_evolution_webhook') {
      const origin = getRequestOrigin(request);
      const doc = await loadClinicIntegrations(uid);
      const waCreds = resolveWhatsAppCredentialsFromDoc(doc, process.env);

      const apiUrl = (
        String(body?.apiUrl || '') || waCreds.evolution.apiUrl
      )
        .trim()
        .replace(/\/+$/, '');
      const apiKey = (
        String(body?.apiKey || '') || waCreds.evolution.apiKey
      ).trim();
      const instance = (
        String(body?.instance || '') || waCreds.evolution.instance
      ).trim();

      if (!apiUrl || !apiKey || !instance) {
        return jsonResponse(
          {
            error:
              'Salve ou preencha URL, API Key e Nome da Instância da Evolution API antes de registrar o webhook.',
          },
          400
        );
      }

      const secretParam = waCreds.webhookSecret
        ? `&secret=${encodeURIComponent(waCreds.webhookSecret)}`
        : '';
      const webhookUrl = `${origin}/api/whatsapp-webhook?dentistId=${encodeURIComponent(uid)}&provider=evolution${secretParam}`;

      // Try Evolution v2 nested format first, then v1 flat format
      let res = await fetch(
        `${apiUrl}/webhook/set/${encodeURIComponent(instance)}`,
        {
          method: 'POST',
          headers: {
            apikey: apiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            webhook: {
              enabled: true,
              url: webhookUrl,
              webhookByEvents: false,
              webhookBase64: false,
              events: ['MESSAGES_UPSERT'],
            },
          }),
        }
      );

      if (!res.ok) {
        res = await fetch(
          `${apiUrl}/webhook/set/${encodeURIComponent(instance)}`,
          {
            method: 'POST',
            headers: {
              apikey: apiKey,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              enabled: true,
              url: webhookUrl,
              webhook_by_events: false,
              events: ['MESSAGES_UPSERT'],
            }),
          }
        );
      }

      const txt = await res.text().catch(() => '');
      if (!res.ok) {
        return jsonResponse(
          {
            ok: false,
            error: `Não foi possível registrar o webhook na Evolution (HTTP ${res.status}): ${txt.slice(0, 200)}`,
          },
          502
        );
      }

      return jsonResponse({
        ok: true,
        webhookUrl,
        message:
          'Webhook registrado automaticamente na Evolution API (evento MESSAGES_UPSERT)!',
      });
    }

    return jsonResponse({ error: `Ação desconhecida: ${action}` }, 400);
  } catch (err: any) {
    console.error('[api/marketing-config] POST error:', err);
    return jsonResponse(
      { error: err?.message || 'Erro ao processar configuração de marketing.' },
      500
    );
  }
}
