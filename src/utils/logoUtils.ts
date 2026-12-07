export const MAX_LOGO_DIMENSION = 512;
export const MAX_LOGO_DATA_URL_BYTES = 180 * 1024; // Crisp 512px WebP/PNG cap for fast Firestore/localStorage sync
export const HORIZONTAL_LOGO_WIDTH = 900;
export const HORIZONTAL_LOGO_HEIGHT = 300;
export const LOGO_MAX_FILE_BYTES = 15 * 1024 * 1024; // 15 MB max raw upload size
export const MAX_LOGO_HISTORY_ITEMS = 5;

export type LogoBackgroundMode = 'transparent' | 'white' | 'dark' | 'accent';
export type LogoShapeMode = 'square' | 'round';
export type LogoSlot = 'primary' | 'dark' | 'horizontal';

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

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface ExtractedBrandColor {
  hex: string;
  contrastLight: number;
  contrastDark: number;
  saturation: number;
  population: number;
  isRecommended: boolean;
}

export interface PwaIconBundle {
  icon192Png: string;
  icon512Png: string;
  maskable512Png: string;
}

export interface LogoHistoryEntry {
  id: string;
  label: string;
  logoUrl: string;
  darkLogoUrl?: string | null;
  horizontalLogoUrl?: string | null;
  accentColor?: string;
  savedAt: string;
}

const VALID_IMAGE_EXTENSIONS = /\.(png|jpe?g|webp|svg|gif|bmp|ico|avif)$/i;
const BRAND_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const VERSION_REGEX = /^[a-zA-Z0-9._-]{1,40}$/;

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

export function computeIntersectedDrawMapping(
  pixelCrop: CropRect,
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number = targetWidth
): DrawMapping | null {
  if (
    sourceWidth <= 0 ||
    sourceHeight <= 0 ||
    targetWidth <= 0 ||
    targetHeight <= 0 ||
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

  const dx = ((sx - pixelCrop.x) / pixelCrop.width) * targetWidth;
  const dy = ((sy - pixelCrop.y) / pixelCrop.height) * targetHeight;
  const dw = (sw / pixelCrop.width) * targetWidth;
  const dh = (sh / pixelCrop.height) * targetHeight;

  return { sx, sy, sw, sh, dx, dy, dw, dh };
}

export function computeContainCropRect(
  sourceWidth: number,
  sourceHeight: number,
  paddingRatio: number = 0.08,
  targetAspect: number = 1
): CropRect {
  const safeW = Math.max(1, sourceWidth);
  const safeH = Math.max(1, sourceHeight);
  const safeAspect = Math.max(0.25, Math.min(6, targetAspect));
  const clampedPad = Math.max(0, Math.min(0.35, paddingRatio));
  const contentFactor = 1 - clampedPad * 2;

  const neededWFromH = (safeH / contentFactor) * safeAspect;
  const neededWFromW = safeW / contentFactor;
  const boxW = Math.max(neededWFromW, neededWFromH);
  const boxH = boxW / safeAspect;

  return {
    x: (safeW - boxW) / 2,
    y: (safeH - boxH) / 2,
    width: boxW,
    height: boxH,
  };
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

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

export function computeRelativeLuminance(rgb: RgbColor): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(rgb.r) + 0.7152 * toLinear(rgb.g) + 0.0722 * toLinear(rgb.b);
}

export function computeContrastRatio(hexA: string, hexB: string): number {
  const l1 = computeRelativeLuminance(hexToRgb(hexA));
  const l2 = computeRelativeLuminance(hexToRgb(hexB));
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

function rgbToSaturation(r: number, g: number, b: number): number {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  if (max === min) return 0;
  const l = (max + min) / 2;
  return l > 0.5 ? (max - min) / (2 - max - min) : (max - min) / (max + min);
}

/**
 * Extracts up to `maxColors` dominant brand colors from RGBA pixel data,
 * scoring WCAG contrast against light and dark UI surfaces.
 */
export function extractPaletteFromRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  maxColors: number = 5
): ExtractedBrandColor[] {
  if (!rgba || rgba.length < 4 || width <= 0 || height <= 0) return [];

  const totalPixels = Math.floor(rgba.length / 4);
  const stride = Math.max(1, Math.floor(totalPixels / 16000));

  interface Bucket {
    rSum: number;
    gSum: number;
    bSum: number;
    count: number;
  }

  const chromaticBuckets = new Map<string, Bucket>();
  const neutralBuckets = new Map<string, Bucket>();
  let sampledVisiblePixels = 0;

  for (let p = 0; p < totalPixels; p += stride) {
    const idx = p * 4;
    const a = rgba[idx + 3];
    if (a < 180) continue;

    const r = rgba[idx];
    const g = rgba[idx + 1];
    const b = rgba[idx + 2];
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    const sat = rgbToSaturation(r, g, b);

    // Skip near-white or near-black background/highlight pixels
    if (luma > 228 && sat < 0.25) continue;
    if (luma < 16 && sat < 0.2) continue;
    sampledVisiblePixels += 1;

    const qr = Math.round(r / 16) * 16;
    const qg = Math.round(g / 16) * 16;
    const qb = Math.round(b / 16) * 16;
    const key = `${qr},${qg},${qb}`;

    const targetMap = sat >= 0.16 ? chromaticBuckets : neutralBuckets;
    const existing = targetMap.get(key);
    if (existing) {
      existing.rSum += r;
      existing.gSum += g;
      existing.bSum += b;
      existing.count += 1;
    } else {
      targetMap.set(key, { rSum: r, gSum: g, bSum: b, count: 1 });
    }
  }

  const rawBuckets =
    chromaticBuckets.size > 0
      ? [...chromaticBuckets.values(), ...neutralBuckets.values()]
      : [...neutralBuckets.values()];

  const minBucketCount = Math.max(2, Math.floor(sampledVisiblePixels * 0.018));
  const significantBuckets = rawBuckets.filter((b) => b.count >= minBucketCount);
  const sourceBuckets = significantBuckets.length > 0 ? significantBuckets : rawBuckets;

  const candidates = sourceBuckets
    .map((bucket) => {
      const r = Math.round(bucket.rSum / bucket.count);
      const g = Math.round(bucket.gSum / bucket.count);
      const b = Math.round(bucket.bSum / bucket.count);
      const hex = rgbToHex(r, g, b);
      const saturation = Number(rgbToSaturation(r, g, b).toFixed(2));
      const contrastLight = computeContrastRatio(hex, '#ffffff');
      const contrastDark = computeContrastRatio(hex, '#121110');
      const contrastScore = Math.min(contrastLight, 7) + Math.min(contrastDark, 7) * 0.5;
      const score = bucket.count * (1 + saturation * 3.5) * (contrastLight >= 3 ? 1.35 : 0.75) * (contrastScore / 8);
      return {
        r,
        g,
        b,
        hex,
        contrastLight,
        contrastDark,
        saturation,
        population: bucket.count,
        score,
      };
    })
    .sort((a, b) => b.score - a.score);

  const selected: Array<(typeof candidates)[number]> = [];
  for (const item of candidates) {
    if (selected.length >= maxColors) break;
    const isTooClose = selected.some((other) => {
      const dist = Math.hypot(item.r - other.r, item.g - other.g, item.b - other.b);
      return dist < 44;
    });
    if (!isTooClose) {
      selected.push(item);
    }
  }

  if (selected.length === 0) return [];

  // Recommend the top color that meets reasonable AA-large contrast (>= 3.0) on light UI, else first
  let recommendedIdx = selected.findIndex((c) => c.contrastLight >= 3.0 && c.saturation >= 0.2);
  if (recommendedIdx === -1) {
    recommendedIdx = selected.findIndex((c) => c.contrastLight >= 3.0);
  }
  if (recommendedIdx === -1) recommendedIdx = 0;

  return selected.map((c, idx) => ({
    hex: c.hex,
    contrastLight: c.contrastLight,
    contrastDark: c.contrastDark,
    saturation: c.saturation,
    population: c.population,
    isRecommended: idx === recommendedIdx,
  }));
}

/**
 * Flood-fills from image edges to remove a solid backdrop (e.g., white JPG square)
 * while preserving enclosed interior areas of the same color (e.g., white teeth in a dental icon).
 */
export function removeSolidBackgroundFromRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options?: { tolerance?: number; edgeSoftness?: number }
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  if (width <= 1 || height <= 1 || out.length < width * height * 4) {
    return out;
  }

  const tolerancePct = Math.max(4, Math.min(80, options?.tolerance ?? 28));
  const edgeSoftness = Math.max(0, Math.min(40, options?.edgeSoftness ?? 14));
  const hardDist = tolerancePct * 3.6;
  const softDist = hardDist + edgeSoftness * 2.5;

  // Sample border corners & edge midpoints to detect the backdrop RGB color
  const sampleCoords: Array<[number, number]> = [
    [0, 0],
    [width - 1, 0],
    [0, height - 1],
    [width - 1, height - 1],
    [Math.floor(width / 2), 0],
    [Math.floor(width / 2), height - 1],
    [0, Math.floor(height / 2)],
    [width - 1, Math.floor(height / 2)],
  ];

  const opaqueSamples: RgbColor[] = [];
  for (const [x, y] of sampleCoords) {
    const idx = (y * width + x) * 4;
    if (out[idx + 3] >= 200) {
      opaqueSamples.push({ r: out[idx], g: out[idx + 1], b: out[idx + 2] });
    }
  }

  // Already transparent around the border -> nothing to strip
  if (opaqueSamples.length < 2) {
    return out;
  }

  // Pick the most consistent border sample cluster as backdrop color
  let bestCluster: RgbColor[] = [];
  for (const pivot of opaqueSamples) {
    const cluster = opaqueSamples.filter(
      (s) => Math.hypot(s.r - pivot.r, s.g - pivot.g, s.b - pivot.b) <= Math.max(36, hardDist * 0.7)
    );
    if (cluster.length > bestCluster.length) {
      bestCluster = cluster;
    }
  }

  const bg: RgbColor = {
    r: Math.round(bestCluster.reduce((acc, c) => acc + c.r, 0) / bestCluster.length),
    g: Math.round(bestCluster.reduce((acc, c) => acc + c.g, 0) / bestCluster.length),
    b: Math.round(bestCluster.reduce((acc, c) => acc + c.b, 0) / bestCluster.length),
  };

  const total = width * height;
  const visited = new Uint8Array(total);
  const removed = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const colorDistAt = (pixelIndex: number) => {
    const i = pixelIndex * 4;
    return Math.hypot(out[i] - bg.r, out[i + 1] - bg.g, out[i + 2] - bg.b);
  };

  const enqueueIfBg = (x: number, y: number) => {
    const p = y * width + x;
    if (visited[p]) return;
    const i = p * 4;
    if (out[i + 3] < 20 || colorDistAt(p) <= hardDist) {
      visited[p] = 1;
      queue[tail++] = p;
    }
  };

  // Seed flood fill from all 4 edges
  for (let x = 0; x < width; x++) {
    enqueueIfBg(x, 0);
    enqueueIfBg(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    enqueueIfBg(0, y);
    enqueueIfBg(width - 1, y);
  }

  while (head < tail) {
    const p = queue[head++];
    removed[p] = 1;
    out[p * 4 + 3] = 0;

    const x = p % width;
    const y = (p - x) / width;

    if (x > 0) enqueueIfBg(x - 1, y);
    if (x < width - 1) enqueueIfBg(x + 1, y);
    if (y > 0) enqueueIfBg(x, y - 1);
    if (y < height - 1) enqueueIfBg(x, y + 1);
  }

  // Smooth anti-aliased fringe along pixels touching removed backdrop
  if (edgeSoftness > 0) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = y * width + x;
        if (removed[p]) continue;
        const touchesRemoved =
          (x > 0 && removed[p - 1]) ||
          (x < width - 1 && removed[p + 1]) ||
          (y > 0 && removed[p - width]) ||
          (y < height - 1 && removed[p + width]);
        if (!touchesRemoved) continue;

        const dist = colorDistAt(p);
        if (dist < softDist) {
          const factor = Math.max(0, Math.min(1, (dist - hardDist) / Math.max(1, softDist - hardDist)));
          out[p * 4 + 3] = Math.round(out[p * 4 + 3] * factor);
        }
      }
    }
  }

  return out;
}

/**
 * Computes tight bounding box of visible (non-transparent) content for Auto-Trim.
 */
export function computeOpaqueBoundingBox(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  alphaThreshold: number = 16
): CropRect | null {
  if (width <= 0 || height <= 0 || rgba.length < width * height * 4) return null;

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = rgba[(y * width + x) * 4 + 3];
      if (alpha >= alphaThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;
  return {
    x: minX,
    y: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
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

/**
 * Transforms dark ink/charcoal pixels into luminous light tones while preserving vibrant hues,
 * allowing automatic creation of a crisp Dark Mode logo variant in 1 click.
 */
export function computeDarkModeLightenedPixel(r: number, g: number, b: number): RgbColor {
  const sat = rgbToSaturation(r, g, b);
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;

  // Low-saturation dark ink (black / charcoal / dark gray text & outlines) -> bright crisp off-white
  if (sat < 0.22) {
    const inverted = 255 - luma;
    const lifted = Math.round(Math.max(195, Math.min(250, inverted * 0.85 + 65)));
    return { r: lifted, g: lifted, b: lifted };
  }

  // Dark saturated colors -> brighten proportionally while keeping brand hue intact
  if (luma < 145) {
    const boost = Math.min(0.62, (155 - luma) / 210);
    return {
      r: Math.round(r + (255 - r) * boost),
      g: Math.round(g + (255 - g) * boost),
      b: Math.round(b + (255 - b) * boost),
    };
  }

  return { r, g, b };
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

export function encodeOptimizedLogoCanvas(
  sourceCanvas: HTMLCanvasElement,
  maxBytes: number = MAX_LOGO_DATA_URL_BYTES
): string {
  const tryEncode = (canvas: HTMLCanvasElement): string => {
    const webpHigh = canvas.toDataURL('image/webp', 0.9);
    const png = canvas.toDataURL('image/png');
    const candidates: string[] = [png];
    if (webpHigh.startsWith('data:image/webp')) {
      candidates.push(webpHigh);
    }

    let best = pickSmallestValidDataUrl(candidates);
    if (estimateDataUrlBytes(best) <= maxBytes) {
      return best;
    }

    if (webpHigh.startsWith('data:image/webp')) {
      for (const quality of [0.8, 0.68, 0.55, 0.45]) {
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

  const scale = sourceCanvas.width > sourceCanvas.height ? 0.68 : 0.72;
  const smaller = document.createElement('canvas');
  smaller.width = Math.max(192, Math.round(sourceCanvas.width * scale));
  smaller.height = Math.max(120, Math.round(sourceCanvas.height * scale));
  const ctx = smaller.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sourceCanvas, 0, 0, smaller.width, smaller.height);
    result = tryEncode(smaller);
  }
  return result;
}

/**
 * Encodes a canvas strictly as `image/png` at its exact pixel dimensions while respecting
 * Firestore payload ceilings (uses gentle bit-depth quantization only when a photographic PNG
 * exceeds the limit so dimensions remain exact 192x192 / 512x512).
 */
export function encodeStrictPngUnderCharLimit(
  sourceCanvas: HTMLCanvasElement,
  maxChars: number
): string {
  const rawPng = sourceCanvas.toDataURL('image/png');
  if (rawPng.length <= maxChars) return rawPng;

  const work = document.createElement('canvas');
  work.width = sourceCanvas.width;
  work.height = sourceCanvas.height;
  const ctx = work.getContext('2d');
  if (!ctx) return rawPng;

  for (const step of [8, 16, 24, 36, 48]) {
    ctx.clearRect(0, 0, work.width, work.height);
    ctx.drawImage(sourceCanvas, 0, 0);
    const imgData = ctx.getImageData(0, 0, work.width, work.height);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = Math.min(255, Math.round(d[i] / step) * step);
      d[i + 1] = Math.min(255, Math.round(d[i + 1] / step) * step);
      d[i + 2] = Math.min(255, Math.round(d[i + 2] / step) * step);
      d[i + 3] = d[i + 3] > 240 ? 255 : d[i + 3] < 16 ? 0 : Math.round(d[i + 3] / 16) * 16;
    }
    ctx.putImageData(imgData, 0, 0);
    const candidate = work.toDataURL('image/png');
    if (candidate.length <= maxChars) {
      return candidate;
    }
  }

  return work.toDataURL('image/png');
}

/**
 * Generates a full standards-compliant PNG PWA icon bundle (192x192 any, 512x512 any,
 * and 512x512 maskable with 15% safe-zone padding and solid background).
 */
export function generatePwaIconBundleFromCanvas(
  sourceSquareCanvas: HTMLCanvasElement,
  maskableBgHex: string = '#f6f4f0'
): PwaIconBundle {
  const safeBg = /^#[0-9a-f]{6}$/i.test(maskableBgHex.trim()) ? maskableBgHex.trim() : '#f6f4f0';

  const makeResized = (size: number, padRatio: number, bgHex: string | null): HTMLCanvasElement => {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    if (!ctx) return c;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (bgHex) {
      ctx.fillStyle = bgHex;
      ctx.fillRect(0, 0, size, size);
    }
    const pad = Math.round(size * padRatio);
    const drawSize = size - pad * 2;
    ctx.drawImage(sourceSquareCanvas, pad, pad, drawSize, drawSize);
    return c;
  };

  const c192 = makeResized(192, 0.04, null);
  const c512 = makeResized(512, 0.04, null);
  // 15% padding on all sides keeps all artwork strictly inside Android's central 70-80% safe circle
  const cMaskable = makeResized(512, 0.15, safeBg);

  return {
    icon192Png: encodeStrictPngUnderCharLimit(c192, 132_000),
    icon512Png: encodeStrictPngUnderCharLimit(c512, 355_000),
    maskable512Png: encodeStrictPngUnderCharLimit(cMaskable, 355_000),
  };
}

export async function generatePwaIconBundleFromDataUrl(
  logoDataUrl: string,
  maskableBgHex: string = '#f6f4f0'
): Promise<PwaIconBundle> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = reject;
    el.src = logoDataUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D indisponível para gerar ícones PWA.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const w = img.naturalWidth || img.width || 512;
  const h = img.naturalHeight || img.height || 512;
  const scale = Math.min(512 / w, 512 / h);
  const dw = w * scale;
  const dh = h * scale;
  ctx.drawImage(img, (512 - dw) / 2, (512 - dh) / 2, dw, dh);

  return generatePwaIconBundleFromCanvas(canvas, maskableBgHex);
}

export async function generateDarkModeLogoFromDataUrl(logoDataUrl: string): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = reject;
    el.src = logoDataUrl;
  });

  const w = Math.min(512, img.naturalWidth || img.width || 512);
  const h = Math.min(512, img.naturalHeight || img.height || 512);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D indisponível.');

  ctx.drawImage(img, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const next = computeDarkModeLightenedPixel(d[i], d[i + 1], d[i + 2]);
    d[i] = next.r;
    d[i + 1] = next.g;
    d[i + 2] = next.b;
  }
  ctx.putImageData(imgData, 0, 0);
  return encodeOptimizedLogoCanvas(canvas);
}

export async function extractPaletteFromImageUrl(
  imageUrl: string,
  maxColors: number = 5
): Promise<ExtractedBrandColor[]> {
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      if (!imageUrl.startsWith('data:') && !imageUrl.startsWith('blob:')) {
        el.crossOrigin = 'anonymous';
      }
      el.src = imageUrl;
    });

    const sampleSize = 128;
    const canvas = document.createElement('canvas');
    canvas.width = sampleSize;
    canvas.height = sampleSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) return [];
    ctx.drawImage(img, 0, 0, sampleSize, sampleSize);
    const data = ctx.getImageData(0, 0, sampleSize, sampleSize).data;
    return extractPaletteFromRgba(data, sampleSize, sampleSize, maxColors);
  } catch {
    return [];
  }
}

export function detectLogoMimeType(logoUrl: string | null): string {
  if (!logoUrl) return 'image/png';
  if (logoUrl.startsWith('data:image/webp')) return 'image/webp';
  if (logoUrl.startsWith('data:image/jpeg') || logoUrl.startsWith('data:image/jpg')) return 'image/jpeg';
  if (logoUrl.startsWith('data:image/svg+xml')) return 'image/svg+xml';
  return 'image/png';
}

export function formatPwaShortName(appName: string | null | undefined, fallback = 'OdontoAdmin'): string {
  const cleaned = (appName || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return fallback;
  if (cleaned.length <= 12) return cleaned;

  const withoutGenericPrefix = cleaned
    .replace(/^(cl[ií]nica|consult[oó]rio|instituto|centro|espa[cç]o)\s+/i, '')
    .trim();
  const target = withoutGenericPrefix.length >= 3 ? withoutGenericPrefix : cleaned;
  if (target.length <= 12) return target;

  const slice12 = target.slice(0, 12);
  const lastSpace = slice12.lastIndexOf(' ');
  if (lastSpace >= 4) return slice12.slice(0, lastSpace).trim();
  return slice12.trim();
}

export function buildPwaManifestUrl(
  brandId: string | null | undefined,
  version?: string | null
): string {
  const safeId = brandId && BRAND_ID_REGEX.test(brandId.trim()) ? brandId.trim() : null;
  if (!safeId) return '/api/pwa-manifest';
  const safeVersion = version && VERSION_REGEX.test(version.trim()) ? version.trim() : '';
  const vParam = safeVersion ? `&v=${encodeURIComponent(safeVersion)}` : '';
  return `/api/pwa-manifest?b=${encodeURIComponent(safeId)}${vParam}`;
}

export function buildPwaIconUrl(
  brandId: string | null | undefined,
  size: '192' | '512' | 'maskable' | 'apple' = '192',
  version?: string | null,
  origin: string = ''
): string {
  const normalizedOrigin = origin.replace(/\/+$/, '');
  const prefix = (path: string) => (normalizedOrigin ? `${normalizedOrigin}${path}` : path);
  const safeId = brandId && BRAND_ID_REGEX.test(brandId.trim()) ? brandId.trim() : null;
  if (!safeId) {
    return prefix(size === '512' || size === 'maskable' ? '/icon-512.png' : '/icon-192.png');
  }
  const safeVersion = version && VERSION_REGEX.test(version.trim()) ? version.trim() : '';
  const vParam = safeVersion ? `&v=${encodeURIComponent(safeVersion)}` : '';
  return prefix(`/api/pwa-icon?b=${encodeURIComponent(safeId)}&size=${size}${vParam}`);
}

export function pushLogoHistoryEntry(
  history: LogoHistoryEntry[],
  nextEntry: LogoHistoryEntry,
  maxEntries: number = MAX_LOGO_HISTORY_ITEMS
): LogoHistoryEntry[] {
  if (!nextEntry.logoUrl) return history.slice(0, maxEntries);
  const filtered = history.filter(
    (item) => item.id !== nextEntry.id && item.logoUrl !== nextEntry.logoUrl
  );
  return [nextEntry, ...filtered].slice(0, maxEntries);
}

export function buildManifestPayload(
  customLogo: string | null,
  accentColor: string,
  origin: string = '',
  options?: { brandId?: string | null; version?: string | null; appName?: string | null }
) {
  const normalizedOrigin = origin.replace(/\/+$/, '');
  const resolveAsset = (path: string) => (normalizedOrigin ? `${normalizedOrigin}${path}` : path);
  const safeBrandId =
    options?.brandId && BRAND_ID_REGEX.test(options.brandId.trim())
      ? options.brandId.trim()
      : null;

  const appName = (options?.appName || '').trim() || 'OdontoAdmin';
  const shortName = formatPwaShortName(appName, 'OdontoAdmin');

  const icons = safeBrandId
    ? [
        {
          src: buildPwaIconUrl(safeBrandId, '192', options?.version, normalizedOrigin),
          sizes: '192x192',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: buildPwaIconUrl(safeBrandId, '512', options?.version, normalizedOrigin),
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: buildPwaIconUrl(safeBrandId, 'maskable', options?.version, normalizedOrigin),
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ]
    : [
        {
          src: resolveAsset('/icon-192.png'),
          sizes: '192x192',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: resolveAsset('/icon-512.png'),
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: resolveAsset('/icon-512.png'),
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ];

  // Keep reference to customLogo param for backwards compatibility while never embedding data: URIs into PWA manifests
  void customLogo;

  return {
    id: '/',
    name: appName,
    short_name: shortName,
    description: 'Gestão clínica, financeira e operacional para o seu consultório odontológico.',
    start_url: resolveAsset('/'),
    scope: resolveAsset('/'),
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
