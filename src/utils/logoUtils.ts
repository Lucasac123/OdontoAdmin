export const MAX_LOGO_DIMENSION = 256;
export const MAX_LOGO_DATA_URL_BYTES = 120 * 1024; // 120 KB cap for instant Firestore/localStorage sync
export const LOGO_MAX_FILE_BYTES = 15 * 1024 * 1024; // 15 MB max raw upload size

export type LogoBackgroundMode = 'transparent' | 'white' | 'dark' | 'accent';
export type LogoShapeMode = 'square' | 'round';

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DrawMapping {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

const VALID_IMAGE_EXTENSIONS = /\.(png|jpe?g|webp|svg|gif|bmp|ico|avif)$/i;

export function validateLogoFile(file: {
  type: string;
  size: number;
  name: string;
}): { valid: boolean; error?: string } {
  const mime = (file.type || '').toLowerCase();
  const isImageMime = mime.startsWith('image/');
  const hasImageExt = VALID_IMAGE_EXTENSIONS.test(file.name || '');

  if (!isImageMime && !hasImageExt) {
    return {
      valid: false,
      error: 'Formato não suportado. Selecione uma imagem PNG, JPG, WebP ou SVG.',
    };
  }
  if (mime === 'image/heic' || mime === 'image/heif' || /\.(heic|heif)$/i.test(file.name || '')) {
    return {
      valid: false,
      error: 'Arquivos HEIC/HEIF não são suportados pelo navegador. Converta para PNG ou JPG.',
    };
  }
  if (file.size <= 0) {
    return {
      valid: false,
      error: 'O arquivo selecionado está vazio.',
    };
  }
  if (file.size > LOGO_MAX_FILE_BYTES) {
    return {
      valid: false,
      error: 'A imagem é muito grande (máximo de 15 MB).',
    };
  }
  return { valid: true };
}

export function resolveLogoBackgroundColor(
  mode: LogoBackgroundMode,
  accentColor: string
): string | null {
  switch (mode) {
    case 'white':
      return '#ffffff';
    case 'dark':
      return '#18181b';
    case 'accent':
      return /^#[0-9a-f]{6}$/i.test(accentColor.trim()) ? accentColor.trim() : '#9a4a17';
    case 'transparent':
    default:
      return null;
  }
}

/**
 * Maps a crop rectangle (which may extend outside the source bounds when zoomed out)
 * to safe, in-bounds source coordinates and proportional destination coordinates.
 */
export function computeIntersectedDrawMapping(
  pixelCrop: CropRect,
  sourceWidth: number,
  sourceHeight: number,
  targetSize: number
): DrawMapping | null {
  if (
    sourceWidth <= 0 ||
    sourceHeight <= 0 ||
    targetSize <= 0 ||
    !Number.isFinite(pixelCrop.width) ||
    !Number.isFinite(pixelCrop.height) ||
    pixelCrop.width <= 0 ||
    pixelCrop.height <= 0
  ) {
    return null;
  }

  const sx = Math.max(0, pixelCrop.x);
  const sy = Math.max(0, pixelCrop.y);
  const ex = Math.min(sourceWidth, pixelCrop.x + pixelCrop.width);
  const ey = Math.min(sourceHeight, pixelCrop.y + pixelCrop.height);

  const sw = ex - sx;
  const sh = ey - sy;
  if (sw <= 0 || sh <= 0) {
    return null;
  }

  const dx = ((sx - pixelCrop.x) / pixelCrop.width) * targetSize;
  const dy = ((sy - pixelCrop.y) / pixelCrop.height) * targetSize;
  const dw = (sw / pixelCrop.width) * targetSize;
  const dh = (sh / pixelCrop.height) * targetSize;

  return { sx, sy, sw, sh, dx, dy, dw, dh };
}

export function computeContainCropRect(
  sourceWidth: number,
  sourceHeight: number,
  paddingRatio: number = 0.08
): CropRect {
  const safeW = Math.max(1, sourceWidth);
  const safeH = Math.max(1, sourceHeight);
  const clampedPad = Math.max(0, Math.min(0.35, paddingRatio));
  const boxSize = Math.max(safeW, safeH) / (1 - clampedPad * 2);
  return {
    x: (safeW - boxSize) / 2,
    y: (safeH - boxSize) / 2,
    width: boxSize,
    height: boxSize,
  };
}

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

export function buildManifestPayload(
  customLogo: string | null,
  accentColor: string,
  origin: string = ''
) {
  const mimeType = detectLogoMimeType(customLogo);
  const isDataUri = Boolean(customLogo && customLogo.startsWith('data:'));
  const normalizedOrigin = origin.replace(/\/+$/, '');
  const resolveAsset = (path: string) => (normalizedOrigin ? `${normalizedOrigin}${path}` : path);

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
          src: customLogo || resolveAsset('/icon-192.png'),
          sizes: '192x192',
          type: mimeType,
        },
        {
          src: customLogo || resolveAsset('/icon-512.png'),
          sizes: '512x512',
          type: mimeType,
        },
        {
          src: customLogo || resolveAsset('/icon-512.png'),
          sizes: '512x512',
          type: mimeType,
          purpose: 'any maskable',
        },
      ];

  return {
    name: 'OdontoAdmin - Gestão Clínica',
    short_name: 'OdontoAdmin',
    description: 'Gestão clínica, financeira e operacional para o seu consultório odontológico.',
    start_url: resolveAsset('/'),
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
