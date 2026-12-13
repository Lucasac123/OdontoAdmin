import dns from 'node:dns/promises';
import { isBlockedIpAddress, validateGenericWebReferenceUrl } from './_lib/urlSafety.js';
import { getAppUrl } from './_lib/thirdPartyOAuth.js';

interface WhatsAppQrRequestBody {
  action?: 'qr' | 'connect' | 'status' | 'disconnect';
  apiUrl?: string;
  apiKey?: string;
  evolutionBaseUrl?: string;
  evolutionApiKey?: string;
  instanceName?: string;
  dentistId?: string;
}

async function assertPublicHost(hostname: string): Promise<void> {
  const records = await dns.lookup(hostname, { all: true });
  if (!records || records.length === 0) {
    throw new Error('Domínio do servidor WhatsApp inválido.');
  }
  for (const r of records) {
    if (isBlockedIpAddress(r.address)) {
      throw new Error('Endereço interno não permitido para a Evolution API.');
    }
  }
}

function normalizeQrDataUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('data:image/')) return trimmed;
  if (/^[A-Za-z0-9+/=]{100,}$/.test(trimmed)) {
    return `data:image/png;base64,${trimmed}`;
  }
  return null;
}

export async function handleWhatsAppQrPost(req: Request): Promise<Response> {
  try {
    const body = (await req.json()) as WhatsAppQrRequestBody;
    const action = body.action || 'connect';

    const rawUrl = (
      body.apiUrl ||
      body.evolutionBaseUrl ||
      process.env['EVOLUTION_API_URL'] ||
      ''
    )
      .trim()
      .replace(/\/+$/, '');
    const apiKey = (
      body.apiKey ||
      body.evolutionApiKey ||
      process.env['EVOLUTION_API_KEY'] ||
      ''
    ).trim();
    const dentistSlug = (body.dentistId || 'clinica')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 16)
      .toLowerCase();
    const instanceName = (
      body.instanceName ||
      process.env['EVOLUTION_INSTANCE'] ||
      `odontoadmin-${dentistSlug || 'main'}`
    )
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '-');

    if (!rawUrl || !apiKey) {
      return Response.json(
        {
          ok: false,
          serverConfigured: false,
          needsServerConfig: true,
          error:
            'Configure EVOLUTION_API_URL e EVOLUTION_API_KEY nas variáveis do servidor (ou informe a URL/chave do seu servidor Evolution API abaixo) para gerar o QR Code automaticamente.',
        },
        { status: 400 }
      );
    }

    const validated = validateGenericWebReferenceUrl(rawUrl);
    if (!validated.ok) {
      const errMsg = 'error' in validated ? validated.error : 'URL do servidor Evolution API inválida.';
      return Response.json({ ok: false, error: errMsg }, { status: 400 });
    }
    await assertPublicHost(validated.url.hostname);

    const headers: Record<string, string> = {
      apikey: apiKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };

    const webhookBase = getAppUrl();
    const webhookSecret = (process.env['WHATSAPP_WEBHOOK_SECRET'] || '').trim();
    const webhookQuery = new URLSearchParams();
    if (body.dentistId) webhookQuery.set('dentistId', body.dentistId);
    if (webhookSecret) webhookQuery.set('secret', webhookSecret);
    const webhookUrl = `${webhookBase}/api/whatsapp-webhook${webhookQuery.toString() ? `?${webhookQuery.toString()}` : ''}`;

    if (action === 'disconnect') {
      await fetch(`${rawUrl}/instance/logout/${encodeURIComponent(instanceName)}`, {
        method: 'DELETE',
        headers,
      }).catch(() => null);
      return Response.json({ ok: true, state: 'close', instanceName });
    }

    if (action === 'status') {
      const stateRes = await fetch(
        `${rawUrl}/instance/connectionState/${encodeURIComponent(instanceName)}`,
        { headers }
      );
      if (!stateRes.ok) {
        return Response.json({
          ok: true,
          state: 'close',
          connected: false,
          instanceName,
        });
      }
      const stateJson = (await stateRes.json().catch(() => ({}))) as any;
      const state = String(
        stateJson?.instance?.state || stateJson?.state || 'close'
      ).toLowerCase();
      return Response.json({
        ok: true,
        state,
        connected: state === 'open' || state === 'connected',
        instanceName,
      });
    }

    // Action: 'connect' -> check status, create instance with webhook if needed, fetch QR code
    let qrCodeBase64: string | null = null;
    let pairingCode: string | null = null;
    let state = 'connecting';

    const existingStateRes = await fetch(
      `${rawUrl}/instance/connectionState/${encodeURIComponent(instanceName)}`,
      { headers }
    ).catch(() => null);

    if (existingStateRes?.ok) {
      const existingJson = (await existingStateRes.json().catch(() => ({}))) as any;
      const curState = String(
        existingJson?.instance?.state || existingJson?.state || ''
      ).toLowerCase();
      if (curState === 'open' || curState === 'connected') {
        return Response.json({
          ok: true,
          connected: true,
          state: 'open',
          instanceName,
          webhookUrl,
        });
      }
    } else {
      // Create instance automatically with Baileys QR code + webhook wired to OdontoAdmin
      const createRes = await fetch(`${rawUrl}/instance/create`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          instanceName,
          integration: 'WHATSAPP-BAILEYS',
          qrcode: true,
          webhook: {
            url: webhookUrl,
            byEvents: false,
            base64: false,
            events: ['MESSAGES_UPSERT', 'CONNECTION_UPDATE'],
          },
        }),
      }).catch(() => null);

      if (createRes?.ok) {
        const created = (await createRes.json().catch(() => ({}))) as any;
        qrCodeBase64 =
          normalizeQrDataUrl(created?.qrcode?.base64) ||
          normalizeQrDataUrl(created?.base64);
        pairingCode = created?.qrcode?.pairingCode || created?.pairingCode || null;
      }
    }

    if (!qrCodeBase64) {
      // Ensure webhook is attached and fetch fresh QR code
      await fetch(`${rawUrl}/webhook/set/${encodeURIComponent(instanceName)}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          enabled: true,
          url: webhookUrl,
          webhookByEvents: false,
          events: ['MESSAGES_UPSERT', 'CONNECTION_UPDATE'],
        }),
      }).catch(() => null);

      const connectRes = await fetch(
        `${rawUrl}/instance/connect/${encodeURIComponent(instanceName)}`,
        { headers }
      );
      if (!connectRes.ok) {
        const errText = await connectRes.text().catch(() => '');
        return Response.json(
          {
            ok: false,
            error: `Não foi possível gerar o QR Code na Evolution API (HTTP ${connectRes.status}): ${errText.slice(0, 180)}`,
          },
          { status: 502 }
        );
      }
      const connectJson = (await connectRes.json().catch(() => ({}))) as any;
      qrCodeBase64 =
        normalizeQrDataUrl(connectJson?.base64) ||
        normalizeQrDataUrl(connectJson?.qrcode?.base64);
      pairingCode = connectJson?.pairingCode || connectJson?.qrcode?.pairingCode || null;
      if (connectJson?.instance?.state === 'open') {
        state = 'open';
      }
    }

    return Response.json({
      ok: true,
      connected: state === 'open',
      state,
      instanceName,
      qrCode: qrCodeBase64,
      qrCodeBase64,
      pairingCode,
      webhookUrl,
    });
  } catch (err: any) {
    return Response.json(
      {
        ok: false,
        error: err?.message || 'Erro ao conectar WhatsApp via QR Code.',
      },
      { status: 500 }
    );
  }
}
