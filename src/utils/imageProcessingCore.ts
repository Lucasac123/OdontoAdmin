export interface LetterboxBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
  wasCropped: boolean;
}

/**
 * Pure pixel-buffer detector for dark/light letterbox borders and outer metadata/text strips
 * (<12% edge margin) around radiographs.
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

  const hist = new Uint16Array(256);

  const analyzeLine = (
    count: number,
    getPixelOffset: (i: number) => number,
    inOuterMargin: boolean
  ): { isUniformBorder: boolean; isMetadataStrip: boolean; isBrightSeparator: boolean } => {
    if (count <= 0) {
      return { isUniformBorder: false, isMetadataStrip: false, isBrightSeparator: false };
    }
    hist.fill(0);
    let darkCount = 0;
    let textDarkCount = 0;
    let lightCount = 0;
    let brightTextCount = 0;
    let minL = 255;
    let maxL = 0;
    let sumL = 0;

    for (let i = 0; i < count; i++) {
      const idx = getPixelOffset(i);
      const lumFloat = 0.299 * pixels[idx] + 0.587 * pixels[idx + 1] + 0.114 * pixels[idx + 2];
      const lum = lumFloat < 0 ? 0 : lumFloat > 255 ? 255 : Math.round(lumFloat);
      hist[lum]++;
      sumL += lum;
      if (lum < 28) darkCount++;
      if (lum < 45) textDarkCount++;
      if (lum > 240) lightCount++;
      if (lum > 185) brightTextCount++;
      if (lum < minL) minL = lum;
      if (lum > maxL) maxL = lum;
    }

    const percentile = (q: number): number => {
      const target = Math.max(1, Math.ceil(count * q));
      let acc = 0;
      for (let k = 0; k < 256; k++) {
        acc += hist[k];
        if (acc >= target) return k;
      }
      return 255;
    };

    const p10 = percentile(0.1);
    const p90 = percentile(0.9);
    const meanL = sumL / count;
    const spread = maxL - minL;
    const iqrSpread = p90 - p10;

    const isDarkBar = darkCount / count >= 0.96 && spread < 32;
    const isLightBar = lightCount / count >= 0.97 && spread < 18;
    // Outer <12% tolerates small corner R/L film markers on a dark/light border
    const isOuterDarkMarkerBorder = inOuterMargin && darkCount / count >= 0.88 && p90 < 42;
    const isOuterLightMarkerBorder = inOuterMargin && lightCount / count >= 0.90 && p10 > 220;

    const isUniformBorder =
      isDarkBar || isLightBar || isOuterDarkMarkerBorder || isOuterLightMarkerBorder;

    // Text-on-dark metadata strip (e.g. vertical patient/age label bar) strictly within <12% edge
    const isMetadataStrip =
      inOuterMargin &&
      !isUniformBorder &&
      ((textDarkCount / count >= 0.42 && (textDarkCount + brightTextCount) / count >= 0.76) ||
        (meanL < 165 && iqrSpread > 120 && textDarkCount / count >= 0.35));

    // Washed-out solid light-gray separator band following a metadata strip
    const isBrightSeparator =
      inOuterMargin &&
      !isUniformBorder &&
      meanL >= 182 &&
      p10 >= 145 &&
      iqrSpread <= 65;

    return { isUniformBorder, isMetadataStrip, isBrightSeparator };
  };

  const rowStep = Math.max(1, Math.floor(w / 120));
  const rowSamples = Math.ceil(w / rowStep);
  const maxStripY = Math.floor(h * 0.12);
  const maxStripX = Math.floor(w * 0.12);

  const inspectRow = (y: number, inOuter: boolean) =>
    analyzeLine(rowSamples, (i) => (y * w + Math.min(w - 1, i * rowStep)) * 4, inOuter);

  const inspectCol = (x: number, topY: number, botY: number, inOuter: boolean) => {
    const span = Math.max(1, botY - topY);
    const colStep = Math.max(1, Math.floor(span / 100));
    const colSamples = Math.ceil((span + 1) / colStep);
    return analyzeLine(
      colSamples,
      (i) => (Math.min(botY, topY + i * colStep) * w + x) * 4,
      inOuter
    );
  };

  const scanEdge = (
    maxUniformLimit: number,
    maxStripLimit: number,
    inspectAt: (pos: number, inOuter: boolean) => {
      isUniformBorder: boolean;
      isMetadataStrip: boolean;
      isBrightSeparator: boolean;
    }
  ): number => {
    let pos = 0;
    let sawStrip = false;
    while (pos < maxUniformLimit) {
      const inOuter = pos < maxStripLimit;
      const info = inspectAt(pos, inOuter);
      if (info.isUniformBorder) {
        pos++;
        continue;
      }
      if (inOuter && (info.isMetadataStrip || info.isBrightSeparator)) {
        sawStrip = true;
        pos++;
        continue;
      }
      // Bridge a 1..3px transition seam between a dark metadata strip and a bright separator band
      if (inOuter && sawStrip) {
        let bridged = false;
        for (let look = 1; look <= 3 && pos + look < maxStripLimit; look++) {
          const nextInfo = inspectAt(pos + look, true);
          if (nextInfo.isBrightSeparator || nextInfo.isMetadataStrip || nextInfo.isUniformBorder) {
            pos += look + 1;
            bridged = true;
            break;
          }
        }
        if (bridged) continue;
      }
      break;
    }
    return pos;
  };

  const topSteps = scanEdge(Math.floor(h * 0.42), maxStripY, (d, inOuter) => inspectRow(d, inOuter));
  const botSteps = scanEdge(
    Math.floor(h * 0.42),
    maxStripY,
    (d, inOuter) => inspectRow(h - 1 - d, inOuter)
  );

  let top = topSteps;
  let bottom = Math.max(top + 40, h - 1 - botSteps);
  if (bottom >= h) bottom = h - 1;

  const leftSteps = scanEdge(Math.floor(w * 0.35), maxStripX, (d, inOuter) =>
    inspectCol(d, top, bottom, inOuter)
  );
  const rightSteps = scanEdge(Math.floor(w * 0.35), maxStripX, (d, inOuter) =>
    inspectCol(w - 1 - d, top, bottom, inOuter)
  );

  let left = leftSteps;
  let right = Math.max(left + 40, w - 1 - rightSteps);
  if (right >= w) right = w - 1;

  // Tight safety margin: min(2px, 0.25%) so no dark frame remains on letterboxed exams
  const padX = Math.min(2, Math.round(w * 0.0025));
  const padY = Math.min(2, Math.round(h * 0.0025));
  left = Math.max(0, left - padX);
  right = Math.min(w - 1, right + padX);
  top = Math.max(0, top - padY);
  bottom = Math.min(h - 1, bottom + padY);

  // Guard: never crop inside the central dental ROI
  if (right - left + 1 < Math.max(32, Math.floor(w * 0.45))) {
    left = 0;
    right = w - 1;
  }
  if (bottom - top + 1 < Math.max(32, Math.floor(h * 0.35))) {
    top = 0;
    bottom = h - 1;
  }

  const cropW = (right - left + 1) / w;
  const cropH = (bottom - top + 1) / h;

  if (cropW >= 0.985 && cropH >= 0.985) {
    return { left: 0, top: 0, right: w - 1, bottom: h - 1, wasCropped: false };
  }

  return { left, top, right, bottom, wasCropped: true };
}

/**
 * Converts RGBA pixels in-place to ITU-R BT.601 luminance grayscale (0.299R + 0.587G + 0.114B),
 * eliminating cyan/green scanner color casts while preserving alpha.
 */
export function convertToLuminanceGrayscale(
  data: Uint8ClampedArray,
  w: number,
  h: number
): void {
  const total = w * h;
  if (total <= 0 || data.length < total * 4) return;
  for (let i = 0; i < total; i++) {
    const idx = i * 4;
    const lum = Math.round(0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]);
    const clamped = lum < 0 ? 0 : lum > 255 ? 255 : lum;
    data[idx] = clamped;
    data[idx + 1] = clamped;
    data[idx + 2] = clamped;
  }
}

/**
 * Row-wise smooth luminance normalization (Wallis-inspired band equalizer) targeting
 * severe horizontal exposure bands (e.g. mandibular dark attenuation bands) while
 * leaving uniform radiographs intact.
 */
export function applyWallisBandNormalization(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  options?: { strength?: number; minGain?: number; maxGain?: number }
): void {
  if (w < 16 || h < 16 || data.length < w * h * 4) return;
  const strength = options?.strength ?? 0.78;
  const minGain = options?.minGain ?? 0.82;
  const maxGain = options?.maxGain ?? 1.75;

  const rowMeans = new Float32Array(h);
  const colStep = Math.max(1, Math.floor(w / 180));
  let validRowsSum = 0;
  let validRowsCount = 0;

  for (let y = 0; y < h; y++) {
    let fgSum = 0;
    let fgCount = 0;
    let allSum = 0;
    let allCount = 0;
    const rowOff = y * w;
    for (let x = 0; x < w; x += colStep) {
      const idx = (rowOff + x) * 4;
      const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      allSum += lum;
      allCount++;
      if (lum > 14) {
        fgSum += lum;
        fgCount++;
      }
    }
    const mean = fgCount >= Math.max(4, allCount * 0.15) ? fgSum / fgCount : allSum / Math.max(1, allCount);
    rowMeans[y] = mean;
    if (mean > 18) {
      validRowsSum += mean;
      validRowsCount++;
    }
  }

  if (validRowsCount < 4) return;
  const globalMean = validRowsSum / validRowsCount;

  const smooth1D = (src: Float32Array, radius: number): Float32Array => {
    const out = new Float32Array(src.length);
    const prefix = new Float64Array(src.length + 1);
    for (let i = 0; i < src.length; i++) {
      prefix[i + 1] = prefix[i] + src[i];
    }
    for (let i = 0; i < src.length; i++) {
      const a = Math.max(0, i - radius);
      const b = Math.min(src.length - 1, i + radius);
      out[i] = (prefix[b + 1] - prefix[a]) / (b - a + 1);
    }
    return out;
  };

  const localCurve = smooth1D(rowMeans, Math.max(2, Math.round(h * 0.008)));
  const envCurve = smooth1D(rowMeans, Math.max(16, Math.round(h * 0.22)));

  for (let y = 0; y < h; y++) {
    const localM = localCurve[y];
    const envM = envCurve[y];
    if (localM <= 14) continue;

    const targetM = envM * 0.75 + globalMean * 0.25;
    const ratio = targetM / localM;
    // Only engage strongly when row deviates noticeably from surrounding vertical envelope
    const deviation = Math.abs(1 - ratio);
    if (deviation < 0.06) continue;

    const boundedGain = Math.max(minGain, Math.min(maxGain, ratio));
    const effectiveGain = 1 + (boundedGain - 1) * strength;
    const rowOff = y * w;

    for (let x = 0; x < w; x++) {
      const idx = (rowOff + x) * 4;
      const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      if (lum <= 8) continue;
      // Smooth ramp near pure black so borders/airways stay clean
      const darkRamp = lum < 22 ? (lum - 8) / 14 : 1;
      const pxGain = 1 + (effectiveGain - 1) * darkRamp;
      data[idx] = Math.max(0, Math.min(255, Math.round(data[idx] * pxGain)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(data[idx + 1] * pxGain)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(data[idx + 2] * pxGain)));
    }
  }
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
  clipLimit = 1.8,
  blend = 0.68,
  forceGrayscale = true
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

      if (forceGrayscale || rawLum < 1) {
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
