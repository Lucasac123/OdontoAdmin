import express from "express";
import http from "http";
import { createServer as createViteServer } from "vite";
import path from "path";
import fs from "fs";
import dns from "dns";
import { getTextResponse, getAudioResponse, analyzeImage } from "./src/services/ai.js";
import { POST as geminiPost } from "./api/gemini.js";
import { GET as healthGet } from "./api/health.js";
import { GET as searchGet } from "./api/search.js";
import { GET as whatsappWebhookGet, POST as whatsappWebhookPost } from "./api/whatsapp-webhook.js";
import { GET as whatsappRemindersGet, POST as whatsappRemindersPost } from "./api/whatsapp-reminders.js";
import { POST as studioReferencePost } from "./api/studio-reference.js";
import { verifyFirebaseIdToken, sanitizeMimeHeader, escapeHtml } from "./api/_lib/verifyFirebaseAuth.js";

// Force IPv4 priority for DNS resolution to avoid slow/hanging IPv6 routing on some ISP networks
dns.setDefaultResultOrder('ipv4first');

async function startServer() {
  // Load local environment files (.env.local takes precedence over .env, without overriding system env vars)
  try {
    for (const envFile of ['.env.local', '.env']) {
      const envPath = path.join(process.cwd(), envFile);
      if (fs.existsSync(envPath)) {
        const envContent = fs.readFileSync(envPath, 'utf8');
        envContent.split(/\r?\n/).forEach(line => {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('#')) return;
          const eqIdx = trimmed.indexOf('=');
          if (eqIdx <= 0) return;
          const key = trimmed.slice(0, eqIdx).trim();
          const value = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
          if (key && process.env[key] === undefined) {
            process.env[key] = value;
          }
        });
      }
    }
  } catch (e) {
    console.error("Failed to load local .env files:", e);
  }

  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '10mb' }));

// Graceful error handling for unhandled promise rejections
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

  // API routes FIRST
  app.get("/api/health", async (_req, res) => {
    try {
      const webRes = await healthGet();
      const bodyText = await webRes.text();
      res.status(webRes.status);
      webRes.headers.forEach((value, key) => res.setHeader(key, value));
      res.send(bodyText);
    } catch (error) {
      console.error("Error in GET /api/health:", error);
      res.status(500).json({ status: "error" });
    }
  });

  app.post("/api/gemini", async (req, res) => {
    const abortController = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    try {
      const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
      const headers = new Headers();
      Object.entries(req.headers).forEach(([k, v]) => {
        if (typeof v === "string") headers.set(k, v);
      });
      const webReq = new Request(fullUrl, {
        method: "POST",
        headers,
        body: JSON.stringify(req.body || {}),
        signal: abortController.signal,
      });

      const webRes = await geminiPost(webReq);
      res.status(webRes.status);
      webRes.headers.forEach((value, key) => res.setHeader(key, value));

      if (!webRes.body) {
        const text = await webRes.text();
        res.send(text);
        return;
      }

      const reader = webRes.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!res.writableEnded) {
            res.write(Buffer.from(value));
          }
        }
      } finally {
        try {
          reader.releaseLock();
        } catch {}
        if (!res.writableEnded) {
          res.end();
        }
      }
    } catch (err: any) {
      console.error("[Gemini Proxy] Unhandled error in /api/gemini:", err);
      if (!res.headersSent) {
        res.status(500).json({
          error: {
            code: "INTERNAL_ERROR",
            message: err?.message || "Erro interno ao processar requisição da IA.",
          },
        });
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // Unified AI endpoint
  app.post("/api/ai", async (req, res) => {
    const authCheck = await verifyFirebaseIdToken(req.headers.authorization);
    if (!authCheck.ok) {
      return res.status(authCheck.status).json({ error: authCheck.message });
    }
    const { action, prompt, audioBase64, imageBase64 } = req.body;
    try {
      if (action === "text") {
        const response = await getTextResponse(prompt);
        return res.json({ result: response });
      }
      if (action === "audio") {
        const response = await getAudioResponse(audioBase64, prompt);
        return res.json({ result: response });
      }
      if (action === "image") {
        const response = await analyzeImage(imageBase64);
        return res.json({ result: response });
      }
      res.status(400).json({ error: "Invalid action" });
    } catch (e) {
      console.error("AI endpoint error:", e);
      res.status(500).json({ error: "AI processing failed" });
    }
  });

  app.get("/api/search", async (req, res) => {
    try {
      const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
      const headers = new Headers();
      Object.entries(req.headers).forEach(([k, v]) => {
        if (typeof v === "string") headers.set(k, v);
      });
      const webReq = new Request(fullUrl, { method: "GET", headers });
      const webRes = await searchGet(webReq);
      const bodyText = await webRes.text();
      res.status(webRes.status);
      webRes.headers.forEach((value, key) => res.setHeader(key, value));
      res.send(bodyText);
    } catch (err: any) {
      console.error("Search API Error:", err);
      res.status(500).json({ error: err.message || String(err), results: [] });
    }
  });

  app.post("/api/send-reminder", async (req, res) => {
    try {
      const { type, patient, message, date, time, senderEmail: customSenderEmail, senderName: customSenderName } = req.body;
      const googleToken = req.headers['x-google-access-token'] as string;

      // 1. Verify Authentication
      const authCheck = await verifyFirebaseIdToken(req.headers.authorization);
      if (!authCheck.ok) {
        return res.status(authCheck.status).json({ error: authCheck.message });
      }

      if (!googleToken) {
        return res.status(400).json({ error: "Chave de acesso do Google Workspace ausente. Por favor, autentique-se no Google antes de prosseguir." });
      }

      const results = [];

      // 2. Google Contacts Integration (Sync patient details seamlessly)
      let contactStatus = 'skipped';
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

        if (createContactRes.ok) {
          contactStatus = 'created';
        } else {
          // Fallback check or conflict sync
          contactStatus = 'synced';
        }
        results.push({ channel: 'contacts', status: 'success', detail: contactStatus });
      } catch (contactErr) {
        console.error('Error syncing contact with Google Contacts:', contactErr);
        results.push({ channel: 'contacts', status: 'error', message: String(contactErr) });
      }

      // 3. Gmail Integration (Send email from user's actual Gmail address)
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
            body: JSON.stringify({
              raw: encodedMessage
            })
          });

          const gmailData = await gmailResponse.json();
          results.push({ channel: 'gmail', status: gmailResponse.ok ? 'success' : 'error', data: gmailData });
        } catch (err) {
          console.error("Error sending email via Gmail API:", err);
          results.push({ channel: 'gmail', status: 'error', message: String(err) });
        }
      }

      res.json({ success: true, results });
    } catch (error) {
      console.error("Error in /api/send-reminder:", error);
      res.status(500).json({ error: "Erro interno no servidor ao processar lembretes." });
    }
  });

  app.get("/api/whatsapp-webhook", async (req, res) => {
    try {
      const fullUrl = `${req.protocol}://${req.get('host')}${req.originalUrl}`;
      const webReq = new Request(fullUrl, { method: 'GET' });
      const webRes = await whatsappWebhookGet(webReq);
      const bodyText = await webRes.text();
      res.status(webRes.status);
      webRes.headers.forEach((value, key) => res.setHeader(key, value));
      res.send(bodyText);
    } catch (error) {
      console.error("Error in GET /api/whatsapp-webhook:", error);
      res.status(500).json({ error: "Erro interno no webhook GET." });
    }
  });

  app.post("/api/whatsapp-webhook", async (req, res) => {
    try {
      const fullUrl = `${req.protocol}://${req.get('host')}${req.originalUrl}`;
      const headers = new Headers();
      Object.entries(req.headers).forEach(([k, v]) => {
        if (typeof v === 'string') headers.set(k, v);
      });
      const webReq = new Request(fullUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(req.body || {}),
      });
      const webRes = await whatsappWebhookPost(webReq);
      const bodyText = await webRes.text();
      res.status(webRes.status);
      webRes.headers.forEach((value, key) => res.setHeader(key, value));
      res.send(bodyText);
    } catch (error) {
      console.error("Error in POST /api/whatsapp-webhook:", error);
      res.status(500).json({ error: "Erro interno no webhook POST." });
    }
  });

  app.get("/api/whatsapp-reminders", async (req, res) => {
    try {
      const fullUrl = `${req.protocol}://${req.get('host')}${req.originalUrl}`;
      const headers = new Headers();
      Object.entries(req.headers).forEach(([k, v]) => {
        if (typeof v === 'string') headers.set(k, v);
      });
      const webReq = new Request(fullUrl, { method: 'GET', headers });
      const webRes = await whatsappRemindersGet(webReq);
      const bodyText = await webRes.text();
      res.status(webRes.status);
      webRes.headers.forEach((value, key) => res.setHeader(key, value));
      res.send(bodyText);
    } catch (error) {
      console.error("Error in GET /api/whatsapp-reminders:", error);
      res.status(500).json({ error: "Erro interno ao processar lembretes WhatsApp." });
    }
  });

  app.post("/api/whatsapp-reminders", async (req, res) => {
    try {
      const fullUrl = `${req.protocol}://${req.get('host')}${req.originalUrl}`;
      const headers = new Headers();
      Object.entries(req.headers).forEach(([k, v]) => {
        if (typeof v === 'string') headers.set(k, v);
      });
      const webReq = new Request(fullUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(req.body || {}),
      });
      const webRes = await whatsappRemindersPost(webReq);
      const bodyText = await webRes.text();
      res.status(webRes.status);
      webRes.headers.forEach((value, key) => res.setHeader(key, value));
      res.send(bodyText);
    } catch (error) {
      console.error("Error in POST /api/whatsapp-reminders:", error);
      res.status(500).json({ error: "Erro interno ao enviar lembretes WhatsApp." });
    }
  });

  app.post("/api/studio-reference", async (req, res) => {
    try {
      const fullUrl = `${req.protocol}://${req.get('host')}${req.originalUrl}`;
      const headers = new Headers();
      Object.entries(req.headers).forEach(([k, v]) => {
        if (typeof v === 'string') headers.set(k, v);
      });
      const webReq = new Request(fullUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(req.body || {}),
      });
      const webRes = await studioReferencePost(webReq);
      const bodyText = await webRes.text();
      res.status(webRes.status);
      webRes.headers.forEach((value, key) => res.setHeader(key, value));
      res.send(bodyText);
    } catch (error) {
      console.error("Error in POST /api/studio-reference:", error);
      res.status(500).json({ error: "Erro interno ao analisar link de referência." });
    }
  });

  const httpServer = http.createServer(app);

  // Vite middleware for development (initialized asynchronously so port 3000 binds immediately)
  if (process.env.NODE_ENV !== "production") {
    const vitePromise = createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === "true" ? false : { server: httpServer },
      },
      appType: "spa",
    });

    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.use((_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  if (!process.env.VERCEL) {
    httpServer.listen(PORT, "0.0.0.0", () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  }
}

startServer();
