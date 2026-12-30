import express from "express";
import http from "http";
import cookieParser from "cookie-parser";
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
import { GET as canvaMcpGet, POST as canvaMcpPost } from "./api/canva-mcp.js";
import { handlePwaManifest as pwaManifestGet, handlePwaIcon as pwaIconGet } from "./api/pwa.js";
import { verifyFirebaseIdToken } from "./api/_lib/verifyFirebaseAuth.js";
import {
  CANVA_SESSION_COOKIE,
  CANVA_STATE_COOKIE,
  META_SESSION_COOKIE,
  META_STATE_COOKIE,
  consumeOAuthState,
  createOAuthState,
  deleteOAuthSession,
  getCanvaSession,
  getMetaSession,
  getRedirectUri,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  saveOAuthSession,
} from "./api/_lib/thirdPartyOAuth.js";
import {
  getDentalSpecialistServerStatus,
  handleDentalSpecialistPost,
} from "./api/_lib/dentalSpecialist.js";
import { handleWhatsAppQrPost } from "./api/_lib/whatsappQr.js";
import { getServerGeminiKeyEntries } from "./api/_lib/envKeys.js";
import { getConfiguredNativeProviders } from "./api/_lib/freeNativeCatalog.js";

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
  const PORT = Number(process.env.PORT) || (process.env.NODE_ENV === "production" ? 8080 : 3000);

  // Required behind AI Studio / Cloud Run Nginx reverse proxy so Secure SameSite=None cookies are emitted
  app.set("trust proxy", 1);
  app.use(express.json({ limit: '20mb' }));
  app.use(cookieParser());

  // Security & PWA headers mirrored from vercel.json for Cloud Run
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
    res.setHeader("Permissions-Policy", "camera=(self), microphone=(self), geolocation=()");
    res.setHeader("X-DNS-Prefetch-Control", "on");
    if (req.path.startsWith("/api/")) {
      res.setHeader("X-Robots-Tag", "noindex, nofollow");
    }
    next();
  });

// Graceful error handling for unhandled promise rejections & uncaught exceptions
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception in server:', err);
});

  // Optional server-to-server upstream AI proxy (e.g. Vercel serverless functions holding encrypted API keys)
  // when running on Cloud Run Starter Tier without local GEMINI_API_KEY / native provider keys.
  const rawUpstreamAiProxyOrigin = (process.env.UPSTREAM_AI_PROXY_ORIGIN || "").trim().replace(/\/+$/, "");
  const upstreamAiProxyOrigin =
    !process.env.VERCEL && /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(rawUpstreamAiProxyOrigin)
      ? rawUpstreamAiProxyOrigin
      : "";

  const HOP_BY_HOP_HEADERS = new Set([
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
    "content-encoding",
    "content-length",
  ]);

  async function forwardToUpstreamProxy(
    req: express.Request,
    res: express.Response,
    opts: { stream?: boolean; signal?: AbortSignal; timeoutMs?: number } = {}
  ): Promise<boolean> {
    if (!upstreamAiProxyOrigin || req.headers["x-odonto-proxy-hop"]) {
      return false;
    }
    const targetUrl = `${upstreamAiProxyOrigin}${req.originalUrl}`;
    const headers = new Headers();
    for (const key of ["authorization", "content-type", "accept", "x-gemini-api-key"]) {
      const val = req.headers[key];
      if (typeof val === "string" && val.trim()) {
        headers.set(key, val);
      }
    }
    headers.set("x-odonto-proxy-hop", "1");

    const hasBody = req.method !== "GET" && req.method !== "HEAD";
    if (hasBody && !headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }

    const timeoutSignal = AbortSignal.timeout(opts.timeoutMs ?? 290_000);
    const combinedSignal = opts.signal
      ? AbortSignal.any([opts.signal, timeoutSignal])
      : timeoutSignal;

    const upstreamRes = await fetch(targetUrl, {
      method: req.method,
      headers,
      body: hasBody ? JSON.stringify(req.body || {}) : undefined,
      signal: combinedSignal,
    });

    res.status(upstreamRes.status);
    upstreamRes.headers.forEach((value, key) => {
      if (!HOP_BY_HOP_HEADERS.has(key.toLowerCase())) {
        res.setHeader(key, value);
      }
    });

    if (opts.stream && upstreamRes.body) {
      const reader = upstreamRes.body.getReader();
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
      return true;
    }

    const buf = Buffer.from(await upstreamRes.arrayBuffer());
    res.send(buf);
    return true;
  }

  // API routes FIRST
  app.get("/api/health", async (req, res) => {
    try {
      const webRes = await healthGet();
      const bodyText = await webRes.text();
      if (upstreamAiProxyOrigin && !req.headers["x-odonto-proxy-hop"]) {
        try {
          const localData = JSON.parse(bodyText);
          if (!localData?.geminiConfigured || !localData?.nativeConfigured) {
            const upRes = await fetch(`${upstreamAiProxyOrigin}/api/health`, {
              headers: { "x-odonto-proxy-hop": "1" },
              signal: AbortSignal.timeout(5000),
            });
            if (upRes.ok) {
              const upData: any = await upRes.json().catch(() => null);
              if (upData && typeof upData === "object") {
                const merged = {
                  ...localData,
                  geminiConfigured: Boolean(localData.geminiConfigured || upData.geminiConfigured),
                  nativeConfigured: Boolean(localData.nativeConfigured || upData.nativeConfigured),
                  nativeFreeProviders: Array.from(
                    new Set([
                      ...(Array.isArray(localData.nativeFreeProviders) ? localData.nativeFreeProviders : []),
                      ...(Array.isArray(upData.nativeFreeProviders) ? upData.nativeFreeProviders : []),
                    ])
                  ),
                  geminiKeyCount: Math.max(
                    Number(localData.geminiKeyCount || 0),
                    Number(upData.geminiKeyCount || 0)
                  ),
                  geminiKeySource: localData.geminiKeySource || upData.geminiKeySource || null,
                  geminiBackend: localData.geminiBackend || upData.geminiBackend || null,
                  aiProxyMode: "upstream",
                };
                res.status(200);
                res.setHeader("Content-Type", "application/json");
                res.setHeader("Cache-Control", "no-store, max-age=0");
                res.send(JSON.stringify(merged));
                return;
              }
            }
          }
        } catch {
          // Fall back gracefully to local health response if upstream check fails
        }
      }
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
      if (getConfiguredNativeProviders().length === 0 && upstreamAiProxyOrigin) {
        const proxied = await forwardToUpstreamProxy(req, res, { stream: false, timeoutMs: 65_000 });
        if (proxied) return;
      }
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
      const hasCustomKey =
        typeof req.headers["x-gemini-api-key"] === "string" &&
        req.headers["x-gemini-api-key"].trim().length > 0;
      if (!hasCustomKey && getServerGeminiKeyEntries().length === 0 && upstreamAiProxyOrigin) {
        const proxied = await forwardToUpstreamProxy(req, res, {
          stream: true,
          signal: abortController.signal,
          timeoutMs: 295_000,
        });
        if (proxied) return;
      }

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
      if (getServerGeminiKeyEntries().length === 0 && upstreamAiProxyOrigin) {
        const proxied = await forwardToUpstreamProxy(req, res, { stream: false, timeoutMs: 60_000 });
        if (proxied) return;
      }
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
      if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON && upstreamAiProxyOrigin) {
        const proxied = await forwardToUpstreamProxy(req, res, { stream: false, timeoutMs: 30_000 });
        if (proxied) return;
      }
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
      if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON && upstreamAiProxyOrigin) {
        const proxied = await forwardToUpstreamProxy(req, res, { stream: false, timeoutMs: 115_000 });
        if (proxied) return;
      }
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
      if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON && upstreamAiProxyOrigin) {
        const proxied = await forwardToUpstreamProxy(req, res, { stream: false, timeoutMs: 60_000 });
        if (proxied) return;
      }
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
      if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON && upstreamAiProxyOrigin) {
        const proxied = await forwardToUpstreamProxy(req, res, { stream: false, timeoutMs: 60_000 });
        if (proxied) return;
      }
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
      if (!process.env.MARKETING_CONFIG_ENCRYPTION_KEY && upstreamAiProxyOrigin) {
        const proxied = await forwardToUpstreamProxy(req, res, { stream: false, timeoutMs: 30_000 });
        if (proxied) return;
      }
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
      if (!process.env.MARKETING_CONFIG_ENCRYPTION_KEY && upstreamAiProxyOrigin) {
        const proxied = await forwardToUpstreamProxy(req, res, { stream: false, timeoutMs: 30_000 });
        if (proxied) return;
      }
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
      if (!process.env.BLOB_READ_WRITE_TOKEN && upstreamAiProxyOrigin) {
        const proxied = await forwardToUpstreamProxy(req, res, { stream: false, timeoutMs: 30_000 });
        if (proxied) return;
      }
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
      if (!process.env.BLOB_READ_WRITE_TOKEN && upstreamAiProxyOrigin) {
        const proxied = await forwardToUpstreamProxy(req, res, { stream: false, timeoutMs: 60_000 });
        if (proxied) return;
      }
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
      const hasCustomKey =
        typeof req.headers["x-gemini-api-key"] === "string" &&
        req.headers["x-gemini-api-key"].trim().length > 0;
      if (!hasCustomKey && getServerGeminiKeyEntries().length === 0 && upstreamAiProxyOrigin) {
        const proxied = await forwardToUpstreamProxy(req, res, { stream: false, timeoutMs: 295_000 });
        if (proxied) return;
      }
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
      if (
        (!process.env.MARKETING_CONFIG_ENCRYPTION_KEY || !process.env.FIREBASE_SERVICE_ACCOUNT_JSON) &&
        upstreamAiProxyOrigin
      ) {
        const proxied = await forwardToUpstreamProxy(req, res, { stream: false, timeoutMs: 60_000 });
        if (proxied) return;
      }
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
      if (
        (!process.env.MARKETING_CONFIG_ENCRYPTION_KEY || !process.env.FIREBASE_SERVICE_ACCOUNT_JSON) &&
        upstreamAiProxyOrigin
      ) {
        const proxied = await forwardToUpstreamProxy(req, res, { stream: false, timeoutMs: 90_000 });
        if (proxied) return;
      }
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

  app.get("/api/canva-mcp", async (req, res) => {
    try {
      if (!process.env.CANVA_CLIENT_ID && upstreamAiProxyOrigin) {
        const proxied = await forwardToUpstreamProxy(req, res, { stream: false, timeoutMs: 45_000 });
        if (proxied) return;
      }
      const fullUrl = `${req.protocol}://${req.get('host')}${req.originalUrl}`;
      const headers = new Headers();
      Object.entries(req.headers).forEach(([k, v]) => {
        if (typeof v === 'string') headers.set(k, v);
      });
      const webReq = new Request(fullUrl, { method: 'GET', headers });
      const webRes = await canvaMcpGet(webReq);
      const bodyText = await webRes.text();
      res.status(webRes.status);
      webRes.headers.forEach((value, key) => res.setHeader(key, value));
      res.send(bodyText);
    } catch (error) {
      console.error("Error in GET /api/canva-mcp:", error);
      res.status(500).json({ error: "Erro interno no plugin Canva MCP." });
    }
  });

  app.post("/api/canva-mcp", async (req, res) => {
    try {
      if (!process.env.CANVA_CLIENT_ID && upstreamAiProxyOrigin) {
        const proxied = await forwardToUpstreamProxy(req, res, { stream: false, timeoutMs: 120_000 });
        if (proxied) return;
      }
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
      const webRes = await canvaMcpPost(webReq);
      const bodyText = await webRes.text();
      res.status(webRes.status);
      webRes.headers.forEach((value, key) => res.setHeader(key, value));
      res.send(bodyText);
    } catch (error) {
      console.error("Error in POST /api/canva-mcp:", error);
      res.status(500).json({ error: "Erro interno ao executar ação no Canva MCP." });
    }
  });

  // =========================================================================
  // CANVA CONNECT OAUTH 2.0 (PKCE) + DESIGN / EXPORT PROXY (CORA / CANVA STUDIO)
  // =========================================================================
  const OAUTH_COOKIE_BASE = {
    httpOnly: true,
    secure: true,
    sameSite: "none" as const,
    path: "/",
  };
  const CANVA_STATE_COOKIE_OPTS = {
    httpOnly: true,
    secure: true,
    sameSite: "none" as const,
    path: "/auth/canva/callback",
  };
  const META_STATE_COOKIE_OPTS = {
    httpOnly: true,
    secure: true,
    sameSite: "none" as const,
    path: "/auth/meta/callback",
  };

  app.get("/api/canva/auth/url", (_req, res) => {
    const clientId = (process.env["CANVA_CLIENT_ID"] || "").trim();
    if (!clientId) {
      res.status(400).json({
        configured: false,
        error: "CANVA_CLIENT_ID não configurado em Settings > Secrets.",
        callbackUrl: getRedirectUri("/auth/canva/callback"),
      });
      return;
    }

    const { state, nonce, codeChallenge } = createOAuthState("canva", true);
    res.cookie(CANVA_STATE_COOKIE, nonce, {
      ...CANVA_STATE_COOKIE_OPTS,
      maxAge: 10 * 60 * 1000,
    });

    const scopes = [
      "design:content:read",
      "design:content:write",
      "design:meta:read",
      "asset:read",
      "asset:write",
      "brandtemplate:meta:read",
      "brandtemplate:content:read",
      "profile:read",
    ].join(" ");

    const params = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: getRedirectUri("/auth/canva/callback"),
      scope: scopes,
      state,
      code_challenge: codeChallenge || "",
      code_challenge_method: "S256",
    });

    res.json({ url: `https://www.canva.com/api/oauth/authorize?${params.toString()}` });
  });

  app.get(["/auth/canva/callback", "/auth/canva/callback/"], async (req, res) => {
    const error = typeof req.query["error"] === "string" ? req.query["error"] : undefined;
    const code = typeof req.query["code"] === "string" ? req.query["code"] : undefined;
    const state = typeof req.query["state"] === "string" ? req.query["state"] : undefined;
    const stateNonce = req.cookies?.[CANVA_STATE_COOKIE] as string | undefined;

    res.clearCookie(CANVA_STATE_COOKIE, CANVA_STATE_COOKIE_OPTS);

    const consumed = consumeOAuthState("canva", state, stateNonce);
    if (error || !code || !consumed.valid) {
      res
        .status(400)
        .type("html")
        .send(renderOAuthCallbackHtml("canva", false, error || "Estado OAuth do Canva inválido ou expirado."));
      return;
    }

    try {
      const clientId = (process.env["CANVA_CLIENT_ID"] || "").trim();
      const clientSecret = (process.env["CANVA_CLIENT_SECRET"] || "").trim();
      const basicAuth = Buffer.from(`${clientId}:${clientSecret}`, "utf8").toString("base64");

      const tokenResp = await fetch("https://api.canva.com/rest/v1/oauth/token", {
        method: "POST",
        headers: {
          Authorization: `Basic ${basicAuth}`,
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          code_verifier: consumed.codeVerifier || "",
          redirect_uri: getRedirectUri("/auth/canva/callback"),
        }),
      });

      const tokenJson = (await tokenResp.json().catch(() => ({}))) as {
        access_token?: string;
        refresh_token?: string;
        error_description?: string;
        error?: string;
      };

      if (!tokenResp.ok || !tokenJson.access_token) {
        throw new Error(tokenJson.error_description || tokenJson.error || "Falha na troca de token do Canva.");
      }

      let displayName = "Conta Canva Conectada";
      let userId: string | undefined;
      try {
        const profileRes = await fetch("https://api.canva.com/rest/v1/users/me/profile", {
          headers: { Authorization: `Bearer ${tokenJson.access_token}` },
        });
        if (profileRes.ok) {
          const profileData = (await profileRes.json()) as { profile?: { display_name?: string } };
          if (profileData?.profile?.display_name) {
            displayName = profileData.profile.display_name;
          }
        }
        const meRes = await fetch("https://api.canva.com/rest/v1/users/me", {
          headers: { Authorization: `Bearer ${tokenJson.access_token}` },
        });
        if (meRes.ok) {
          const meData = (await meRes.json()) as { team_user?: { user_id?: string } };
          userId = meData?.team_user?.user_id;
        }
      } catch {
        // Optional profile fetch
      }

      const sessionId = saveOAuthSession({
        provider: "canva",
        accessToken: tokenJson.access_token,
        refreshToken: tokenJson.refresh_token,
        userId,
        displayName,
      });

      res.cookie(CANVA_SESSION_COOKIE, sessionId, {
        ...OAUTH_COOKIE_BASE,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });
      res.type("html").send(renderOAuthCallbackHtml("canva", true));
    } catch (err: any) {
      console.error("Canva OAuth callback error:", err);
      res
        .status(500)
        .type("html")
        .send(renderOAuthCallbackHtml("canva", false, err?.message || "Erro ao conectar conta Canva."));
    }
  });

  app.get("/api/canva/status", (req, res) => {
    const sid = req.cookies?.[CANVA_SESSION_COOKIE] as string | undefined;
    const session = getCanvaSession(sid);
    res.json({
      configured: Boolean(process.env["CANVA_CLIENT_ID"] && process.env["CANVA_CLIENT_SECRET"]),
      connected: Boolean(session),
      displayName: session?.displayName || null,
      callbackUrl: getRedirectUri("/auth/canva/callback"),
    });
  });

  app.get("/api/canva/designs", async (req, res) => {
    const sid = req.cookies?.[CANVA_SESSION_COOKIE] as string | undefined;
    const session = getCanvaSession(sid);
    if (!session) {
      res.status(401).json({ error: "Conecte sua conta Canva primeiro." });
      return;
    }

    try {
      const upstream = await fetch("https://api.canva.com/rest/v1/designs?ownership=owned&sort_by=modified_descending", {
        headers: { Authorization: `Bearer ${session.accessToken}` },
      });
      const data = await upstream.json().catch(() => ({}));
      if (!upstream.ok) {
        res.status(upstream.status === 401 ? 401 : 500).json({ error: "Não foi possível listar designs do Canva.", details: data });
        return;
      }
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Erro ao consultar designs do Canva." });
    }
  });

  app.post("/api/canva/designs", async (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: "Origem não autorizada." });
      return;
    }
    const sid = req.cookies?.[CANVA_SESSION_COOKIE] as string | undefined;
    const session = getCanvaSession(sid);
    if (!session) {
      res.status(401).json({ error: "Conecte sua conta Canva primeiro." });
      return;
    }

    try {
      const { title, width, height } = req.body || {};
      const safeW = Math.max(40, Math.min(8000, Number(width) || 1080));
      const safeH = Math.max(40, Math.min(8000, Number(height) || 1080));

      const upstream = await fetch("https://api.canva.com/rest/v1/designs", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          design_type: {
            type: "custom",
            width: safeW,
            height: safeH,
          },
          title: String(title || "Arte Clínica OdontoAdmin").slice(0, 120),
        }),
      });
      const data = await upstream.json().catch(() => ({}));
      if (!upstream.ok) {
        res.status(upstream.status === 401 ? 401 : 400).json({ error: "Falha ao criar design no Canva.", details: data });
        return;
      }
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Erro ao criar design no Canva." });
    }
  });

  app.post("/api/canva/exports", async (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: "Origem não autorizada." });
      return;
    }
    const sid = req.cookies?.[CANVA_SESSION_COOKIE] as string | undefined;
    const session = getCanvaSession(sid);
    if (!session) {
      res.status(401).json({ error: "Conecte sua conta Canva primeiro." });
      return;
    }
    try {
      const { designId, format } = req.body || {};
      const formatPayload =
        format === "mp4"
          ? { type: "mp4", quality: "vertical_1080p" }
          : { type: "png" };
      const upstream = await fetch("https://api.canva.com/rest/v1/exports", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          design_id: String(designId || ""),
          format: formatPayload,
        }),
      });
      const data = await upstream.json().catch(() => ({}));
      if (!upstream.ok) {
        res.status(400).json({ error: "Falha ao iniciar exportação no Canva.", details: data });
        return;
      }
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Erro ao exportar design do Canva." });
    }
  });

  app.get("/api/canva/exports/:jobId", async (req, res) => {
    const sid = req.cookies?.[CANVA_SESSION_COOKIE] as string | undefined;
    const session = getCanvaSession(sid);
    if (!session) {
      res.status(401).json({ error: "Conecte sua conta Canva primeiro." });
      return;
    }
    try {
      const upstream = await fetch(
        `https://api.canva.com/rest/v1/exports/${encodeURIComponent(req.params.jobId)}`,
        { headers: { Authorization: `Bearer ${session.accessToken}` } }
      );
      const data = await upstream.json().catch(() => ({}));
      res.status(upstream.ok ? 200 : 400).json(data);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Erro ao consultar exportação do Canva." });
    }
  });

  app.post("/api/canva/logout", (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: "Origem não autorizada." });
      return;
    }
    const sid = req.cookies?.[CANVA_SESSION_COOKIE] as string | undefined;
    deleteOAuthSession(sid);
    res.clearCookie(CANVA_SESSION_COOKIE, OAUTH_COOKIE_BASE);
    res.json({ ok: true });
  });

  // =========================================================================
  // META OAUTH 2.0 (1-CLICK LOGIN FOR INSTAGRAM DIRECT + WHATSAPP BUSINESS)
  // =========================================================================
  app.get("/api/meta/auth/url", (_req, res) => {
    const appId = (process.env["META_APP_ID"] || "").trim();
    if (!appId) {
      res.status(400).json({
        configured: false,
        error: "META_APP_ID não configurado em Settings > Secrets.",
        callbackUrl: getRedirectUri("/auth/meta/callback"),
      });
      return;
    }

    const { state, nonce } = createOAuthState("meta", false);
    res.cookie(META_STATE_COOKIE, nonce, {
      ...META_STATE_COOKIE_OPTS,
      maxAge: 10 * 60 * 1000,
    });

    const scopes = [
      "pages_show_list",
      "pages_messaging",
      "instagram_basic",
      "instagram_manage_messages",
      "whatsapp_business_management",
      "whatsapp_business_messaging",
      "business_management",
    ].join(",");

    const params = new URLSearchParams({
      client_id: appId,
      redirect_uri: getRedirectUri("/auth/meta/callback"),
      response_type: "code",
      scope: scopes,
      state,
    });

    res.json({ url: `https://www.facebook.com/v21.0/dialog/oauth?${params.toString()}` });
  });

  app.get(["/auth/meta/callback", "/auth/meta/callback/"], async (req, res) => {
    const error = typeof req.query["error"] === "string" ? req.query["error"] : undefined;
    const code = typeof req.query["code"] === "string" ? req.query["code"] : undefined;
    const state = typeof req.query["state"] === "string" ? req.query["state"] : undefined;
    const stateNonce = req.cookies?.[META_STATE_COOKIE] as string | undefined;

    res.clearCookie(META_STATE_COOKIE, META_STATE_COOKIE_OPTS);

    const consumed = consumeOAuthState("meta", state, stateNonce);
    if (error || !code || !consumed.valid) {
      res
        .status(400)
        .type("html")
        .send(renderOAuthCallbackHtml("meta", false, error || "Estado OAuth Meta inválido."));
      return;
    }

    try {
      const appId = (process.env["META_APP_ID"] || "").trim();
      const appSecret = (process.env["META_APP_SECRET"] || "").trim();

      const tokenUrl = new URL("https://graph.facebook.com/v21.0/oauth/access_token");
      tokenUrl.searchParams.set("client_id", appId);
      tokenUrl.searchParams.set("client_secret", appSecret);
      tokenUrl.searchParams.set("redirect_uri", getRedirectUri("/auth/meta/callback"));
      tokenUrl.searchParams.set("code", code);

      const tokenResp = await fetch(tokenUrl.toString());
      const tokenJson = (await tokenResp.json().catch(() => ({}))) as {
        access_token?: string;
        error?: { message?: string };
      };

      if (!tokenResp.ok || !tokenJson.access_token) {
        throw new Error(tokenJson.error?.message || "Falha ao trocar código Meta por token.");
      }

      const accessToken = tokenJson.access_token;
      let userName = "Conta Meta Conectada";
      const pages: Array<{
        pageId: string;
        pageName: string;
        pageAccessToken?: string;
        instagramAccountId?: string;
        instagramUsername?: string;
      }> = [];
      const whatsappAccounts: Array<{
        wabaId: string;
        wabaName: string;
        phoneNumberId?: string;
        displayPhoneNumber?: string;
      }> = [];

      try {
        const meRes = await fetch(
          `https://graph.facebook.com/v21.0/me?fields=id,name&access_token=${encodeURIComponent(accessToken)}`
        );
        if (meRes.ok) {
          const meData = (await meRes.json()) as { name?: string };
          if (meData?.name) userName = meData.name;
        }

        const pagesRes = await fetch(
          `https://graph.facebook.com/v21.0/me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&access_token=${encodeURIComponent(accessToken)}`
        );
        if (pagesRes.ok) {
          const pagesData = (await pagesRes.json()) as { data?: any[] };
          for (const p of pagesData.data || []) {
            pages.push({
              pageId: String(p.id),
              pageName: String(p.name || "Página"),
              pageAccessToken: p.access_token,
              instagramAccountId: p.instagram_business_account?.id,
              instagramUsername: p.instagram_business_account?.username,
            });
          }
        }

        const bizRes = await fetch(
          `https://graph.facebook.com/v21.0/me/businesses?fields=id,name,owned_whatsapp_business_accounts{id,name,phone_numbers{id,display_phone_number}}&access_token=${encodeURIComponent(accessToken)}`
        );
        if (bizRes.ok) {
          const bizData = (await bizRes.json()) as { data?: any[] };
          for (const b of bizData.data || []) {
            for (const w of b.owned_whatsapp_business_accounts?.data || []) {
              const firstPhone = w.phone_numbers?.data?.[0];
              whatsappAccounts.push({
                wabaId: String(w.id),
                wabaName: String(w.name || b.name || "WhatsApp Business"),
                phoneNumberId: firstPhone?.id,
                displayPhoneNumber: firstPhone?.display_phone_number,
              });
            }
          }
        }
      } catch {
        // Optional discovery calls
      }

      const sessionId = saveOAuthSession({
        provider: "meta",
        accessToken,
        userName,
        pages,
        whatsappAccounts,
      });

      res.cookie(META_SESSION_COOKIE, sessionId, {
        ...OAUTH_COOKIE_BASE,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });
      res.type("html").send(renderOAuthCallbackHtml("meta", true));
    } catch (err: any) {
      console.error("Meta OAuth callback error:", err);
      res
        .status(500)
        .type("html")
        .send(renderOAuthCallbackHtml("meta", false, err?.message || "Erro ao conectar conta Meta."));
    }
  });

  app.get("/api/meta/status", (req, res) => {
    const sid = req.cookies?.[META_SESSION_COOKIE] as string | undefined;
    const session = getMetaSession(sid);
    const firstPage = session?.pages?.[0];
    const firstWaba = session?.whatsappAccounts?.[0];
    res.json({
      configured: Boolean(process.env["META_APP_ID"] && process.env["META_APP_SECRET"]),
      connected: Boolean(session),
      userName: session?.userName || null,
      pageName: firstPage?.pageName || null,
      instagramUsername: firstPage?.instagramUsername || null,
      whatsappNumber: firstWaba?.displayPhoneNumber || null,
      pages: (session?.pages || []).map(({ pageAccessToken: _t, ...safe }) => safe),
      whatsappAccounts: session?.whatsappAccounts || [],
      callbackUrl: getRedirectUri("/auth/meta/callback"),
    });
  });

  app.post("/api/meta/logout", (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: "Origem não autorizada." });
      return;
    }
    const sid = req.cookies?.[META_SESSION_COOKIE] as string | undefined;
    deleteOAuthSession(sid);
    res.clearCookie(META_SESSION_COOKIE, OAUTH_COOKIE_BASE);
    res.json({ ok: true });
  });

  // =========================================================================
  // WHATSAPP 1-CLICK QR CODE (EVOLUTION API)
  // =========================================================================
  app.post("/api/whatsapp-qr", async (req, res) => {
    try {
      if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON && upstreamAiProxyOrigin) {
        const proxied = await forwardToUpstreamProxy(req, res, { stream: false, timeoutMs: 45_000 });
        if (proxied) return;
      }
      const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
      const headers = new Headers();
      Object.entries(req.headers).forEach(([k, v]) => {
        if (typeof v === "string") headers.set(k, v);
      });
      if (!headers.has("content-type")) {
        headers.set("content-type", "application/json");
      }
      const webReq = new Request(fullUrl, {
        method: "POST",
        headers,
        body: JSON.stringify(req.body || {}),
      });
      const webRes = await handleWhatsAppQrPost(webReq);
      res.status(webRes.status);
      webRes.headers.forEach((value, key) => res.setHeader(key, value));
      res.send(await webRes.text());
    } catch (error) {
      console.error("Error in POST /api/whatsapp-qr:", error);
      res.status(500).json({ ok: false, error: "Erro interno ao gerar QR Code do WhatsApp." });
    }
  });

  // =========================================================================
  // SPECIALIZED DENTAL AI ROUTER PROXY (PANORAMIC / PERIAPICAL / CBCT / 3D STL)
  // =========================================================================
  app.get("/api/dental-specialist/status", (_req, res) => {
    res.json({ modalities: getDentalSpecialistServerStatus() });
  });

  app.post("/api/dental-specialist", async (req, res) => {
    try {
      const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
      const webReq = new Request(fullUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req.body || {}),
      });
      const webRes = await handleDentalSpecialistPost(webReq);
      res.status(webRes.status);
      webRes.headers.forEach((value, key) => res.setHeader(key, value));
      res.send(await webRes.text());
    } catch (error) {
      console.error("Error in POST /api/dental-specialist:", error);
      res.status(500).json({ ok: false, error: "Erro ao consultar IA especialista odontológica." });
    }
  });

  const httpServer = http.createServer(app);

  // Vite middleware for development (initialized asynchronously so server binds immediately)
  if (process.env.NODE_ENV !== "production") {
    const vitePromise = import("vite").then(({ createServer: createViteServer }) =>
      createViteServer({
        server: {
          middlewareMode: true,
          host: "0.0.0.0",
          allowedHosts: true,
          hmr: false,
        },
        appType: "spa",
      })
    );
    vitePromise.catch((err) => {
      console.error("Failed to initialize Vite dev server:", err);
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
    app.use(
      express.static(distPath, {
        setHeaders(res, filePath) {
          const base = path.basename(filePath);
          if (
            filePath.includes(`${path.sep}assets${path.sep}`) ||
            filePath.includes(`${path.sep}models${path.sep}`) ||
            /^workbox-.*\.js$/.test(base)
          ) {
            res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          } else if (base === "sw.js") {
            res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
            res.setHeader("Service-Worker-Allowed", "/");
          } else if (base === "registerSW.js" || base === "manifest.webmanifest" || base === "index.html") {
            res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
          }
        },
      })
    );
    app.use((req, res, next) => {
      if (req.path.startsWith("/models/") || req.path.startsWith("/assets/")) {
        res.status(404).end();
        return;
      }
      next();
    });
    app.use((_req, res) => {
      res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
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
