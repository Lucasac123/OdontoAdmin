export const maxDuration = 15;

import fs from 'node:fs';
import path from 'node:path';
import {
  buildServerManifestJson,
  decodeValidatedPngDataUrl,
  fetchPublicPwaBranding,
  sanitizeBrandId,
  sanitizeIconVariant,
  sanitizeVersion,
} from './_lib/pwaBranding.js';

function readDefaultIconBuffer(size: '192' | '512'): Buffer | null {
  const fileName = size === '512' ? 'icon-512.png' : 'icon-192.png';
  const candidates = [
    path.resolve(process.cwd(), 'public', fileName),
    path.resolve(process.cwd(), 'dist', fileName),
  ];

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        return fs.readFileSync(candidate);
      }
    } catch {
      // Try next fallback location
    }
  }
  return null;
}

export async function handlePwaManifest(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const brandId = sanitizeBrandId(url.searchParams.get('b'));
    const version = sanitizeVersion(url.searchParams.get('v'));

    const branding = brandId ? await fetchPublicPwaBranding(brandId, version) : null;
    const manifest = buildServerManifestJson({
      brandId,
      version,
      branding,
    });

    return new Response(JSON.stringify(manifest, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/manifest+json; charset=utf-8',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    console.error('Error in GET /api/pwa-manifest:', error);
    const fallback = buildServerManifestJson({ brandId: null, branding: null });
    return new Response(JSON.stringify(fallback), {
      status: 200,
      headers: {
        'Content-Type': 'application/manifest+json; charset=utf-8',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }
}

export async function handlePwaIcon(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const brandId = sanitizeBrandId(url.searchParams.get('b'));
  const size = sanitizeIconVariant(url.searchParams.get('size'));
  const version = sanitizeVersion(url.searchParams.get('v'));

  try {
    if (brandId) {
      const branding = await fetchPublicPwaBranding(brandId, version);
      if (branding) {
        const rawDataUrl =
          size === 'maskable'
            ? branding.maskable512Png || branding.icon512Png
            : size === '512'
              ? branding.icon512Png
              : branding.icon192Png;

        const pngBuffer = decodeValidatedPngDataUrl(rawDataUrl);
        if (pngBuffer) {
          return new Response(new Uint8Array(pngBuffer), {
            status: 200,
            headers: {
              'Content-Type': 'image/png',
              'Content-Length': String(pngBuffer.byteLength),
              'Cache-Control': version
                ? 'public, max-age=31536000, immutable'
                : 'public, max-age=300, must-revalidate',
              'X-Content-Type-Options': 'nosniff',
            },
          });
        }
      }
    }
  } catch (error) {
    console.error('Error in GET /api/pwa-icon:', error);
  }

  const fallbackSize: '192' | '512' = size === '512' || size === 'maskable' ? '512' : '192';
  const fallbackBuffer = readDefaultIconBuffer(fallbackSize);
  if (fallbackBuffer) {
    return new Response(new Uint8Array(fallbackBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Content-Length': String(fallbackBuffer.byteLength),
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  return Response.redirect(new URL(fallbackSize === '512' ? '/icon-512.png' : '/icon-192.png', url.origin), 302);
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  if (url.searchParams.get('asset') === 'icon' || url.pathname.endsWith('/pwa-icon')) {
    return handlePwaIcon(request);
  }
  return handlePwaManifest(request);
}
