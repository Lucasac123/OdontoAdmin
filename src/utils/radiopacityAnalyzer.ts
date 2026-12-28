export type RootMaterialProfile = 'none' | 'thin_canal' | 'wide_metallic';

export interface ToothRadiopacitySignal {
  toothNumber: number;
  box2d: [number, number, number, number];
  crownPeakLum: number;
  crownHighRadiopacityPct: number;
  rootCanalRadiopacityPct: number;
  apicalDarknessRatio: number;
  hasBrightCrownRestoration: boolean;
  hasRadiopaqueRootMaterial: boolean;
  hasApicalDarkness: boolean;
  rootBrightWidthRatio: number;
  rootBrightVerticalCoverage: number;
  rootMaterialProfile: RootMaterialProfile;
  isEruptedVerticalMolar: boolean;
}

export interface RadiopaqueBlobHint {
  box2d: [number, number, number, number];
  peakLum: number;
  areaPct: number;
  arch: 'upper' | 'lower';
}

export interface ArchRadiopacityAnalysis {
  archP50: number;
  archP94: number;
  archP97: number;
  toothSignals: ToothRadiopacitySignal[];
  globalBrightBlobs: RadiopaqueBlobHint[];
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function percentileFromHist(hist: Uint32Array, total: number, q: number): number {
  if (total <= 0) return 0;
  const target = Math.max(1, Math.ceil(total * q));
  let acc = 0;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= target) return i;
  }
  return 255;
}

function computeRegionStats(
  lums: Uint8Array,
  w: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): { mean: number; p50: number; p98: number; hist: Uint32Array; count: number } {
  const hist = new Uint32Array(256);
  let sum = 0;
  let count = 0;
  for (let y = y1; y <= y2; y++) {
    const rowOff = y * w;
    for (let x = x1; x <= x2; x++) {
      const v = lums[rowOff + x];
      hist[v]++;
      sum += v;
      count++;
    }
  }
  if (count === 0) {
    return { mean: 0, p50: 0, p98: 0, hist, count: 0 };
  }
  return {
    mean: sum / count,
    p50: percentileFromHist(hist, count, 0.5),
    p98: percentileFromHist(hist, count, 0.98),
    hist,
    count,
  };
}

/**
 * Pure pixel-buffer physics analyzer for panoramic dental radiographs.
 * Measures coronal radiopacity (restorations/crowns), central root-canal radiopacity
 * (gutta-percha / posts / implants), and apical radiolucency ratios without API calls.
 */
export function analyzeDentalArchRadiopacity(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  teeth: { toothNumber: number; box2d: [number, number, number, number] }[],
  occY = 500
): ArchRadiopacityAnalysis {
  if (w < 32 || h < 32 || rgba.length < w * h * 4) {
    return { archP50: 0, archP94: 0, archP97: 0, toothSignals: [], globalBrightBlobs: [] };
  }

  const totalPx = w * h;
  const lums = new Uint8Array(totalPx);
  for (let i = 0; i < totalPx; i++) {
    const idx = i * 4;
    const lum = Math.round(0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2]);
    lums[i] = clamp(lum, 0, 255);
  }

  // Central arch luminance histogram (excludes black borders, orbits, and mandible lower margin)
  const archX1 = Math.floor(w * 0.1);
  const archX2 = Math.min(w - 1, Math.ceil(w * 0.9));
  const archY1 = Math.floor(h * 0.24);
  const archY2 = Math.min(h - 1, Math.ceil(h * 0.82));
  const archHist = new Uint32Array(256);
  let archCount = 0;

  for (let y = archY1; y <= archY2; y++) {
    const rowOff = y * w;
    for (let x = archX1; x <= archX2; x++) {
      const v = lums[rowOff + x];
      if (v <= 8) continue;
      archHist[v]++;
      archCount++;
    }
  }

  const archP50 = percentileFromHist(archHist, archCount, 0.5);
  const archP93 = percentileFromHist(archHist, archCount, 0.93);
  const archP94 = percentileFromHist(archHist, archCount, 0.94);
  const archP96 = percentileFromHist(archHist, archCount, 0.96);
  const archP97 = percentileFromHist(archHist, archCount, 0.97);
  const archP95 = Math.round((archP94 + archP97) / 2);

  const toothSignals: ToothRadiopacitySignal[] = [];

  const toothHeightsNorm = teeth
    .map((t) => Math.max(10, t.box2d[2] - t.box2d[0]))
    .sort((a, b) => a - b);
  const medianToothHeightNorm =
    toothHeightsNorm.length > 0
      ? toothHeightsNorm[Math.floor(toothHeightsNorm.length / 2)]
      : 160;

  for (const tooth of teeth) {
    const [ny1, nx1, ny2, nx2] = tooth.box2d;
    // Skip malformed/sliver boxes that do not span crown-to-apex
    if (ny2 - ny1 < 95 || nx2 - nx1 < 18) continue;
    const px1 = clamp(Math.floor((nx1 / 1000) * w), 0, w - 2);
    const px2 = clamp(Math.ceil((nx2 / 1000) * w), px1 + 1, w - 1);
    const py1 = clamp(Math.floor((ny1 / 1000) * h), 0, h - 2);
    const py2 = clamp(Math.ceil((ny2 / 1000) * h), py1 + 1, h - 1);
    const bw = px2 - px1 + 1;
    const bh = py2 - py1 + 1;
    if (bw < 3 || bh < 4) continue;

    const wholeStats = computeRegionStats(lums, w, px1, py1, px2, py2);
    const q = Math.floor(tooth.toothNumber / 10);
    const pos = tooth.toothNumber % 10;
    const isUpper = q === 1 || q === 2 || q === 5 || q === 6;

    // Split coronal 55% vs radicular 45% + apical 22%
    const crownH = Math.max(2, Math.round(bh * 0.55));
    const apexH = Math.max(2, Math.round(bh * 0.22));
    const crownY1 = isUpper ? Math.max(py1, py2 - crownH + 1) : py1;
    const crownY2 = isUpper ? py2 : Math.min(py2, py1 + crownH - 1);

    const rootY1 = isUpper ? py1 : Math.min(py2, crownY2 + 1);
    const rootY2 = isUpper ? Math.max(py1, crownY1 - 1) : py2;

    const apexY1 = isUpper ? py1 : Math.max(py1, py2 - apexH + 1);
    const apexY2 = isUpper ? Math.min(py2, py1 + apexH - 1) : py2;

    // Central 50% width focuses strictly on the pulp chamber / root canal path
    const rootMarginX = Math.floor(bw * 0.25);
    const rootX1 = clamp(px1 + rootMarginX, px1, px2);
    const rootX2 = clamp(px2 - rootMarginX, rootX1, px2);

    const crownStats = computeRegionStats(lums, w, px1, crownY1, px2, crownY2);
    const rootStats = computeRegionStats(lums, w, rootX1, rootY1, rootX2, rootY2);
    const apexStats = computeRegionStats(lums, w, rootX1, apexY1, rootX2, apexY2);

    const localBaseLum = Math.min(wholeStats.p50, archP50 + 30);
    // Physical metal/amalgam/gutta-percha radiopacity sits far above normal enamel (typically >=210/255)
    // and jumps sharply above the tooth's own dentin median (p98 - p50 >= 54).
    // Cap the high-percentile (archP95..97) floor at 236..240 so patients with many real metal
    // crowns/implants (where archP97 itself reaches ~245) do not push the threshold above 255.
    const crownThresh = Math.min(252, Math.max(206, Math.min(238, archP96 + 14), localBaseLum + 62));
    let crownBrightCount = 0;
    for (let y = crownY1; y <= crownY2; y++) {
      const rowOff = y * w;
      for (let x = px1; x <= px2; x++) {
        if (lums[rowOff + x] >= crownThresh) crownBrightCount++;
      }
    }
    const crownHighRadiopacityPct =
      crownStats.count > 0 ? Number((crownBrightCount / crownStats.count).toFixed(4)) : 0;

    const rootThresh = Math.min(252, Math.max(202, Math.min(236, archP95 + 14), localBaseLum + 58));
    const metallicThresh = Math.min(253, Math.max(218, Math.min(240, archP97 + 14), localBaseLum + 72));
    let rootBrightCount = 0;
    for (let y = rootY1; y <= rootY2; y++) {
      const rowOff = y * w;
      for (let x = rootX1; x <= rootX2; x++) {
        if (lums[rowOff + x] >= rootThresh) rootBrightCount++;
      }
    }
    const rootCanalRadiopacityPct =
      rootStats.count > 0 ? Number((rootBrightCount / rootStats.count).toFixed(4)) : 0;

    // Measure bright horizontal span across FULL tooth width to separate thin endodontic canals from wide titanium implants
    const rowWidthFracs: number[] = [];
    const metallicRowWidthFracs: number[] = [];
    const totalRootRows = Math.max(1, rootY2 - rootY1 + 1);
    for (let y = rootY1; y <= rootY2; y++) {
      const rowOff = y * w;
      let rowBright = 0;
      let rowMetallic = 0;
      for (let x = px1; x <= px2; x++) {
        const lv = lums[rowOff + x];
        if (lv >= rootThresh) rowBright++;
        if (lv >= metallicThresh) rowMetallic++;
      }
      if (rowBright > 0) {
        rowWidthFracs.push(rowBright / bw);
      }
      if (rowMetallic > 0) {
        metallicRowWidthFracs.push(rowMetallic / bw);
      }
    }
    rowWidthFracs.sort((a, b) => a - b);
    metallicRowWidthFracs.sort((a, b) => a - b);
    const rootBrightWidthRatio =
      rowWidthFracs.length > 0
        ? Number(rowWidthFracs[Math.floor(rowWidthFracs.length / 2)].toFixed(3))
        : 0;
    const rootBrightVerticalCoverage = Number(
      (rowWidthFracs.length / totalRootRows).toFixed(3)
    );
    const metallicWidthRatio =
      metallicRowWidthFracs.length > 0
        ? metallicRowWidthFracs[Math.floor(metallicRowWidthFracs.length / 2)]
        : 0;
    const metallicVerticalCoverage = metallicRowWidthFracs.length / totalRootRows;

    const refBoneLum = Math.max(40, wholeStats.p50, archP50);
    const apicalDarknessRatio = Number((apexStats.mean / refBoneLum).toFixed(3));

    const crownContrastJump = crownStats.p98 - crownStats.p50;
    const rootContrastJump = rootStats.p98 - rootStats.p50;
    const rootArchJump = rootStats.p98 - archP50;
    // Cervical spine ghost shadows superimpose softly over anterior incisors (pos 1..2)
    const isSpineZone = pos <= 2;

    // A full metallic crown or wide titanium implant can fill >50% of the sampled box,
    // raising local p50 to metallic levels (so p98 - p50 ~ 0). Detect both sharp partial
    // radiopacities (p98 - p50) and full-coverage metallic blocks (p50 far above archP50).
    const isFullCoverageBrightCrown =
      crownStats.p50 >= Math.max(210, Math.min(235, archP96 + 10)) &&
      crownStats.p50 - archP50 >= (isSpineZone ? 90 : 75);
    const isFullCoverageBrightRoot =
      rootStats.p50 >= Math.max(214, Math.min(235, archP96 + 10)) &&
      rootStats.p50 - archP50 >= (isSpineZone ? 95 : 75);

    const hasBrightCrownRestoration =
      crownHighRadiopacityPct >= 0.055 &&
      crownStats.p98 >= Math.max(212, Math.min(238, archP95 + 18), archP50 + 68) &&
      (crownContrastJump >= (isSpineZone ? 68 : 54) || isFullCoverageBrightCrown);

    const hasRadiopaqueRootMaterial =
      rootCanalRadiopacityPct >= 0.075 &&
      rootStats.p98 >= Math.max(isSpineZone ? 224 : 206, Math.min(236, archP95 + 16), archP50 + 62) &&
      (rootContrastJump >= (isSpineZone ? 72 : 52) || isFullCoverageBrightRoot);

    let rootMaterialProfile: RootMaterialProfile = 'none';
    if (hasRadiopaqueRootMaterial) {
      if (
        metallicWidthRatio >= 0.48 &&
        metallicVerticalCoverage >= 0.45 &&
        rootStats.p98 >= Math.max(222, Math.min(240, archP97 + 14), archP50 + 75) &&
        (!isSpineZone || rootArchJump >= 105)
      ) {
        rootMaterialProfile = 'wide_metallic';
      } else if (rootBrightWidthRatio > 0 && rootBrightWidthRatio <= 0.44 && rootArchJump >= 62) {
        rootMaterialProfile = 'thin_canal';
      }
    }

    const hasApicalDarkness = apexStats.count > 0 && apicalDarknessRatio <= 0.62;

    const normW = Math.max(1, nx2 - nx1);
    const normH = Math.max(1, ny2 - ny1);
    const coronalEdgeDist = isUpper ? Math.abs(ny2 - occY) : Math.abs(ny1 - occY);
    const isEruptedVerticalMolar =
      pos >= 6 &&
      normW / normH < 1.05 &&
      coronalEdgeDist <= Math.max(85, medianToothHeightNorm * 0.65);

    toothSignals.push({
      toothNumber: tooth.toothNumber,
      box2d: tooth.box2d,
      crownPeakLum: crownStats.p98,
      crownHighRadiopacityPct,
      rootCanalRadiopacityPct,
      apicalDarknessRatio,
      hasBrightCrownRestoration,
      hasRadiopaqueRootMaterial,
      hasApicalDarkness,
      rootBrightWidthRatio,
      rootBrightVerticalCoverage,
      rootMaterialProfile,
      isEruptedVerticalMolar,
    });
  }

  // Lightweight downsampled connected-component bright-blob scan inside the central arch
  const dsW = Math.min(200, w);
  const dsH = Math.min(100, h);
  const stepX = w / dsW;
  const stepY = h / dsH;
  const brightGrid = new Uint8Array(dsW * dsH);
  const dsLum = new Uint8Array(dsW * dsH);
  const blobThresh = Math.min(254, Math.max(archP96, archP50 + 62));

  const gxStart = Math.floor(dsW * 0.1);
  const gxEnd = Math.min(dsW - 1, Math.ceil(dsW * 0.9));
  const gyStart = Math.floor(dsH * 0.24);
  const gyEnd = Math.min(dsH - 1, Math.ceil(dsH * 0.82));

  for (let gy = gyStart; gy <= gyEnd; gy++) {
    const sy = Math.min(h - 1, Math.floor((gy + 0.5) * stepY));
    for (let gx = gxStart; gx <= gxEnd; gx++) {
      const sx = Math.min(w - 1, Math.floor((gx + 0.5) * stepX));
      const v = lums[sy * w + sx];
      const idx = gy * dsW + gx;
      dsLum[idx] = v;
      if (v >= blobThresh) brightGrid[idx] = 1;
    }
  }

  const visited = new Uint8Array(dsW * dsH);
  const rawBlobs: RadiopaqueBlobHint[] = [];
  const queue = new Int32Array(dsW * dsH);
  const archArea = Math.max(1, (gxEnd - gxStart + 1) * (gyEnd - gyStart + 1));

  for (let gy = gyStart; gy <= gyEnd; gy++) {
    for (let gx = gxStart; gx <= gxEnd; gx++) {
      const startIdx = gy * dsW + gx;
      if (!brightGrid[startIdx] || visited[startIdx]) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = startIdx;
      visited[startIdx] = 1;

      let minX = gx;
      let maxX = gx;
      let minY = gy;
      let maxY = gy;
      let peakLum = 0;
      let count = 0;

      while (head < tail) {
        const cur = queue[head++];
        const cy = Math.floor(cur / dsW);
        const cx = cur - cy * dsW;
        count++;
        if (dsLum[cur] > peakLum) peakLum = dsLum[cur];
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        const neighbors = [
          cx > gxStart ? cur - 1 : -1,
          cx < gxEnd ? cur + 1 : -1,
          cy > gyStart ? cur - dsW : -1,
          cy < gyEnd ? cur + dsW : -1,
        ];
        for (const n of neighbors) {
          if (n >= 0 && brightGrid[n] && !visited[n]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
      }

      if (count < 4 || count > archArea * 0.08) continue;
      const box2d: [number, number, number, number] = [
        Math.max(0, Math.min(1000, Math.round((minY / dsH) * 1000))),
        Math.max(0, Math.min(1000, Math.round((minX / dsW) * 1000))),
        Math.max(0, Math.min(1000, Math.round(((maxY + 1) / dsH) * 1000))),
        Math.max(0, Math.min(1000, Math.round(((maxX + 1) / dsW) * 1000))),
      ];
      const boxW = box2d[3] - box2d[1];
      const boxH = box2d[2] - box2d[0];
      if (boxW < 8 || boxH < 8 || boxW > 180 || boxH > 320) continue;

      const centerY = (box2d[0] + box2d[2]) / 2;
      rawBlobs.push({
        box2d,
        peakLum,
        areaPct: Number(((count / archArea) * 100).toFixed(2)),
        arch: centerY <= occY ? 'upper' : 'lower',
      });
    }
  }

  const globalBrightBlobs = rawBlobs
    .sort((a, b) => b.areaPct * b.peakLum - a.areaPct * a.peakLum)
    .slice(0, 16);

  return {
    archP50,
    archP94,
    archP97,
    toothSignals,
    globalBrightBlobs,
  };
}

/**
 * Browser Canvas wrapper around `analyzeDentalArchRadiopacity`.
 * Gracefully returns null in Node/SSR or when decoding fails.
 */
export async function analyzeRadiopacityFromDataUrl(
  dataUrl: string,
  teeth: { toothNumber: number; box2d: [number, number, number, number] }[],
  occY = 500
): Promise<ArchRadiopacityAnalysis | null> {
  if (
    typeof document === 'undefined' ||
    !dataUrl ||
    !dataUrl.startsWith('data:image/')
  ) {
    return null;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const natW = img.naturalWidth || img.width;
        const natH = img.naturalHeight || img.height;
        if (natW < 32 || natH < 32) {
          resolve(null);
          return;
        }
        const scale = Math.min(1, 800 / Math.max(natW, natH));
        const w = Math.max(32, Math.round(natW * scale));
        const h = Math.max(32, Math.round(natH * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const imgData = ctx.getImageData(0, 0, w, h);
        resolve(analyzeDentalArchRadiopacity(imgData.data, w, h, teeth, occY));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}
