export interface LetterboxBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
  wasCropped: boolean;
}

/**
 * Pure pixel-buffer detector for dark/light letterbox borders around radiographs.
 * Zero DOM dependencies so it runs identically in Web Workers and Node tests.
 */
export function detectLetterboxBounds(
  pixels: Uint8ClampedArray,
  w: number,
  h: number
): LetterboxBounds {
  if (w < 64 || h < 64 || pixels.length < w * h * 4) {
    return { left: 0, top: 0, right: Math.max(0, w - 1), bottom: Math.max(0, h - 1), wasCropped: false };
  }

  const isBorderLine = (
    count: number,
    getPixelOffset: (i: number) => number
  ): boolean => {
    let darkCount = 0;
    let lightCount = 0;
    let minL = 255;
    let maxL = 0;
    for (let i = 0; i < count; i++) {
      const idx = getPixelOffset(i);
      const lum = 0.299 * pixels[idx] + 0.587 * pixels[idx + 1] + 0.114 * pixels[idx + 2];
      if (lum < 26) darkCount++;
      if (lum > 244) lightCount++;
      if (lum < minL) minL = lum;
      if (lum > maxL) maxL = lum;
    }
    if (count <= 0) return false;
    const spread = maxL - minL;
    const isDarkBorder = darkCount / count >= 0.96 && spread < 30;
    const isLightBorder = lightCount / count >= 0.97 && spread < 16;
    return isDarkBorder || isLightBorder;
  };

  const rowStep = Math.max(1, Math.floor(w / 120));
  const rowSamples = Math.ceil(w / rowStep);
  const isBorderRow = (y: number): boolean =>
    isBorderLine(rowSamples, (i) => (y * w + Math.min(w - 1, i * rowStep)) * 4);

  const isBorderCol = (x: number, topY: number, botY: number): boolean => {
    const span = Math.max(1, botY - topY);
    const colStep = Math.max(1, Math.floor(span / 100));
    const colSamples = Math.ceil((span + 1) / colStep);
    return isBorderLine(colSamples, (i) => (Math.min(botY, topY + i * colStep) * w + x) * 4);
  };

  let top = 0;
  while (top < Math.floor(h * 0.42) && isBorderRow(top)) top++;
  let bottom = h - 1;
  while (bottom > Math.floor(h * 0.58) && bottom > top + 40 && isBorderRow(bottom)) bottom--;

  let left = 0;
  while (left < Math.floor(w * 0.35) && isBorderCol(left, top, bottom)) left++;
  let right = w - 1;
  while (right > Math.floor(w * 0.65) && right > left + 40 && isBorderCol(right, top, bottom)) right--;

  // Add 1% safety margin
  const padX = Math.round(w * 0.01);
  const padY = Math.round(h * 0.01);
  left = Math.max(0, left - padX);
  right = Math.min(w - 1, right + padX);
  top = Math.max(0, top - padY);
  bottom = Math.min(h - 1, bottom + padY);

  const cropW = (right - left + 1) / w;
  const cropH = (bottom - top + 1) / h;

  if (cropW >= 0.94 && cropH >= 0.94) {
    return { left: 0, top: 0, right: w - 1, bottom: h - 1, wasCropped: false };
  }

  return { left, top, right, bottom, wasCropped: true };
}

/**
 * Applies Contrast Limited Adaptive Histogram Equalization (CLAHE) in-place on an RGBA buffer.
 * Zero DOM dependencies so it runs identically in Web Workers and Node tests.
 */
export function applyClaheToRgba(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  gridSize = 8,
  clipLimit = 2.2,
  blend = 0.72
): void {
  if (w < 16 || h < 16 || data.length < w * h * 4) return;

  const total = w * h;
  const lum = new Uint8Array(total);

  for (let i = 0; i < total; i++) {
    const idx = i * 4;
    const v = Math.round(0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]);
    lum[i] = v < 0 ? 0 : v > 255 ? 255 : v;
  }

  const g = Math.max(2, Math.min(16, Math.round(gridSize)));
  const luts: Uint8Array[] = new Array(g * g);
  const hist = new Int32Array(256);

  for (let ty = 0; ty < g; ty++) {
    const yStart = Math.floor((ty * h) / g);
    const yEnd = Math.floor(((ty + 1) * h) / g);
    for (let tx = 0; tx < g; tx++) {
      const xStart = Math.floor((tx * w) / g);
      const xEnd = Math.floor(((tx + 1) * w) / g);
      hist.fill(0);

      let tilePixels = 0;
      for (let y = yStart; y < yEnd; y++) {
        const rowOff = y * w;
        for (let x = xStart; x < xEnd; x++) {
          hist[lum[rowOff + x]]++;
          tilePixels++;
        }
      }

      const lut = new Uint8Array(256);
      if (tilePixels === 0) {
        for (let k = 0; k < 256; k++) lut[k] = k;
        luts[ty * g + tx] = lut;
        continue;
      }

      const limit = Math.max(1, Math.round((tilePixels / 256) * clipLimit));
      let excess = 0;
      for (let k = 0; k < 256; k++) {
        if (hist[k] > limit) {
          excess += hist[k] - limit;
          hist[k] = limit;
        }
      }

      const addAll = Math.floor(excess / 256);
      const rem = excess % 256;
      const step = rem > 0 ? Math.max(1, Math.floor(256 / rem)) : 256;
      let remLeft = rem;
      for (let k = 0; k < 256; k++) {
        hist[k] += addAll;
        if (remLeft > 0 && k % step === 0) {
          hist[k]++;
          remLeft--;
        }
      }

      let cdf = 0;
      for (let k = 0; k < 256; k++) {
        cdf += hist[k];
        const mapped = Math.round((cdf / tilePixels) * 255);
        lut[k] = mapped < 0 ? 0 : mapped > 255 ? 255 : mapped;
      }
      luts[ty * g + tx] = lut;
    }
  }

  for (let y = 0; y < h; y++) {
    const gy = ((y + 0.5) / h) * g - 0.5;
    const y0 = Math.max(0, Math.min(g - 1, Math.floor(gy)));
    const y1 = Math.min(g - 1, y0 + 1);
    const fy = Math.max(0, Math.min(1, gy - y0));
    const rowOff = y * w;

    for (let x = 0; x < w; x++) {
      const gx = ((x + 0.5) / w) * g - 0.5;
      const x0 = Math.max(0, Math.min(g - 1, Math.floor(gx)));
      const x1 = Math.min(g - 1, x0 + 1);
      const fx = Math.max(0, Math.min(1, gx - x0));

      const i = rowOff + x;
      const v = lum[i];

      const v00 = luts[y0 * g + x0][v];
      const v10 = luts[y0 * g + x1][v];
      const v01 = luts[y1 * g + x0][v];
      const v11 = luts[y1 * g + x1][v];

      const top = v00 + (v10 - v00) * fx;
      const bot = v01 + (v11 - v01) * fx;
      const claheLum = top + (bot - top) * fy;

      const idx = i * 4;
      const rawLum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      const newLum = rawLum * (1 - blend) + claheLum * blend;

      if (rawLum < 1) {
        const c = Math.max(0, Math.min(255, Math.round(newLum)));
        data[idx] = c;
        data[idx + 1] = c;
        data[idx + 2] = c;
      } else {
        const ratio = newLum / rawLum;
        data[idx] = Math.max(0, Math.min(255, Math.round(data[idx] * ratio)));
        data[idx + 1] = Math.max(0, Math.min(255, Math.round(data[idx + 1] * ratio)));
        data[idx + 2] = Math.max(0, Math.min(255, Math.round(data[idx + 2] * ratio)));
      }
    }
  }
}
