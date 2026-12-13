import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import daikon from 'daikon';
import {
  applyClaheToRgba,
  applyWallisBandNormalization,
  convertToLuminanceGrayscale,
  detectLetterboxBounds,
} from './imageProcessingCore';
import type {
  WorkerClaheResult,
  WorkerCropBounds,
  WorkerLetterboxResult,
} from '../workers/examImageWorker';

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

export type OptimizedImageMime = 'image/webp' | 'image/jpeg';

let cachedMainThreadWebpSupport: boolean | null = null;

/**
 * Encodes an HTMLCanvasElement as WebP when supported by the browser,
 * falling back transparently to JPEG.
 */
export function encodeCanvasOptimized(
  canvas: HTMLCanvasElement,
  quality = 0.88
): { dataUrl: string; base64: string; mimeType: OptimizedImageMime } {
  if (cachedMainThreadWebpSupport !== false) {
    try {
      const webpUrl = canvas.toDataURL('image/webp', quality);
      if (webpUrl.startsWith('data:image/webp')) {
        cachedMainThreadWebpSupport = true;
        return {
          dataUrl: webpUrl,
          base64: webpUrl.split(',')[1] || '',
          mimeType: 'image/webp',
        };
      }
      cachedMainThreadWebpSupport = false;
    } catch {
      cachedMainThreadWebpSupport = false;
    }
  }

  const jpegUrl = canvas.toDataURL('image/jpeg', quality);
  return {
    dataUrl: jpegUrl,
    base64: jpegUrl.split(',')[1] || '',
    mimeType: 'image/jpeg',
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
  highResBase64?: string;
  segBase64: string;
  highResSegBase64: string;
  triageBase64: string;
  boxesBase64: string;
  mimeType: OptimizedImageMime;
  dataUrl: string;
  cropRect: CropRectNormalized;
  cropBounds?: WorkerCropBounds;
  wasCropped: boolean;
  width: number;
  height: number;
}

export interface QuadrantCropTile {
  id: 'Q1' | 'Q2' | 'Q3' | 'Q4';
  label: string;
  base64: string;
  mimeType: OptimizedImageMime;
  affine: { x0: number; y0: number; w: number; h: number };
}

function buildScaledOptimized(
  sourceCanvas: HTMLCanvasElement,
  maxDim: number,
  quality: number,
  enhanceForAi = false
): { base64: string; dataUrl: string; mimeType: OptimizedImageMime } {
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
  if (!ctx) return { base64: '', dataUrl: '', mimeType: 'image/jpeg' };
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sourceCanvas, 0, 0, tw, th);
  if (enhanceForAi && tw >= 16 && th >= 16) {
    const imgData = ctx.getImageData(0, 0, tw, th);
    convertToLuminanceGrayscale(imgData.data, tw, th);
    applyWallisBandNormalization(imgData.data, tw, th);
    applyClaheToRgba(imgData.data, tw, th, 8, 1.8, 0.68, true);
    ctx.putImageData(imgData, 0, 0);
  }
  return encodeCanvasOptimized(c, quality);
}

let examWorkerInstance: Worker | null = null;
let examWorkerFailed = false;
let workerMsgSeq = 0;
const pendingWorkerRequests = new Map<
  number,
  { resolve: (val: any) => void; reject: (err: any) => void }
>();

function canUseExamWorker(): boolean {
  return (
    !examWorkerFailed &&
    typeof window !== 'undefined' &&
    typeof Worker !== 'undefined' &&
    typeof OffscreenCanvas !== 'undefined' &&
    typeof createImageBitmap !== 'undefined'
  );
}

function getExamWorker(): Worker | null {
  if (!canUseExamWorker()) return null;
  if (examWorkerInstance) return examWorkerInstance;
  try {
    const worker = new Worker(
      new URL('../workers/examImageWorker.ts', import.meta.url),
      { type: 'module' }
    );
    worker.onmessage = (event: MessageEvent<{ id: number; result?: any; error?: string }>) => {
      const { id, result, error } = event.data || {};
      const pending = pendingWorkerRequests.get(id);
      if (!pending) return;
      pendingWorkerRequests.delete(id);
      if (error) {
        pending.reject(new Error(error));
      } else {
        pending.resolve(result);
      }
    };
    worker.onerror = () => {
      examWorkerFailed = true;
      examWorkerInstance = null;
      for (const [, pending] of pendingWorkerRequests) {
        pending.reject(new Error('Exam image worker failed'));
      }
      pendingWorkerRequests.clear();
    };
    examWorkerInstance = worker;
    return worker;
  } catch {
    examWorkerFailed = true;
    return null;
  }
}

function runWorkerRequest<T>(
  payload: Record<string, any>,
  transfer: Transferable[] = []
): Promise<T> {
  const worker = getExamWorker();
  if (!worker) {
    return Promise.reject(new Error('Exam image worker unavailable'));
  }
  const id = ++workerMsgSeq;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      if (pendingWorkerRequests.delete(id)) {
        reject(new Error('Exam image worker timeout'));
      }
    }, 15000);
    pendingWorkerRequests.set(id, {
      resolve: (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      reject: (err) => {
        clearTimeout(timer);
        reject(err);
      },
    });
    worker.postMessage({ ...payload, id }, transfer);
  });
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const header = dataUrl.slice(0, commaIdx);
  const b64 = dataUrl.slice(commaIdx + 1);
  const mimeMatch = header.match(/data:([^;]+)/i);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binStr = window.atob(b64);
  const len = binStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

/**
 * Detects uniform dark/light letterbox bars around radiographs and crops to the active imaging region.
 * Uses OffscreenCanvas in a Web Worker when available, encoding a single optimized payload
 * (default 1280px, WebP/JPEG) without blocking the UI thread.
 */
export async function detectAndCropLetterbox(
  dataUrl: string,
  fallbackBase64 = '',
  maxDim = 1280,
  quality = 0.85
): Promise<LetterboxCropResult> {
  const defaultCrop: CropRectNormalized = { x: 0, y: 0, w: 1, h: 1 };
  const cleanFallback = fallbackBase64 || (dataUrl.includes(',') ? dataUrl.split(',')[1] : '');
  const fallbackMime: OptimizedImageMime = dataUrl.startsWith('data:image/webp')
    ? 'image/webp'
    : 'image/jpeg';

  const defaultResult = (cropped = false, width = 0, height = 0): LetterboxCropResult => ({
    base64: cleanFallback,
    segBase64: cleanFallback,
    highResSegBase64: cleanFallback,
    triageBase64: cleanFallback,
    boxesBase64: cleanFallback,
    mimeType: fallbackMime,
    dataUrl,
    cropRect: defaultCrop,
    wasCropped: cropped,
    width,
    height,
  });

  if (typeof document === 'undefined' || !dataUrl || !dataUrl.startsWith('data:image/')) {
    return defaultResult();
  }

  // Offload to Web Worker when supported
  if (canUseExamWorker()) {
    try {
      const blob = dataUrlToBlob(dataUrl);
      if (blob) {
        const workerRes = await runWorkerRequest<WorkerLetterboxResult>({
          type: 'letterbox',
          blob,
          maxDim,
          quality,
        });
        if (workerRes && workerRes.base64) {
          return {
            ...workerRes,
            dataUrl: workerRes.dataUrl || dataUrl,
          };
        }
      }
    } catch {
      // Fall back to main-thread canvas processing below
    }
  }

  try {
    const img = await loadImageElement(dataUrl);
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (w < 64 || h < 64) {
      return defaultResult(false, w, h);
    }

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return defaultResult(false, w, h);
    }

    ctx.drawImage(img, 0, 0, w, h);
    const pixels = ctx.getImageData(0, 0, w, h).data;
    const bounds = detectLetterboxBounds(pixels, w, h);

    let activeCanvas = canvas;
    let cropRect = defaultCrop;
    let cropBounds: WorkerCropBounds = {
      left: 0,
      top: 0,
      right: Math.max(0, w - 1),
      bottom: Math.max(0, h - 1),
      origWidth: w,
      origHeight: h,
    };

    if (bounds.wasCropped) {
      const cw = Math.max(32, bounds.right - bounds.left + 1);
      const ch = Math.max(32, bounds.bottom - bounds.top + 1);
      const cropCanvas = document.createElement('canvas');
      cropCanvas.width = cw;
      cropCanvas.height = ch;
      const cropCtx = cropCanvas.getContext('2d');
      if (cropCtx) {
        cropCtx.drawImage(canvas, bounds.left, bounds.top, cw, ch, 0, 0, cw, ch);
        activeCanvas = cropCanvas;
        cropRect = {
          x: bounds.left / w,
          y: bounds.top / h,
          w: cw / w,
          h: ch / h,
        };
        cropBounds = {
          left: bounds.left,
          top: bounds.top,
          right: bounds.right,
          bottom: bounds.bottom,
          origWidth: w,
          origHeight: h,
        };
      }
    }

    const encoded = buildScaledOptimized(activeCanvas, maxDim, quality, true);
    const needsHighRes = Math.max(activeCanvas.width, activeCanvas.height) > maxDim;
    const highResEncoded = needsHighRes
      ? buildScaledOptimized(activeCanvas, 1920, Math.min(0.9, quality + 0.03), true)
      : encoded;
    const displayEncoded = bounds.wasCropped
      ? buildScaledOptimized(activeCanvas, Math.max(maxDim, 1536), 0.9, false)
      : null;

    const finalBase64 = encoded.base64 || cleanFallback;
    const highResB64 = highResEncoded.base64 || finalBase64;

    return {
      base64: finalBase64,
      highResBase64: highResB64,
      segBase64: finalBase64,
      highResSegBase64: highResB64,
      triageBase64: finalBase64,
      boxesBase64: finalBase64,
      mimeType: encoded.mimeType,
      dataUrl: displayEncoded?.dataUrl || dataUrl,
      cropRect,
      cropBounds,
      wasCropped: bounds.wasCropped,
      width: activeCanvas.width,
      height: activeCanvas.height,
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
  applyClaheToRgba(imgData.data, w, h, gridSize, clipLimit, blend);
  ctx.putImageData(imgData, 0, 0);
}

/**
 * Offloads CLAHE calculation to the Web Worker when available, falling back synchronously.
 */
export async function applyClaheAsync(
  canvas: HTMLCanvasElement,
  gridSize = 8,
  clipLimit = 2.2,
  blend = 0.72
): Promise<void> {
  const w = canvas.width;
  const h = canvas.height;
  if (w < 16 || h < 16) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  if (canUseExamWorker()) {
    try {
      const imgData = ctx.getImageData(0, 0, w, h);
      const buffer = imgData.data.buffer;
      const res = await runWorkerRequest<WorkerClaheResult>(
        {
          type: 'clahe',
          width: w,
          height: h,
          buffer,
          gridSize,
          clipLimit,
          blend,
        },
        [buffer]
      );
      const updated = new ImageData(new Uint8ClampedArray(res.buffer), w, h);
      ctx.putImageData(updated, 0, 0);
      return;
    } catch {
      // Fallback to synchronous CLAHE below
    }
  }

  applyClaheToCanvas(canvas, gridSize, clipLimit, blend);
}

export async function cropRegionForAI(
  dataUrl: string,
  rect: CropRectNormalized,
  maxDim = 1280,
  quality = 0.88,
  options?: { enhanceClahe?: boolean }
): Promise<{ base64: string; mimeType: OptimizedImageMime; cropRect: CropRectNormalized } | null> {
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
      await applyClaheAsync(canvas, 8, 1.8, 0.68);
    }
    const encoded = encodeCanvasOptimized(canvas, quality);
    if (!encoded.base64) return null;

    return {
      base64: encoded.base64,
      mimeType: encoded.mimeType,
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

/**
 * Generates 4 overlapping high-resolution quadrant crops (Q1–Q4, 1024px max edge each, 10% overlap)
 * with affine mapping in full-image 0..1000 coordinate space for deep caries/periapical scanning.
 */
export async function generateQuadrantCrops(
  imageDataUrl: string,
  cropBounds?: WorkerCropBounds
): Promise<QuadrantCropTile[]> {
  if (typeof document === 'undefined' || !imageDataUrl || !imageDataUrl.startsWith('data:image/')) {
    return [];
  }

  try {
    const img = await loadImageElement(imageDataUrl);
    const imgW = img.naturalWidth || img.width;
    const imgH = img.naturalHeight || img.height;
    if (imgW < 64 || imgH < 64) return [];

    const validBounds =
      cropBounds && cropBounds.origWidth > 0 && cropBounds.origHeight > 0
        ? cropBounds
        : { left: 0, top: 0, right: imgW - 1, bottom: imgH - 1, origWidth: imgW, origHeight: imgH };

    const ax = Math.max(0, Math.min(1, validBounds.left / validBounds.origWidth));
    const ay = Math.max(0, Math.min(1, validBounds.top / validBounds.origHeight));
    const aw = Math.max(0.2, Math.min(1 - ax, (validBounds.right - validBounds.left + 1) / validBounds.origWidth));
    const ah = Math.max(0.2, Math.min(1 - ay, (validBounds.bottom - validBounds.top + 1) / validBounds.origHeight));

    const defs: {
      id: QuadrantCropTile['id'];
      label: string;
      rect: CropRectNormalized;
    }[] = [
      {
        id: 'Q1',
        label: 'Q1 — Superior Direito (18–11)',
        rect: { x: ax, y: ay, w: aw * 0.55, h: ah * 0.55 },
      },
      {
        id: 'Q2',
        label: 'Q2 — Superior Esquerdo (21–28)',
        rect: { x: ax + aw * 0.45, y: ay, w: aw * 0.55, h: ah * 0.55 },
      },
      {
        id: 'Q3',
        label: 'Q3 — Inferior Esquerdo (31–38)',
        rect: { x: ax + aw * 0.45, y: ay + ah * 0.45, w: aw * 0.55, h: ah * 0.55 },
      },
      {
        id: 'Q4',
        label: 'Q4 — Inferior Direito (48–41)',
        rect: { x: ax, y: ay + ah * 0.45, w: aw * 0.55, h: ah * 0.55 },
      },
    ];

    const out: QuadrantCropTile[] = [];
    for (const def of defs) {
      const rx = Math.max(0, Math.min(1, def.rect.x));
      const ry = Math.max(0, Math.min(1, def.rect.y));
      const rw = Math.max(0.05, Math.min(1 - rx, def.rect.w));
      const rh = Math.max(0.05, Math.min(1 - ry, def.rect.h));

      const sx = Math.max(0, Math.min(imgW - 32, Math.floor(rx * imgW)));
      const sy = Math.max(0, Math.min(imgH - 32, Math.floor(ry * imgH)));
      const sw = Math.max(32, Math.min(imgW - sx, Math.round(rw * imgW)));
      const sh = Math.max(32, Math.min(imgH - sy, Math.round(rh * imgH)));

      let tw = sw;
      let th = sh;
      const maxDim = 1024;
      if (Math.max(tw, th) > maxDim) {
        const scale = maxDim / Math.max(tw, th);
        tw = Math.max(1, Math.round(tw * scale));
        th = Math.max(1, Math.round(th * scale));
      }

      const canvas = document.createElement('canvas');
      canvas.width = tw;
      canvas.height = th;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, tw, th);

      const imgData = ctx.getImageData(0, 0, tw, th);
      convertToLuminanceGrayscale(imgData.data, tw, th);
      applyClaheToRgba(imgData.data, tw, th, 8, 1.8, 0.65, true);
      ctx.putImageData(imgData, 0, 0);

      const encoded = encodeCanvasOptimized(canvas, 0.9);
      if (!encoded.base64) continue;

      out.push({
        id: def.id,
        label: def.label,
        base64: encoded.base64,
        mimeType: encoded.mimeType,
        affine: {
          x0: (sx / imgW) * 1000,
          y0: (sy / imgH) * 1000,
          w: (sw / imgW) * 1000,
          h: (sh / imgH) * 1000,
        },
      });
    }
    return out;
  } catch {
    return [];
  }
}
