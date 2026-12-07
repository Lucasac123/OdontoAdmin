import type { WhatsAppProviderType } from '../../src/types.js';
import { sanitizeEnvValue } from './envKeys.js';
import type { ResolvedWhatsAppCredentials } from './marketingSecrets.js';

export interface IncomingWhatsAppMessage {
  provider: WhatsAppProviderType;
  fromPhone: string;
  senderName?: string;
  text: string;
  messageId?: string;
  isFromMe?: boolean;
}

function cleanPhone(raw?: string): string {
  if (!raw) return '';
  return String(raw)
    .replace(/@s\.whatsapp\.net$/i, '')
    .replace(/@c\.us$/i, '')
    .replace(/\D/g, '');
}

export function parseIncomingWebhook(
  body: any,
  providerHint?: WhatsAppProviderType
): IncomingWhatsAppMessage | null {
  if (!body || typeof body !== 'object') return null;

  // 1. Meta WhatsApp Cloud API format
  if (body.object === 'whatsapp_business_account' || Array.isArray(body.entry)) {
    const value = body.entry?.[0]?.changes?.[0]?.value;
    const msg = value?.messages?.[0];
    if (!msg) return null;

    const text =
      msg.text?.body ||
      msg.button?.text ||
      msg.interactive?.button_reply?.title ||
      msg.interactive?.list_reply?.title ||
      '';
    const fromPhone = cleanPhone(msg.from);
    if (!fromPhone || !text.trim()) return null;

    const senderName = value?.contacts?.[0]?.profile?.name;
    return {
      provider: 'meta',
      fromPhone,
      senderName: senderName ? String(senderName) : undefined,
      text: String(text).trim(),
      messageId: msg.id ? String(msg.id) : undefined,
      isFromMe: false,
    };
  }

  // 2. Evolution API format
  if (body.event === 'messages.upsert' || body.data?.key?.remoteJid) {
    const data = body.data || body;
    const key = data.key || {};
    const remoteJid = String(key.remoteJid || '');
    if (remoteJid.endsWith('@g.us')) return null; // Ignore group chats

    const isFromMe = Boolean(key.fromMe);
    if (isFromMe) {
      return {
        provider: providerHint || 'evolution',
        fromPhone: cleanPhone(remoteJid),
        text: '',
        isFromMe: true,
      };
    }

    const msgObj = data.message || {};
    const text =
      msgObj.conversation ||
      msgObj.extendedTextMessage?.text ||
      msgObj.buttonsResponseMessage?.selectedDisplayText ||
      msgObj.listResponseMessage?.title ||
      '';
    const fromPhone = cleanPhone(remoteJid);
    if (!fromPhone || !text.trim()) return null;

    return {
      provider: providerHint || 'evolution',
      fromPhone,
      senderName: data.pushName ? String(data.pushName) : undefined,
      text: String(text).trim(),
      messageId: key.id ? String(key.id) : undefined,
      isFromMe: false,
    };
  }

  // 3. Z-API format
  if (body.phone || body.instanceId) {
    if (body.isGroup) return null;
    if (body.fromMe) {
      return {
        provider: providerHint || 'zapi',
        fromPhone: cleanPhone(body.phone),
        text: '',
        isFromMe: true,
      };
    }

    const text =
      body.text?.message ||
      body.buttonsResponseMessage?.message ||
      body.listResponseMessage?.title ||
      (typeof body.message === 'string' ? body.message : '') ||
      '';
    const fromPhone = cleanPhone(body.phone);
    if (!fromPhone || !text.trim()) return null;

    return {
      provider: providerHint || 'zapi',
      fromPhone,
      senderName: body.senderName || body.chatName || undefined,
      text: String(text).trim(),
      messageId: body.messageId ? String(body.messageId) : undefined,
      isFromMe: false,
    };
  }

  return null;
}

function normalizeOutboundPhone(phone: string): string {
  const digits = cleanPhone(phone);
  if (digits.length === 10 || digits.length === 11) {
    return `55${digits}`;
  }
  return digits;
}

export async function sendWhatsAppReply(
  provider: WhatsAppProviderType,
  toPhone: string,
  text: string,
  credentials?: ResolvedWhatsAppCredentials
): Promise<{ ok: boolean; error?: string }> {
  const targetPhone = normalizeOutboundPhone(toPhone);
  if (!targetPhone) {
    return { ok: false, error: 'Número de destino inválido.' };
  }

  if (provider === 'meta') {
    const phoneNumberId =
      credentials?.meta.phoneNumberId ||
      sanitizeEnvValue(process.env.WHATSAPP_PHONE_NUMBER_ID);
    const accessToken =
      credentials?.meta.accessToken ||
      sanitizeEnvValue(process.env.WHATSAPP_ACCESS_TOKEN);
    if (!phoneNumberId || !accessToken) {
      return {
        ok: false,
        error:
          'Meta Cloud API não configurada (WHATSAPP_PHONE_NUMBER_ID / WHATSAPP_ACCESS_TOKEN).',
      };
    }

    const res = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(
        phoneNumberId
      )}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: targetPhone,
          type: 'text',
          text: { preview_url: false, body: text },
        }),
      }
    );

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      return {
        ok: false,
        error: `Meta API HTTP ${res.status}: ${errBody}`,
      };
    }
    return { ok: true };
  }

  if (provider === 'evolution') {
    const baseUrl = (
      credentials?.evolution.apiUrl ||
      sanitizeEnvValue(process.env.EVOLUTION_API_URL)
    ).replace(/\/+$/, '');
    const apiKey =
      credentials?.evolution.apiKey ||
      sanitizeEnvValue(process.env.EVOLUTION_API_KEY);
    const instance =
      credentials?.evolution.instance ||
      sanitizeEnvValue(process.env.EVOLUTION_INSTANCE);

    if (!baseUrl || !apiKey || !instance) {
      return {
        ok: false,
        error:
          'Evolution API não configurada (EVOLUTION_API_URL, EVOLUTION_API_KEY e EVOLUTION_INSTANCE).',
      };
    }

    const res = await fetch(
      `${baseUrl}/message/sendText/${encodeURIComponent(instance)}`,
      {
        method: 'POST',
        headers: {
          apikey: apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          number: targetPhone,
          text,
        }),
      }
    );

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      return {
        ok: false,
        error: `Evolution API HTTP ${res.status}: ${errBody}`,
      };
    }
    return { ok: true };
  }

  if (provider === 'zapi') {
    const instanceId =
      credentials?.zapi.instanceId ||
      sanitizeEnvValue(process.env.ZAPI_INSTANCE_ID);
    const token =
      credentials?.zapi.token ||
      sanitizeEnvValue(process.env.ZAPI_TOKEN);
    const clientToken =
      credentials?.zapi.clientToken ||
      sanitizeEnvValue(process.env.ZAPI_CLIENT_TOKEN);

    if (!instanceId || !token) {
      return {
        ok: false,
        error: 'Z-API não configurada (ZAPI_INSTANCE_ID e ZAPI_TOKEN).',
      };
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (clientToken) {
      headers['Client-Token'] = clientToken;
    }

    const res = await fetch(
      `https://api.z-api.io/instances/${encodeURIComponent(
        instanceId
      )}/token/${encodeURIComponent(token)}/send-text`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          phone: targetPhone,
          message: text,
        }),
      }
    );

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      return {
        ok: false,
        error: `Z-API HTTP ${res.status}: ${errBody}`,
      };
    }
    return { ok: true };
  }

  return { ok: false, error: `Provedor desconhecido: ${provider}` };
}

export function getWhatsAppProviderStatus(
  credentials?: ResolvedWhatsAppCredentials
): {
  evolutionReady: boolean;
  metaReady: boolean;
  zapiReady: boolean;
} {
  return {
    evolutionReady: Boolean(
      (credentials?.evolution.apiUrl || sanitizeEnvValue(process.env.EVOLUTION_API_URL)) &&
        (credentials?.evolution.apiKey || sanitizeEnvValue(process.env.EVOLUTION_API_KEY)) &&
        (credentials?.evolution.instance || sanitizeEnvValue(process.env.EVOLUTION_INSTANCE))
    ),
    metaReady: Boolean(
      (credentials?.meta.phoneNumberId || sanitizeEnvValue(process.env.WHATSAPP_PHONE_NUMBER_ID)) &&
        (credentials?.meta.accessToken || sanitizeEnvValue(process.env.WHATSAPP_ACCESS_TOKEN))
    ),
    zapiReady: Boolean(
      (credentials?.zapi.instanceId || sanitizeEnvValue(process.env.ZAPI_INSTANCE_ID)) &&
        (credentials?.zapi.token || sanitizeEnvValue(process.env.ZAPI_TOKEN))
    ),
  };
}

export async function sendWhatsAppReminderMessage(
  provider: WhatsAppProviderType,
  toPhone: string,
  text: string,
  metaTemplate?: {
    name?: string;
    language?: string;
    bodyParams?: string[];
  },
  credentials?: ResolvedWhatsAppCredentials
): Promise<{ ok: boolean; error?: string }> {
  if (provider === 'meta' && metaTemplate?.name && metaTemplate.name.trim()) {
    const targetPhone = normalizeOutboundPhone(toPhone);
    if (!targetPhone) {
      return { ok: false, error: 'Número de destino inválido.' };
    }
    const phoneNumberId =
      credentials?.meta.phoneNumberId ||
      sanitizeEnvValue(process.env.WHATSAPP_PHONE_NUMBER_ID);
    const accessToken =
      credentials?.meta.accessToken ||
      sanitizeEnvValue(process.env.WHATSAPP_ACCESS_TOKEN);
    if (!phoneNumberId || !accessToken) {
      return {
        ok: false,
        error:
          'Meta Cloud API não configurada (WHATSAPP_PHONE_NUMBER_ID / WHATSAPP_ACCESS_TOKEN).',
      };
    }

    const params = (metaTemplate.bodyParams || []).map((val) => ({
      type: 'text',
      text: String(val || ''),
    }));

    const res = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(
        phoneNumberId
      )}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: targetPhone,
          type: 'template',
          template: {
            name: metaTemplate.name.trim(),
            language: { code: (metaTemplate.language || 'pt_BR').trim() },
            ...(params.length > 0
              ? {
                  components: [
                    {
                      type: 'body',
                      parameters: params,
                    },
                  ],
                }
              : {}),
          },
        }),
      }
    );

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      return {
        ok: false,
        error: `Meta Template HTTP ${res.status}: ${errBody}`,
      };
    }
    return { ok: true };
  }

  return sendWhatsAppReply(provider, toPhone, text, credentials);
}

