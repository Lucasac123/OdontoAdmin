import * as crypto from 'node:crypto';
import type { StudioFormat, StudioProject } from '../src/types/marketingStudio.js';
import { getSaoPauloNowParts } from '../src/utils/whatsappScheduling.js';
import { sanitizeEnvValue } from './_lib/envKeys.js';
import {
  fsGetDoc,
  fsListCollection,
  fsPatchDoc,
  isFirestoreAdminConfigured,
} from './_lib/firestoreRest.js';
import { resolveSocialCredentials } from './_lib/marketingSecrets.js';
import { verifyFirebaseIdToken } from './_lib/verifyFirebaseAuth.js';

export const maxDuration = 120;

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

function safeTimingEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isValidCronRequest(request: Request, url: URL): boolean {
  const bearer = (request.headers.get('authorization') || '')
    .replace(/^Bearer\s+/i, '')
    .trim();
  const headerSecret = (request.headers.get('x-cron-secret') || '').trim();
  const querySecret = (url.searchParams.get('secret') || '').trim();
  const supplied = [bearer, headerSecret, querySecret].filter(Boolean);
  if (supplied.length === 0) return false;

  const expected = [
    sanitizeEnvValue(process.env.CRON_SECRET),
    sanitizeEnvValue(process.env.WHATSAPP_CRON_SECRET),
  ].filter(Boolean);

  for (const s of supplied) {
    for (const e of expected) {
      if (safeTimingEqual(s, e)) return true;
    }
  }
  return false;
}

function isPublicHttpsUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:';
  } catch {
    return false;
  }
}

async function publishToInstagramGraph({
  instagramAccountId,
  accessToken,
  format,
  mediaUrls,
  caption,
}: {
  instagramAccountId: string;
  accessToken: string;
  format: StudioFormat;
  mediaUrls: string[];
  caption: string;
}): Promise<{ instagramMediaId: string }> {
  const base = `https://graph.facebook.com/v21.0/${encodeURIComponent(instagramAccountId)}`;
  const authHeaders = {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
  };

  let creationId = '';

  if (format === 'carousel' && mediaUrls.length > 1) {
    const childIds: string[] = [];
    for (const url of mediaUrls.slice(0, 10)) {
      const isVideo = /\.(mp4|mov|webm)(\?|$)/i.test(url);
      const childRes = await fetch(`${base}/media`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          is_carousel_item: true,
          ...(isVideo
            ? { media_type: 'VIDEO', video_url: url }
            : { image_url: url }),
        }),
      });
      const childData = await childRes.json().catch(() => ({}));
      if (!childRes.ok || !childData?.id) {
        throw new Error(
          childData?.error?.message ||
            `Falha ao preparar item do carrossel (HTTP ${childRes.status}).`
        );
      }
      childIds.push(String(childData.id));
    }

    const parentRes = await fetch(`${base}/media`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        media_type: 'CAROUSEL',
        children: childIds.join(','),
        caption,
      }),
    });
    const parentData = await parentRes.json().catch(() => ({}));
    if (!parentRes.ok || !parentData?.id) {
      throw new Error(
        parentData?.error?.message ||
          `Falha ao criar carrossel no Instagram (HTTP ${parentRes.status}).`
      );
    }
    creationId = String(parentData.id);
  } else if (format === 'reels' || /\.(mp4|mov|webm)(\?|$)/i.test(mediaUrls[0])) {
    const reelsRes = await fetch(`${base}/media`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        media_type: 'REELS',
        video_url: mediaUrls[0],
        caption,
        share_to_feed: true,
      }),
    });
    const reelsData = await reelsRes.json().catch(() => ({}));
    if (!reelsRes.ok || !reelsData?.id) {
      throw new Error(
        reelsData?.error?.message ||
          `Falha ao enviar vídeo Reels para o Instagram (HTTP ${reelsRes.status}).`
      );
    }
    creationId = String(reelsData.id);

    // Poll container processing up to 45s
    const started = Date.now();
    while (Date.now() - started < 45_000) {
      await new Promise((r) => setTimeout(r, 3000));
      const statusRes = await fetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(creationId)}?fields=status_code`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      const statusData = await statusRes.json().catch(() => ({}));
      const code = String(statusData?.status_code || '');
      if (code === 'FINISHED') break;
      if (code === 'ERROR' || code === 'EXPIRED') {
        throw new Error(`Instagram rejeitou o processamento do vídeo (${code}).`);
      }
    }
  } else {
    const singleRes = await fetch(`${base}/media`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        image_url: mediaUrls[0],
        ...(format === 'story' ? { media_type: 'STORIES' } : { caption }),
      }),
    });
    const singleData = await singleRes.json().catch(() => ({}));
    if (!singleRes.ok || !singleData?.id) {
      throw new Error(
        singleData?.error?.message ||
          `Falha ao criar publicação no Instagram (HTTP ${singleRes.status}).`
      );
    }
    creationId = String(singleData.id);
  }

  const pubRes = await fetch(`${base}/media_publish`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ creation_id: creationId }),
  });
  const pubData = await pubRes.json().catch(() => ({}));
  if (!pubRes.ok || !pubData?.id) {
    throw new Error(
      pubData?.error?.message ||
        `Falha ao publicar no Instagram (HTTP ${pubRes.status}).`
    );
  }

  return { instagramMediaId: String(pubData.id) };
}

export async function POST(request: Request) {
  try {
    const authCheck = await verifyFirebaseIdToken(
      request.headers.get('authorization')
    );
    if (!authCheck.ok) {
      return jsonResponse({ error: authCheck.message }, authCheck.status);
    }

    const uid = authCheck.uid;
    const body = (await request.json().catch(() => null)) as Record<
      string,
      any
    > | null;
    if (!body || typeof body !== 'object') {
      return jsonResponse({ error: 'Payload JSON inválido.' }, 400);
    }

    const socialCreds = await resolveSocialCredentials(uid);
    if (!socialCreds.ready) {
      return jsonResponse(
        {
          error:
            'Instagram Business ainda não está conectado. Configure seu Account ID e Access Token em Marketing → Conexões.',
        },
        400
      );
    }

    const format = (String(body.format || 'post') as StudioFormat) || 'post';
    const caption = String(body.caption || '').trim();
    const mediaUrls = Array.isArray(body.mediaUrls)
      ? body.mediaUrls.filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
      : [];

    if (mediaUrls.length === 0 || !mediaUrls.every(isPublicHttpsUrl)) {
      return jsonResponse(
        {
          error:
            'As mídias para publicação precisam estar salvas em URL HTTPS pública (Vercel Blob). Exporte e aguarde o upload antes de publicar.',
        },
        400
      );
    }

    const { instagramMediaId } = await publishToInstagramGraph({
      instagramAccountId: socialCreds.instagramAccountId,
      accessToken: socialCreds.accessToken,
      format,
      mediaUrls,
      caption,
    });

    const publishedAt = new Date().toISOString();

    if (typeof body.projectId === 'string' && body.projectId.trim() && isFirestoreAdminConfigured()) {
      const userDoc = await fsGetDoc<Record<string, any>>('users', uid).catch(() => null);
      const list: StudioProject[] = Array.isArray(userDoc?.marketingStudioProjects)
        ? userDoc.marketingStudioProjects
        : [];
      const updatedList = list.map((p) =>
        p.id === body.projectId
          ? {
              ...p,
              publishStatus: 'published',
              instagramMediaId,
              publishedMediaUrls: mediaUrls,
              publishError: '',
              updatedAt: publishedAt,
            }
          : p
      );
      await fsPatchDoc('users', uid, {
        marketingStudioProjects: updatedList,
      }).catch(() => {});
    }

    return jsonResponse({
      ok: true,
      instagramMediaId,
      publishedAt,
      username: socialCreds.username,
    });
  } catch (err: any) {
    console.error('[api/social-publish] POST error:', err);
    return jsonResponse(
      { error: err?.message || 'Erro ao publicar no Instagram.' },
      500
    );
  }
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    if (!isValidCronRequest(request, url)) {
      return jsonResponse({ error: 'Não autorizado.' }, 401);
    }

    if (!isFirestoreAdminConfigured()) {
      return jsonResponse(
        { error: 'FIREBASE_SERVICE_ACCOUNT_JSON não configurado.' },
        503
      );
    }

    const nowSp = getSaoPauloNowParts(new Date());
    const nowHHMM = `${String(Math.floor(nowSp.minutesOfDay / 60)).padStart(2, '0')}:${String(
      nowSp.minutesOfDay % 60
    ).padStart(2, '0')}`;

    const users = await fsListCollection<Record<string, any>>('users', 200);
    let publishedCount = 0;
    let errorCount = 0;

    for (const userDoc of users) {
      const uid = userDoc.id;
      const projects: StudioProject[] = Array.isArray(
        userDoc?.marketingStudioProjects
      )
        ? userDoc.marketingStudioProjects
        : [];

      const dueProjects = projects.filter((p) => {
        if (p.publishStatus !== 'scheduled' || !p.autoPublish) return false;
        if (!p.scheduledDate || !Array.isArray(p.publishedMediaUrls) || p.publishedMediaUrls.length === 0) {
          return false;
        }
        if (p.scheduledDate < nowSp.dateStr) return true;
        if (p.scheduledDate === nowSp.dateStr) {
          return (p.scheduledTime || '00:00') <= nowHHMM;
        }
        return false;
      });

      if (dueProjects.length === 0) continue;
      const socialCreds = await resolveSocialCredentials(uid);
      if (!socialCreds.ready) continue;

      let changed = false;
      const nextProjects = [...projects];

      for (const due of dueProjects) {
        const idx = nextProjects.findIndex((p) => p.id === due.id);
        if (idx === -1) continue;
        try {
          const caption = [
            due.instagramCaption?.trim() || due.title,
            Array.isArray(due.hashtags) && due.hashtags.length > 0
              ? `\n\n${due.hashtags.join(' ')}`
              : '',
          ]
            .filter(Boolean)
            .join('');
          const { instagramMediaId } = await publishToInstagramGraph({
            instagramAccountId: socialCreds.instagramAccountId,
            accessToken: socialCreds.accessToken,
            format: due.format,
            mediaUrls: due.publishedMediaUrls || [],
            caption,
          });
          nextProjects[idx] = {
            ...due,
            publishStatus: 'published',
            instagramMediaId,
            publishError: '',
            updatedAt: new Date().toISOString(),
          };
          publishedCount++;
          changed = true;
        } catch (err: any) {
          nextProjects[idx] = {
            ...due,
            publishStatus: 'failed',
            publishError: err?.message || 'Erro na publicação automática.',
            updatedAt: new Date().toISOString(),
          };
          errorCount++;
          changed = true;
        }
      }

      if (changed) {
        await fsPatchDoc('users', uid, {
          marketingStudioProjects: nextProjects,
        }).catch(() => {});
      }
    }

    return jsonResponse({
      ok: true,
      publishedCount,
      errorCount,
      checkedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('[api/social-publish] GET cron error:', err);
    return jsonResponse(
      { error: err?.message || 'Erro no cron de publicação.' },
      500
    );
  }
}
