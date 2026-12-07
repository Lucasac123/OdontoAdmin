import express from "express";
import http from "http";
import { createServer as createViteServer } from "vite";
import path from "path";
import fs from "fs";
import dns from "dns";
import { getTextResponse, getAudioResponse, analyzeImage } from "./src/services/ai.js";
import { adaptRequestBodyForModel, buildGeminiRequestBody, normalizeModelName } from "./api/gemini.js";
import { GET as whatsappWebhookGet, POST as whatsappWebhookPost } from "./api/whatsapp-webhook.js";
import { GET as whatsappRemindersGet, POST as whatsappRemindersPost } from "./api/whatsapp-reminders.js";
import { POST as studioReferencePost } from "./api/studio-reference.js";
import { verifyFirebaseIdToken, sanitizeMimeHeader, escapeHtml } from "./api/_lib/verifyFirebaseAuth.js";
import {
  buildGeminiEndpointUrl,
  getGeminiBackendsForKey,
  getPrimaryServerGeminiKey,
  getServerGeminiKeys,
  hasServerGeminiKey,
  readFirebaseAppletConfigFile,
  sanitizeEnvValue,
} from "./api/_lib/envKeys.js";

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
  app.get("/api/health", (req, res) => {
    const geminiConfigured = hasServerGeminiKey();
    const appletConfig = readFirebaseAppletConfigFile();
    const firebaseConfigured = Boolean(
      sanitizeEnvValue(process.env.FIREBASE_PROJECT_ID) ||
        sanitizeEnvValue(process.env.VITE_FIREBASE_PROJECT_ID) ||
        appletConfig.projectId
    );
    res.json({
      status: "ok",
      service: "OdontoAdmin API",
      geminiConfigured,
      firebaseConfigured,
      timestamp: new Date().toISOString()
    });
  });

  app.post("/api/gemini", async (req, res) => {
    let streamEstablished = false;
    try {
      const { model, contents, config: genConfig, systemInstruction, tools } = req.body || {};

      if (!model || !contents) {
        return res.status(400).json({ error: { code: 'INVALID_REQUEST', message: 'Parâmetros obrigatórios ausentes: model e contents.' } });
      }

      const customKey = sanitizeEnvValue(req.headers['x-gemini-api-key']);
      const authHeader = req.headers.authorization;
      if (!customKey) {
        const authCheck = await verifyFirebaseIdToken(authHeader);
        if (!authCheck.ok) {
          return res.status(authCheck.status).json({
            error: { code: 'UNAUTHORIZED', message: authCheck.message }
          });
        }
      }

      const serverKeys = getServerGeminiKeys();
      const candidateKeys = Array.from(new Set([customKey, ...serverKeys].filter(Boolean)));

      if (candidateKeys.length === 0) {
        return res.status(401).json({
          error: {
            code: 'MISSING_API_KEY',
            message: 'Chave da API do Gemini não configurada. Adicione sua chave nas configurações da IA ou configure a variável de ambiente GEMINI_API_KEY.',
          }
        });
      }

      const normalizedModel = normalizeModelName(String(model));
      const candidateModels = Array.from(new Set([
        normalizedModel,
        'gemini-2.5-flash',
        'gemini-3.1-flash-lite-preview',
        'gemini-3-flash-preview'
      ]));

      const requestBody = buildGeminiRequestBody(contents, genConfig, systemInstruction, tools);
      if (!Array.isArray(requestBody.contents) || requestBody.contents.length === 0) {
        return res.status(400).json({ error: { code: 'INVALID_REQUEST', message: 'Conteúdo da mensagem vazio ou inválido.' } });
      }

      let lastError: any = null;

      keyLoop: for (const apiKey of candidateKeys) {
        const isCustomKeyAttempt = Boolean(customKey) && apiKey === customKey;
        const hasServerFallback = serverKeys.length > 0 && isCustomKeyAttempt;
        const usedServerFallback = Boolean(customKey) && !isCustomKeyAttempt;

        if (usedServerFallback) {
          const authCheck = await verifyFirebaseIdToken(authHeader);
          if (!authCheck.ok) {
            return res.status(authCheck.status).json({
              error: { code: 'UNAUTHORIZED', message: authCheck.message }
            });
          }
        }

        const backends = getGeminiBackendsForKey(apiKey);

        for (let backendIdx = 0; backendIdx < backends.length; backendIdx++) {
          const backend = backends[backendIdx];
          const hasNextBackend = backendIdx < backends.length - 1;

          for (const currentModel of candidateModels) {
            const geminiUrl = buildGeminiEndpointUrl(backend, currentModel, 'streamGenerateContent');

            const proxyAbort = new AbortController();
            const proxyTimeout = setTimeout(() => proxyAbort.abort(), 45000);
            const modelRequestBody = adaptRequestBodyForModel(requestBody, currentModel);

            try {
              const geminiResponse = await fetch(geminiUrl, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'x-goog-api-key': apiKey,
                },
                body: JSON.stringify(modelRequestBody),
                signal: proxyAbort.signal,
              });
              clearTimeout(proxyTimeout);

              if (!geminiResponse.ok) {
                let errBody: any = {};
                try { errBody = await geminiResponse.json(); } catch {}
                const upstreamMsg: string = errBody?.error?.message || `Erro da API Gemini (HTTP ${geminiResponse.status})`;
                const lowerMsg = upstreamMsg.toLowerCase();
                const isKeyError =
                  geminiResponse.status === 401 ||
                  geminiResponse.status === 403 ||
                  (geminiResponse.status === 400 && (lowerMsg.includes('api key') || lowerMsg.includes('api_key_invalid')));

                lastError = {
                  status: geminiResponse.status,
                  code: isKeyError
                    ? 'INVALID_API_KEY'
                    : geminiResponse.status === 429
                      ? 'RATE_LIMIT'
                      : geminiResponse.status === 400
                        ? 'INVALID_REQUEST'
                        : (errBody?.error?.code || 'GEMINI_ERROR'),
                  message: upstreamMsg
                };

                if (isKeyError) {
                  if (hasNextBackend) {
                    console.warn(`[Gemini Proxy] Key rejected on ${backend} (${geminiResponse.status}), trying alternate endpoint...`);
                    break;
                  }
                  if (hasServerFallback) {
                    console.warn(`[Gemini Proxy] Custom key failed (${geminiResponse.status}), falling back to server GEMINI_API_KEY...`);
                    continue keyLoop;
                  }
                  return res.status(geminiResponse.status).json({ error: lastError });
                }

                if ([404, 429, 500, 502, 503, 504].includes(geminiResponse.status)) {
                  console.warn(`[Gemini Proxy] Model ${currentModel} on ${backend} returned ${geminiResponse.status}, trying fallback model...`);
                  continue;
                }

                return res.status(geminiResponse.status).json({ error: lastError });
              }

              const reader = geminiResponse.body?.getReader();
              if (!reader) {
                lastError = { status: 502, code: 'EMPTY_STREAM', message: 'Stream vazio retornado pela API Gemini.' };
                continue;
              }

              res.setHeader('Content-Type', 'application/x-ndjson');
              res.setHeader('Cache-Control', 'no-cache, no-transform');
              res.setHeader('X-Accel-Buffering', 'no');
              streamEstablished = true;

              res.write(JSON.stringify({
                meta: {
                  modelUsed: currentModel,
                  isFallback: currentModel !== normalizedModel,
                  usedServerFallback,
                  provider: 'gemini',
                  apiBackend: backend,
                }
              }) + '\n');

              const decoder = new TextDecoder();
              let sseBuffer = '';

              const emitSseLine = (line: string) => {
                const trimmed = line.trim();
                if (!trimmed || trimmed === 'data: [DONE]') return;
                const data = trimmed.startsWith('data: ') ? trimmed.slice(6) : trimmed;
                try {
                  const parsed = JSON.parse(data);
                  const candidate = parsed?.candidates?.[0];
                  const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
                  let text = '';
                  for (const part of parts) {
                    if (part && part.thought !== true && typeof part.text === 'string') {
                      text += part.text;
                    }
                  }
                  const groundingMetadata = candidate?.groundingMetadata || parsed?.groundingMetadata;
                  if (text || groundingMetadata) {
                    res.write(JSON.stringify({ text, groundingMetadata }) + '\n');
                  }
                } catch {
                  // Ignore malformed SSE chunks
                }
              };

              while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                sseBuffer += decoder.decode(value, { stream: true });
                const lines = sseBuffer.split('\n');
                sseBuffer = lines.pop() || '';
                for (const line of lines) emitSseLine(line);
              }

              if (sseBuffer.trim()) {
                emitSseLine(sseBuffer);
              }

              reader.releaseLock();
              res.end();
              return;
            } catch (err: any) {
              clearTimeout(proxyTimeout);
              if (err.name === 'AbortError') {
                lastError = { status: 504, code: 'TIMEOUT_ERROR', message: `Tempo limite esgotado no modelo ${currentModel}.` };
              } else {
                lastError = { status: 502, code: 'NETWORK_ERROR', message: `Erro de conexão com modelo ${currentModel}: ${err.message}` };
              }
              console.warn(`[Gemini Proxy] Failed on model ${currentModel} (${backend}):`, err.message);
            }
          }
        }
      }

      if (!streamEstablished && !res.headersSent) {
        return res.status(lastError?.status || 502).json({
          error: {
            code: lastError?.code || 'CASCADE_EXHAUSTED',
            message: lastError?.message || 'Todos os modelos do servidor estão temporariamente ocupados. Tente novamente em instantes ou configure uma chave manual.'
          }
        });
      }
    } catch (err: any) {
      console.error('[Gemini Proxy] Unhandled error in /api/gemini:', err);
      if (!streamEstablished && !res.headersSent) {
        return res.status(500).json({
          error: {
            code: 'INTERNAL_ERROR',
            message: err?.message || 'Erro interno ao processar requisição da IA.'
          }
        });
      }
      if (!res.writableEnded) {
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
      const query = ((req.query.q as string) || "").trim();
      if (!query) return res.status(400).json({ error: "Query is required" });

      const results: { title: string; url: string; snippet: string }[] = [];
      const customKey = sanitizeEnvValue(req.headers["x-gemini-api-key"]);
      if (!customKey) {
        const authCheck = await verifyFirebaseIdToken(req.headers.authorization);
        if (!authCheck.ok) {
          return res.status(authCheck.status).json({ error: authCheck.message, results: [] });
        }
      }
      const serverKey = getPrimaryServerGeminiKey();
      const apiKey = customKey || serverKey;

      // Strategy 1: Google Search Grounding via Gemini API (supports both AIza and AQ. keys)
      if (apiKey) {
        for (const backend of getGeminiBackendsForKey(apiKey)) {
          try {
            const geminiSearchUrl = buildGeminiEndpointUrl(
              backend,
              "gemini-2.5-flash",
              "generateContent"
            );
            const gAbort = new AbortController();
            const gTimeout = setTimeout(() => gAbort.abort(), 28000);

            const geminiRes = await fetch(geminiSearchUrl, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "x-goog-api-key": apiKey,
              },
              body: JSON.stringify({
                contents: [{
                  role: "user",
                  parts: [{ text: `Pesquise na internet em tempo real informações atualizadas sobre: "${query}". Forneça dados objetivos, valores, resoluções e links oficiais relevantes em português do Brasil.` }]
                }],
                tools: [{ googleSearch: {} }]
              }),
              signal: gAbort.signal
            });
            clearTimeout(gTimeout);

            if (geminiRes.ok) {
              const data = await geminiRes.json();
              const candidate = data.candidates?.[0];
              const text = candidate?.content?.parts?.[0]?.text || "";
              const chunks = candidate?.groundingMetadata?.groundingChunks || [];

              if (chunks.length > 0) {
                chunks.forEach((c: any) => {
                  if (c.web?.uri) {
                    results.push({
                      title: c.web.title || `Fonte Web: ${query}`,
                      url: c.web.uri,
                      snippet: text ? text.slice(0, 260) + "..." : (c.web.title || query)
                    });
                  }
                });
              } else if (text) {
                results.push({
                  title: `Informações Oficiais: ${query}`,
                  url: "https://cfo.org.br",
                  snippet: text.slice(0, 320)
                });
              }
              if (results.length > 0) break;
            }
          } catch (searchErr) {
            console.warn(`[/api/search] Gemini Search Grounding attempt failed on ${backend}, trying fallback...`, searchErr);
          }
        }
      }

      // Strategy 2: DuckDuckGo API Fallback
      if (results.length === 0) {
        try {
          const ddgRes = await fetch(`https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`, {
            headers: { 'User-Agent': 'Mozilla/5.0' }
          });
          if (ddgRes.ok) {
            const ddgData = await ddgRes.json();
            if (ddgData.AbstractText) {
              results.push({
                title: ddgData.Heading || query,
                url: ddgData.AbstractURL || "https://duckduckgo.com",
                snippet: ddgData.AbstractText
              });
            }
            if (Array.isArray(ddgData.RelatedTopics)) {
              ddgData.RelatedTopics.slice(0, 3).forEach((t: any) => {
                if (t.Text && t.FirstURL) {
                  results.push({
                    title: t.Text.slice(0, 60),
                    url: t.FirstURL,
                    snippet: t.Text
                  });
                }
              });
            }
          }
        } catch {}
      }

      // Strategy 3: Dental Regulatory Knowledge Fallback (CFO/CRO/ANVISA/SBO)
      if (results.length === 0) {
        if (/cro|cfo|anuidade|mensalidade|conselho|tabela|honorario/i.test(query)) {
          results.push({
            title: "CFO - Valores de Anuidades e Taxas Profissionais",
            url: "https://cfo.org.br",
            snippet: "O Conselho Federal de Odontologia fixa por Resolução a anuidade para cirurgiões-dentistas (geralmente entre R$ 500 e R$ 600 anuais para pessoa física). Há desconto para pagamento integral em janeiro/fevereiro e opção de parcelamento em boletos mensais (até 5 parcelas) ou cartão de crédito via portal do CRO regional."
          });
          results.push({
            title: "Portal dos Conselhos Regionais de Odontologia (CRO)",
            url: "https://crosp.org.br",
            snippet: "Acesse o portal do CRO do seu estado (ex: CRO-SP, CRO-RJ, CRO-MG) para emitir boletos com desconto ou parcelamento da anuidade anual."
          });
        } else if (/farmaco|remedio|antibiotico|anestesico|dose|posologia/i.test(query)) {
          results.push({
            title: "Diretrizes Farmacológicas e Terapêuticas em Odontologia - CFO/ANVISA",
            url: "https://cfo.org.br",
            snippet: "Guia oficial de prescrição odontológica, antimicrobianos de primeira escolha (Amoxicilina 500mg/875mg, Clindamicina), anti-inflamatórios e analgésicos para pré e pós-operatório."
          });
        } else {
          results.push({
            title: `Bases Científicas e Normas Odontológicas: ${query}`,
            url: "https://cfo.org.br",
            snippet: `Consulta técnica sobre ${query} fundamentada nas diretrizes clínicas, éticas e regulatórias da odontologia nacional.`
          });
        }
      }

      res.json({ results });
    } catch (err: any) {
      console.error("Search API Error:", err);
      res.status(500).json({ error: err.message || String(err) });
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
