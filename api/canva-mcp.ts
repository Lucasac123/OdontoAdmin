import * as crypto from 'node:crypto';
import { put } from '@vercel/blob';
import { sanitizeEnvValue } from './_lib/envKeys.js';
import {
  clearCanvaMcpCredentials,
  decryptSecret,
  encryptSecret,
  isEncryptionConfigured,
  resolveCanvaMcpCredentials,
  saveCanvaMcpCredentials,
} from './_lib/marketingSecrets.js';
import { verifyFirebaseIdToken } from './_lib/verifyFirebaseAuth.js';

export const maxDuration = 120;

const CANVA_MCP_URL = 'https://api.canva.com/connect/v1/mcp';
const CANVA_OAUTH_AUTHORIZE_URL = 'https://www.canva.com/api/oauth/authorize';
const CANVA_OAUTH_TOKEN_URL = 'https://api.canva.com/auth/v1/oauth/token';

const DEFAULT_CANVA_MCP_SCOPES = [
  'profile:read',
  'design:meta:read',
  'design:content:read',
  'design:content:write',
  'asset:read',
  'asset:write',
  'brandtemplate:meta:read',
  'brandtemplate:content:read',
].join(' ');

function getCanvaMcpScopes(): string {
  const override = sanitizeEnvValue(process.env.CANVA_MCP_SCOPES);
  return override || DEFAULT_CANVA_MCP_SCOPES;
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

function htmlResponse(html: string, status = 200): Response {
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function getCanvaClientCreds() {
  const clientId = sanitizeEnvValue(process.env.CANVA_CLIENT_ID);
  const clientSecret = sanitizeEnvValue(process.env.CANVA_CLIENT_SECRET);
  return {
    clientId,
    clientSecret,
    configured: Boolean(clientId && clientSecret),
  };
}

function resolveCallbackUrl(request: Request): string {
  const explicit = sanitizeEnvValue(process.env.CANVA_REDIRECT_URI);
  if (explicit) return explicit;
  const reqUrl = new URL(request.url);
  const forwardedHost = request.headers.get('x-forwarded-host') || reqUrl.host;
  const forwardedProto = request.headers.get('x-forwarded-proto') || reqUrl.protocol.replace(':', '');
  return `${forwardedProto}://${forwardedHost}/api/canva-mcp?action=callback`;
}

function buildPkcePair(): { verifier: string; challenge: string } {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

function renderPopupResultHtml(ok: boolean, message: string, displayName?: string): string {
  const safeMsg = JSON.stringify(message);
  const safeName = JSON.stringify(displayName || '');
  return `<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8" /><title>Canva · OdontoAdmin</title></head>
<body style="font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#faf7f2;color:#1c1917;">
  <div style="max-width:420px;padding:28px;border-radius:16px;background:#fff;border:1px solid #e7e5e4;text-align:center;">
    <h2 style="margin:0 0 8px;font-size:18px;">${ok ? 'Canva conectado com sucesso!' : 'Não foi possível conectar o Canva'}</h2>
    <p style="margin:0 0 18px;font-size:14px;color:#57534e;">${message.replace(/</g, '&lt;')}</p>
    <button onclick="window.close()" style="padding:10px 18px;border-radius:10px;border:none;background:#1c1917;color:#fff;font-weight:600;cursor:pointer;">Fechar janela</button>
  </div>
  <script>
    try {
      if (window.opener) {
        window.opener.postMessage({ type: 'ODONTO_CANVA_AUTH', ok: ${ok ? 'true' : 'false'}, message: ${safeMsg}, displayName: ${safeName} }, '*');
      }
      if (${ok ? 'true' : 'false'}) {
        setTimeout(() => window.close(), 1200);
      }
    } catch (e) {}
  </script>
</body>
</html>`;
}

async function refreshCanvaTokenIfNeeded(uid: string): Promise<{
  accessToken: string;
  displayName?: string;
} | null> {
  const saved = await resolveCanvaMcpCredentials(uid);
  if (!saved?.accessToken) return null;

  const expiresMs = saved.expiresAt ? Date.parse(saved.expiresAt) : 0;
  const stillValid = !expiresMs || expiresMs - Date.now() > 120_000;
  if (stillValid) {
    return { accessToken: saved.accessToken, displayName: saved.displayName };
  }

  if (!saved.refreshToken) {
    return { accessToken: saved.accessToken, displayName: saved.displayName };
  }

  const { clientId, clientSecret, configured } = getCanvaClientCreds();
  if (!configured) return null;

  const basicAuth = Buffer.from(`${clientId}:${clientSecret}`, 'utf8').toString('base64');
  const res = await fetch(CANVA_OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basicAuth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: saved.refreshToken,
      resource: CANVA_MCP_URL,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!res.ok || !data.access_token) {
    return null;
  }

  const expiresAt = data.expires_in
    ? new Date(Date.now() + data.expires_in * 1000).toISOString()
    : undefined;

  await saveCanvaMcpCredentials(uid, {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || saved.refreshToken,
    expiresAt,
    displayName: saved.displayName,
  });

  return { accessToken: data.access_token, displayName: saved.displayName };
}

/**
 * Sends a Streamable HTTP MCP JSON-RPC 2.0 request to Canva's official hosted MCP server.
 */
async function callCanvaMcpRpc(
  accessToken: string,
  method: string,
  params: Record<string, unknown>,
  sessionId?: string
): Promise<{ result: any; sessionId?: string }> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  if (sessionId) {
    headers['Mcp-Session-Id'] = sessionId;
  }

  const res = await fetch(CANVA_MCP_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: Date.now(),
      method,
      params,
    }),
    signal: AbortSignal.timeout(65_000),
  });

  const nextSessionId = res.headers.get('mcp-session-id') || sessionId;
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text();

  if (res.status === 401) {
    throw new Error('CANVA_UNAUTHORIZED: Sua conexão com o Canva expirou. Reconecte o plugin Canva.');
  }
  if (!res.ok) {
    throw new Error(`Erro no Canva MCP (HTTP ${res.status}): ${rawText.slice(0, 260)}`);
  }

  let parsedPayload: any = null;
  if (contentType.includes('text/event-stream')) {
    const dataLines = rawText
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .filter(Boolean);
    for (let i = dataLines.length - 1; i >= 0; i--) {
      try {
        const candidate = JSON.parse(dataLines[i]);
        if (candidate && ('result' in candidate || 'error' in candidate)) {
          parsedPayload = candidate;
          break;
        }
      } catch {
        // Skip non-JSON SSE chunks
      }
    }
  } else {
    try {
      parsedPayload = JSON.parse(rawText);
    } catch {
      throw new Error('Resposta inesperada do servidor Canva MCP.');
    }
  }

  if (parsedPayload?.error) {
    throw new Error(parsedPayload.error.message || 'Falha na chamada ao Canva MCP.');
  }

  return { result: parsedPayload?.result, sessionId: nextSessionId };
}

function extractMcpToolJson(mcpResult: any): any {
  if (!mcpResult) return null;
  if (mcpResult.structuredContent) return mcpResult.structuredContent;
  const content = Array.isArray(mcpResult.content) ? mcpResult.content : [];
  for (const block of content) {
    if (block?.type === 'text' && typeof block.text === 'string') {
      try {
        return JSON.parse(block.text);
      } catch {
        return { text: block.text };
      }
    }
  }
  return mcpResult;
}

async function runCanvaMcpTool(
  accessToken: string,
  toolName: string,
  args: Record<string, unknown>,
  sessionRef: { id?: string }
): Promise<any> {
  if (!sessionRef.id) {
    const init = await callCanvaMcpRpc(accessToken, 'initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'OdontoAdmin', version: '1.0.0' },
    });
    sessionRef.id = init.sessionId;
  }

  const called = await callCanvaMcpRpc(
    accessToken,
    'tools/call',
    {
      name: toolName,
      arguments: args,
    },
    sessionRef.id
  );
  sessionRef.id = called.sessionId || sessionRef.id;
  return extractMcpToolJson(called.result);
}

async function persistRemoteExportToBlob(
  uid: string,
  remoteUrl: string,
  ext: 'png' | 'mp4' = 'png'
): Promise<string> {
  const blobToken = sanitizeEnvValue(process.env.BLOB_READ_WRITE_TOKEN);
  if (!blobToken) return remoteUrl;
  try {
    const res = await fetch(remoteUrl, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) return remoteUrl;
    const buffer = Buffer.from(await res.arrayBuffer());
    const contentType = ext === 'mp4' ? 'video/mp4' : 'image/png';
    const pathname = `studio/${uid}/canva/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
    const uploaded = await put(pathname, buffer, {
      access: 'public',
      contentType,
      token: blobToken,
    });
    return uploaded.url;
  } catch {
    return remoteUrl;
  }
}

export async function GET(request: Request) {
  try {
    // Canva appends `?code=...` even when redirect_uri already has `?action=callback`.
    // Vercel may percent-encode the second `?` as `%3F`, so parse it from the decoded `action` param.
    const reqUrl = new URL(request.url);
    const params = new URLSearchParams(reqUrl.searchParams);
    const rawAction = String(params.get('action') || 'status').trim();
    let action = rawAction;
    if (rawAction.includes('?')) {
      const qIdx = rawAction.indexOf('?');
      action = rawAction.slice(0, qIdx).trim();
      const extraQuery = rawAction.slice(qIdx + 1);
      if (extraQuery) {
        const extraParams = new URLSearchParams(extraQuery);
        extraParams.forEach((value, key) => {
          if (!params.has(key)) params.set(key, value);
        });
      }
    }
    const { clientId, clientSecret, configured } = getCanvaClientCreds();
    const callbackUrl = resolveCallbackUrl(request);

    // OAuth Callback (browser redirect from Canva — authenticated via encrypted PKCE state)
    if (action === 'callback') {
      const error = params.get('error');
      const errorDescription = params.get('error_description');
      const code = params.get('code');
      const state = params.get('state');
      if (error) {
        const detail = errorDescription ? `${error} (${errorDescription})` : error;
        const hint =
          error === 'invalid_scope'
            ? ' Verifique no Canva Developer Portal (Outside Canva → Configuration) se a opção Canva MCP está ligada e os escopos correspondentes estão habilitados.'
            : '';
        return htmlResponse(
          renderPopupResultHtml(false, `Autorização recusada pelo Canva: ${detail}.${hint}`),
          400
        );
      }
      if (!code || !state || !configured) {
        return htmlResponse(renderPopupResultHtml(false, 'Parâmetros de autorização inválidos ou credenciais Canva ausentes.'), 400);
      }

      const decryptedState = decryptSecret(state);
      let stateData: { uid?: string; verifier?: string; redirectUri?: string; ts?: number } | null = null;
      try {
        stateData = decryptedState ? JSON.parse(decryptedState) : null;
      } catch {
        stateData = null;
      }

      if (
        !stateData?.uid ||
        !stateData?.verifier ||
        !stateData?.ts ||
        Date.now() - stateData.ts > 15 * 60 * 1000
      ) {
        return htmlResponse(renderPopupResultHtml(false, 'Sessão de conexão expirada. Tente conectar novamente.'), 400);
      }

      const basicAuth = Buffer.from(`${clientId}:${clientSecret}`, 'utf8').toString('base64');
      const tokenRes = await fetch(CANVA_OAUTH_TOKEN_URL, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          code_verifier: stateData.verifier,
          redirect_uri: stateData.redirectUri || callbackUrl,
          resource: CANVA_MCP_URL,
        }),
      });

      const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        error_description?: string;
        error?: string;
      };

      if (!tokenRes.ok || !tokenJson.access_token) {
        return htmlResponse(
          renderPopupResultHtml(
            false,
            tokenJson.error_description || tokenJson.error || 'Falha ao trocar código de autorização do Canva.'
          ),
          400
        );
      }

      let displayName = 'Conta Canva Conectada';
      try {
        const accountSession: { id?: string } = {};
        const accountDetails = await runCanvaMcpTool(
          tokenJson.access_token,
          'get-logged-in-account-details',
          { user_intent: 'Identificar o nome da conta Canva conectada ao OdontoAdmin' },
          accountSession
        );
        const mcpName =
          accountDetails?.name ||
          accountDetails?.user?.name ||
          accountDetails?.profile?.display_name;
        if (typeof mcpName === 'string' && mcpName.trim()) {
          displayName = mcpName.trim();
        }
      } catch {
        // Optional MCP account lookup
      }

      const expiresAt = tokenJson.expires_in
        ? new Date(Date.now() + tokenJson.expires_in * 1000).toISOString()
        : undefined;

      try {
        await saveCanvaMcpCredentials(stateData.uid, {
          accessToken: tokenJson.access_token,
          refreshToken: tokenJson.refresh_token,
          expiresAt,
          displayName,
        });
      } catch (saveErr: any) {
        return htmlResponse(
          renderPopupResultHtml(
            false,
            `O Canva autorizou, mas falhou ao salvar a conexão: ${saveErr?.message || 'erro interno'}`
          ),
          500
        );
      }

      return htmlResponse(
        renderPopupResultHtml(
          true,
          `Conta "${displayName}" vinculada! Agora você pode usar @canva no Estúdio.`,
          displayName
        )
      );
    }

    // Authenticated GET actions (status / auth_url)
    const authCheck = await verifyFirebaseIdToken(request.headers.get('authorization'));
    if (!authCheck.ok) {
      return jsonResponse({ error: authCheck.message }, authCheck.status);
    }

    if (action === 'auth_url') {
      if (!configured) {
        return jsonResponse(
          {
            configured: false,
            callbackUrl,
            error:
              'Configure CANVA_CLIENT_ID e CANVA_CLIENT_SECRET nas variáveis de ambiente da Vercel (Canva Developer Portal → Turn on Canva MCP).',
          },
          400
        );
      }
      if (!isEncryptionConfigured()) {
        return jsonResponse(
          {
            configured: false,
            error: 'MARKETING_CONFIG_ENCRYPTION_KEY não configurada no servidor.',
          },
          500
        );
      }

      const { verifier, challenge } = buildPkcePair();
      const encryptedState = encryptSecret(
        JSON.stringify({
          uid: authCheck.uid,
          verifier,
          redirectUri: callbackUrl,
          ts: Date.now(),
        })
      );

      const scopes = getCanvaMcpScopes();
      const params = new URLSearchParams({
        response_type: 'code',
        client_id: clientId,
        redirect_uri: callbackUrl,
        scope: scopes,
        resource: CANVA_MCP_URL,
        state: encryptedState,
        code_challenge: challenge,
        code_challenge_method: 'S256',
      });

      return jsonResponse({
        ok: true,
        configured: true,
        url: `${CANVA_OAUTH_AUTHORIZE_URL}?${params.toString()}`,
        callbackUrl,
      });
    }

    // Default: status
    const saved = await resolveCanvaMcpCredentials(authCheck.uid);
    return jsonResponse({
      ok: true,
      configured,
      connected: Boolean(saved?.accessToken),
      displayName: saved?.displayName || null,
      connectedAt: saved?.connectedAt || null,
      callbackUrl,
      mcpEndpoint: CANVA_MCP_URL,
    });
  } catch (err: any) {
    console.error('[api/canva-mcp] GET error:', err);
    return jsonResponse({ error: err?.message || 'Erro interno no plugin Canva.' }, 500);
  }
}

export async function POST(request: Request) {
  try {
    const authCheck = await verifyFirebaseIdToken(request.headers.get('authorization'));
    if (!authCheck.ok) {
      return jsonResponse({ error: authCheck.message }, authCheck.status);
    }

    const uid = authCheck.uid;
    const body = (await request.json().catch(() => null)) as Record<string, any> | null;
    if (!body || typeof body !== 'object') {
      return jsonResponse({ error: 'Corpo JSON inválido.' }, 400);
    }

    const action = String(body.action || '').trim();

    if (action === 'disconnect') {
      await clearCanvaMcpCredentials(uid);
      return jsonResponse({ ok: true, connected: false });
    }

    const tokenInfo = await refreshCanvaTokenIfNeeded(uid);
    if (!tokenInfo?.accessToken) {
      return jsonResponse(
        {
          error: 'Conecte sua conta Canva em Plugins antes de usar @canva.',
          needsAuth: true,
        },
        401
      );
    }

    const sessionRef: { id?: string } = {};

    if (action === 'list_designs') {
      const query = typeof body.query === 'string' && body.query.trim() ? body.query.trim() : '';
      const limit = Math.min(50, Math.max(4, Number(body.limit) || 24));
      let rawItems: any[] = [];

      const extractItems = (payload: any): any[] => {
        if (!payload || typeof payload !== 'object') return [];
        const candidates =
          payload.items ||
          payload.designs ||
          payload.results ||
          payload.data?.items ||
          payload.data?.designs ||
          [];
        return Array.isArray(candidates) ? candidates : [];
      };

      try {
        const searchArgs: Record<string, unknown> = {
          sort_by: query ? 'relevance' : 'modified_descending',
          limit,
          user_intent: query
            ? `Buscar artes existentes no Canva da clínica por "${query}"`
            : 'Listar as artes recentes existentes na conta Canva da clínica',
        };
        if (query) searchArgs.query = query;
        const data = await runCanvaMcpTool(
          tokenInfo.accessToken,
          'search-designs',
          searchArgs,
          sessionRef
        );
        rawItems = extractItems(data);
      } catch (searchErr) {
        console.warn('[api/canva-mcp] search-designs failed, trying list-folder-items:', searchErr);
        try {
          const folderData = await runCanvaMcpTool(
            tokenInfo.accessToken,
            'list-folder-items',
            {
              folder_id: 'root',
              item_types: ['design'],
              sort_by: 'modified_descending',
              user_intent: 'Listar designs na pasta raiz do Canva da clínica',
            },
            sessionRef
          );
          rawItems = extractItems(folderData);
        } catch (folderErr) {
          console.warn('[api/canva-mcp] list-folder-items also failed:', folderErr);
          throw searchErr;
        }
      }

      const designs = rawItems
        .map((entry: any) => {
          const item = entry?.design && typeof entry.design === 'object' ? entry.design : entry;
          const id = String(item?.id || item?.design_id || '').trim();
          if (!id) return null;
          const title = String(item?.title || item?.name || 'Design sem título').trim();
          const thumbnailUrl =
            item?.thumbnail?.url ||
            item?.thumbnail_url ||
            item?.urls?.thumbnail_url ||
            undefined;
          const editUrl =
            item?.urls?.edit_url ||
            item?.edit_url ||
            item?.url ||
            `https://www.canva.com/design/${id}/edit`;
          const viewUrl = item?.urls?.view_url || item?.view_url || editUrl;
          const updatedAt =
            item?.updated_at ||
            item?.modified_at ||
            item?.created_at ||
            undefined;
          const pageCount =
            typeof item?.page_count === 'number'
              ? item.page_count
              : typeof item?.pages === 'number'
                ? item.pages
                : undefined;
          const width = typeof item?.thumbnail?.width === 'number' ? item.thumbnail.width : undefined;
          const height = typeof item?.thumbnail?.height === 'number' ? item.thumbnail.height : undefined;
          return {
            id,
            title,
            thumbnailUrl,
            editUrl,
            viewUrl,
            updatedAt,
            pageCount,
            width,
            height,
          };
        })
        .filter(Boolean)
        .slice(0, limit);

      return jsonResponse({ ok: true, designs });
    }

    if (action === 'list_brand_templates') {
      const data = await runCanvaMcpTool(
        tokenInfo.accessToken,
        'search-brand-templates',
        {
          query: typeof body.query === 'string' && body.query.trim() ? body.query.trim() : undefined,
          user_intent: 'Listar Brand Templates da clínica para criar posts no Canva',
        },
        sessionRef
      );
      const templates = Array.isArray(data?.items)
        ? data.items
        : Array.isArray(data?.brand_templates)
          ? data.brand_templates
          : [];
      return jsonResponse({ ok: true, templates });
    }

    if (action === 'list_brand_kits') {
      const data = await runCanvaMcpTool(
        tokenInfo.accessToken,
        'list-brand-kits',
        { user_intent: 'Listar Kits de Marca disponíveis na conta Canva' },
        sessionRef
      );
      const kits = Array.isArray(data?.items)
        ? data.items
        : Array.isArray(data?.brand_kits)
          ? data.brand_kits
          : [];
      return jsonResponse({ ok: true, brandKits: kits });
    }

    if (action === 'create_design') {
      const brief = String(body.brief || '').trim();
      const format = typeof body.format === 'string' && body.format.trim() ? body.format.trim() : 'Instagram Post (4:5)';
      const brandTemplateId = typeof body.brandTemplateId === 'string' ? body.brandTemplateId.trim() : '';
      const brandKitId = typeof body.brandKitId === 'string' ? body.brandKitId.trim() : '';
      const referenceUrls = Array.isArray(body.referenceImageUrls)
        ? body.referenceImageUrls
            .filter((u: unknown): u is string => typeof u === 'string' && u.startsWith('https://'))
            .slice(0, 4)
        : [];

      if (!brief && !brandTemplateId) {
        return jsonResponse({ error: 'Informe o briefing do post ou selecione um Brand Template.' }, 400);
      }

      // Upload clinic photos to Canva first so they can be passed by ID
      const uploadedAssetIds: string[] = [];
      for (const refUrl of referenceUrls) {
        try {
          const uploaded = await runCanvaMcpTool(
            tokenInfo.accessToken,
            'upload-asset-from-url',
            {
              url: refUrl,
              name: 'Foto Clínica OdontoAdmin',
              user_intent: 'Enviar foto real da clínica para usar no design do Canva',
            },
            sessionRef
          );
          const assetId = uploaded?.media_id || uploaded?.asset?.id || uploaded?.id || uploaded?.asset_id;
          if (typeof assetId === 'string' && assetId) {
            uploadedAssetIds.push(assetId);
          }
        } catch {
          // Non-fatal: continue generating even if a single asset upload fails
        }
      }

      let designId = '';
      let editUrl = '';
      let viewUrl = '';
      let designTitle = String(body.title || 'Post Canva OdontoAdmin');

      if (brandTemplateId) {
        const fromTpl = await runCanvaMcpTool(
          tokenInfo.accessToken,
          'create-design-from-brand-template',
          {
            brand_template_id: brandTemplateId,
            title: designTitle.slice(0, 120),
            user_intent: 'Criar design a partir do Brand Template da clínica no Canva',
          },
          sessionRef
        );
        const designObj = fromTpl?.design || fromTpl;
        designId = designObj?.id || designObj?.design_id || '';
        editUrl = designObj?.urls?.edit_url || designObj?.edit_url || designObj?.url || '';
        viewUrl = designObj?.urls?.view_url || designObj?.view_url || editUrl;
        if (designObj?.title) designTitle = designObj.title;
      } else {
        const createdJob = await runCanvaMcpTool(
          tokenInfo.accessToken,
          'create-design',
          {
            brief,
            format,
            ...(brandKitId ? { brand_kit_id: brandKitId } : {}),
            ...(uploadedAssetIds.length > 0 ? { references: uploadedAssetIds } : {}),
            user_intent: `Criar arte odontológica editável no Canva (${format})`,
          },
          sessionRef
        );

        let jobResult = createdJob;
        const jobId = createdJob?.job_id || createdJob?.job?.id || '';
        let continuationToken = createdJob?.continuation_token;

        // Poll async Canva design creation job (up to ~75s max)
        const deadline = Date.now() + 75_000;
        while (
          jobId &&
          jobResult?.status !== 'completed' &&
          jobResult?.status !== 'success' &&
          jobResult?.status !== 'failed' &&
          Date.now() < deadline
        ) {
          const waitSec = Math.min(
            6,
            Math.max(2, Number(jobResult?.polling_policy?.wait_seconds || 3))
          );
          await new Promise((r) => setTimeout(r, waitSec * 1000));
          jobResult = await runCanvaMcpTool(
            tokenInfo.accessToken,
            'get-create-design-async-job',
            {
              job_id: jobId,
              ...(continuationToken ? { continuation_token: continuationToken } : {}),
              user_intent: 'Acompanhar conclusão da geração do design no Canva',
            },
            sessionRef
          );
          if (jobResult?.continuation_token) {
            continuationToken = jobResult.continuation_token;
          }
        }

        if (jobResult?.status === 'failed') {
          throw new Error(jobResult?.error?.message || 'O Canva não conseguiu gerar este design.');
        }

        const designObj =
          jobResult?.design ||
          jobResult?.result?.design ||
          jobResult?.designs?.[0] ||
          jobResult;
        designId = designObj?.id || designObj?.design_id || '';
        editUrl =
          designObj?.urls?.edit_url ||
          designObj?.edit_url ||
          designObj?.url ||
          jobResult?.url ||
          '';
        viewUrl = designObj?.urls?.view_url || designObj?.view_url || editUrl;
        if (designObj?.title) designTitle = designObj.title;
      }

      // Immediately export PNG pages and persist to Blob so URLs never expire & work for Instagram Auto-Post
      const exportedImageUrls: string[] = [];
      if (designId) {
        try {
          const exp = await runCanvaMcpTool(
            tokenInfo.accessToken,
            'export-design',
            {
              design_id: designId,
              format: { type: 'png', export_quality: 'regular' },
              user_intent: 'Exportar páginas do design em PNG para prévia e auto-post no Instagram',
            },
            sessionRef
          );
          const rawUrls: string[] = Array.isArray(exp?.urls)
            ? exp.urls
            : Array.isArray(exp?.job?.urls)
              ? exp.job.urls
              : typeof exp?.url === 'string'
                ? [exp.url]
                : [];
          for (const u of rawUrls.slice(0, 10)) {
            if (typeof u === 'string' && u.startsWith('https://')) {
              const stableUrl = await persistRemoteExportToBlob(uid, u, 'png');
              exportedImageUrls.push(stableUrl);
            }
          }
        } catch (expErr) {
          console.warn('[api/canva-mcp] Optional PNG export fallback:', expErr);
        }
      }

      return jsonResponse({
        ok: true,
        designId,
        editUrl,
        viewUrl,
        title: designTitle,
        exportedImageUrls,
      });
    }

    if (action === 'export_design') {
      const designId = String(body.designId || '').trim();
      const exportType = body.exportType === 'mp4' ? 'mp4' : 'png';
      if (!designId) {
        return jsonResponse({ error: 'Informe designId para sincronizar do Canva.' }, 400);
      }

      const formatPayload =
        exportType === 'mp4'
          ? { type: 'mp4', quality: 'vertical_1080p' }
          : { type: 'png', export_quality: 'regular' };

      const exp = await runCanvaMcpTool(
        tokenInfo.accessToken,
        'export-design',
        {
          design_id: designId,
          format: formatPayload,
          user_intent: `Exportar design ${designId} atualizado do Canva`,
        },
        sessionRef
      );
      const rawUrls: string[] = Array.isArray(exp?.urls)
        ? exp.urls
        : Array.isArray(exp?.job?.urls)
          ? exp.job.urls
          : typeof exp?.url === 'string'
            ? [exp.url]
            : [];
      const exportedUrls: string[] = [];
      for (const u of rawUrls.slice(0, 10)) {
        if (typeof u === 'string' && u.startsWith('https://')) {
          exportedUrls.push(await persistRemoteExportToBlob(uid, u, exportType));
        }
      }
      return jsonResponse({ ok: true, designId, exportedUrls });
    }

    return jsonResponse({ error: `Ação desconhecida: ${action}` }, 400);
  } catch (err: any) {
    console.error('[api/canva-mcp] POST error:', err);
    const msg = String(err?.message || 'Erro ao executar ferramenta no Canva MCP.');
    const isAuth = msg.includes('CANVA_UNAUTHORIZED');
    return jsonResponse({ error: msg.replace('CANVA_UNAUTHORIZED: ', ''), needsAuth: isAuth }, isAuth ? 401 : 500);
  }
}
