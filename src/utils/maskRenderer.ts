// Renders Gemini segmentation masks AND extracts smooth anatomical tooth contours from radiograph regions.

const maskRenderCache = new Map<string, string>();
const MAX_CACHE_ENTRIES = 400;
const imageElementCache = new Map<string, Promise<HTMLImageElement>>();

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return [r, g, b];
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return [r, g, b];
    }
  }
  return [99, 102, 241];
}

function quickHash(str: string): string {
  let h = 2166136261;
  const step = Math.max(1, Math.floor(str.length / 64));
  for (let i = 0; i < str.length; i += step) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${str.length}_${(h >>> 0).toString(36)}`;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function loadCachedImage(src: string): Promise<HTMLImageElement> {
  const existing = imageElementCache.get(src);
  if (existing) return existing;
  const p = loadImage(src).catch((err) => {
    imageElementCache.delete(src);
    throw err;
  });
  if (imageElementCache.size > 16) {
    const first = imageElementCache.keys().next().value;
    if (first) imageElementCache.delete(first);
  }
  imageElementCache.set(src, p);
  return p;
}

function putCache(key: string, val: string) {
  if (maskRenderCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = maskRenderCache.keys().next().value;
    if (oldestKey) maskRenderCache.delete(oldestKey);
  }
  maskRenderCache.set(key, val);
}

function drawBinaryContourToDataUrl(
  binary: Uint8Array,
  w: number,
  h: number,
  strokeHex: string,
  fillAlpha: number,
  isHighlighted: boolean
): string | null {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const [r, g, b] = hexToRgb(strokeHex);
  const fillA = Math.max(0, Math.min(255, Math.round(fillAlpha * 255)));
  const borderRadius = isHighlighted ? 3 : 2;

  const out = ctx.createImageData(w, h);
  const outData = out.data;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const oIdx = i * 4;
      if (binary[i] === 0) {
        outData[oIdx + 3] = 0;
        continue;
      }

      let isOuterEdge = false;
      let isInnerWhite = false;
      if (x < borderRadius || x >= w - borderRadius || y < borderRadius || y >= h - borderRadius) {
        isOuterEdge = true;
      } else {
        outerCheck: for (let dy = -borderRadius; dy <= borderRadius; dy++) {
          for (let dx = -borderRadius; dx <= borderRadius; dx++) {
            if (dx * dx + dy * dy > borderRadius * borderRadius + 1) continue;
            if (binary[(y + dy) * w + (x + dx)] === 0) {
              isOuterEdge = true;
              if (isHighlighted && dx * dx + dy * dy <= 2) {
                isInnerWhite = true;
              }
              break outerCheck;
            }
          }
        }
      }

      if (isOuterEdge) {
        if (isHighlighted && isInnerWhite) {
          outData[oIdx] = 255;
          outData[oIdx + 1] = 255;
          outData[oIdx + 2] = 255;
          outData[oIdx + 3] = 245;
        } else {
          outData[oIdx] = r;
          outData[oIdx + 1] = g;
          outData[oIdx + 2] = b;
          outData[oIdx + 3] = 242;
        }
      } else {
        outData[oIdx] = r;
        outData[oIdx + 1] = g;
        outData[oIdx + 2] = b;
        outData[oIdx + 3] = fillA;
      }
    }
  }

  ctx.putImageData(out, 0, 0);
  return canvas.toDataURL('image/png');
}

function computeOtsuThreshold(gray: Uint8Array): number {
  const hist = new Int32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
  const total = gray.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];

  let sumB = 0;
  let wB = 0;
  let maxVar = -1;
  let threshold = 128;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const varBetween = wB * wF * (mB - mF) * (mB - mF);
    if (varBetween > maxVar) {
      maxVar = varBetween;
      threshold = t;
    }
  }
  return threshold;
}

/**
 * Extracts an anatomical tooth contour directly from the radiograph pixels inside box_2d
 * using local percentile normalization, Otsu thresholding, central connected-component isolation,
 * internal pulp-hole filling, and morphological smoothing.
 */
export async function extractRadiographToothMaskDataUrl(
  imageUrl: string,
  box2d: [number, number, number, number],
  strokeHex: string,
  fillAlpha = 0.16,
  isHighlighted = false
): Promise<string | null> {
  if (typeof document === 'undefined' || !imageUrl) return null;

  const boxKey = box2d.join(',');
  const cacheKey = `rx|${quickHash(imageUrl)}|${boxKey}|${strokeHex}|${fillAlpha.toFixed(2)}|${isHighlighted ? 1 : 0}`;
  const cached = maskRenderCache.get(cacheKey);
  if (cached) return cached;

  try {
    const img = await loadCachedImage(imageUrl);
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (!natW || !natH) return null;

    const [y1, x1, y2, x2] = box2d;
    const isCloseUp = x2 - x1 > 180 || y2 - y1 > 420;
    const sx = Math.max(0, Math.floor((x1 / 1000) * natW));
    const sy = Math.max(0, Math.floor((y1 / 1000) * natH));
    const sw = Math.max(8, Math.min(natW - sx, Math.ceil(((x2 - x1) / 1000) * natW)));
    const sh = Math.max(8, Math.min(natH - sy, Math.ceil(((y2 - y1) / 1000) * natH)));

    const maxSide = isCloseUp ? 200 : 160;
    const scale = Math.min(2, maxSide / Math.max(sw, sh));
    const w = Math.max(20, Math.round(sw * scale));
    const h = Math.max(20, Math.round(sh * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);

    const rgba = ctx.getImageData(0, 0, w, h).data;
    const total = w * h;
    const rawLum = new Float32Array(total);
    const sorted = new Float32Array(total);

    for (let i = 0; i < total; i++) {
      const idx = i * 4;
      const lum = 0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2];
      rawLum[i] = lum;
      sorted[i] = lum;
    }

    sorted.sort();
    const p10 = sorted[Math.floor(total * 0.1)];
    const p95 = sorted[Math.min(total - 1, Math.floor(total * 0.95))];
    const span = Math.max(18, p95 - p10);

    const gray = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
      const norm = Math.max(0, Math.min(255, ((rawLum[i] - p10) / span) * 255));
      gray[i] = Math.round(norm);
    }

    const otsuT = computeOtsuThreshold(gray);
    const thresh = Math.max(isCloseUp ? 62 : 55, otsuT * (isCloseUp ? 0.92 : 0.86));

    const rawBin = new Uint8Array(total);
    const edgeMarginX = Math.max(2, Math.floor(w * (isCloseUp ? 0.1 : 0.08)));
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let weight = 1;
        if (x < edgeMarginX) {
          weight = 0.72 + 0.28 * (x / edgeMarginX);
        } else if (x >= w - edgeMarginX) {
          weight = 0.72 + 0.28 * ((w - 1 - x) / edgeMarginX);
        }
        if (gray[y * w + x] * weight >= thresh) {
          rawBin[y * w + x] = 1;
        }
      }
    }

    // Isolate the largest connected component touching the central tooth region
    const visited = new Uint8Array(total);
    const queue = new Int32Array(total);
    const cxMin = Math.floor(w * 0.22);
    const cxMax = Math.ceil(w * 0.78);
    const cyMin = Math.floor(h * 0.15);
    const cyMax = Math.ceil(h * 0.85);

    let bestComp: number[] = [];
    for (let sy0 = 0; sy0 < h; sy0++) {
      for (let sx0 = 0; sx0 < w; sx0++) {
        const start = sy0 * w + sx0;
        if (rawBin[start] === 0 || visited[start] === 1) continue;

        let head = 0;
        let tail = 0;
        queue[tail++] = start;
        visited[start] = 1;
        const comp: number[] = [];
        let touchesCenter = false;

        while (head < tail) {
          const cur = queue[head++];
          comp.push(cur);
          const cy = Math.floor(cur / w);
          const cx = cur - cy * w;
          if (cx >= cxMin && cx <= cxMax && cy >= cyMin && cy <= cyMax) {
            touchesCenter = true;
          }

          if (cx > 0) {
            const n = cur - 1;
            if (rawBin[n] === 1 && visited[n] === 0) {
              visited[n] = 1;
              queue[tail++] = n;
            }
          }
          if (cx < w - 1) {
            const n = cur + 1;
            if (rawBin[n] === 1 && visited[n] === 0) {
              visited[n] = 1;
              queue[tail++] = n;
            }
          }
          if (cy > 0) {
            const n = cur - w;
            if (rawBin[n] === 1 && visited[n] === 0) {
              visited[n] = 1;
              queue[tail++] = n;
            }
          }
          if (cy < h - 1) {
            const n = cur + w;
            if (rawBin[n] === 1 && visited[n] === 0) {
              visited[n] = 1;
              queue[tail++] = n;
            }
          }
        }

        if (touchesCenter && comp.length > bestComp.length) {
          bestComp = comp;
        }
      }
    }

    if (bestComp.length === 0) return null;

    const isolated = new Uint8Array(total);
    for (let i = 0; i < bestComp.length; i++) {
      isolated[bestComp[i]] = 1;
    }

    // Fill internal radiolucent holes (e.g. pulp chamber) via flood-fill from 4 borders
    const outside = new Uint8Array(total);
    let qHead = 0;
    let qTail = 0;
    const pushOut = (idx: number) => {
      if (isolated[idx] === 0 && outside[idx] === 0) {
        outside[idx] = 1;
        queue[qTail++] = idx;
      }
    };
    for (let x = 0; x < w; x++) {
      pushOut(x);
      pushOut((h - 1) * w + x);
    }
    for (let y = 0; y < h; y++) {
      pushOut(y * w);
      pushOut(y * w + (w - 1));
    }
    while (qHead < qTail) {
      const cur = queue[qHead++];
      const cy = Math.floor(cur / w);
      const cx = cur - cy * w;
      if (cx > 0) pushOut(cur - 1);
      if (cx < w - 1) pushOut(cur + 1);
      if (cy > 0) pushOut(cur - w);
      if (cy < h - 1) pushOut(cur + w);
    }

    const filled = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
      filled[i] = outside[i] === 0 ? 1 : 0;
    }

    // Morphological smoothing via slight blur + re-threshold
    const binImg = ctx.createImageData(w, h);
    for (let i = 0; i < total; i++) {
      const val = filled[i] ? 255 : 0;
      const idx = i * 4;
      binImg.data[idx] = val;
      binImg.data[idx + 1] = val;
      binImg.data[idx + 2] = val;
      binImg.data[idx + 3] = 255;
    }
    ctx.putImageData(binImg, 0, 0);

    const smoothCanvas = document.createElement('canvas');
    smoothCanvas.width = w;
    smoothCanvas.height = h;
    const sCtx = smoothCanvas.getContext('2d');
    if (!sCtx) return null;
    if ('filter' in sCtx) {
      sCtx.filter = 'blur(1.4px)';
    }
    sCtx.drawImage(canvas, 0, 0);
    if ('filter' in sCtx) {
      sCtx.filter = 'none';
    }

    const smoothPx = sCtx.getImageData(0, 0, w, h).data;
    const smoothBin = new Uint8Array(total);
    let activeCount = 0;
    for (let i = 0; i < total; i++) {
      if (smoothPx[i * 4] > 127) {
        smoothBin[i] = 1;
        activeCount++;
      }
    }

    const coverage = activeCount / total;
    const maxCoverage = isCloseUp ? 0.95 : 0.92;
    if (coverage < 0.15 || coverage > maxCoverage) {
      return null;
    }

    const resultUrl = drawBinaryContourToDataUrl(
      smoothBin,
      w,
      h,
      strokeHex,
      fillAlpha,
      isHighlighted
    );
    if (resultUrl) putCache(cacheKey, resultUrl);
    return resultUrl;
  } catch {
    return null;
  }
}

/**
 * Decodes a base64 PNG grayscale probability mask from Gemini segmentation,
 * smooths edges via bilinear upscale + light blur, extracts the anatomical contour,
 * and returns a transparent PNG with crisp colored outline + subtle fill.
 */
export async function renderContourMaskDataUrl(
  maskDataUrl: string,
  strokeHex: string,
  fillAlpha = 0.22,
  isHighlighted = false
): Promise<string | null> {
  if (typeof document === 'undefined' || !maskDataUrl || !maskDataUrl.startsWith('data:image/')) {
    return null;
  }

  const cacheKey = `m|${quickHash(maskDataUrl)}|${strokeHex}|${fillAlpha.toFixed(2)}|${isHighlighted ? 1 : 0}`;
  const cached = maskRenderCache.get(cacheKey);
  if (cached) return cached;

  try {
    const img = await loadImage(maskDataUrl);
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) return null;

    const maxTarget = 220;
    const scale = Math.min(4, Math.max(1, maxTarget / Math.max(srcW, srcH)));
    const w = Math.max(16, Math.round(srcW * scale));
    const h = Math.max(16, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if ('filter' in ctx) {
      ctx.filter = 'blur(1.1px)';
    }
    ctx.drawImage(img, 0, 0, w, h);
    if ('filter' in ctx) {
      ctx.filter = 'none';
    }

    const pixels = ctx.getImageData(0, 0, w, h).data;
    const total = w * h;
    const binary = new Uint8Array(total);

    let activeCount = 0;
    for (let i = 0; i < total; i++) {
      const idx = i * 4;
      const prob = Math.max(pixels[idx], pixels[idx + 1], pixels[idx + 2]);
      const alphaFactor = pixels[idx + 3] / 255;
      if (prob * alphaFactor > 127) {
        binary[i] = 1;
        activeCount++;
      }
    }

    if (activeCount < Math.max(8, total * 0.015)) {
      return null;
    }

    const resultUrl = drawBinaryContourToDataUrl(
      binary,
      w,
      h,
      strokeHex,
      fillAlpha,
      isHighlighted
    );
    if (resultUrl) putCache(cacheKey, resultUrl);
    return resultUrl;
  } catch {
    return null;
  }
}

export async function isValidSegmentationMask(maskDataUrl: string): Promise<boolean> {
  if (typeof document === 'undefined' || !maskDataUrl || !maskDataUrl.startsWith('data:image/')) {
    return false;
  }
  try {
    const img = await loadImage(maskDataUrl);
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) return false;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, w, h).data;
    let active = 0;
    const total = w * h;
    for (let i = 0; i < total; i++) {
      const idx = i * 4;
      const prob = Math.max(data[idx], data[idx + 1], data[idx + 2]);
      if (prob * (data[idx + 3] / 255) > 127) active++;
    }
    return active >= Math.max(4, total * 0.015);
  } catch {
    return true;
  }
}
