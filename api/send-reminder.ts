export const maxDuration = 60;

import {
  escapeHtml,
  sanitizeMimeHeader,
  verifyFirebaseIdToken,
} from './_lib/verifyFirebaseAuth.js';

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
    const senderEmail = sanitizeMimeHeader(customSenderEmail || 'me') || 'me';
    const senderName = sanitizeMimeHeader(customSenderName || 'OdontoAdmin') || 'OdontoAdmin';
    const safeRecipientEmail = sanitizeMimeHeader(patient?.email);

    if ((type === 'email' || type === 'both' || type === 'all') && safeRecipientEmail) {
      try {
        const safePatientName = escapeHtml(patient?.name || 'Paciente');
        const safeMessageHtml = escapeHtml(message || '').replace(/\r?\n/g, '<br/>');
        const safeDate = escapeHtml(date || '');
        const safeTime = escapeHtml(time || '');

        const rawMessage = [
          `From: ${senderName} <${senderEmail}>`,
          `To: ${safeRecipientEmail}`,
          `Subject: Lembrete de Consulta Odontológica`,
          `Content-Type: text/html; charset=utf-8`,
          `MIME-Version: 1.0`,
          ``,
          `<html><body><div style="font-family: sans-serif; padding: 20px; border: 1px solid #e4e4e7; border-radius: 12px; max-width: 500px; color: #27272a;">`,
          `<h2 style="color: #9a4a17; margin-bottom: 16px;">Olá, ${safePatientName}</h2>`,
          `<p style="font-size: 14px; line-height: 1.5; color: #52525b;">${safeMessageHtml}</p>`,
          `<div style="margin-top: 20px; padding: 12px; background: #f4f4f5; border-radius: 8px;">`,
          `<p style="margin: 0; font-size: 14px;"><strong>Data:</strong> ${safeDate}</p>`,
          `<p style="margin: 4px 0 0 0; font-size: 14px;"><strong>Horário:</strong> ${safeTime}</p>`,
          `</div>`,
          `<p style="margin-top: 20px; font-size: 11px; color: #a1a1aa;">Mensagem automática enviada via OdontoAdmin integrada com seu Gmail.</p>`,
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

    // 4. Google Chat Integration
    const chatWebhook = process.env.GOOGLE_CHAT_WEBHOOK_URL;
    if (type === 'sms' || type === 'both' || type === 'all') {
      try {
        const chatMessage = {
          text: `🔔 *Lembrete de Consulta*:  \n*Paciente:* ${patient?.name}  \n*Data:* ${date} às ${time}  \n*Mensagem:* ${message}`,
        };

        if (chatWebhook) {
          const chatRes = await fetch(chatWebhook, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(chatMessage),
          });
          results.push({ channel: 'google_chats', status: chatRes.ok ? 'success' : 'error' });
        } else {
          const spacesRes = await fetch('https://chat.googleapis.com/v1/spaces', {
            headers: { Authorization: `Bearer ${googleToken}` },
          });
          if (spacesRes.ok) {
            const spacesData = await spacesRes.json();
            if (spacesData.spaces && spacesData.spaces.length > 0) {
              const spaceName = spacesData.spaces[0].name;
              const postChatRes = await fetch(`https://chat.googleapis.com/v1/${spaceName}/messages`, {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${googleToken}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify(chatMessage),
              });
              results.push({
                channel: 'google_chats',
                status: postChatRes.ok ? 'success' : 'error',
                detail: 'Enviado para primeira sala ativa',
              });
            } else {
              results.push({
                channel: 'google_chats',
                status: 'skipped',
                detail: 'Nenhuma sala aberta. Configure GOOGLE_CHAT_WEBHOOK_URL para alertas.',
              });
            }
          } else {
            results.push({
              channel: 'google_chats',
              status: 'skipped',
              detail: 'Sem salas ativas. Configure GOOGLE_CHAT_WEBHOOK_URL para alertas.',
            });
          }
        }
      } catch (chatErr) {
        console.error('Error sending message to Google Chat:', chatErr);
        results.push({ channel: 'google_chats', status: 'error', message: String(chatErr) });
      }
    }

    return jsonResponse({ success: true, results }, 200);
  } catch (error) {
    console.error('Error in /api/send-reminder:', error);
    return jsonResponse({ error: 'Erro interno no servidor ao processar lembretes.' }, 500);
  }
}
