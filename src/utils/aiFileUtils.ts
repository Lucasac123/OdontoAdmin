import * as THREE from 'three';
import { STLLoader } from 'three-stdlib';
import daikon from 'daikon';

export interface CompressedImageResult {
  dataUrl: string;
  base64: string;
  mimeType: 'image/jpeg';
  sizeBytes: number;
  width: number;
  height: number;
}

export interface StlAnalysisResult {
  geometry: THREE.BufferGeometry;
  base64: string;
  metadataSummary: string;
  triangleCount: number;
  dimensionsMm: { x: number; y: number; z: number };
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Não foi possível decodificar a imagem selecionada.'));
    img.src = src;
  });
}

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Falha ao ler arquivo local.'));
    reader.readAsDataURL(file);
  });
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return window.btoa(binary);
}

/**
 * Compresses and scales an image file so it fits comfortably under Vercel's 4.5 MB payload limit
 * while keeping crisp diagnostic detail for dental radiographs and clinical photos.
 */
export async function compressImageForAI(
  file: File | Blob,
  maxDim = 2048,
  quality = 0.9
): Promise<CompressedImageResult> {
  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImageElement(rawDataUrl);

  let targetW = img.naturalWidth || img.width;
  let targetH = img.naturalHeight || img.height;

  if (targetW > maxDim || targetH > maxDim) {
    const scale = maxDim / Math.max(targetW, targetH);
    targetW = Math.max(1, Math.round(targetW * scale));
    targetH = Math.max(1, Math.round(targetH * scale));
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Contexto 2D indisponível para otimizar a imagem.');
  }

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  let currentQuality = quality;
  let dataUrl = canvas.toDataURL('image/jpeg', currentQuality);

  // Ensure compressed base64 stays well below 2.5 MB
  while (dataUrl.length > 3_200_000 && currentQuality > 0.45) {
    currentQuality -= 0.1;
    dataUrl = canvas.toDataURL('image/jpeg', currentQuality);
  }

  const base64 = dataUrl.split(',')[1] || '';
  const sizeBytes = Math.ceil((base64.length * 3) / 4);

  return {
    dataUrl,
    base64,
    mimeType: 'image/jpeg',
    sizeBytes,
    width: targetW,
    height: targetH,
  };
}

/**
 * Generates a lightweight thumbnail (~10-20 KB) safe for Firestore / localStorage session history.
 */
export async function createThumbnailDataUrl(
  dataUrl: string,
  maxDim = 220,
  quality = 0.65
): Promise<string | null> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
  try {
    const img = await loadImageElement(dataUrl);
    let targetW = img.naturalWidth || img.width;
    let targetH = img.naturalHeight || img.height;
    if (targetW > maxDim || targetH > maxDim) {
      const scale = maxDim / Math.max(targetW, targetH);
      targetW = Math.max(1, Math.round(targetW * scale));
      targetH = Math.max(1, Math.round(targetH * scale));
    }
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, targetW, targetH);
    return canvas.toDataURL('image/jpeg', quality);
  } catch {
    return null;
  }
}

/**
 * Converts a single-frame DICOM (.dcm) buffer to a normalized JPEG image suitable for Gemini Vision.
 */
export async function parseDicomToJpeg(
  arrayBuffer: ArrayBuffer
): Promise<CompressedImageResult> {
  const dataView = new DataView(arrayBuffer);
  // @ts-ignore - daikon types may be partial
  const dcmImage = daikon.Series.parseImage(dataView);
  if (!dcmImage) {
    throw new Error('Não foi possível extrair os pixels deste arquivo DICOM.');
  }

  const cols = dcmImage.getCols();
  const rows = dcmImage.getRows();
  const rawPixels = dcmImage.getInterpretedData();

  if (!cols || !rows || !rawPixels || rawPixels.length === 0) {
    throw new Error('Arquivo DICOM sem matriz de imagem válida.');
  }

  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < rawPixels.length; i++) {
    const v = rawPixels[i];
    if (v < min) min = v;
    if (v > max) max = v;
  }

  const range = max - min || 1;
  const canvas = document.createElement('canvas');
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Contexto 2D indisponível para renderizar DICOM.');
  }

  const canvasImg = ctx.createImageData(cols, rows);
  for (let i = 0; i < rawPixels.length; i++) {
    const val = Math.max(0, Math.min(255, Math.round(((rawPixels[i] - min) / range) * 255)));
    const idx = i * 4;
    canvasImg.data[idx] = val;
    canvasImg.data[idx + 1] = val;
    canvasImg.data[idx + 2] = val;
    canvasImg.data[idx + 3] = 255;
  }
  ctx.putImageData(canvasImg, 0, 0);

  const blob: Blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Falha ao converter DICOM para JPEG.'))),
      'image/jpeg',
      0.88
    );
  });

  return compressImageForAI(blob, 2048, 0.9);
}

/**
 * Parses an STL 3D mesh and extracts geometric dimensions so Gemini can analyze it
 * without sending unsupported binary application/sla inlineData.
 */
export function analyzeStlBuffer(arrayBuffer: ArrayBuffer, fileName = 'modelo.stl'): StlAnalysisResult {
  const loader = new STLLoader();
  const geom = loader.parse(arrayBuffer);
  geom.computeVertexNormals();
  geom.computeBoundingBox();

  const box = geom.boundingBox;
  const size = new THREE.Vector3();
  if (box) {
    box.getSize(size);
  }
  geom.center();

  const posAttr = geom.getAttribute('position');
  const vertexCount = posAttr ? posAttr.count : 0;
  const triangleCount = geom.index ? Math.floor(geom.index.count / 3) : Math.floor(vertexCount / 3);

  const dimensionsMm = {
    x: Number(size.x.toFixed(2)),
    y: Number(size.y.toFixed(2)),
    z: Number(size.z.toFixed(2)),
  };

  const metadataSummary =
    `Arquivo 3D STL "${fileName}": ` +
    `${triangleCount.toLocaleString('pt-BR')} triângulos, ` +
    `${vertexCount.toLocaleString('pt-BR')} vértices, ` +
    `dimensões do bounding box = ${dimensionsMm.x} x ${dimensionsMm.y} x ${dimensionsMm.z} mm.`;

  return {
    geometry: geom,
    base64: arrayBufferToBase64(arrayBuffer),
    metadataSummary,
    triangleCount,
    dimensionsMm,
  };
}

export interface CropRectNormalized {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LetterboxCropResult {
  base64: string;
  segBase64: string;
  highResSegBase64: string;
  dataUrl: string;
  cropRect: CropRectNormalized;
  wasCropped: boolean;
}

function buildScaledJpegBase64(
  sourceCanvas: HTMLCanvasElement,
  maxDim: number,
  quality: number
): string {
  const sw = sourceCanvas.width;
  const sh = sourceCanvas.height;
  let tw = sw;
  let th = sh;
  if (tw > maxDim || th > maxDim) {
    const scale = maxDim / Math.max(tw, th);
    tw = Math.max(1, Math.round(tw * scale));
    th = Math.max(1, Math.round(th * scale));
  }
  const c = document.createElement('canvas');
  c.width = tw;
  c.height = th;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(sourceCanvas, 0, 0, tw, th);
  const url = c.toDataURL('image/jpeg', quality);
  return url.split(',')[1] || '';
}

/**
 * Detects uniform dark/black letterbox bars around radiographs and crops to the active imaging region
 * so Gemini segmentation focuses maximum resolution on the dental arches.
 */
export async function detectAndCropLetterbox(
  dataUrl: string,
  fallbackBase64 = ''
): Promise<LetterboxCropResult> {
  const defaultCrop: CropRectNormalized = { x: 0, y: 0, w: 1, h: 1 };
  const cleanFallback = fallbackBase64 || (dataUrl.includes(',') ? dataUrl.split(',')[1] : '');

  const defaultResult = (cropped = false): LetterboxCropResult => ({
    base64: cleanFallback,
    segBase64: cleanFallback,
    highResSegBase64: cleanFallback,
    dataUrl,
    cropRect: defaultCrop,
    wasCropped: cropped,
  });

  if (typeof document === 'undefined' || !dataUrl || !dataUrl.startsWith('data:image/')) {
    return defaultResult();
  }

  try {
    const img = await loadImageElement(dataUrl);
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (w < 64 || h < 64) {
      return defaultResult();
    }

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return defaultResult();
    }

    ctx.drawImage(img, 0, 0, w, h);
    const pixels = ctx.getImageData(0, 0, w, h).data;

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
      const segBase64 = buildScaledJpegBase64(canvas, 1536, 0.88) || cleanFallback;
      const highResSegBase64 = buildScaledJpegBase64(canvas, 1920, 0.90) || segBase64;
      return {
        base64: cleanFallback,
        segBase64,
        highResSegBase64,
        dataUrl,
        cropRect: defaultCrop,
        wasCropped: false,
      };
    }

    const cw = Math.max(32, right - left + 1);
    const ch = Math.max(32, bottom - top + 1);
    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = cw;
    cropCanvas.height = ch;
    const cropCtx = cropCanvas.getContext('2d');
    if (!cropCtx) {
      return defaultResult();
    }

    cropCtx.drawImage(canvas, left, top, cw, ch, 0, 0, cw, ch);
    const croppedDataUrl = cropCanvas.toDataURL('image/jpeg', 0.92);
    const croppedBase64 = croppedDataUrl.split(',')[1] || cleanFallback;
    const segBase64 = buildScaledJpegBase64(cropCanvas, 1536, 0.88) || croppedBase64;
    const highResSegBase64 = buildScaledJpegBase64(cropCanvas, 1920, 0.90) || segBase64;

    return {
      base64: croppedBase64,
      segBase64,
      highResSegBase64,
      dataUrl: croppedDataUrl,
      cropRect: {
        x: left / w,
        y: top / h,
        w: cw / w,
        h: ch / h,
      },
      wasCropped: true,
    };
  } catch {
    return defaultResult();
  }
}

export function remapBoxFromCrop(
  box2d: [number, number, number, number],
  cropRect: CropRectNormalized
): [number, number, number, number] {
  const clamp = (v: number) => Math.max(0, Math.min(1000, Math.round(v)));
  const y1 = clamp(cropRect.y * 1000 + (box2d[0] / 1000) * (cropRect.h * 1000));
  const x1 = clamp(cropRect.x * 1000 + (box2d[1] / 1000) * (cropRect.w * 1000));
  const y2 = clamp(cropRect.y * 1000 + (box2d[2] / 1000) * (cropRect.h * 1000));
  const x2 = clamp(cropRect.x * 1000 + (box2d[3] / 1000) * (cropRect.w * 1000));
  return [
    Math.min(y1, y2),
    Math.min(x1, x2),
    Math.max(y1, y2),
    Math.max(x1, x2),
  ];
}

/**
 * Applies Contrast Limited Adaptive Histogram Equalization (CLAHE) in-place on a canvas.
 * Enhances local dental root, alveolar bone, and caries contrast without blowing out
 * bright metallic restorations or crowns.
 */
export function applyClaheToCanvas(
  canvas: HTMLCanvasElement,
  gridSize = 8,
  clipLimit = 2.2,
  blend = 0.72
): void {
  const w = canvas.width;
  const h = canvas.height;
  if (w < 16 || h < 16) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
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

  ctx.putImageData(imgData, 0, 0);
}

export async function cropRegionForAI(
  dataUrl: string,
  rect: CropRectNormalized,
  maxDim = 1280,
  quality = 0.88,
  options?: { enhanceClahe?: boolean }
): Promise<{ base64: string; cropRect: CropRectNormalized } | null> {
  if (typeof document === 'undefined' || !dataUrl || !dataUrl.startsWith('data:image/')) {
    return null;
  }

  try {
    const img = await loadImageElement(dataUrl);
    const imgW = img.naturalWidth || img.width;
    const imgH = img.naturalHeight || img.height;
    if (imgW < 32 || imgH < 32) return null;

    const rx = Math.max(0, Math.min(1, rect.x));
    const ry = Math.max(0, Math.min(1, rect.y));
    const rw = Math.max(0.05, Math.min(1 - rx, rect.w));
    const rh = Math.max(0.05, Math.min(1 - ry, rect.h));

    const sx = Math.max(0, Math.min(imgW - 32, Math.floor(rx * imgW)));
    const sy = Math.max(0, Math.min(imgH - 32, Math.floor(ry * imgH)));
    const sw = Math.max(32, Math.min(imgW - sx, Math.round(rw * imgW)));
    const sh = Math.max(32, Math.min(imgH - sy, Math.round(rh * imgH)));

    let tw = sw;
    let th = sh;
    if (Math.max(tw, th) > maxDim) {
      const scale = maxDim / Math.max(tw, th);
      tw = Math.max(1, Math.round(tw * scale));
      th = Math.max(1, Math.round(th * scale));
    }

    const canvas = document.createElement('canvas');
    canvas.width = tw;
    canvas.height = th;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, tw, th);
    if (options?.enhanceClahe) {
      applyClaheToCanvas(canvas, 8, 2.2, 0.7);
    }
    const croppedUrl = canvas.toDataURL('image/jpeg', quality);
    const base64 = croppedUrl.split(',')[1] || '';
    if (!base64) return null;

    return {
      base64,
      cropRect: {
        x: sx / imgW,
        y: sy / imgH,
        w: sw / imgW,
        h: sh / imgH,
      },
    };
  } catch {
    return null;
  }
}
