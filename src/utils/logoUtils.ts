export const MAX_LOGO_DIMENSION = 256;
export const MAX_LOGO_DATA_URL_BYTES = 120 * 1024; // 120 KB cap for instant Firestore/localStorage sync

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export function hexToRgb(hex: string): RgbColor {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex.trim());
  if (!result) return { r: 0, g: 0, b: 0 };
  return {
    r: parseInt(result[1], 16),
    g: parseInt(result[2], 16),
    b: parseInt(result[3], 16),
  };
}

export function computeDuotonePixel(
  r: number,
  g: number,
  b: number,
  accentRgb: RgbColor
): RgbColor {
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  const ratio = luminance / 255;
  return {
    r: Math.round(accentRgb.r + (255 - accentRgb.r) * ratio),
    g: Math.round(accentRgb.g + (255 - accentRgb.g) * ratio),
    b: Math.round(accentRgb.b + (255 - accentRgb.b) * ratio),
  };
}

export function estimateDataUrlBytes(dataUrl: string): number {
  if (!dataUrl) return 0;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return dataUrl.length;
  const base64 = dataUrl.slice(commaIdx + 1);
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

export function pickSmallestValidDataUrl(candidates: string[]): string {
  const valid = candidates.filter((c) => typeof c === 'string' && c.startsWith('data:image/'));
  if (valid.length === 0) return '';
  return valid.reduce((best, current) =>
    current.length < best.length ? current : best
  );
}

/**
 * Encodes a square canvas into the smallest crisp data URL that preserves transparency.
 * Prefers WebP (5-10x smaller than PNG with full alpha support) and falls back to PNG,
 * stepping down quality/size if needed to stay under MAX_LOGO_DATA_URL_BYTES.
 */
export function encodeOptimizedLogoCanvas(
  sourceCanvas: HTMLCanvasElement,
  maxBytes: number = MAX_LOGO_DATA_URL_BYTES
): string {
  const tryEncode = (canvas: HTMLCanvasElement): string => {
    const webpHigh = canvas.toDataURL('image/webp', 0.85);
    const png = canvas.toDataURL('image/png');
    const candidates: string[] = [png];
    if (webpHigh.startsWith('data:image/webp')) {
      candidates.push(webpHigh);
    }

    let best = pickSmallestValidDataUrl(candidates);
    if (estimateDataUrlBytes(best) <= maxBytes) {
      return best;
    }

    // Step down WebP quality if still above target byte cap
    if (webpHigh.startsWith('data:image/webp')) {
      for (const quality of [0.72, 0.58, 0.45]) {
        const candidate = canvas.toDataURL('image/webp', quality);
        if (candidate.startsWith('data:image/webp')) {
          best = candidate;
          if (estimateDataUrlBytes(candidate) <= maxBytes) {
            return candidate;
          }
        }
      }
    }

    return best;
  };

  let result = tryEncode(sourceCanvas);
  if (estimateDataUrlBytes(result) <= maxBytes) {
    return result;
  }

  // Final safety fallback: downscale to 192x192 for very noisy photographic logos
  const smaller = document.createElement('canvas');
  smaller.width = 192;
  smaller.height = 192;
  const ctx = smaller.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sourceCanvas, 0, 0, 192, 192);
    result = tryEncode(smaller);
  }
  return result;
}

export function detectLogoMimeType(logoUrl: string | null): string {
  if (!logoUrl) return 'image/png';
  if (logoUrl.startsWith('data:image/webp')) return 'image/webp';
  if (logoUrl.startsWith('data:image/jpeg') || logoUrl.startsWith('data:image/jpg')) return 'image/jpeg';
  if (logoUrl.startsWith('data:image/svg+xml')) return 'image/svg+xml';
  return 'image/png';
}

export function buildManifestPayload(customLogo: string | null, accentColor: string) {
  const mimeType = detectLogoMimeType(customLogo);
  const isDataUri = Boolean(customLogo && customLogo.startsWith('data:'));

  // Avoid triplicating inline data URIs inside the manifest JSON
  const icons = isDataUri && customLogo
    ? [
        {
          src: customLogo,
          sizes: '192x192 512x512',
          type: mimeType,
          purpose: 'any maskable',
        },
      ]
    : [
        {
          src: customLogo || '/icon-192.png',
          sizes: '192x192',
          type: mimeType,
        },
        {
          src: customLogo || '/icon-512.png',
          sizes: '512x512',
          type: mimeType,
        },
        {
          src: customLogo || '/icon-512.png',
          sizes: '512x512',
          type: mimeType,
          purpose: 'any maskable',
        },
      ];

  return {
    name: 'OdontoAdmin - Gestão Clínica',
    short_name: 'OdontoAdmin',
    description: 'Gestão clínica, financeira e operacional para o seu consultório odontológico.',
    start_url: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#f6f4f0',
    theme_color: accentColor,
    icons,
  };
}

export function buildFirebaseAuthorizedDomainsUrl(projectId: string | undefined): string {
  if (!projectId) {
    return 'https://console.firebase.google.com/';
  }
  return `https://console.firebase.google.com/project/${encodeURIComponent(projectId)}/authentication/settings`;
}
