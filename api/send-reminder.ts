export const maxDuration = 60;

import {
  escapeHtml,
  sanitizeMimeHeader,
  verifyFirebaseIdToken,
} from './_lib/verifyFirebaseAuth.js';
import {
  sanitizeDisplayName,
  sanitizeHexColor,
  validateBrandEmailLogoUrl,
} from './_lib/pwaBranding.js';

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store, max-age=0',
    },
  });
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return jsonResponse({ error: 'Corpo da requisição JSON inválido.' }, 400);
    }

    const {
      type,
      patient,
      message,
      date,
      time,
      senderEmail: customSenderEmail,
      senderName: customSenderName,
      brandName: rawBrandName,
      brandAccentColor: rawAccentColor,
      brandLogoUrl: rawBrandLogoUrl,
    } = body as Record<string, any>;
    const googleToken = (request.headers.get('x-google-access-token') || '').trim();

    // 1. Verify Authentication
    const authCheck = await verifyFirebaseIdToken(request.headers.get('authorization'));
    if (!authCheck.ok) {
      return jsonResponse({ error: authCheck.message }, authCheck.status);
    }

    if (!googleToken) {
      return jsonResponse(
        {
          error:
            'Chave de acesso do Google Workspace ausente. Por favor, autentique-se no Google antes de prosseguir.',
        },
        400
      );
    }

    const results: Record<string, any>[] = [];

    // 2. Google Contacts Integration
    try {
      const createContactRes = await fetch('https://people.googleapis.com/v1/people:createContact', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${googleToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          names: [{ givenName: patient?.name || 'Paciente' }],
          emailAddresses: patient?.email ? [{ value: patient.email, type: 'work' }] : [],
          phoneNumbers: patient?.phone ? [{ value: patient.phone, type: 'mobile' }] : [],
        }),
      });

      results.push({
        channel: 'contacts',
        status: 'success',
        detail: createContactRes.ok ? 'created' : 'synced',
      });
    } catch (contactErr) {
      console.error('Error syncing contact with Google Contacts:', contactErr);
      results.push({ channel: 'contacts', status: 'error', message: String(contactErr) });
    }

    // 3. Gmail Integration
    const resolvedBrandName = sanitizeDisplayName(
      rawBrandName || customSenderName,
      'OdontoAdmin',
      60
    );
    const senderEmail = sanitizeMimeHeader(customSenderEmail || 'me') || 'me';
    const senderName = sanitizeMimeHeader(customSenderName || resolvedBrandName) || 'OdontoAdmin';
    const safeRecipientEmail = sanitizeMimeHeader(patient?.email);
    const safeAccentColor = sanitizeHexColor(rawAccentColor, '#9a4a17');
    const requestOrigin = (() => {
      try {
        return new URL(request.url).origin;
      } catch {
        return undefined;
      }
    })();
    const safeLogoUrl = validateBrandEmailLogoUrl(rawBrandLogoUrl, requestOrigin);

    if ((type === 'email' || type === 'both' || type === 'all') && safeRecipientEmail) {
      try {
        const safePatientName = escapeHtml(patient?.name || 'Paciente');
        const safeMessageHtml = escapeHtml(message || '').replace(/\r?\n/g, '<br/>');
        const safeDate = escapeHtml(date || '');
        const safeTime = escapeHtml(time || '');
        const safeBrandTitle = escapeHtml(resolvedBrandName);
        const brandHeaderHtml = safeLogoUrl
          ? `<div style="display:flex;align-items:center;gap:12px;padding-bottom:14px;margin-bottom:16px;border-bottom:1px solid #e4e4e7;"><img src="${escapeHtml(
              safeLogoUrl
            )}" alt="${safeBrandTitle}" width="40" height="40" style="width:40px;height:40px;object-fit:contain;border-radius:10px;border:1px solid #e4e4e7;" /><div><div style="font-size:15px;font-weight:700;color:#18181b;">${safeBrandTitle}</div><div style="font-size:11px;color:#71717a;">Lembrete de Consulta</div></div></div>`
          : `<div style="padding-bottom:12px;margin-bottom:16px;border-bottom:1px solid #e4e4e7;"><div style="font-size:15px;font-weight:700;color:#18181b;">${safeBrandTitle}</div></div>`;

        const rawMessage = [
          `From: ${senderName} <${senderEmail}>`,
          `To: ${safeRecipientEmail}`,
          `Subject: Lembrete de Consulta - ${senderName}`,
          `Content-Type: text/html; charset=utf-8`,
          `MIME-Version: 1.0`,
          ``,
          `<html><body><div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; padding: 24px; border: 1px solid #e4e4e7; border-radius: 14px; max-width: 520px; color: #27272a; background: #ffffff;">`,
          brandHeaderHtml,
          `<h2 style="color: ${safeAccentColor}; margin: 0 0 12px 0; font-size: 18px;">Olá, ${safePatientName}</h2>`,
          `<p style="font-size: 14px; line-height: 1.6; color: #52525b; margin: 0;">${safeMessageHtml}</p>`,
          `<div style="margin-top: 20px; padding: 14px 16px; background: #f8f7f4; border-left: 3px solid ${safeAccentColor}; border-radius: 8px;">`,
          `<p style="margin: 0; font-size: 14px;"><strong>Data:</strong> ${safeDate}</p>`,
          `<p style="margin: 6px 0 0 0; font-size: 14px;"><strong>Horário:</strong> ${safeTime}</p>`,
          `</div>`,
          `<p style="margin-top: 20px; font-size: 11px; color: #a1a1aa;">Mensagem enviada por ${safeBrandTitle}.</p>`,
          `</div></body></html>`,
        ].join('\r\n');

        const encodedMessage = Buffer.from(rawMessage)
          .toString('base64')
          .replace(/\+/g, '-')
          .replace(/\//g, '_')
          .replace(/=+$/, '');

        const gmailResponse = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${googleToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ raw: encodedMessage }),
        });

        const gmailData = await gmailResponse.json();
        results.push({ channel: 'gmail', status: gmailResponse.ok ? 'success' : 'error', data: gmailData });
      } catch (err) {
        console.error('Error sending email via Gmail API:', err);
        results.push({ channel: 'gmail', status: 'error', message: String(err) });
      }
    }

    return jsonResponse({ success: true, results }, 200);
  } catch (error) {
    console.error('Error in /api/send-reminder:', error);
    return jsonResponse({ error: 'Erro interno no servidor ao processar lembretes.' }, 500);
  }
}
