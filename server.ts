import express from "express";
import http from "http";
import { createServer as createViteServer } from "vite";
import path from "path";
import fs from "fs";
import dns from "dns";
import { getTextResponse, getAudioResponse, analyzeImage } from "./src/services/ai.js";
import { POST as geminiPost } from "./api/gemini.js";
import { POST as nativeAiPost } from "./api/native-ai.js";
import { GET as healthGet } from "./api/health.js";
import { GET as searchGet } from "./api/search.js";
import { GET as whatsappWebhookGet, POST as whatsappWebhookPost } from "./api/whatsapp-webhook.js";
import { GET as whatsappRemindersGet, POST as whatsappRemindersPost } from "./api/whatsapp-reminders.js";
import { handleStudioReferencePost as studioReferencePost } from "./api/_lib/studioReference.js";
import { handleSendReminderPost as sendReminderPost } from "./api/_lib/sendReminder.js";
import { GET as marketingConfigGet, POST as marketingConfigPost } from "./api/marketing-config.js";
import { GET as studioBlobGet, POST as studioBlobPost } from "./api/studio-blob.js";
import { POST as studioAiMediaPost } from "./api/studio-ai-media.js";
import { GET as socialPublishGet, POST as socialPublishPost } from "./api/social-publish.js";
import { handlePwaManifest as pwaManifestGet, handlePwaIcon as pwaIconGet } from "./api/pwa.js";
import { verifyFirebaseIdToken } from "./api/_lib/verifyFirebaseAuth.js";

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

  app.use(express.json({ limit: '20mb' }));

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

  app.post("/api/native-ai", async (req, res) => {
    try {
      const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
      const webReq = new Request(fullUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req.body || {}),
      });
      const webRes = await nativeAiPost(webReq);
      res.status(webRes.status);
      webRes.headers.forEach((value, key) => res.setHeader(key, value));
      res.send(await webRes.text());
    } catch (error) {
      console.error("Error in POST /api/native-ai:", error);
      res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Erro interno no provedor nativo gratuito." } });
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

  app.get("/api/pwa-manifest", async (req, res) => {
    try {
      const fullUrl = `${req.protocol}://${req.get('host')}${req.originalUrl}`;
      const webReq = new Request(fullUrl, { method: 'GET' });
      const webRes = await pwaManifestGet(webReq);
      const bodyText = await webRes.text();
      res.status(webRes.status);
      webRes.headers.forEach((value, key) => res.setHeader(key, value));
      res.send(bodyText);
    } catch (error) {
      console.error("Error in GET /api/pwa-manifest:", error);
      res.status(500).json({ error: "Erro interno ao gerar manifesto PWA." });
    }
  });

  app.get("/api/pwa-icon", async (req, res) => {
    try {
      const fullUrl = `${req.protocol}://${req.get('host')}${req.originalUrl}`;
      const webReq = new Request(fullUrl, { method: 'GET' });
      const webRes = await pwaIconGet(webReq);
      res.status(webRes.status);
      webRes.headers.forEach((value, key) => res.setHeader(key, value));
      if (webRes.status >= 300 && webRes.status < 400) {
        res.end();
        return;
      }
      const arrayBuf = await webRes.arrayBuffer();
      res.send(Buffer.from(arrayBuf));
    } catch (error) {
      console.error("Error in GET /api/pwa-icon:", error);
      res.redirect(302, "/icon-192.png");
    }
  });

  app.post("/api/send-reminder", async (req, res) => {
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
      const webRes = await sendReminderPost(webReq);
      const bodyText = await webRes.text();
      res.status(webRes.status);
      webRes.headers.forEach((value, key) => res.setHeader(key, value));
      res.send(bodyText);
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

  app.get("/api/marketing-config", async (req, res) => {
    try {
      const fullUrl = `${req.protocol}://${req.get('host')}${req.originalUrl}`;
      const headers = new Headers();
      Object.entries(req.headers).forEach(([k, v]) => {
        if (typeof v === 'string') headers.set(k, v);
      });
      const webReq = new Request(fullUrl, { method: 'GET', headers });
      const webRes = await marketingConfigGet(webReq);
      const bodyText = await webRes.text();
      res.status(webRes.status);
      webRes.headers.forEach((value, key) => res.setHeader(key, value));
      res.send(bodyText);
    } catch (error) {
      console.error("Error in GET /api/marketing-config:", error);
      res.status(500).json({ error: "Erro interno ao carregar configurações de marketing." });
    }
  });

  app.post("/api/marketing-config", async (req, res) => {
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
      const webRes = await marketingConfigPost(webReq);
      const bodyText = await webRes.text();
      res.status(webRes.status);
      webRes.headers.forEach((value, key) => res.setHeader(key, value));
      res.send(bodyText);
    } catch (error) {
      console.error("Error in POST /api/marketing-config:", error);
      res.status(500).json({ error: "Erro interno ao salvar configurações de marketing." });
    }
  });

  app.get("/api/studio-blob", async (req, res) => {
    try {
      const fullUrl = `${req.protocol}://${req.get('host')}${req.originalUrl}`;
      const headers = new Headers();
      Object.entries(req.headers).forEach(([k, v]) => {
        if (typeof v === 'string') headers.set(k, v);
      });
      const webReq = new Request(fullUrl, { method: 'GET', headers });
      const webRes = await studioBlobGet(webReq);
      const bodyText = await webRes.text();
      res.status(webRes.status);
      webRes.headers.forEach((value, key) => res.setHeader(key, value));
      res.send(bodyText);
    } catch (error) {
      console.error("Error in GET /api/studio-blob:", error);
      res.status(500).json({ error: "Erro interno ao verificar storage do Estúdio." });
    }
  });

  app.post("/api/studio-blob", async (req, res) => {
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
      const webRes = await studioBlobPost(webReq);
      const bodyText = await webRes.text();
      res.status(webRes.status);
      webRes.headers.forEach((value, key) => res.setHeader(key, value));
      res.send(bodyText);
    } catch (error) {
      console.error("Error in POST /api/studio-blob:", error);
      res.status(500).json({ error: "Erro interno no upload do Estúdio." });
    }
  });

  app.post("/api/studio-ai-media", async (req, res) => {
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
      const webRes = await studioAiMediaPost(webReq);
      const bodyText = await webRes.text();
      res.status(webRes.status);
      webRes.headers.forEach((value, key) => res.setHeader(key, value));
      res.send(bodyText);
    } catch (error) {
      console.error("Error in POST /api/studio-ai-media:", error);
      res.status(500).json({ error: "Erro interno na geração de mídia IA." });
    }
  });

  app.get("/api/social-publish", async (req, res) => {
    try {
      const fullUrl = `${req.protocol}://${req.get('host')}${req.originalUrl}`;
      const headers = new Headers();
      Object.entries(req.headers).forEach(([k, v]) => {
        if (typeof v === 'string') headers.set(k, v);
      });
      const webReq = new Request(fullUrl, { method: 'GET', headers });
      const webRes = await socialPublishGet(webReq);
      const bodyText = await webRes.text();
      res.status(webRes.status);
      webRes.headers.forEach((value, key) => res.setHeader(key, value));
      res.send(bodyText);
    } catch (error) {
      console.error("Error in GET /api/social-publish:", error);
      res.status(500).json({ error: "Erro interno ao verificar publicações agendadas." });
    }
  });

  app.post("/api/social-publish", async (req, res) => {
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
      const webRes = await socialPublishPost(webReq);
      const bodyText = await webRes.text();
      res.status(webRes.status);
      webRes.headers.forEach((value, key) => res.setHeader(key, value));
      res.send(bodyText);
    } catch (error) {
      console.error("Error in POST /api/social-publish:", error);
      res.status(500).json({ error: "Erro interno ao publicar nas redes sociais." });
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
