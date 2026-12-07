import dns from 'dns/promises';
import { verifyFirebaseIdToken } from './verifyFirebaseAuth.js';
import {
  detectPlatformFromUrl,
  isAllowedReferenceHostname,
  isBlockedIpAddress,
  validateExternalReferenceUrl,
} from './urlSafety.js';

const MAX_HTML_BYTES = 512 * 1024;
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 7000;

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

async function assertPublicHost(hostname: string): Promise<void> {
  if (!isAllowedReferenceHostname(hostname)) {
    throw new Error('Domínio não permitido para análise de referência.');
  }
  const records = await dns.lookup(hostname, { all: true });
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error('Não foi possível resolver o endereço do link.');
  }
  for (const rec of records) {
    if (isBlockedIpAddress(rec.address)) {
      throw new Error('Endereço de destino bloqueado por segurança.');
    }
  }
}

async function safeFetchPublic(
  initialUrl: URL,
  maxRedirects = 2
): Promise<Response> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    await assertPublicHost(currentUrl.hostname);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const res = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (compatible; OdontoAdminStudioBot/1.0; +https://odontoadmin.app)',
          Accept:
            'text/html,application/xhtml+xml,application/json,image/*;q=0.8,*/*;q=0.5',
          'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location || hop === maxRedirects) {
          return res;
        }
        const nextUrl = new URL(location, currentUrl);
        if (nextUrl.protocol !== 'https:' && nextUrl.protocol !== 'http:') {
          throw new Error('Redirecionamento para protocolo inválido bloqueado.');
        }
        currentUrl = nextUrl;
        continue;
      }

      return res;
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Limite de redirecionamentos excedido.');
}

async function readLimitedText(res: Response, maxBytes: number): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder('utf-8', { fatal: false });
  let total = 0;
  let out = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        out += decoder.decode(value.slice(0, Math.max(0, maxBytes - (total - value.byteLength))));
        break;
      }
      out += decoder.decode(value, { stream: true });
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }
  return out;
}

async function readLimitedBuffer(res: Response, maxBytes: number): Promise<Buffer | null> {
  const reader = res.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        return null;
      }
      chunks.push(value);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }
  return Buffer.concat(chunks);
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMetaContent(html: string, keys: string[]): string {
  for (const key of keys) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regexA = new RegExp(
      `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["']`,
      'i'
    );
    const matchA = html.match(regexA);
    if (matchA?.[1]) return decodeHtmlEntities(matchA[1]);

    const regexB = new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["']`,
      'i'
    );
    const matchB = html.match(regexB);
    if (matchB?.[1]) return decodeHtmlEntities(matchB[1]);
  }
  return '';
}

async function tryFetchOembed(url: URL): Promise<{
  title?: string;
  authorName?: string;
  thumbnailUrl?: string;
}> {
  const host = url.hostname.toLowerCase();
  let oembedUrl: URL | null = null;

  if (host.includes('youtube.com') || host.includes('youtu.be')) {
    oembedUrl = new URL(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(url.toString())}&format=json`
    );
  } else if (host.includes('tiktok.com')) {
    oembedUrl = new URL(
      `https://www.tiktok.com/oembed?url=${encodeURIComponent(url.toString())}`
    );
  } else if (host.includes('vimeo.com')) {
    oembedUrl = new URL(
      `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(url.toString())}`
    );
  }

  if (!oembedUrl) return {};

  try {
    const res = await safeFetchPublic(oembedUrl, 1);
    if (!res.ok) return {};
    const text = await readLimitedText(res, 64 * 1024);
    const data = JSON.parse(text);
    return {
      title: typeof data?.title === 'string' ? data.title.slice(0, 220) : undefined,
      authorName:
        typeof data?.author_name === 'string' ? data.author_name.slice(0, 120) : undefined,
      thumbnailUrl:
        typeof data?.thumbnail_url === 'string' ? data.thumbnail_url : undefined,
    };
  } catch {
    return {};
  }
}

async function tryFetchThumbnailAsDataUrl(rawThumbUrl: string): Promise<string | undefined> {
  try {
    const thumbUrl = new URL(rawThumbUrl);
    if (thumbUrl.protocol !== 'https:' && thumbUrl.protocol !== 'http:') return undefined;
    if (!isAllowedReferenceHostname(thumbUrl.hostname)) return undefined;

    const res = await safeFetchPublic(thumbUrl, 2);
    if (!res.ok) return undefined;
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.startsWith('image/')) return undefined;
    const mime = contentType.split(';')[0].trim();
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(mime)) {
      return undefined;
    }

    const buf = await readLimitedBuffer(res, MAX_IMAGE_BYTES);
    if (!buf || buf.byteLength === 0) return undefined;
    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch {
    return undefined;
  }
}

export async function handleStudioReferencePost(req: Request): Promise<Response> {
  try {
    const authCheck = await verifyFirebaseIdToken(req.headers.get('authorization') || undefined);
    if (!authCheck.ok) {
      return jsonResponse({ error: authCheck.message }, authCheck.status);
    }

    const body = await req.json().catch(() => ({}));
    const rawUrl = typeof body?.url === 'string' ? body.url : '';
    const validation = validateExternalReferenceUrl(rawUrl);

    if ('error' in validation) {
      return jsonResponse({ error: validation.error }, 400);
    }

    const parsedUrl = validation.url;
    const { platform, formatHint } = detectPlatformFromUrl(parsedUrl);

    let title = '';
    let description = '';
    let authorName: string | undefined;
    let themeColor: string | undefined;
    let thumbnailUrl = '';
    let metadataRestricted = false;

    // 1. Try public oEmbed first (very reliable for YouTube, TikTok, Vimeo)
    const oembed = await tryFetchOembed(parsedUrl);
    if (oembed.title) title = oembed.title;
    if (oembed.authorName) authorName = oembed.authorName;
    if (oembed.thumbnailUrl) thumbnailUrl = oembed.thumbnailUrl;

    // 2. Try OpenGraph / meta tags from the page
    try {
      const pageRes = await safeFetchPublic(parsedUrl, 2);
      if (pageRes.ok) {
        const html = await readLimitedText(pageRes, MAX_HTML_BYTES);
        const ogTitle = extractMetaContent(html, ['og:title', 'twitter:title']);
        const ogDesc = extractMetaContent(html, [
          'og:description',
          'twitter:description',
          'description',
        ]);
        const ogImage = extractMetaContent(html, ['og:image', 'twitter:image']);
        const ogTheme = extractMetaContent(html, ['theme-color']);

        if (!title && ogTitle) title = ogTitle.slice(0, 220);
        if (!description && ogDesc) description = ogDesc.slice(0, 420);
        if (!thumbnailUrl && ogImage) thumbnailUrl = ogImage;
        if (ogTheme && /^#[0-9a-f]{3,6}$/i.test(ogTheme)) themeColor = ogTheme;

        if (!title) {
          const titleTag = html.match(/<title[^>]*>([^<]+)<\/title>/i);
          if (titleTag?.[1]) title = decodeHtmlEntities(titleTag[1]).slice(0, 220);
        }
      } else {
        metadataRestricted = true;
      }
    } catch {
      metadataRestricted = true;
    }

    // 3. Fetch validated thumbnail as compact base64 for multimodal Gemini style inspection
    let thumbnailDataUrl: string | undefined;
    if (thumbnailUrl) {
      thumbnailDataUrl = await tryFetchThumbnailAsDataUrl(thumbnailUrl);
    }

    if (!title && !description && !thumbnailDataUrl) {
      metadataRestricted = true;
    }

    return jsonResponse({
      url: parsedUrl.toString(),
      platform,
      formatHint,
      title: title || `Referência ${platform}`,
      description,
      authorName,
      themeColor,
      thumbnailDataUrl,
      metadataRestricted,
    });
  } catch (error: any) {
    console.error('[/api/studio-reference] Error:', error?.message || error);
    return jsonResponse(
      { error: 'Não foi possível analisar o link de referência no momento.' },
      500
    );
  }
}
