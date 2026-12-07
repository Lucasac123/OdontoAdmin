export const maxDuration = 15;

import {
  buildServerManifestJson,
  fetchPublicPwaBranding,
  sanitizeBrandId,
  sanitizeVersion,
} from './_lib/pwaBranding.js';

export async function GET(request: Request) {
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
