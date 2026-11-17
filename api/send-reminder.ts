export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { type, patient, message, date, time, senderEmail: customSenderEmail, senderName: customSenderName } = req.body || {};
    const googleToken = req.headers['x-google-access-token'] as string;

    // 1. Verify Authentication
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Não autorizado. Token ausente.' });
    }

    const idToken = authHeader.split('Bearer ')[1];
    let firebaseApiKey = process.env.VITE_FIREBASE_API_KEY || process.env.FIREBASE_API_KEY;

    if (!firebaseApiKey) {
      try {
        const fs = await import('fs');
        const path = await import('path');
        const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
        if (fs.existsSync(configPath)) {
          const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
          firebaseApiKey = config.apiKey;
        }
      } catch (e) {
        console.error('Failed to read firebase config', e);
      }
    }

    if (!firebaseApiKey) {
      return res.status(500).json({ error: 'Configuração do servidor incompleta (Firebase API Key ausente).' });
    }

    try {
      const verifyRes = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${firebaseApiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken })
      });

      if (!verifyRes.ok) {
        return res.status(401).json({ error: 'Token inválido ou expirado.' });
      }
    } catch (err) {
      console.error('Token verification failed:', err);
      return res.status(500).json({ error: 'Erro ao verificar autenticação.' });
    }

    if (!googleToken) {
      return res.status(400).json({ error: 'Chave de acesso do Google Workspace ausente. Por favor, autentique-se no Google antes de prosseguir.' });
    }

    const results = [];

    // 2. Google Contacts Integration
    try {
      const createContactRes = await fetch('https://people.googleapis.com/v1/people:createContact', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${googleToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          names: [{ givenName: patient?.name || 'Paciente' }],
          emailAddresses: patient?.email ? [{ value: patient.email, type: 'work' }] : [],
          phoneNumbers: patient?.phone ? [{ value: patient.phone, type: 'mobile' }] : []
        })
      });

      results.push({ channel: 'contacts', status: 'success', detail: createContactRes.ok ? 'created' : 'synced' });
    } catch (contactErr) {
      console.error('Error syncing contact with Google Contacts:', contactErr);
      results.push({ channel: 'contacts', status: 'error', message: String(contactErr) });
    }

    // 3. Gmail Integration
    const senderEmail = customSenderEmail || 'me';
    const senderName = customSenderName || 'OdontoAdmin';

    if ((type === 'email' || type === 'both' || type === 'all') && patient?.email) {
      try {
        const rawMessage = [
          `From: ${senderName} <${senderEmail}>`,
          `To: ${patient.email}`,
          `Subject: Lembrete de Consulta Odontológica`,
          `Content-Type: text/html; charset=utf-8`,
          `MIME-Version: 1.0`,
          ``,
          `<html><body><div style="font-family: sans-serif; padding: 20px; border: 1px solid #e4e4e7; border-radius: 12px; max-width: 500px; color: #27272a;">`,
          `<h2 style="color: #4f46e5; margin-bottom: 16px;">Olá, ${patient.name}!</h2>`,
          `<p style="font-size: 14px; line-height: 1.5; color: #52525b;">${message}</p>`,
          `<div style="margin-top: 20px; padding: 12px; background: #f4f4f5; border-radius: 8px;">`,
          `<p style="margin: 0; font-size: 14px;"><strong>Data:</strong> ${date}</p>`,
          `<p style="margin: 4px 0 0 0; font-size: 14px;"><strong>Horário:</strong> ${time}</p>`,
          `</div>`,
          `<p style="margin-top: 20px; font-size: 11px; color: #a1a1aa;">Mensagem automática enviada via OdontoAdmin integrada com seu Gmail.</p>`,
          `</div></body></html>`
        ].join('\r\n');

        const encodedMessage = Buffer.from(rawMessage)
          .toString('base64')
          .replace(/\+/g, '-')
          .replace(/\//g, '_')
          .replace(/=+$/, '');

        const gmailResponse = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${googleToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ raw: encodedMessage })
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
          text: `🔔 *Lembrete de Consulta*:  \n*Paciente:* ${patient?.name}  \n*Data:* ${date} às ${time}  \n*Mensagem:* ${message}`
        };

        if (chatWebhook) {
          const chatRes = await fetch(chatWebhook, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(chatMessage)
          });
          results.push({ channel: 'google_chats', status: chatRes.ok ? 'success' : 'error' });
        } else {
          const spacesRes = await fetch('https://chat.googleapis.com/v1/spaces', {
            headers: { 'Authorization': `Bearer ${googleToken}` }
          });
          if (spacesRes.ok) {
            const spacesData = await spacesRes.json();
            if (spacesData.spaces && spacesData.spaces.length > 0) {
              const spaceName = spacesData.spaces[0].name;
              const postChatRes = await fetch(`https://chat.googleapis.com/v1/${spaceName}/messages`, {
                method: 'POST',
                headers: {
                  'Authorization': `Bearer ${googleToken}`,
                  'Content-Type': 'application/json'
                },
                body: JSON.stringify(chatMessage)
              });
              results.push({ channel: 'google_chats', status: postChatRes.ok ? 'success' : 'error', detail: 'Enviado para primeira sala ativa' });
            } else {
              results.push({ channel: 'google_chats', status: 'skipped', detail: 'Nenhuma sala aberta. Configure GOOGLE_CHAT_WEBHOOK_URL para alertas.' });
            }
          } else {
            results.push({ channel: 'google_chats', status: 'skipped', detail: 'Sem salas ativas. Configure GOOGLE_CHAT_WEBHOOK_URL para alertas.' });
          }
        }
      } catch (chatErr) {
        console.error('Error sending message to Google Chat:', chatErr);
        results.push({ channel: 'google_chats', status: 'error', message: String(chatErr) });
      }
    }

    return res.status(200).json({ success: true, results });
  } catch (error) {
    console.error('Error in /api/send-reminder:', error);
    return res.status(500).json({ error: 'Erro interno no servidor ao processar lembretes.' });
  }
}
