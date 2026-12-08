export const ONNX_DENTAL_CLASSES = [
  'Cavity',
  'Fillings',
  'Impacted Tooth',
  'Implant',
] as const;

export type OnnxDentalClass = (typeof ONNX_DENTAL_CLASSES)[number];

export interface LetterboxYoloMeta {
  scale: number;
  padX: number;
  padY: number;
  inputSize: number;
  origW: number;
  origH: number;
}

export interface LetterboxRgbResult {
  tensorData: Float32Array;
  meta: LetterboxYoloMeta;
}

export interface OnnxDentalDetection {
  classIndex: number;
  className: OnnxDentalClass;
  confidence: number;
  box2d: [number, number, number, number]; // [ymin, xmin, ymax, xmax] in 0..1000
}

export interface OnnxDetectionResult {
  detections: OnnxDentalDetection[];
  backend: 'webgpu' | 'wasm' | 'none';
  elapsedMs: number;
}

const CACHE_NAME = 'odontoadmin-onnx-v1';
const LOCAL_MODEL_URL = '/models/dental-pathology.onnx';
const HF_FALLBACK_MODEL_URL =
  'https://huggingface.co/kenantabak/yolo26s-dental-xray-pathology-detection-tr/resolve/main/best.onnx';
const LOCAL_ORT_WASM_PATHS = '/models/ort/';
const CDN_ORT_WASM_PATHS =
  'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';

let cachedOrtSession: any = null;
let cachedOrtBackend: 'webgpu' | 'wasm' | 'none' = 'none';
let sessionInitPromise: Promise<{ session: any; backend: 'webgpu' | 'wasm' | 'none' }> | null =
  null;

/**
 * Pure RGBA -> letterboxed NCHW Float32Array [1, 3, size, size] normalized to 0..1.
 * Zero DOM dependencies so it executes identically in browsers and Node tests.
 */
export function letterboxRgbForYolo(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  size = 640
): LetterboxRgbResult {
  const safeW = Math.max(1, w);
  const safeH = Math.max(1, h);
  const scale = Math.min(size / safeW, size / safeH);
  const newW = Math.max(1, Math.round(safeW * scale));
  const newH = Math.max(1, Math.round(safeH * scale));
  const padX = Math.floor((size - newW) / 2);
  const padY = Math.floor((size - newH) / 2);

  const planeSize = size * size;
  const tensorData = new Float32Array(3 * planeSize);
  const padVal = 114 / 255;
  tensorData.fill(padVal);

  const rOff = 0;
  const gOff = planeSize;
  const bOff = planeSize * 2;

  for (let dy = 0; dy < newH; dy++) {
    const sy = Math.min(safeH - 1, Math.floor((dy + 0.5) / scale));
    const dstRow = (dy + padY) * size + padX;
    const srcRow = sy * safeW;
    for (let dx = 0; dx < newW; dx++) {
      const sx = Math.min(safeW - 1, Math.floor((dx + 0.5) / scale));
      const srcIdx = (srcRow + sx) * 4;
      const dstIdx = dstRow + dx;
      tensorData[rOff + dstIdx] = rgba[srcIdx] / 255;
      tensorData[gOff + dstIdx] = rgba[srcIdx + 1] / 255;
      tensorData[bOff + dstIdx] = rgba[srcIdx + 2] / 255;
    }
  }

  return {
    tensorData,
    meta: {
      scale,
      padX,
      padY,
      inputSize: size,
      origW: safeW,
      origH: safeH,
    },
  };
}

function boxIoU1000(
  a: [number, number, number, number],
  b: [number, number, number, number]
): number {
  const iy1 = Math.max(a[0], b[0]);
  const ix1 = Math.max(a[1], b[1]);
  const iy2 = Math.min(a[2], b[2]);
  const ix2 = Math.min(a[3], b[3]);
  const iw = Math.max(0, ix2 - ix1);
  const ih = Math.max(0, iy2 - iy1);
  const inter = iw * ih;
  if (inter <= 0) return 0;
  const areaA = Math.max(1, (a[2] - a[0]) * (a[3] - a[1]));
  const areaB = Math.max(1, (b[2] - b[0]) * (b[3] - b[1]));
  return inter / (areaA + areaB - inter);
}

function greedyNms(
  dets: OnnxDentalDetection[],
  iouThreshold = 0.45
): OnnxDentalDetection[] {
  const sorted = [...dets].sort((a, b) => b.confidence - a.confidence);
  const kept: OnnxDentalDetection[] = [];
  for (const cand of sorted) {
    const suppressed = kept.some(
      (k) => k.classIndex === cand.classIndex && boxIoU1000(k.box2d, cand.box2d) > iouThreshold
    );
    if (!suppressed) {
      kept.push(cand);
    }
  }
  return kept;
}

function toNormalizedBox(
  x1Input: number,
  y1Input: number,
  x2Input: number,
  y2Input: number,
  meta: LetterboxYoloMeta
): [number, number, number, number] | null {
  const clamp1000 = (v: number) => Math.max(0, Math.min(1000, Math.round(v)));
  const x1Orig = (x1Input - meta.padX) / meta.scale;
  const y1Orig = (y1Input - meta.padY) / meta.scale;
  const x2Orig = (x2Input - meta.padX) / meta.scale;
  const y2Orig = (y2Input - meta.padY) / meta.scale;

  const ymin = clamp1000((Math.min(y1Orig, y2Orig) / meta.origH) * 1000);
  const xmin = clamp1000((Math.min(x1Orig, x2Orig) / meta.origW) * 1000);
  const ymax = clamp1000((Math.max(y1Orig, y2Orig) / meta.origH) * 1000);
  const xmax = clamp1000((Math.max(x1Orig, x2Orig) / meta.origW) * 1000);

  if (xmax - xmin < 4 || ymax - ymin < 4) return null;
  return [ymin, xmin, ymax, xmax];
}

/**
 * Parses both YOLO26 end-to-end `[1, N, 6]` (`[x1, y1, x2, y2, conf, cls]`) and
 * YOLOv8/v11 `[1, 4+C, N]` (`[cx, cy, w, h, clsScores...]`) outputs into normalized 0..1000 boxes.
 */
export function parseYoloOnnxOutput(
  data: Float32Array | number[],
  dims: readonly number[],
  origW: number,
  origH: number,
  letterboxMeta: LetterboxYoloMeta,
  confThreshold = 0.28
): OnnxDentalDetection[] {
  if (!data || data.length === 0 || !dims || dims.length < 2) return [];
  const meta: LetterboxYoloMeta = {
    ...letterboxMeta,
    origW: origW || letterboxMeta.origW,
    origH: origH || letterboxMeta.origH,
  };
  const numClasses = ONNX_DENTAL_CLASSES.length;

  // Layout 1: End-to-end [1, N, 6] or [N, 6] -> [x1, y1, x2, y2, conf, classId]
  const isEndToEnd =
    (dims.length === 3 && dims[2] === 6) || (dims.length === 2 && dims[1] === 6);
  if (isEndToEnd) {
    const rows = dims.length === 3 ? dims[1] : dims[0];
    const out: OnnxDentalDetection[] = [];
    for (let i = 0; i < rows; i++) {
      const off = i * 6;
      const conf = Number(data[off + 4]);
      const cls = Math.round(Number(data[off + 5]));
      if (!Number.isFinite(conf) || conf < confThreshold) continue;
      if (cls < 0 || cls >= numClasses) continue;

      let x1 = Number(data[off]);
      let y1 = Number(data[off + 1]);
      let x2 = Number(data[off + 2]);
      let y2 = Number(data[off + 3]);
      if (Math.max(Math.abs(x1), Math.abs(y1), Math.abs(x2), Math.abs(y2)) <= 2.0) {
        x1 *= meta.inputSize;
        y1 *= meta.inputSize;
        x2 *= meta.inputSize;
        y2 *= meta.inputSize;
      }

      const box2d = toNormalizedBox(x1, y1, x2, y2, meta);
      if (!box2d) continue;
      out.push({
        classIndex: cls,
        className: ONNX_DENTAL_CLASSES[cls],
        confidence: Number(Math.min(1, conf).toFixed(4)),
        box2d,
      });
    }
    return greedyNms(out, 0.55);
  }

  // Layout 2: [1, 4+C, N] (e.g. [1, 8, 8400])
  if (dims.length === 3 && dims[1] === 4 + numClasses) {
    const nAnchors = dims[2];
    const candidates: OnnxDentalDetection[] = [];
    for (let i = 0; i < nAnchors; i++) {
      let bestCls = -1;
      let bestConf = confThreshold;
      for (let c = 0; c < numClasses; c++) {
        const score = Number(data[(4 + c) * nAnchors + i]);
        if (score >= bestConf) {
          bestConf = score;
          bestCls = c;
        }
      }
      if (bestCls === -1) continue;

      let cx = Number(data[0 * nAnchors + i]);
      let cy = Number(data[1 * nAnchors + i]);
      let bw = Number(data[2 * nAnchors + i]);
      let bh = Number(data[3 * nAnchors + i]);
      if (Math.max(Math.abs(cx), Math.abs(cy), Math.abs(bw), Math.abs(bh)) <= 2.0) {
        cx *= meta.inputSize;
        cy *= meta.inputSize;
        bw *= meta.inputSize;
        bh *= meta.inputSize;
      }

      const box2d = toNormalizedBox(cx - bw / 2, cy - bh / 2, cx + bw / 2, cy + bh / 2, meta);
      if (!box2d) continue;
      candidates.push({
        classIndex: bestCls,
        className: ONNX_DENTAL_CLASSES[bestCls],
        confidence: Number(Math.min(1, bestConf).toFixed(4)),
        box2d,
      });
    }
    return greedyNms(candidates, 0.45);
  }

  // Layout 3: Transposed [1, N, 4+C]
  if (dims.length === 3 && dims[2] === 4 + numClasses) {
    const nAnchors = dims[1];
    const stride = 4 + numClasses;
    const candidates: OnnxDentalDetection[] = [];
    for (let i = 0; i < nAnchors; i++) {
      const off = i * stride;
      let bestCls = -1;
      let bestConf = confThreshold;
      for (let c = 0; c < numClasses; c++) {
        const score = Number(data[off + 4 + c]);
        if (score >= bestConf) {
          bestConf = score;
          bestCls = c;
        }
      }
      if (bestCls === -1) continue;

      let cx = Number(data[off]);
      let cy = Number(data[off + 1]);
      let bw = Number(data[off + 2]);
      let bh = Number(data[off + 3]);
      if (Math.max(Math.abs(cx), Math.abs(cy), Math.abs(bw), Math.abs(bh)) <= 2.0) {
        cx *= meta.inputSize;
        cy *= meta.inputSize;
        bw *= meta.inputSize;
        bh *= meta.inputSize;
      }

      const box2d = toNormalizedBox(cx - bw / 2, cy - bh / 2, cx + bw / 2, cy + bh / 2, meta);
      if (!box2d) continue;
      candidates.push({
        classIndex: bestCls,
        className: ONNX_DENTAL_CLASSES[bestCls],
        confidence: Number(Math.min(1, bestConf).toFixed(4)),
        box2d,
      });
    }
    return greedyNms(candidates, 0.45);
  }

  return [];
}

async function fetchModelBytesWithCache(timeoutMs = 12000): Promise<ArrayBuffer | null> {
  if (typeof fetch !== 'function') return null;

  const isBinaryResponse = (res: Response): boolean => {
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    return res.ok && !ct.includes('text/html') && !ct.includes('application/json');
  };

  const cache =
    typeof caches !== 'undefined' ? await caches.open(CACHE_NAME).catch(() => null) : null;

  if (cache) {
    for (const url of [LOCAL_MODEL_URL, HF_FALLBACK_MODEL_URL]) {
      const hit = await cache.match(url).catch(() => undefined);
      if (hit && isBinaryResponse(hit)) {
        const ab = await hit.arrayBuffer().catch(() => null);
        if (ab && ab.byteLength > 100_000) return ab;
      }
    }
  }

  // Try local self-hosted ONNX first (short timeout)
  try {
    const localCtrl = new AbortController();
    const localTimer = setTimeout(() => localCtrl.abort(), 3000);
    const localRes = await fetch(LOCAL_MODEL_URL, { signal: localCtrl.signal });
    clearTimeout(localTimer);
    if (isBinaryResponse(localRes)) {
      const clone = localRes.clone();
      const ab = await localRes.arrayBuffer();
      if (ab.byteLength > 100_000) {
        if (cache) void cache.put(LOCAL_MODEL_URL, clone).catch(() => {});
        return ab;
      }
    }
  } catch {
    // Fallback to Hugging Face CC-BY-4.0 weights below
  }

  // Fallback to Hugging Face CC-BY-4.0 model with strict timeout
  try {
    const hfCtrl = new AbortController();
    const hfTimer = setTimeout(() => hfCtrl.abort(), timeoutMs);
    const hfRes = await fetch(HF_FALLBACK_MODEL_URL, { signal: hfCtrl.signal });
    clearTimeout(hfTimer);
    if (isBinaryResponse(hfRes)) {
      const clone = hfRes.clone();
      const ab = await hfRes.arrayBuffer();
      if (ab.byteLength > 100_000) {
        if (cache) void cache.put(HF_FALLBACK_MODEL_URL, clone).catch(() => {});
        return ab;
      }
    }
  } catch {
    return null;
  }

  return null;
}

async function resolveWasmPaths(): Promise<string> {
  if (typeof fetch !== 'function') return CDN_ORT_WASM_PATHS;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2000);
    const res = await fetch(`${LOCAL_ORT_WASM_PATHS}ort-wasm-simd-threaded.mjs`, {
      method: 'HEAD',
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.ok && !ct.includes('text/html')) {
      return LOCAL_ORT_WASM_PATHS;
    }
  } catch {
    // Fallback to CDN
  }
  return CDN_ORT_WASM_PATHS;
}

async function getOrCreateSession(
  ort: any,
  timeoutMs: number
): Promise<{ session: any; backend: 'webgpu' | 'wasm' | 'none' }> {
  if (cachedOrtSession) {
    return { session: cachedOrtSession, backend: cachedOrtBackend };
  }
  if (sessionInitPromise) {
    return sessionInitPromise;
  }

  sessionInitPromise = (async () => {
    try {
      const modelBytes = await fetchModelBytesWithCache(timeoutMs);
      if (!modelBytes) {
        return { session: null, backend: 'none' as const };
      }

      ort.env.wasm.wasmPaths = await resolveWasmPaths();
      const hasWebGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;

      if (hasWebGpu) {
        try {
          const session = await ort.InferenceSession.create(modelBytes, {
            executionProviders: ['webgpu'],
            graphOptimizationLevel: 'all',
          });
          cachedOrtSession = session;
          cachedOrtBackend = 'webgpu';
          return { session, backend: 'webgpu' as const };
        } catch {
          // Automatic fallback to WASM
        }
      }

      const session = await ort.InferenceSession.create(modelBytes, {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
      });
      cachedOrtSession = session;
      cachedOrtBackend = 'wasm';
      return { session, backend: 'wasm' as const };
    } catch {
      return { session: null, backend: 'none' as const };
    } finally {
      sessionInitPromise = null;
    }
  })();

  return sessionInitPromise;
}

async function decodeDataUrlToRgba(
  dataUrl: string
): Promise<{ rgba: Uint8ClampedArray; width: number; height: number } | null> {
  if (typeof document === 'undefined' || !dataUrl || !dataUrl.startsWith('data:image/')) {
    return null;
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (w < 32 || h < 32) {
          resolve(null);
          return;
        }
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
        resolve({ rgba: imgData.data, width: w, height: h });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

/**
 * Lazily runs local browser ONNX panoramic dental pathology detection (WebGPU -> WASM fallback).
 * Gracefully returns `{ detections: [], backend: 'none', elapsedMs }` on offline/SSR/error so
 * the primary Gemini pipeline is never interrupted.
 */
export async function runOnnxDentalDetection(
  input: { rgba: Uint8ClampedArray; width: number; height: number } | { dataUrl: string },
  options?: { confThreshold?: number; timeoutMs?: number }
): Promise<OnnxDetectionResult> {
  const startMs = Date.now();
  const confThreshold = options?.confThreshold ?? 0.28;
  const timeoutMs = options?.timeoutMs ?? 12000;

  if (typeof window === 'undefined' || (typeof navigator !== 'undefined' && navigator.onLine === false && !('caches' in window))) {
    return { detections: [], backend: 'none', elapsedMs: Date.now() - startMs };
  }

  try {
    let rgba: Uint8ClampedArray;
    let width: number;
    let height: number;

    if ('dataUrl' in input) {
      const decoded = await decodeDataUrlToRgba(input.dataUrl);
      if (!decoded) {
        return { detections: [], backend: 'none', elapsedMs: Date.now() - startMs };
      }
      rgba = decoded.rgba;
      width = decoded.width;
      height = decoded.height;
    } else {
      rgba = input.rgba;
      width = input.width;
      height = input.height;
    }

    if (width < 32 || height < 32 || rgba.length < width * height * 4) {
      return { detections: [], backend: 'none', elapsedMs: Date.now() - startMs };
    }

    // Dynamic import ONLY inside runOnnxDentalDetection so main bundle stays tiny
    const ort = await import('onnxruntime-web');
    const { session, backend } = await getOrCreateSession(ort, timeoutMs);
    if (!session || backend === 'none') {
      return { detections: [], backend: 'none', elapsedMs: Date.now() - startMs };
    }

    const { tensorData, meta } = letterboxRgbForYolo(rgba, width, height, 640);
    const inputName = session.inputNames?.[0] || 'images';
    const inputTensor = new ort.Tensor('float32', tensorData, [1, 3, 640, 640]);
    const outputs = await session.run({ [inputName]: inputTensor });
    const outputName = session.outputNames?.[0] || Object.keys(outputs)[0];
    const outTensor = outputs[outputName];

    if (!outTensor || !outTensor.data) {
      return { detections: [], backend, elapsedMs: Date.now() - startMs };
    }

    const detections = parseYoloOnnxOutput(
      outTensor.data as Float32Array,
      outTensor.dims as readonly number[],
      width,
      height,
      meta,
      confThreshold
    );

    return {
      detections,
      backend,
      elapsedMs: Date.now() - startMs,
    };
  } catch {
    return {
      detections: [],
      backend: 'none',
      elapsedMs: Date.now() - startMs,
    };
  }
}
