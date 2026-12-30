import * as crypto from 'node:crypto';
import type {
  Appointment,
  Patient,
  WhatsAppBotConfig,
  WhatsAppConversation,
  WhatsAppConversationMessage,
  WhatsAppProviderType,
} from '../src/types.js';
import {
  matchesHandoffKeyword,
  mergeWhatsAppBotConfig,
  phonesMatch,
} from '../src/utils/whatsappScheduling.js';
import {
  applyCentralAiConfigToWhatsApp,
  buildCentralAiConfig,
} from '../src/utils/centralAiConfig.js';
import {
  fsGetDoc,
  fsQueryByField,
  fsSetDoc,
  isFirestoreAdminConfigured,
} from './_lib/firestoreRest.js';
import {
  getWhatsAppProviderStatus,
  parseIncomingWebhook,
  sendWhatsAppReply,
} from './_lib/whatsappProvider.js';
import { runWhatsAppAiAgent } from './_lib/whatsappAiAgent.js';
import { handleWhatsAppQrPost } from './_lib/whatsappQr.js';
import { hasServerGeminiKey, sanitizeEnvValue } from './_lib/envKeys.js';
import {
  findDentistIdByMetaIdentifiers,
  isEncryptionConfigured,
  loadClinicIntegrations,
  resolveSocialCredentialsFromDoc,
  resolveWhatsAppCredentials,
  resolveWhatsAppCredentialsFromDoc,
} from './_lib/marketingSecrets.js';

export const maxDuration = 120;

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

function verifyMetaHubSignature(
  rawBody: string,
  signatureHeader: string | null,
  appSecret: string
): 'valid' | 'invalid' | 'missing' {
  const sig = (signatureHeader || '').trim();
  if (!sig) return 'missing';
  if (!appSecret || !sig.startsWith('sha256=')) return 'invalid';
  const expectedHex = crypto
    .createHmac('sha256', appSecret)
    .update(rawBody, 'utf8')
    .digest('hex');
  const receivedHex = sig.slice('sha256='.length).trim().toLowerCase();
  if (expectedHex.length !== receivedHex.length) return 'invalid';
  try {
    const ok = crypto.timingSafeEqual(
      Buffer.from(expectedHex, 'hex'),
      Buffer.from(receivedHex, 'hex')
    );
    return ok ? 'valid' : 'invalid';
  } catch {
    return 'invalid';
  }
}

function detectTrackingOriginFromText(text: string): {
  origin?: 'studio' | 'campaign';
  sourceProjectId?: string;
  sourceLabel?: string;
} {
  if (!text) return {};
  const m = text.match(/\[Ref:\s*(ST|CP)-([A-Za-z0-9_-]{3,40})\]/i);
  if (!m) return {};
  const prefix = m[1].toUpperCase();
  const id = m[2];
  return {
    origin: prefix === 'ST' ? 'studio' : 'campaign',
    sourceProjectId: prefix === 'ST' ? id : undefined,
    sourceLabel: prefix === 'ST' ? `Estúdio (${id})` : `Campanha (${id})`,
  };
}

function parseInstagramDirectWebhook(body: any): {
  senderId: string;
  recipientAccountId?: string;
  text: string;
  messageId?: string;
  isEcho: boolean;
} | null {
  if (body?.object !== 'instagram' || !Array.isArray(body?.entry)) return null;
  for (const entry of body.entry) {
    const entryId = entry?.id ? String(entry.id).trim() : undefined;
    const messaging = Array.isArray(entry?.messaging) ? entry.messaging : [];
    for (const evt of messaging) {
      const senderId = String(evt?.sender?.id || '').trim();
      const recipientId = evt?.recipient?.id
        ? String(evt.recipient.id).trim()
        : entryId;
      const text = String(evt?.message?.text || '').trim();
      const messageId = evt?.message?.mid ? String(evt.message.mid) : undefined;
      const isEcho = Boolean(evt?.message?.is_echo);
      if (senderId && text) {
        return {
          senderId,
          recipientAccountId: recipientId || entryId,
          text,
          messageId,
          isEcho,
        };
      }
    }
  }
  return null;
}

async function sendInstagramDirectReply(
  recipientId: string,
  text: string,
  accessToken: string
): Promise<{ ok: boolean; error?: string }> {
  if (!accessToken) {
    return { ok: false, error: 'Token Meta/Instagram não configurado.' };
  }
  try {
    const res = await fetch('https://graph.facebook.com/v22.0/me/messages', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        recipient: { id: recipientId },
        message: { text },
      }),
    });
    if (!res.ok) {
      return { ok: false, error: `Instagram Graph API ${res.status}` };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Erro de rede no Instagram Graph API.' };
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get('hub.mode');
  const token = url.searchParams.get('hub.verify_token');
  const challenge = url.searchParams.get('hub.challenge');

  const dentistIdParam = (
    url.searchParams.get('dentistId') ||
    sanitizeEnvValue(process.env.WHATSAPP_DEFAULT_DENTIST_ID)
  ).trim();
  const resolvedCreds = dentistIdParam
    ? await resolveWhatsAppCredentials(dentistIdParam)
    : await resolveWhatsAppCredentials();

  // Meta WhatsApp Cloud API Webhook Verification Challenge
  if (mode === 'subscribe' && challenge) {
    const expectedToken =
      resolvedCreds.meta.verifyToken ||
      sanitizeEnvValue(process.env.WHATSAPP_VERIFY_TOKEN);
    if (expectedToken && token === expectedToken) {
      return new Response(challenge, {
        status: 200,
        headers: { 'Content-Type': 'text/plain' },
      });
    }
    return new Response('Forbidden: invalid verify token', { status: 403 });
  }

  const geminiReady = hasServerGeminiKey();
  const providers = getWhatsAppProviderStatus(resolvedCreds);
  const cronSecretConfigured = Boolean(
    sanitizeEnvValue(process.env.WHATSAPP_CRON_SECRET) ||
      sanitizeEnvValue(process.env.CRON_SECRET)
  );
  const webhookSecretConfigured = Boolean(resolvedCreds.webhookSecret);
  const verifyTokenConfigured = Boolean(resolvedCreds.meta.verifyToken);
  const blobReady = Boolean(sanitizeEnvValue(process.env.BLOB_READ_WRITE_TOKEN));

  return jsonResponse({
    status: 'ok',
    service: 'OdontoAdmin WhatsApp Webhook',
    firestoreAdminReady: isFirestoreAdminConfigured(),
    geminiReady,
    blobReady,
    encryptionReady: isEncryptionConfigured(),
    providers,
    cronSecretConfigured,
    webhookSecretConfigured,
    verifyTokenConfigured,
    timestamp: new Date().toISOString(),
  });
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  if (
    url.searchParams.get('route') === 'whatsapp-qr' ||
    url.pathname.endsWith('/whatsapp-qr')
  ) {
    return await handleWhatsAppQrPost(request);
  }

  try {
    const rawBody = await request.text();
    let body: any = null;
    try {
      body = rawBody ? JSON.parse(rawBody) : null;
    } catch {
      body = null;
    }
    if (!body) {
      return jsonResponse({ error: 'Payload JSON inválido.' }, 400);
    }

    const metaAppSecret = sanitizeEnvValue(process.env.META_APP_SECRET);
    const metaSigStatus = verifyMetaHubSignature(
      rawBody,
      request.headers.get('x-hub-signature-256'),
      metaAppSecret
    );
    if (metaSigStatus === 'invalid' && metaAppSecret) {
      return jsonResponse({ error: 'Assinatura Meta inválida.' }, 401);
    }

    const providerHint = (url.searchParams.get('provider') || undefined) as
      | WhatsAppProviderType
      | undefined;

    const igDirect = parseInstagramDirectWebhook(body);
    const isInstagramChannel = Boolean(igDirect);
    const incoming = igDirect
      ? {
          provider: 'meta' as WhatsAppProviderType,
          fromPhone: `ig_${igDirect.senderId}`,
          senderName: `Instagram ${igDirect.senderId.slice(-4)}`,
          text: igDirect.text,
          messageId: igDirect.messageId,
          phoneNumberId: undefined,
          mediaType: undefined,
          isFromMe: igDirect.isEcho,
        }
      : parseIncomingWebhook(body, providerHint);
    if (!incoming || incoming.isFromMe) {
      return jsonResponse({ ok: true, ignored: true });
    }

    if (!isFirestoreAdminConfigured()) {
      return jsonResponse(
        {
          error:
            'Firestore Admin não configurado (defina FIREBASE_SERVICE_ACCOUNT_JSON nas variáveis de ambiente da Vercel).',
        },
        503
      );
    }

    let dentistId = (url.searchParams.get('dentistId') || '').trim();
    if (!dentistId && (incoming.phoneNumberId || igDirect?.recipientAccountId)) {
      dentistId = await findDentistIdByMetaIdentifiers({
        phoneNumberId: incoming.phoneNumberId,
        instagramAccountId: igDirect?.recipientAccountId,
        facebookPageId: igDirect?.recipientAccountId,
      });
    }
    if (!dentistId) {
      dentistId = sanitizeEnvValue(process.env.WHATSAPP_DEFAULT_DENTIST_ID);
    }

    if (!dentistId) {
      return jsonResponse(
        {
          error:
            'Nenhuma clínica encontrada para este webhook (informe dentistId na URL ou conecte o número via Meta Cloud API no painel).',
        },
        400
      );
    }

    const [userDoc, integrationDoc] = await Promise.all([
      fsGetDoc<Record<string, any>>('users', dentistId),
      loadClinicIntegrations(dentistId),
    ]);
    const mergedBotConfig: WhatsAppBotConfig = mergeWhatsAppBotConfig(
      userDoc?.whatsappBotConfig
    );
    // Config central: horário/textos da clínica vêm do perfil (users/{uid}), fonte única
    // também usada pelo Atendente IA e pelo simulador. Nada redigitado na tela do bot.
    const botConfig: WhatsAppBotConfig = applyCentralAiConfigToWhatsApp(
      mergedBotConfig,
      buildCentralAiConfig({ clinicProfile: userDoc as any, whatsAppConfig: mergedBotConfig })
    );
    const resolvedCreds = resolveWhatsAppCredentialsFromDoc(
      integrationDoc,
      process.env,
      botConfig.webhookSecret
    );
    const socialCreds = resolveSocialCredentialsFromDoc(integrationDoc, process.env);

    // Validate shared secret unless request was cryptographically signed by Meta
    const suppliedSecret = (
      url.searchParams.get('secret') ||
      request.headers.get('x-webhook-secret') ||
      ''
    ).trim();
    const expectedSecret = resolvedCreds.webhookSecret;
    if (
      metaSigStatus !== 'valid' &&
      expectedSecret &&
      suppliedSecret !== expectedSecret
    ) {
      return jsonResponse({ error: 'Webhook secret inválido.' }, 401);
    }

    const convId = `${dentistId}_${incoming.fromPhone}`;
    const existingConv = await fsGetDoc<WhatsAppConversation>(
      'whatsapp_conversations',
      convId
    );
    const existingMessages = Array.isArray(existingConv?.messages)
      ? existingConv.messages
      : [];

    // Deduplicate webhook retries by external messageId
    if (
      incoming.messageId &&
      existingMessages.some((m) => m.externalId === incoming.messageId)
    ) {
      return jsonResponse({ ok: true, ignored: true, reason: 'duplicate_message' });
    }

    const detectedOrigin = detectTrackingOriginFromText(incoming.text);
    const resolvedOrigin =
      detectedOrigin.origin || existingConv?.origin || 'organic';
    const resolvedSourceProjectId =
      detectedOrigin.sourceProjectId || existingConv?.sourceProjectId;
    const resolvedSourceLabel =
      detectedOrigin.sourceLabel || existingConv?.sourceLabel;
    const nowIso = new Date().toISOString();

    const patientMsg: WhatsAppConversationMessage = {
      id: `msg_${Date.now()}_in`,
      ...(incoming.messageId ? { externalId: incoming.messageId } : {}),
      role: 'patient',
      text: incoming.text,
      ...(incoming.mediaType ? { mediaType: incoming.mediaType } : {}),
      timestamp: nowIso,
    };

    // If bot is disabled or conversation is under human handoff, just record message
    if (!botConfig.enabled || existingConv?.status === 'human_handoff') {
      const updatedMessages = [...existingMessages, patientMsg].slice(-40);
      await fsSetDoc('whatsapp_conversations', convId, {
        dentistId,
        phone: incoming.fromPhone,
        patientId: existingConv?.patientId || '',
        patientName:
          existingConv?.patientName ||
          incoming.senderName ||
          `Paciente ${incoming.fromPhone.slice(-4)}`,
        status: existingConv?.status || 'human_handoff',
        origin: resolvedOrigin,
        ...(resolvedSourceProjectId ? { sourceProjectId: resolvedSourceProjectId } : {}),
        ...(resolvedSourceLabel ? { sourceLabel: resolvedSourceLabel } : {}),
        lastMessageText: incoming.text,
        lastMessageAt: nowIso,
        messages: updatedMessages,
        updatedAt: nowIso,
      });

      return jsonResponse({
        ok: true,
        replied: false,
        reason: !botConfig.enabled ? 'bot_disabled' : 'human_handoff',
      });
    }

    const resolveOutboundProvider = (): WhatsAppProviderType => {
      if (incoming.provider === 'meta' && resolvedCreds.meta.ready) return 'meta';
      if (incoming.provider === 'evolution' && resolvedCreds.evolution.ready) return 'evolution';
      if (incoming.provider === 'zapi' && resolvedCreds.zapi.ready) return 'zapi';
      return botConfig.provider || incoming.provider;
    };
    const instagramReplyToken =
      socialCreds.accessToken ||
      resolvedCreds.meta.accessToken ||
      sanitizeEnvValue(process.env.META_PAGE_ACCESS_TOKEN);

    // Check explicit handoff keywords before calling AI
    const matchedKeyword = matchesHandoffKeyword(
      incoming.text,
      botConfig.handoffKeywords
    );
    if (matchedKeyword) {
      const handoffReply =
        'Entendi! Para cuidar disso com toda atenção, encaminhei sua mensagem para nossa equipe de atendimento. Em instantes alguém da clínica continuará por aqui.';
      const activeProvider = resolveOutboundProvider();
      const sendRes = isInstagramChannel && igDirect
        ? await sendInstagramDirectReply(
            igDirect.senderId,
            handoffReply,
            instagramReplyToken
          )
        : await sendWhatsAppReply(
            activeProvider,
            incoming.fromPhone,
            handoffReply,
            resolvedCreds
          );

      const botMsg: WhatsAppConversationMessage = {
        id: `msg_${Date.now()}_out`,
        role: 'assistant',
        text: handoffReply,
        timestamp: new Date().toISOString(),
        toolUsed: `handoff_keyword:${matchedKeyword}`,
      };

      const updatedMessages = [...existingMessages, patientMsg, botMsg].slice(
        -40
      );
      await fsSetDoc('whatsapp_conversations', convId, {
        dentistId,
        phone: incoming.fromPhone,
        patientId: existingConv?.patientId || '',
        patientName:
          existingConv?.patientName ||
          incoming.senderName ||
          `Paciente ${incoming.fromPhone.slice(-4)}`,
        status: 'human_handoff',
        handoffReason: `Palavra-chave: "${matchedKeyword}"`,
        origin: resolvedOrigin,
        ...(resolvedSourceProjectId ? { sourceProjectId: resolvedSourceProjectId } : {}),
        ...(resolvedSourceLabel ? { sourceLabel: resolvedSourceLabel } : {}),
        lastMessageText: handoffReply,
        lastMessageAt: botMsg.timestamp,
        messages: updatedMessages,
        updatedAt: botMsg.timestamp,
      });

      return jsonResponse({
        ok: true,
        replied: sendRes.ok,
        status: 'human_handoff',
        sendError: sendRes.error,
      });
    }

    // Load clinic patients & appointments for real availability and booking
    const [patients, appointments] = await Promise.all([
      fsQueryByField<Patient>('patients', 'dentistId', dentistId),
      fsQueryByField<Appointment>('appointments', 'dentistId', dentistId),
    ]);

    const matchedPatient =
      patients.find((p) => phonesMatch(p.phone, incoming.fromPhone)) || null;

    const clinicName =
      String(userDoc?.clinicName || '').trim() || 'Clínica Odontológica';
    const dentistName =
      String(userDoc?.name || '').trim() || 'Cirurgião(ã)-Dentista';

    const agentResult = await runWhatsAppAiAgent({
      dentistId,
      clinicName,
      dentistName,
      fromPhone: incoming.fromPhone,
      senderName: incoming.senderName,
      patientText: incoming.text,
      history: existingMessages,
      config: botConfig,
      patients,
      appointments,
      matchedPatient,
      verbalIdentity: userDoc?.marketingStudioBrandKit?.verbalIdentity,
    });

    const activeProvider = resolveOutboundProvider();
    const sendRes = isInstagramChannel && igDirect
      ? await sendInstagramDirectReply(
          igDirect.senderId,
          agentResult.replyText,
          instagramReplyToken
        )
      : await sendWhatsAppReply(
          activeProvider,
          incoming.fromPhone,
          agentResult.replyText,
          resolvedCreds
        );

    const replyIso = new Date().toISOString();
    const botMsg: WhatsAppConversationMessage = {
      id: `msg_${Date.now()}_out`,
      role: 'assistant',
      text: agentResult.replyText,
      timestamp: replyIso,
      ...(agentResult.toolUsed ? { toolUsed: agentResult.toolUsed } : {}),
    };

    const nextStatus = agentResult.handoffTriggered
      ? 'human_handoff'
      : agentResult.scheduledNow
        ? 'scheduled'
        : existingConv?.status === 'scheduled'
          ? 'scheduled'
          : 'ai_active';

    const updatedMessages = [...existingMessages, patientMsg, botMsg].slice(
      -40
    );

    await fsSetDoc('whatsapp_conversations', convId, {
      dentistId,
      phone: incoming.fromPhone,
      patientId: agentResult.patientId || existingConv?.patientId || '',
      patientName: agentResult.patientName,
      status: nextStatus,
      origin: resolvedOrigin,
      ...(resolvedSourceProjectId ? { sourceProjectId: resolvedSourceProjectId } : {}),
      ...(resolvedSourceLabel ? { sourceLabel: resolvedSourceLabel } : {}),
      ...(agentResult.handoffReason
        ? { handoffReason: agentResult.handoffReason }
        : {}),
      ...(agentResult.appointmentId
        ? { lastAppointmentId: agentResult.appointmentId }
        : {}),
      lastMessageText: agentResult.replyText,
      lastMessageAt: replyIso,
      messages: updatedMessages,
      updatedAt: replyIso,
    });

    return jsonResponse({
      ok: true,
      replied: sendRes.ok,
      sendError: sendRes.error,
      status: nextStatus,
      scheduledNow: agentResult.scheduledNow,
      appointmentId: agentResult.appointmentId,
    });
  } catch (error: any) {
    console.error('Erro no /api/whatsapp-webhook:', error);
    return jsonResponse(
      { error: error?.message || 'Erro interno no webhook do WhatsApp.' },
      500
    );
  }
}
