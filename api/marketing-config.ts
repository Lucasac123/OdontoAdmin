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
  decryptSecret,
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

const META_GRAPH_VERSION = 'v22.0';
const META_INSTAGRAM_SCOPES = [
  'instagram_basic',
  'instagram_content_publish',
  'pages_show_list',
  'pages_read_engagement',
  'business_management',
  'whatsapp_business_management',
  'whatsapp_business_messaging',
].join(',');

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

function htmlResponse(html: string, status = 200): Response {
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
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

function getMetaAppCreds() {
  const appId = sanitizeEnvValue(process.env.META_APP_ID);
  const appSecret = sanitizeEnvValue(process.env.META_APP_SECRET);
  const loginConfigId = sanitizeEnvValue(process.env.META_LOGIN_CONFIG_ID);
  const scopesOverride = sanitizeEnvValue(process.env.META_INSTAGRAM_SCOPES);
  return {
    appId,
    appSecret,
    loginConfigId,
    scopes: scopesOverride || META_INSTAGRAM_SCOPES,
    configured: Boolean(appId && appSecret),
  };
}

function resolveInstagramCallbackUrl(request: Request): string {
  const explicit = sanitizeEnvValue(process.env.META_INSTAGRAM_REDIRECT_URI);
  if (explicit) return explicit;
  return `${getRequestOrigin(request)}/api/marketing-config?action=instagram_callback`;
}

function renderInstagramPopupHtml(
  ok: boolean,
  message: string,
  extra?: {
    username?: string;
    whatsappNumber?: string;
    hasInstagram?: boolean;
    hasWhatsApp?: boolean;
  }
): string {
  const safeMsg = JSON.stringify(message);
  const safeUser = JSON.stringify(extra?.username || '');
  const safeWa = JSON.stringify(extra?.whatsappNumber || '');
  const hasInstagram = Boolean(extra?.hasInstagram);
  const hasWhatsApp = Boolean(extra?.hasWhatsApp);
  const heading = ok
    ? hasWhatsApp && hasInstagram
      ? 'Instagram e WhatsApp Oficial conectados!'
      : hasWhatsApp
        ? 'WhatsApp Oficial conectado com sucesso!'
        : 'Instagram conectado com sucesso!'
    : 'Não foi possível conectar a conta Meta';
  return `<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8" /><title>Meta · OdontoAdmin</title></head>
<body style="font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#faf7f2;color:#1c1917;">
  <div style="max-width:460px;padding:28px;border-radius:16px;background:#fff;border:1px solid #e7e5e4;text-align:center;">
    <h2 style="margin:0 0 8px;font-size:18px;">${heading}</h2>
    <p style="margin:0 0 18px;font-size:14px;color:#57534e;line-height:1.5;">${message.replace(/</g, '&lt;')}</p>
    <button onclick="window.close()" style="padding:10px 18px;border-radius:10px;border:none;background:#1c1917;color:#fff;font-weight:600;cursor:pointer;">Fechar janela</button>
  </div>
  <script>
    try {
      if (window.opener) {
        window.opener.postMessage({
          type: 'ODONTO_INSTAGRAM_AUTH',
          ok: ${ok ? 'true' : 'false'},
          message: ${safeMsg},
          username: ${safeUser},
          whatsappNumber: ${safeWa},
          hasInstagram: ${hasInstagram ? 'true' : 'false'},
          hasWhatsApp: ${hasWhatsApp ? 'true' : 'false'}
        }, '*');
      }
      if (${ok ? 'true' : 'false'}) {
        setTimeout(() => window.close(), 1400);
      }
    } catch (e) {}
  </script>
</body>
</html>`;
}

interface DiscoveredMetaWhatsApp {
  wabaId: string;
  wabaName: string;
  phoneNumberId: string;
  displayPhoneNumber: string;
  verifiedName: string;
  webhookSubscribed: boolean;
}

async function discoverMetaWhatsAppAccount(
  accessToken: string,
  appId: string,
  appSecret: string
): Promise<DiscoveredMetaWhatsApp | null> {
  type RawPhone = {
    id?: string;
    display_phone_number?: string;
    verified_name?: string;
  };
  type RawWaba = {
    id?: string;
    name?: string;
    phone_numbers?: { data?: RawPhone[] };
  };

  let pickedWabaId = '';
  let pickedWabaName = '';
  let pickedPhone: RawPhone | null = null;

  const inspectWabas = (wabas?: RawWaba[]) => {
    if (!Array.isArray(wabas)) return;
    for (const waba of wabas) {
      const phones = Array.isArray(waba?.phone_numbers?.data)
        ? waba.phone_numbers.data
        : [];
      const firstPhone = phones.find((p) => p?.id);
      if (waba?.id && firstPhone?.id) {
        pickedWabaId = String(waba.id);
        pickedWabaName = String(waba.name || '');
        pickedPhone = firstPhone;
        return;
      }
    }
  };

  // Strategy 1: Query user's Business Portfolios (owned + client WABAs)
  try {
    const bizParams = new URLSearchParams({
      fields:
        'id,name,owned_whatsapp_business_accounts{id,name,phone_numbers{id,display_phone_number,verified_name}},client_whatsapp_business_accounts{id,name,phone_numbers{id,display_phone_number,verified_name}}',
      access_token: accessToken,
    });
    const bizRes = await fetch(
      `https://graph.facebook.com/${META_GRAPH_VERSION}/me/businesses?${bizParams.toString()}`
    );
    if (bizRes.ok) {
      const bizJson = (await bizRes.json().catch(() => ({}))) as {
        data?: Array<{
          owned_whatsapp_business_accounts?: { data?: RawWaba[] };
          client_whatsapp_business_accounts?: { data?: RawWaba[] };
        }>;
      };
      const bizList = Array.isArray(bizJson.data) ? bizJson.data : [];
      for (const biz of bizList) {
        inspectWabas(biz?.owned_whatsapp_business_accounts?.data);
        if (pickedPhone) break;
        inspectWabas(biz?.client_whatsapp_business_accounts?.data);
        if (pickedPhone) break;
      }
    }
  } catch {
    // Fall through to granular_scopes discovery
  }

  // Strategy 2: Inspect debug_token granular_scopes (critical for Facebook Login for Business)
  if (!pickedPhone && appId && appSecret) {
    try {
      const debugParams = new URLSearchParams({
        input_token: accessToken,
        access_token: `${appId}|${appSecret}`,
      });
      const debugRes = await fetch(
        `https://graph.facebook.com/${META_GRAPH_VERSION}/debug_token?${debugParams.toString()}`
      );
      if (debugRes.ok) {
        const debugJson = (await debugRes.json().catch(() => ({}))) as {
          data?: {
            granular_scopes?: Array<{
              scope?: string;
              target_ids?: string[];
            }>;
          };
        };
        const scopes = Array.isArray(debugJson?.data?.granular_scopes)
          ? debugJson.data.granular_scopes
          : [];
        const wabaIds = new Set<string>();
        for (const s of scopes) {
          if (
            (s?.scope === 'whatsapp_business_management' ||
              s?.scope === 'whatsapp_business_messaging') &&
            Array.isArray(s?.target_ids)
          ) {
            for (const tid of s.target_ids) {
              if (tid) wabaIds.add(String(tid));
            }
          }
        }
        for (const wabaId of wabaIds) {
          const wabaParams = new URLSearchParams({
            fields: 'id,name,phone_numbers{id,display_phone_number,verified_name}',
            access_token: accessToken,
          });
          const wabaRes = await fetch(
            `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(wabaId)}?${wabaParams.toString()}`
          );
          if (wabaRes.ok) {
            const wabaJson = (await wabaRes.json().catch(() => ({}))) as RawWaba;
            inspectWabas([wabaJson]);
            if (pickedPhone) break;
          }
        }
      }
    } catch {
      // Optional fallback
    }
  }

  if (!pickedWabaId || !pickedPhone?.id) {
    return null;
  }

  // Subscribe app to this WABA's webhooks automatically
  let webhookSubscribed = false;
  try {
    const subRes = await fetch(
      `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(pickedWabaId)}/subscribed_apps`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      }
    );
    if (subRes.ok) {
      const subJson = (await subRes.json().catch(() => ({}))) as {
        success?: boolean;
      };
      webhookSubscribed = subJson?.success !== false;
    }
  } catch {
    webhookSubscribed = false;
  }

  return {
    wabaId: pickedWabaId,
    wabaName: pickedWabaName,
    phoneNumberId: String(pickedPhone.id),
    displayPhoneNumber: String(pickedPhone.display_phone_number || '').trim(),
    verifiedName: String(pickedPhone.verified_name || '').trim(),
    webhookSubscribed,
  };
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
    const reqUrl = new URL(request.url);
    const params = new URLSearchParams(reqUrl.searchParams);
    const rawAction = String(params.get('action') || '').trim();
    let action = rawAction;
    if (rawAction.includes('?')) {
      const qIdx = rawAction.indexOf('?');
      action = rawAction.slice(0, qIdx).trim();
      const extraQuery = rawAction.slice(qIdx + 1);
      if (extraQuery) {
        const extraParams = new URLSearchParams(extraQuery);
        extraParams.forEach((value, key) => {
          if (!params.has(key)) params.set(key, value);
        });
      }
    }
    const metaApp = getMetaAppCreds();
    const igCallbackUrl = resolveInstagramCallbackUrl(request);

    // Meta / Instagram Business OAuth callback (browser redirect verified via encrypted state)
    if (action === 'instagram_callback') {
      const error = params.get('error');
      const errorDescription =
        params.get('error_description') ||
        params.get('error_message');
      const code = params.get('code');
      const state = params.get('state');

      if (error) {
        const detail = errorDescription ? `${error} (${errorDescription})` : error;
        return htmlResponse(
          renderInstagramPopupHtml(false, `Autorização cancelada pela Meta: ${detail}`),
          400
        );
      }

      if (!code || !state || !metaApp.configured) {
        return htmlResponse(
          renderInstagramPopupHtml(
            false,
            'Parâmetros inválidos ou META_APP_ID / META_APP_SECRET não configurados no servidor.'
          ),
          400
        );
      }

      const decrypted = decryptSecret(state);
      let stateData: { uid?: string; redirectUri?: string; ts?: number } | null = null;
      try {
        stateData = decrypted ? JSON.parse(decrypted) : null;
      } catch {
        stateData = null;
      }

      if (!stateData?.uid || !stateData?.ts || Date.now() - stateData.ts > 15 * 60 * 1000) {
        return htmlResponse(
          renderInstagramPopupHtml(false, 'Sessão de conexão expirada. Tente conectar novamente.'),
          400
        );
      }

      // 1. Exchange code for short-lived user access token
      const tokenParams = new URLSearchParams({
        client_id: metaApp.appId,
        client_secret: metaApp.appSecret,
        redirect_uri: stateData.redirectUri || igCallbackUrl,
        code,
      });
      const tokenRes = await fetch(
        `https://graph.facebook.com/${META_GRAPH_VERSION}/oauth/access_token?${tokenParams.toString()}`
      );
      const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
        access_token?: string;
        error?: { message?: string };
      };
      if (!tokenRes.ok || !tokenJson.access_token) {
        return htmlResponse(
          renderInstagramPopupHtml(
            false,
            tokenJson?.error?.message || 'Não foi possível validar o código de login da Meta.'
          ),
          400
        );
      }

      // 2. Exchange for 60-day long-lived token
      let longLivedToken = tokenJson.access_token;
      try {
        const exchangeParams = new URLSearchParams({
          grant_type: 'fb_exchange_token',
          client_id: metaApp.appId,
          client_secret: metaApp.appSecret,
          fb_exchange_token: tokenJson.access_token,
        });
        const exchangeRes = await fetch(
          `https://graph.facebook.com/${META_GRAPH_VERSION}/oauth/access_token?${exchangeParams.toString()}`
        );
        const exchangeJson = (await exchangeRes.json().catch(() => ({}))) as {
          access_token?: string;
        };
        if (exchangeRes.ok && exchangeJson.access_token) {
          longLivedToken = exchangeJson.access_token;
        }
      } catch {
        // Keep short-lived token if exchange fails
      }

      // 3. Auto-discover Facebook Page & linked Instagram Business/Creator Account
      const pagesParams = new URLSearchParams({
        fields: 'id,name,access_token,instagram_business_account{id,username,name}',
        access_token: longLivedToken,
      });
      const pagesRes = await fetch(
        `https://graph.facebook.com/${META_GRAPH_VERSION}/me/accounts?${pagesParams.toString()}`
      );
      const pagesJson = (await pagesRes.json().catch(() => ({}))) as {
        data?: Array<{
          id?: string;
          name?: string;
          access_token?: string;
          instagram_business_account?: {
            id?: string;
            username?: string;
            name?: string;
          };
        }>;
        error?: { message?: string };
      };

      const pages = Array.isArray(pagesJson.data) ? pagesJson.data : [];
      const linkedPage = pages.find((p) => p?.instagram_business_account?.id);

      let igAccountId = linkedPage?.instagram_business_account?.id || '';
      let fbPageId = linkedPage?.id || '';
      let username =
        linkedPage?.instagram_business_account?.username ||
        linkedPage?.instagram_business_account?.name ||
        '';
      let bestToken = linkedPage?.access_token || longLivedToken;

      // Fallback for Unified Login / Business portfolios where IG account is linked via Business Manager
      if (!igAccountId) {
        try {
          const bizParams = new URLSearchParams({
            fields: 'id,name,owned_instagram_accounts{id,username,name}',
            access_token: longLivedToken,
          });
          const bizRes = await fetch(
            `https://graph.facebook.com/${META_GRAPH_VERSION}/me/businesses?${bizParams.toString()}`
          );
          const bizJson = (await bizRes.json().catch(() => ({}))) as {
            data?: Array<{
              owned_instagram_accounts?: {
                data?: Array<{ id?: string; username?: string; name?: string }>;
              };
            }>;
          };
          const bizList = Array.isArray(bizJson.data) ? bizJson.data : [];
          for (const biz of bizList) {
            const firstIg = biz?.owned_instagram_accounts?.data?.[0];
            if (firstIg?.id) {
              igAccountId = firstIg.id;
              username = firstIg.username || firstIg.name || '';
              bestToken = longLivedToken;
              break;
            }
          }
        } catch {
          // Optional business fallback
        }
      }

      // 4. Auto-discover WhatsApp Business Account (WABA) + Phone Number ID & subscribe webhooks
      const discoveredWa = await discoverMetaWhatsAppAccount(
        longLivedToken,
        metaApp.appId,
        metaApp.appSecret
      );

      if (!igAccountId && !discoveredWa) {
        return htmlResponse(
          renderInstagramPopupHtml(
            false,
            'Nenhuma conta comercial do Instagram ou conta do WhatsApp Business (Cloud API) foi encontrada neste login da Meta. Verifique se o Portfólio Empresarial e as permissões de Instagram/WhatsApp foram selecionados na tela da Meta e tente novamente.'
          ),
          400
        );
      }

      const existingIntegrations = await loadClinicIntegrations(stateData.uid).catch(
        () => null
      );
      const savePatch: Partial<MarketingIntegrationDoc> = {};

      if (igAccountId) {
        savePatch.instagramMeta = {
          instagramAccountId: igAccountId,
          facebookPageId: fbPageId,
          username,
          accessTokenEnc: encryptSecret(bestToken),
        };
      }

      if (discoveredWa) {
        const prevMetaWa = existingIntegrations?.metaWhatsApp || {};
        savePatch.metaWhatsApp = {
          ...prevMetaWa,
          phoneNumberId: discoveredWa.phoneNumberId,
          wabaId: discoveredWa.wabaId,
          wabaName: discoveredWa.wabaName,
          displayPhoneNumber: discoveredWa.displayPhoneNumber,
          verifiedName: discoveredWa.verifiedName,
          webhookSubscribed: discoveredWa.webhookSubscribed,
          accessTokenEnc: encryptSecret(longLivedToken),
        };
      }

      try {
        await saveClinicIntegrations(stateData.uid, savePatch);
      } catch (saveErr: any) {
        return htmlResponse(
          renderInstagramPopupHtml(
            false,
            `A Meta autorizou a conta, mas houve erro ao salvar no servidor: ${saveErr?.message || 'erro interno'}`
          ),
          500
        );
      }

      const connectedParts: string[] = [];
      if (igAccountId) {
        connectedParts.push(`Instagram ${username ? `@${username}` : igAccountId}`);
      }
      if (discoveredWa) {
        const waLabel =
          discoveredWa.displayPhoneNumber || discoveredWa.phoneNumberId;
        connectedParts.push(`WhatsApp Oficial (${waLabel})`);
      }

      return htmlResponse(
        renderInstagramPopupHtml(
          true,
          `${connectedParts.join(' e ')} conectado${connectedParts.length > 1 ? 's' : ''}! A clínica já está pronta para usar ${discoveredWa ? 'o Atendente IA e ' : ''}o Estúdio de Marketing.`,
          {
            username,
            whatsappNumber:
              discoveredWa?.displayPhoneNumber || discoveredWa?.phoneNumberId || '',
            hasInstagram: Boolean(igAccountId),
            hasWhatsApp: Boolean(discoveredWa),
          }
        )
      );
    }

    const authCheck = await verifyFirebaseIdToken(
      request.headers.get('authorization')
    );
    if (!authCheck.ok) {
      return jsonResponse({ error: authCheck.message }, authCheck.status);
    }

    const uid = authCheck.uid;

    if (action === 'instagram_auth_url') {
      if (!metaApp.configured) {
        return jsonResponse(
          {
            configured: false,
            callbackUrl: igCallbackUrl,
            error:
              'Configure META_APP_ID e META_APP_SECRET nas variáveis de ambiente da Vercel para habilitar o login em 1 clique do Instagram.',
          },
          400
        );
      }
      if (!isEncryptionConfigured()) {
        return jsonResponse(
          {
            configured: false,
            error: 'MARKETING_CONFIG_ENCRYPTION_KEY não configurada no servidor.',
          },
          500
        );
      }

      const encryptedState = encryptSecret(
        JSON.stringify({
          uid,
          redirectUri: igCallbackUrl,
          ts: Date.now(),
        })
      );

      const authParams = new URLSearchParams({
        client_id: metaApp.appId,
        redirect_uri: igCallbackUrl,
        state: encryptedState,
        response_type: 'code',
      });

      if (metaApp.loginConfigId) {
        authParams.set('config_id', metaApp.loginConfigId);
        authParams.set('override_default_response_type', 'true');
      } else {
        authParams.set('scope', metaApp.scopes);
      }

      return jsonResponse({
        ok: true,
        configured: true,
        url: `https://www.facebook.com/${META_GRAPH_VERSION}/dialog/oauth?${authParams.toString()}`,
        callbackUrl: igCallbackUrl,
      });
    }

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
      metaGlobal: `${origin}/api/whatsapp-webhook`,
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
          wabaId: waCreds.meta.wabaId,
          wabaName: waCreds.meta.wabaName,
          displayPhoneNumber: waCreds.meta.displayPhoneNumber,
          verifiedName: waCreds.meta.verifiedName,
          webhookSubscribed: waCreds.meta.webhookSubscribed,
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
          oauthConfigured: metaApp.configured,
          oauthCallbackUrl: igCallbackUrl,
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

    if (action === 'disconnect_instagram') {
      await saveClinicIntegrations(uid, { instagramMeta: {} });
      return jsonResponse({ ok: true, connected: false });
    }

    if (action === 'disconnect_meta_whatsapp') {
      await saveClinicIntegrations(uid, { metaWhatsApp: {} });
      return jsonResponse({ ok: true, connected: false });
    }

    if (action === 'disconnect_meta_all') {
      await saveClinicIntegrations(uid, {
        instagramMeta: {},
        metaWhatsApp: {},
      });
      return jsonResponse({ ok: true, connected: false });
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
            ...prev,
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
