import { del } from '@vercel/blob';
import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import { sanitizeEnvValue } from './_lib/envKeys.js';
import { verifyFirebaseIdToken } from './_lib/verifyFirebaseAuth.js';

export const maxDuration = 60;

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

export async function GET(request: Request) {
  const authCheck = await verifyFirebaseIdToken(
    request.headers.get('authorization')
  );
  if (!authCheck.ok) {
    return jsonResponse({ error: authCheck.message }, authCheck.status);
  }
  const token = sanitizeEnvValue(process.env.BLOB_READ_WRITE_TOKEN);
  return jsonResponse({
    ok: true,
    configured: Boolean(token),
  });
}

export async function POST(request: Request) {
  try {
    const token = sanitizeEnvValue(process.env.BLOB_READ_WRITE_TOKEN);
    const body = (await request.json().catch(() => null)) as Record<
      string,
      any
    > | null;

    if (!body || typeof body !== 'object') {
      return jsonResponse({ error: 'Payload JSON inválido.' }, 400);
    }

    // Explicit delete action
    if (body.action === 'delete') {
      const authCheck = await verifyFirebaseIdToken(
        request.headers.get('authorization')
      );
      if (!authCheck.ok) {
        return jsonResponse({ error: authCheck.message }, authCheck.status);
      }
      if (!token) {
        return jsonResponse({ ok: true, skipped: true });
      }
      const targetUrl = String(body.url || '').trim();
      if (!targetUrl || !targetUrl.includes(`/studio/${authCheck.uid}/`)) {
        return jsonResponse(
          { error: 'URL inválida ou sem permissão para exclusão.' },
          403
        );
      }
      await del(targetUrl, { token });
      return jsonResponse({ ok: true });
    }

    if (!token) {
      return jsonResponse(
        {
          error:
            'BLOB_READ_WRITE_TOKEN não configurado neste ambiente. Usando fallback local.',
          fallback: 'local',
        },
        501
      );
    }

    // Verify Firebase auth on client token generation; callback events from Vercel carry signed payload
    const isGenerateToken =
      body.type === 'blob.generate-client-token' ||
      body.type === 'blob.generate-presigned-url';

    let verifiedUid = '';
    if (isGenerateToken) {
      let authHeader = request.headers.get('authorization') || '';
      if (!authHeader && typeof body?.payload?.clientPayload === 'string') {
        try {
          const parsedPayload = JSON.parse(body.payload.clientPayload);
          if (parsedPayload?.idToken) {
            authHeader = `Bearer ${parsedPayload.idToken}`;
          }
        } catch {
          // ignore
        }
      }
      const authCheck = await verifyFirebaseIdToken(authHeader);
      if (!authCheck.ok) {
        return jsonResponse({ error: authCheck.message }, authCheck.status);
      }
      verifiedUid = authCheck.uid;
    }

    const jsonResp = await handleUpload({
      token,
      request,
      body: body as HandleUploadBody,
      onBeforeGenerateToken: async (pathname) => {
        if (!verifiedUid || !pathname.startsWith(`studio/${verifiedUid}/`)) {
          throw new Error(
            'Pathname inválido: uploads devem ficar restritos à pasta da clínica.'
          );
        }
        return {
          allowedContentTypes: [
            'image/jpeg',
            'image/png',
            'image/webp',
            'image/gif',
            'video/mp4',
            'video/webm',
            'video/quicktime',
            'audio/wav',
            'audio/mpeg',
            'audio/mp4',
            'audio/webm',
            'font/ttf',
            'font/otf',
            'font/woff',
            'font/woff2',
            'application/font-woff',
            'application/font-woff2',
            'application/x-font-ttf',
            'application/x-font-otf',
            'application/octet-stream',
            'text/html',
            'text/plain',
          ],
          maximumSizeInBytes: 120 * 1024 * 1024, // 120 MB
          addRandomSuffix: true,
          tokenPayload: JSON.stringify({ uid: verifiedUid }),
        };
      },
      onUploadCompleted: async () => {
        // Metadata persistence happens via Firestore client studio_media / studioProjects
      },
    });

    return jsonResponse(jsonResp);
  } catch (err: any) {
    console.error('[api/studio-blob] error:', err);
    return jsonResponse(
      { error: err?.message || 'Erro ao gerenciar upload de mídia.' },
      500
    );
  }
}
