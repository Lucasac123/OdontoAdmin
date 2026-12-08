import { DetectedTooth } from '../data/radiologyMockData';
import {
  applyClaheAsync,
  CropRectNormalized,
  encodeCanvasOptimized,
  OptimizedImageMime,
} from './aiFileUtils';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/**
 * Renders a Set-of-Mark (SoM) copy of the cropped radiograph with non-occluding
 * tooth outlines and staggered external FDI badges so the clinical MLLM grounds
 * its findings directly on anchored tooth IDs.
 */
export async function renderSetOfMarkImage(
  croppedDataUrl: string,
  detectedTeeth: DetectedTooth[],
  maxDim = 1536
): Promise<string | null> {
  if (
    typeof document === 'undefined' ||
    !croppedDataUrl ||
    !croppedDataUrl.startsWith('data:image/') ||
    detectedTeeth.length === 0
  ) {
    return null;
  }

  try {
    const img = await loadImage(croppedDataUrl);
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (natW < 32 || natH < 32) return null;

    let w = natW;
    let h = natH;
    if (Math.max(w, h) > maxDim) {
      const scale = maxDim / Math.max(w, h);
      w = Math.max(1, Math.round(w * scale));
      h = Math.max(1, Math.round(h * scale));
    }

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);

    const fontSize = Math.max(11, Math.min(18, Math.round(w * 0.011)));
    const badgeW = Math.round(fontSize * 2.15);
    const badgeH = Math.round(fontSize * 1.45);
    const strokeW = Math.max(1.5, w * 0.0014);

    // Sort left-to-right per arch to stagger overlapping badge X intervals cleanly
    const placedUpper: { x1: number; x2: number; y: number }[] = [];
    const placedLower: { x1: number; x2: number; y: number }[] = [];

    const ordered = [...detectedTeeth].sort((a, b) => a.box2d[1] - b.box2d[1]);

    for (const tooth of ordered) {
      const [y1, x1, y2, x2] = tooth.box2d;
      const px1 = (x1 / 1000) * w;
      const py1 = (y1 / 1000) * h;
      const pw = Math.max(4, ((x2 - x1) / 1000) * w);
      const ph = Math.max(4, ((y2 - y1) / 1000) * h);
      const cx = px1 + pw / 2;

      // Subtle non-occluding corner brackets so apices and proximal contacts stay unobstructed
      const bracketLen = Math.min(10, pw * 0.24, ph * 0.14);
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.58)';
      ctx.lineWidth = strokeW;
      ctx.beginPath();
      // Top-left
      ctx.moveTo(px1, py1 + bracketLen);
      ctx.lineTo(px1, py1);
      ctx.lineTo(px1 + bracketLen, py1);
      // Top-right
      ctx.moveTo(px1 + pw - bracketLen, py1);
      ctx.lineTo(px1 + pw, py1);
      ctx.lineTo(px1 + pw, py1 + bracketLen);
      // Bottom-left
      ctx.moveTo(px1, py1 + ph - bracketLen);
      ctx.lineTo(px1, py1 + ph);
      ctx.lineTo(px1 + bracketLen, py1 + ph);
      // Bottom-right
      ctx.moveTo(px1 + pw - bracketLen, py1 + ph);
      ctx.lineTo(px1 + pw, py1 + ph);
      ctx.lineTo(px1 + pw, py1 + ph - bracketLen);
      ctx.stroke();
      ctx.restore();

      const isUpper =
        tooth.toothNumber < 30 || (tooth.toothNumber >= 50 && tooth.toothNumber < 70);
      const placedList = isUpper ? placedUpper : placedLower;

      const bx = Math.max(2, Math.min(w - badgeW - 2, cx - badgeW / 2));
      let by = isUpper
        ? Math.max(2, py1 - badgeH - 4)
        : Math.min(h - badgeH - 2, py1 + ph + 4);

      // Stagger vertically if overlapping a nearby badge on the same arch
      for (let step = 0; step < 3; step++) {
        const collides = placedList.some(
          (p) =>
            bx < p.x2 + 2 &&
            bx + badgeW > p.x1 - 2 &&
            Math.abs(by - p.y) < badgeH + 2
        );
        if (!collides) break;
        const delta = (badgeH + 3) * (isUpper ? -1 : 1);
        const candidateY = by + delta;
        if (candidateY >= 2 && candidateY <= h - badgeH - 2) {
          by = candidateY;
        } else {
          break;
        }
      }
      placedList.push({ x1: bx, x2: bx + badgeW, y: by });

      // Connector tick from badge to tooth box edge
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.lineWidth = Math.max(1.1, strokeW * 0.8);
      ctx.beginPath();
      if (isUpper) {
        ctx.moveTo(cx, by + badgeH);
        ctx.lineTo(cx, py1);
      } else {
        ctx.moveTo(cx, by);
        ctx.lineTo(cx, py1 + ph);
      }
      ctx.stroke();

      // Pill badge
      ctx.fillStyle = 'rgba(9, 9, 11, 0.88)';
      drawRoundedRectPath(ctx, bx, by, badgeW, badgeH, 4);
      ctx.fill();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.fillStyle = '#f4f4f5';
      ctx.font = `bold ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(tooth.toothNumber), bx + badgeW / 2, by + badgeH / 2 + 0.5);
      ctx.restore();
    }

    const out = canvas.toDataURL('image/jpeg', 0.9);
    return out.split(',')[1] || null;
  } catch {
    return null;
  }
}

export interface ToothCropTarget {
  findingId: string;
  toothNumber?: number;
  box2d: [number, number, number, number]; // [ymin, xmin, ymax, xmax] in ORIGINAL full image space 0..1000
  hint?: string;
}

export interface ContactSheetTileMeta {
  findingId: string;
  toothNumber?: number;
  cropRectOrig: CropRectNormalized; // 0..1 in ORIGINAL full image
  sheetRect: CropRectNormalized; // 0..1 in Contact Sheet
}

export interface ToothCropContactSheetResult {
  base64: string;
  mimeType: OptimizedImageMime;
  tiles: ContactSheetTileMeta[];
}

/**
 * Inverse-maps a bounding box [ymin, xmin, ymax, xmax] (0..1000 in Contact Sheet coordinates)
 * back to the corresponding original full-image coordinates (0..1000).
 */
export function remapSheetBoxToOriginal(
  sheetBox: [number, number, number, number],
  tile: ContactSheetTileMeta
): [number, number, number, number] | null {
  const [sy1, sx1, sy2, sx2] = sheetBox;
  const cx = (sx1 + sx2) / 2 / 1000;
  const cy = (sy1 + sy2) / 2 / 1000;

  const { sheetRect, cropRectOrig } = tile;
  const tol = 0.025;
  if (
    cx < sheetRect.x - tol ||
    cx > sheetRect.x + sheetRect.w + tol ||
    cy < sheetRect.y - tol ||
    cy > sheetRect.y + sheetRect.h + tol
  ) {
    return null;
  }

  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  const localY1 = clamp01((sy1 / 1000 - sheetRect.y) / Math.max(1e-5, sheetRect.h));
  const localX1 = clamp01((sx1 / 1000 - sheetRect.x) / Math.max(1e-5, sheetRect.w));
  const localY2 = clamp01((sy2 / 1000 - sheetRect.y) / Math.max(1e-5, sheetRect.h));
  const localX2 = clamp01((sx2 / 1000 - sheetRect.x) / Math.max(1e-5, sheetRect.w));

  const clamp1000 = (v: number) => Math.max(0, Math.min(1000, Math.round(v)));
  const oy1 = clamp1000((cropRectOrig.y + localY1 * cropRectOrig.h) * 1000);
  const ox1 = clamp1000((cropRectOrig.x + localX1 * cropRectOrig.w) * 1000);
  const oy2 = clamp1000((cropRectOrig.y + localY2 * cropRectOrig.h) * 1000);
  const ox2 = clamp1000((cropRectOrig.x + localX2 * cropRectOrig.w) * 1000);

  const ymin = Math.min(oy1, oy2);
  const xmin = Math.min(ox1, ox2);
  const ymax = Math.max(oy1, oy2);
  const xmax = Math.max(ox1, ox2);
  if (xmax - xmin < 4 || ymax - ymin < 4) return null;

  return [ymin, xmin, ymax, xmax];
}

/**
 * Generates a high-zoom contact sheet (up to 9 teeth) with generous periapical/interproximal
 * margins so the MLLM can inspect suspected caries, lesions, implants, or endodontics at full detail.
 */
export async function renderToothCropContactSheet(
  originalDataUrl: string,
  targets: ToothCropTarget[]
): Promise<ToothCropContactSheetResult | null> {
  if (
    typeof document === 'undefined' ||
    !originalDataUrl ||
    !originalDataUrl.startsWith('data:image/') ||
    targets.length === 0
  ) {
    return null;
  }

  const list = targets.slice(0, 9);
  try {
    const img = await loadImage(originalDataUrl);
    const imgW = img.naturalWidth || img.width;
    const imgH = img.naturalHeight || img.height;
    if (imgW < 32 || imgH < 32) return null;

    const cols = Math.min(3, list.length);
    const rows = Math.ceil(list.length / cols);
    const cellW = 340;
    const cellH = 440;
    const headerH = 34;
    const pad = 10;

    const sheetW = cols * cellW + (cols + 1) * pad;
    const sheetH = rows * cellH + (rows + 1) * pad;

    const canvas = document.createElement('canvas');
    canvas.width = sheetW;
    canvas.height = sheetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, sheetW, sheetH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const tiles: ContactSheetTileMeta[] = [];

    for (let idx = 0; idx < list.length; idx++) {
      const target = list[idx];
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const cellX = pad + col * (cellW + pad);
      const cellY = pad + row * (cellH + pad);

      const [by1, bx1, by2, bx2] = target.box2d;
      const bw = Math.max(10, bx2 - bx1);
      const bh = Math.max(10, by2 - by1);
      const padX = Math.max(18, bw * 0.30);
      const padY = Math.max(24, bh * 0.28);

      const cy1 = Math.max(0, by1 - padY);
      const cx1 = Math.max(0, bx1 - padX);
      const cy2 = Math.min(1000, by2 + padY);
      const cx2 = Math.min(1000, bx2 + padX);

      const sx = Math.max(0, Math.floor((cx1 / 1000) * imgW));
      const sy = Math.max(0, Math.floor((cy1 / 1000) * imgH));
      const sw = Math.max(16, Math.min(imgW - sx, Math.round(((cx2 - cx1) / 1000) * imgW)));
      const sh = Math.max(16, Math.min(imgH - sy, Math.round(((cy2 - cy1) / 1000) * imgH)));

      // Cell header
      ctx.fillStyle = '#18181b';
      ctx.fillRect(cellX, cellY, cellW, headerH);
      ctx.fillStyle = '#f4f4f5';
      ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const titlePrefix = target.toothNumber ? `DENTE ${target.toothNumber}` : 'REGIÃO';
      const headerLabel = target.hint
        ? `${titlePrefix} · ${target.hint.slice(0, 22)}`
        : titlePrefix;
      ctx.fillText(headerLabel, cellX + 10, cellY + headerH / 2);

      // Fit image region inside remaining cell area
      const areaX = cellX;
      const areaY = cellY + headerH;
      const areaW = cellW;
      const areaH = cellH - headerH;
      const fitScale = Math.min(areaW / sw, areaH / sh);
      const drawW = Math.max(1, Math.round(sw * fitScale));
      const drawH = Math.max(1, Math.round(sh * fitScale));
      const drawX = areaX + Math.round((areaW - drawW) / 2);
      const drawY = areaY + Math.round((areaH - drawH) / 2);

      const tileCanvas = document.createElement('canvas');
      tileCanvas.width = drawW;
      tileCanvas.height = drawH;
      const tileCtx = tileCanvas.getContext('2d');
      if (tileCtx) {
        tileCtx.imageSmoothingEnabled = true;
        tileCtx.imageSmoothingQuality = 'high';
        tileCtx.drawImage(img, sx, sy, sw, sh, 0, 0, drawW, drawH);
        await applyClaheAsync(tileCanvas, 4, 2.0, 0.65);
        ctx.drawImage(tileCanvas, drawX, drawY);
      } else {
        ctx.drawImage(img, sx, sy, sw, sh, drawX, drawY, drawW, drawH);
      }

      // Subtle border around cell
      ctx.strokeStyle = '#27272a';
      ctx.lineWidth = 1;
      ctx.strokeRect(cellX + 0.5, cellY + 0.5, cellW - 1, cellH - 1);

      tiles.push({
        findingId: target.findingId,
        toothNumber: target.toothNumber,
        cropRectOrig: {
          x: sx / imgW,
          y: sy / imgH,
          w: sw / imgW,
          h: sh / imgH,
        },
        sheetRect: {
          x: drawX / sheetW,
          y: drawY / sheetH,
          w: drawW / sheetW,
          h: drawH / sheetH,
        },
      });
    }

    const encoded = encodeCanvasOptimized(canvas, 0.9);
    if (!encoded.base64) return null;

    return { base64: encoded.base64, mimeType: encoded.mimeType, tiles };
  } catch {
    return null;
  }
}
