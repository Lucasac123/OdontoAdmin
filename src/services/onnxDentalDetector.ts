export const ONNX_DENTAL_CLASSES = [
  'Cavity',
  'Fillings',
  'Impacted Tooth',
  'Implant',
] as const;

export const ONNX_DENTEX_CLASSES = [
  'Cavity',
  'Periapical Lesion',
  'Impacted Tooth',
] as const;

export const ARGOS_CONDITION_CLASSES = [
  'RC-treated',
  'bridge',
  'calculus',
  'caries',
  'crown',
  'impacted',
  'implant',
  'missing',
  'other-finding',
  'periapical-radiolucency',
  'restoration',
  'root-stump',
  'tooth-bud',
] as const;

export const GEGESAY_31_CLASSES = [
  'Caries',
  'Crown',
  'Filling',
  'Implant',
  'Malaligned',
  'Mandibular Canal',
  'Missing teeth',
  'Periapical lesion',
  'Retained root',
  'Root Canal Treatment',
  'Root Piece',
  'impacted tooth',
  'maxillary sinus',
  'Bone Loss',
  'Fracture teeth',
  'Permanent Teeth',
  'Supra Eruption',
  'TAD',
  'abutment',
  'attrition',
  'bone defect',
  'gingival former',
  'metal band',
  'orthodontic brackets',
  'permanent retainer',
  'post - core',
  'plating',
  'wire',
  'Cyst',
  'Root resorption',
  'Primary teeth',
] as const;

export const TRAINED_8_CONDITION_CLASSES = [
  'caries',
  'restoration',
  'endodontic',
  'periapical',
  'impacted',
  'implant',
  'bone_loss',
  'tooth_germ',
] as const;

const GEGESAY_ALLOWED_SET = new Set<string>([
  'Caries',
  'Crown',
  'Filling',
  'Implant',
  'Periapical lesion',
  'Retained root',
  'Root Canal Treatment',
  'Root Piece',
  'impacted tooth',
  'Bone Loss',
  'Fracture teeth',
  'Missing teeth',
  'Cyst',
  'Root resorption',
  'post - core',
]);

export interface OnnxConditionDetection {
  className: string;
  confidence: number;
  box2d: [number, number, number, number]; // [ymin, xmin, ymax, xmax] in 0..1000
}

export interface OnnxConditionsResult {
  detections: OnnxConditionDetection[];
  backend: 'webgpu' | 'wasm' | 'none';
  elapsedMs: number;
}

export type OnnxDentalClass =
  | (typeof ONNX_DENTAL_CLASSES)[number]
  | (typeof ONNX_DENTEX_CLASSES)[number];

/**
 * Canonical 32-class adult permanent FDI tooth sequence matching YOLOv8/YOLOv11 FDI training scripts.
 */
export const ONNX_FDI_TOOTH_CLASSES = [
  11, 12, 13, 14, 15, 16, 17, 18,
  21, 22, 23, 24, 25, 26, 27, 28,
  31, 32, 33, 34, 35, 36, 37, 38,
  41, 42, 43, 44, 45, 46, 47, 48,
] as const;

export interface OnnxToothDetection {
  toothNumber: number;
  confidence: number;
  box2d: [number, number, number, number]; // [ymin, xmin, ymax, xmax] in 0..1000
  arch: 'upper' | 'lower';
}

export interface OnnxFdiToothResult {
  teeth: OnnxToothDetection[];
  backend: 'webgpu' | 'wasm' | 'none';
  elapsedMs: number;
}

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

const CACHE_NAME = 'odontoadmin-onnx-v3';
const LOCAL_MODEL_URL = '/models/dental-pathology.onnx';
const LOCAL_FDI_MODEL_URL = '/models/dental-teeth-fdi.onnx';
const LOCAL_CONDITIONS_MODEL_URL = '/models/dental-conditions.onnx';
const HF_FALLBACK_MODEL_URL =
  'https://huggingface.co/liodon-ai/dental-panoramic-detector/resolve/main/best.onnx';
const LOCAL_ORT_WASM_PATHS = '/models/ort/';
const CDN_ORT_WASM_PATHS =
  'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';

let onnxExecutionQueue: Promise<unknown> = Promise.resolve();

function withOnnxExecutionLock<T>(task: () => Promise<T>): Promise<T> {
  const next = onnxExecutionQueue.then(task, task);
  onnxExecutionQueue = next.catch(() => {});
  return next;
}

let cachedOrtSession: any = null;
let cachedOrtBackend: 'webgpu' | 'wasm' | 'none' = 'none';
let sessionInitPromise: Promise<{ session: any; backend: 'webgpu' | 'wasm' | 'none' }> | null =
  null;

let cachedFdiSession: any = null;
let cachedFdiBackend: 'webgpu' | 'wasm' | 'none' = 'none';
let fdiSessionInitPromise: Promise<{ session: any; backend: 'webgpu' | 'wasm' | 'none' }> | null =
  null;

let cachedCondSession: any = null;
let cachedCondBackend: 'webgpu' | 'wasm' | 'none' = 'none';
let condSessionInitPromise: Promise<{ session: any; backend: 'webgpu' | 'wasm' | 'none' }> | null =
  null;

/**
 * Remaps an uncropped 0..1000 box into cropped 0..1000 image space defined by cropRect.
 * Returns null when the box falls outside the crop or collapses below minimum dimensions.
 */
export function remapBoxToCropSpace(
  box2d: [number, number, number, number],
  cropRect: { x: number; y: number; w: number; h: number }
): [number, number, number, number] | null {
  const safeW = Math.max(1e-4, cropRect.w);
  const safeH = Math.max(1e-4, cropRect.h);
  const clamp1000 = (v: number) => Math.max(0, Math.min(1000, Math.round(v)));

  const y1 = ((box2d[0] / 1000 - cropRect.y) / safeH) * 1000;
  const x1 = ((box2d[1] / 1000 - cropRect.x) / safeW) * 1000;
  const y2 = ((box2d[2] / 1000 - cropRect.y) / safeH) * 1000;
  const x2 = ((box2d[3] / 1000 - cropRect.x) / safeW) * 1000;

  if (y2 <= 0 || x2 <= 0 || y1 >= 1000 || x1 >= 1000) return null;

  const ymin = clamp1000(Math.min(y1, y2));
  const xmin = clamp1000(Math.min(x1, x2));
  const ymax = clamp1000(Math.max(y1, y2));
  const xmax = clamp1000(Math.max(x1, x2));
  if (xmax - xmin < 4 || ymax - ymin < 4) return null;
  return [ymin, xmin, ymax, xmax];
}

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

/**
 * Pure RGBA -> stretched `[1, 3, size, size]` Float32Array in `0..1` (`do_normalize: false`)
 * matching HuggingFace `RTDetrImageProcessor` / D-FINE preprocessing.
 */
export function resizeRgbForRtdetr(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  size = 640
): Float32Array {
  const safeW = Math.max(1, w);
  const safeH = Math.max(1, h);
  const planeSize = size * size;
  const out = new Float32Array(3 * planeSize);
  const gOff = planeSize;
  const bOff = planeSize * 2;

  for (let dy = 0; dy < size; dy++) {
    const sy = Math.min(safeH - 1, Math.floor(((dy + 0.5) * safeH) / size));
    const srcRow = sy * safeW;
    const dstRow = dy * size;
    for (let dx = 0; dx < size; dx++) {
      const sx = Math.min(safeW - 1, Math.floor(((dx + 0.5) * safeW) / size));
      const srcIdx = (srcRow + sx) * 4;
      const dstIdx = dstRow + dx;
      out[dstIdx] = rgba[srcIdx] / 255;
      out[gOff + dstIdx] = rgba[srcIdx + 1] / 255;
      out[bOff + dstIdx] = rgba[srcIdx + 2] / 255;
    }
  }
  return out;
}

function sigmoidScore(logit: number): number {
  const clamped = Math.max(-40, Math.min(40, logit));
  return 1 / (1 + Math.exp(-clamped));
}

function cxcywhUnitToBox1000(
  cx: number,
  cy: number,
  bw: number,
  bh: number
): [number, number, number, number] | null {
  const clamp1000 = (v: number) => Math.max(0, Math.min(1000, Math.round(v)));
  const ymin = clamp1000((cy - bh / 2) * 1000);
  const xmin = clamp1000((cx - bw / 2) * 1000);
  const ymax = clamp1000((cy + bh / 2) * 1000);
  const xmax = clamp1000((cx + bw / 2) * 1000);
  if (xmax - xmin < 4 || ymax - ymin < 4) return null;
  return [ymin, xmin, ymax, xmax];
}

/**
 * Decodes D-FINE 32-class FDI outputs (`logits: [1, Q, 32]`, `pred_boxes: [1, Q, 4]`)
 * with per-class top-1 deduplication and overlap NMS.
 */
export function parseDfineFdiTeethOutput(
  logitsData: Float32Array | number[],
  logitsDims: readonly number[],
  boxesData: Float32Array | number[],
  boxesDims: readonly number[],
  confThreshold = 0.25
): OnnxToothDetection[] {
  if (!logitsData?.length || !boxesData?.length || logitsDims.length < 3 || boxesDims.length < 3) {
    return [];
  }
  const numQueries = logitsDims[1];
  const numClasses = logitsDims[2];
  const bestByFdi = new Map<number, OnnxToothDetection>();

  for (let q = 0; q < numQueries; q++) {
    const lOff = q * numClasses;
    const bOff = q * 4;
    const box2d = cxcywhUnitToBox1000(
      Number(boxesData[bOff]),
      Number(boxesData[bOff + 1]),
      Number(boxesData[bOff + 2]),
      Number(boxesData[bOff + 3])
    );
    if (!box2d) continue;

    for (let c = 0; c < Math.min(numClasses, ONNX_FDI_TOOTH_CLASSES.length); c++) {
      const score = sigmoidScore(Number(logitsData[lOff + c]));
      if (!Number.isFinite(score) || score < confThreshold) continue;
      const toothNumber = ONNX_FDI_TOOTH_CLASSES[c];
      const prev = bestByFdi.get(toothNumber);
      if (!prev || score > prev.confidence) {
        bestByFdi.set(toothNumber, {
          toothNumber,
          confidence: Number(Math.min(1, score).toFixed(4)),
          box2d,
          arch: toothNumber < 30 ? 'upper' : 'lower',
        });
      }
    }
  }

  return greedyToothNms(Array.from(bestByFdi.values()), 0.65);
}

function greedyConditionNms(
  dets: OnnxConditionDetection[],
  iouThreshold = 0.4
): OnnxConditionDetection[] {
  const sorted = [...dets].sort((a, b) => b.confidence - a.confidence);
  const kept: OnnxConditionDetection[] = [];
  for (const cand of sorted) {
    const suppressed = kept.some(
      (k) => k.className === cand.className && boxIoU1000(k.box2d, cand.box2d) > iouThreshold
    );
    if (!suppressed) kept.push(cand);
  }
  return kept.slice(0, 30);
}

/**
 * Decodes D-FINE 13-class condition outputs (`logits: [1, Q, 13]`, `pred_boxes: [1, Q, 4]`).
 */
export function parseDfineConditionsOutput(
  logitsData: Float32Array | number[],
  logitsDims: readonly number[],
  boxesData: Float32Array | number[],
  boxesDims: readonly number[],
  confThreshold = 0.25,
  classes: readonly string[] = ARGOS_CONDITION_CLASSES
): OnnxConditionDetection[] {
  if (!logitsData?.length || !boxesData?.length || logitsDims.length < 3 || boxesDims.length < 3) {
    return [];
  }
  const numQueries = logitsDims[1];
  const numClasses = logitsDims[2];
  const raw: OnnxConditionDetection[] = [];

  for (let q = 0; q < numQueries; q++) {
    const lOff = q * numClasses;
    const bOff = q * 4;
    const box2d = cxcywhUnitToBox1000(
      Number(boxesData[bOff]),
      Number(boxesData[bOff + 1]),
      Number(boxesData[bOff + 2]),
      Number(boxesData[bOff + 3])
    );
    if (!box2d) continue;

    for (let c = 0; c < Math.min(numClasses, classes.length); c++) {
      const score = sigmoidScore(Number(logitsData[lOff + c]));
      if (!Number.isFinite(score) || score < confThreshold) continue;
      raw.push({
        className: classes[c],
        confidence: Number(Math.min(1, score).toFixed(4)),
        box2d,
      });
    }
  }

  return greedyConditionNms(raw, 0.4);
}

/**
 * Decodes multi-class YOLO condition checkpoints into normalized 0..1000 detections:
 *  - `[1, 67, N]` (`4 + 31 + 32` YOLOv8x-seg `gegesay89/dental-findings-yolo-detector`)
 *  - `[1, 35, N]` (`4 + 31` detect)
 *  - `[1, 17, N]` (`4 + 13` Argos/custom)
 *  - `[1, 12, N]` (`4 + 8` OdontoAdmin Colab trainer)
 */
export function parseYoloMultiConditionsOutput(
  data: Float32Array | number[],
  dims: readonly number[],
  origW: number,
  origH: number,
  letterboxMeta: LetterboxYoloMeta,
  confThreshold = 0.25
): OnnxConditionDetection[] {
  if (!data?.length || !dims || dims.length !== 3) return [];
  const meta: LetterboxYoloMeta = {
    ...letterboxMeta,
    origW: origW || letterboxMeta.origW,
    origH: origH || letterboxMeta.origH,
  };
  const ch = dims[1];
  const nAnchors = dims[2];

  let classes: readonly string[];
  let filterSet: Set<string> | null = null;
  if (ch === 67 || ch === 35) {
    classes = GEGESAY_31_CLASSES;
    filterSet = GEGESAY_ALLOWED_SET;
  } else if (ch === 17) {
    classes = ARGOS_CONDITION_CLASSES;
  } else if (ch === 12) {
    classes = TRAINED_8_CONDITION_CLASSES;
  } else {
    return [];
  }

  const numClasses = classes.length;
  const raw: OnnxConditionDetection[] = [];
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
    const cname = classes[bestCls];
    if (filterSet && !filterSet.has(cname)) continue;
    if (cname === 'Implant' && bestConf < 0.45) continue;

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
    raw.push({
      className: cname,
      confidence: Number(Math.min(1, bestConf).toFixed(4)),
      box2d,
    });
  }

  return greedyConditionNms(raw, 0.4);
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
  iouThreshold = 0.35
): OnnxDentalDetection[] {
  const sorted = [...dets].sort((a, b) => b.confidence - a.confidence);
  const kept: OnnxDentalDetection[] = [];
  for (const cand of sorted) {
    const suppressed = kept.some(
      (k) => k.className === cand.className && boxIoU1000(k.box2d, cand.box2d) > iouThreshold
    );
    if (!suppressed) {
      kept.push(cand);
    }
  }
  return kept;
}

export interface RgbaTileCrop {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  cropRect: { x: number; y: number; w: number; h: number };
}

/**
 * Extracts a sub-rectangle from an RGBA pixel buffer without DOM canvas overhead.
 */
export function cropRgbaTile(
  rgba: Uint8ClampedArray,
  origW: number,
  origH: number,
  rect: { x: number; y: number; w: number; h: number }
): RgbaTileCrop {
  const sx = Math.max(0, Math.min(origW - 1, Math.floor(rect.x * origW)));
  const sy = Math.max(0, Math.min(origH - 1, Math.floor(rect.y * origH)));
  const cw = Math.max(32, Math.min(origW - sx, Math.round(rect.w * origW)));
  const ch = Math.max(32, Math.min(origH - sy, Math.round(rect.h * origH)));
  const out = new Uint8ClampedArray(cw * ch * 4);

  for (let y = 0; y < ch; y++) {
    const srcStart = ((sy + y) * origW + sx) * 4;
    const dstStart = y * cw * 4;
    out.set(rgba.subarray(srcStart, srcStart + cw * 4), dstStart);
  }

  return {
    rgba: out,
    width: cw,
    height: ch,
    cropRect: {
      x: sx / origW,
      y: sy / origH,
      w: cw / origW,
      h: ch / origH,
    },
  };
}

/**
 * Remaps SAHI tiled detections into full-image 0..1000 space and applies class-aware NMS.
 */
export function mergeTiledOnnxDetections(
  groups: { detections: OnnxDentalDetection[]; cropRect: { x: number; y: number; w: number; h: number } }[],
  iouThreshold = 0.35
): OnnxDentalDetection[] {
  const clamp1000 = (v: number) => Math.max(0, Math.min(1000, Math.round(v)));
  const merged: OnnxDentalDetection[] = [];

  for (const group of groups) {
    const { detections, cropRect } = group;
    for (const det of detections) {
      const [y1, x1, y2, x2] = det.box2d;
      const fy1 = clamp1000(cropRect.y * 1000 + (y1 / 1000) * cropRect.h * 1000);
      const fx1 = clamp1000(cropRect.x * 1000 + (x1 / 1000) * cropRect.w * 1000);
      const fy2 = clamp1000(cropRect.y * 1000 + (y2 / 1000) * cropRect.h * 1000);
      const fx2 = clamp1000(cropRect.x * 1000 + (x2 / 1000) * cropRect.w * 1000);
      if (fx2 - fx1 < 4 || fy2 - fy1 < 4) continue;
      merged.push({
        ...det,
        box2d: [Math.min(fy1, fy2), Math.min(fx1, fx2), Math.max(fy1, fy2), Math.max(fx1, fx2)],
      });
    }
  }

  return greedyNms(merged, iouThreshold);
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
 * Automatically supports 3-class DENTEX/OralXrays-9 (`4+3=7`) and 4-class (`4+4=8`) checkpoints.
 */
export function parseYoloOnnxOutput(
  data: Float32Array | number[],
  dims: readonly number[],
  origW: number,
  origH: number,
  letterboxMeta: LetterboxYoloMeta,
  confThreshold = 0.42,
  classes?: readonly OnnxDentalClass[]
): OnnxDentalDetection[] {
  if (!data || data.length === 0 || !dims || dims.length < 2) return [];
  const meta: LetterboxYoloMeta = {
    ...letterboxMeta,
    origW: origW || letterboxMeta.origW,
    origH: origH || letterboxMeta.origH,
  };

  const activeClasses: readonly OnnxDentalClass[] = classes
    ? classes
    : dims.length === 3 && (dims[1] === 4 + ONNX_DENTEX_CLASSES.length || dims[2] === 4 + ONNX_DENTEX_CLASSES.length)
      ? ONNX_DENTEX_CLASSES
      : ONNX_DENTAL_CLASSES;
  const numClasses = activeClasses.length;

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
        className: activeClasses[cls],
        confidence: Number(Math.min(1, conf).toFixed(4)),
        box2d,
      });
    }
    return greedyNms(out, 0.35);
  }

  // Layout 2: [1, 4+C, N] (e.g. [1, 7, 8400] or [1, 8, 8400])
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
        className: activeClasses[bestCls],
        confidence: Number(Math.min(1, bestConf).toFixed(4)),
        box2d,
      });
    }
    return greedyNms(candidates, 0.35);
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
        className: activeClasses[bestCls],
        confidence: Number(Math.min(1, bestConf).toFixed(4)),
        box2d,
      });
    }
    return greedyNms(candidates, 0.35);
  }

  return [];
}

function boxIoMin1000(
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
  return inter / Math.min(areaA, areaB);
}

function greedyToothNms(
  dets: OnnxToothDetection[],
  iouThreshold = 0.45
): OnnxToothDetection[] {
  const sorted = [...dets].sort((a, b) => b.confidence - a.confidence);
  const kept: OnnxToothDetection[] = [];
  for (const cand of sorted) {
    const suppressed = kept.some((k) => {
      if (boxIoU1000(k.box2d, cand.box2d) > iouThreshold) return true;
      if (k.arch === cand.arch && boxIoMin1000(k.box2d, cand.box2d) > 0.72) return true;
      return false;
    });
    if (!suppressed) {
      kept.push(cand);
    }
  }
  return kept;
}

/**
 * Decodes 32-class adult FDI YOLO ONNX outputs (`[1, N, 6]`, `[1, 4+32, N]`, or `[1, N, 4+32]`)
 * into normalized 0..1000 tooth detections with class-agnostic greedy NMS.
 */
export function parseYoloFdiTeethOutput(
  data: Float32Array | number[],
  dims: readonly number[],
  origW: number,
  origH: number,
  letterboxMeta: LetterboxYoloMeta,
  confThreshold = 0.22
): OnnxToothDetection[] {
  if (!data || data.length === 0 || !dims || dims.length < 2) return [];
  const meta: LetterboxYoloMeta = {
    ...letterboxMeta,
    origW: origW || letterboxMeta.origW,
    origH: origH || letterboxMeta.origH,
  };
  const numClasses = ONNX_FDI_TOOTH_CLASSES.length;
  const toToothDet = (
    clsIdx: number,
    conf: number,
    box2d: [number, number, number, number]
  ): OnnxToothDetection => {
    const toothNumber = ONNX_FDI_TOOTH_CLASSES[clsIdx];
    return {
      toothNumber,
      confidence: Number(Math.min(1, conf).toFixed(4)),
      box2d,
      arch: toothNumber < 30 ? 'upper' : 'lower',
    };
  };

  if ((dims.length === 3 && dims[2] === 6) || (dims.length === 2 && dims[1] === 6)) {
    const rows = dims.length === 3 ? dims[1] : dims[0];
    const out: OnnxToothDetection[] = [];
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
      if (box2d) out.push(toToothDet(cls, conf, box2d));
    }
    return greedyToothNms(out, 0.5);
  }

  if (dims.length === 3 && dims[1] === 4 + numClasses) {
    const nAnchors = dims[2];
    const out: OnnxToothDetection[] = [];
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
      if (box2d) out.push(toToothDet(bestCls, bestConf, box2d));
    }
    return greedyToothNms(out, 0.5);
  }

  if (dims.length === 3 && dims[2] === 4 + numClasses) {
    const nAnchors = dims[1];
    const stride = 4 + numClasses;
    const out: OnnxToothDetection[] = [];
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
      if (box2d) out.push(toToothDet(bestCls, bestConf, box2d));
    }
    return greedyToothNms(out, 0.5);
  }

  return [];
}

async function fetchModelBytesWithCache(
  urls: string[] = [LOCAL_MODEL_URL, HF_FALLBACK_MODEL_URL],
  timeoutMs = 12000
): Promise<ArrayBuffer | null> {
  if (typeof fetch !== 'function') return null;

  const isBinaryResponse = (res: Response): boolean => {
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    return res.ok && !ct.includes('text/html') && !ct.includes('application/json');
  };

  const cache =
    typeof caches !== 'undefined' ? await caches.open(CACHE_NAME).catch(() => null) : null;

  if (cache) {
    for (const url of urls) {
      if (!url) continue;
      const hit = await cache.match(url).catch(() => undefined);
      if (hit && isBinaryResponse(hit)) {
        const ab = await hit.arrayBuffer().catch(() => null);
        if (ab && ab.byteLength > 100_000) return ab;
      }
    }
  }

  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];
    if (!url) continue;
    const isLocal = url.startsWith('/');
    try {
      const ctrl = new AbortController();
      // Local 10–11 MB ONNX models need full timeoutMs on first visit / cold start;
      // missing local files (404 / SPA HTML fallback) resolve in <100ms anyway.
      const effectiveTimeout = isLocal ? Math.max(8000, Math.min(25000, timeoutMs)) : timeoutMs;
      const timer = setTimeout(() => ctrl.abort(), effectiveTimeout);
      const res = await fetch(url, { signal: ctrl.signal });
      if (!isBinaryResponse(res)) {
        clearTimeout(timer);
        continue;
      }
      const clone = res.clone();
      const ab = await res.arrayBuffer();
      clearTimeout(timer);
      if (ab.byteLength > 100_000) {
        if (cache) void cache.put(url, clone).catch(() => {});
        return ab;
      }
    } catch {
      // Try next URL if available
    }
  }

  return null;
}

let cachedWasmPathsPromise: Promise<string> | null = null;

async function resolveWasmPaths(): Promise<string> {
  if (cachedWasmPathsPromise) return cachedWasmPathsPromise;
  cachedWasmPathsPromise = (async () => {
    if (typeof fetch !== 'function') return CDN_ORT_WASM_PATHS;
    // In Vite dev mode, dynamic import() of files in /public/ throws a Vite transform error;
    // use CDN in dev and self-hosted /models/ort/ in production builds.
    const isViteDev =
      typeof import.meta !== 'undefined' && Boolean((import.meta as any).env?.DEV);
    if (isViteDev) {
      return CDN_ORT_WASM_PATHS;
    }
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
  })();
  return cachedWasmPathsPromise;
}

async function createSessionFromBytes(
  ort: any,
  modelBytes: ArrayBuffer
): Promise<{ session: any; backend: 'webgpu' | 'wasm' }> {
  ort.env.wasm.wasmPaths = await resolveWasmPaths();
  // Without Cross-Origin-Embedder-Policy (which breaks Firebase Auth popups), SharedArrayBuffer
  // is unavailable; explicitly pin WASM to 1 thread so ORT never stalls spawning blocked workers.
  if (typeof globalThis !== 'undefined' && !(globalThis as any).crossOriginIsolated) {
    ort.env.wasm.numThreads = 1;
  }
  const hasWebGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;

  if (hasWebGpu) {
    try {
      const session = await ort.InferenceSession.create(modelBytes.slice(0), {
        executionProviders: ['webgpu'],
        graphOptimizationLevel: 'all',
      });
      return { session, backend: 'webgpu' };
    } catch {
      // Automatic fallback to WASM
    }
  }

  const session = await ort.InferenceSession.create(modelBytes, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });
  return { session, backend: 'wasm' };
}

let condModelUnavailable = false;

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
      const modelBytes = await fetchModelBytesWithCache(
        [LOCAL_MODEL_URL, HF_FALLBACK_MODEL_URL],
        timeoutMs
      );
      if (!modelBytes) {
        return { session: null, backend: 'none' as const };
      }
      const created = await createSessionFromBytes(ort, modelBytes);
      cachedOrtSession = created.session;
      cachedOrtBackend = created.backend;
      return created;
    } catch (err) {
      console.warn('[onnxDentalDetector] Pathology session init failed:', err);
      return { session: null, backend: 'none' as const };
    } finally {
      sessionInitPromise = null;
    }
  })();

  return sessionInitPromise;
}

async function getOrCreateConditionsSession(
  ort: any,
  timeoutMs: number
): Promise<{ session: any; backend: 'webgpu' | 'wasm' | 'none' }> {
  if (cachedCondSession) {
    return { session: cachedCondSession, backend: cachedCondBackend };
  }
  if (condModelUnavailable) {
    return { session: null, backend: 'none' };
  }
  if (condSessionInitPromise) {
    return condSessionInitPromise;
  }

  condSessionInitPromise = (async () => {
    try {
      const modelBytes = await fetchModelBytesWithCache([LOCAL_CONDITIONS_MODEL_URL], timeoutMs);
      if (!modelBytes) {
        condModelUnavailable = true;
        return { session: null, backend: 'none' as const };
      }
      const created = await createSessionFromBytes(ort, modelBytes);
      cachedCondSession = created.session;
      cachedCondBackend = created.backend;
      return created;
    } catch {
      return { session: null, backend: 'none' as const };
    } finally {
      condSessionInitPromise = null;
    }
  })();

  return condSessionInitPromise;
}

async function getOrCreateFdiSession(
  ort: any,
  timeoutMs: number
): Promise<{ session: any; backend: 'webgpu' | 'wasm' | 'none' }> {
  if (cachedFdiSession) {
    return { session: cachedFdiSession, backend: cachedFdiBackend };
  }
  if (fdiSessionInitPromise) {
    return fdiSessionInitPromise;
  }

  fdiSessionInitPromise = (async () => {
    try {
      const modelBytes = await fetchModelBytesWithCache([LOCAL_FDI_MODEL_URL], timeoutMs);
      if (!modelBytes) {
        return { session: null, backend: 'none' as const };
      }
      const created = await createSessionFromBytes(ort, modelBytes);
      cachedFdiSession = created.session;
      cachedFdiBackend = created.backend;
      return created;
    } catch (err) {
      console.warn('[onnxDentalDetector] FDI session init failed:', err);
      return { session: null, backend: 'none' as const };
    } finally {
      fdiSessionInitPromise = null;
    }
  })();

  return fdiSessionInitPromise;
}

async function decodeInputToRgba(
  input: { rgba: Uint8ClampedArray; width: number; height: number } | { dataUrl: string }
): Promise<{ rgba: Uint8ClampedArray; width: number; height: number } | null> {
  if ('dataUrl' in input) {
    return decodeDataUrlToRgba(input.dataUrl);
  }
  if (input.width < 32 || input.height < 32 || input.rgba.length < input.width * input.height * 4) {
    return null;
  }
  return input;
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
  const confThreshold = options?.confThreshold ?? 0.42;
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

    const ort = await import('onnxruntime-web');
    return await withOnnxExecutionLock(async () => {
      const { session, backend } = await getOrCreateSession(ort, timeoutMs);
      if (!session || backend === 'none') {
        return { detections: [], backend: 'none' as const, elapsedMs: Date.now() - startMs };
      }

      const inputName = session.inputNames?.[0] || 'images';
      const outputName = session.outputNames?.[0];

      const inferBuffer = async (
        buf: Uint8ClampedArray,
        bw: number,
        bh: number
      ): Promise<OnnxDentalDetection[]> => {
        const { tensorData, meta } = letterboxRgbForYolo(buf, bw, bh, 640);
        const inputTensor = new ort.Tensor('float32', tensorData, [1, 3, 640, 640]);
        const outputs = await session.run({ [inputName]: inputTensor });
        const resolvedOutName = outputName || Object.keys(outputs)[0];
        const outTensor = outputs[resolvedOutName];
        if (!outTensor || !outTensor.data) return [];
        return parseYoloOnnxOutput(
          outTensor.data as Float32Array,
          outTensor.dims as readonly number[],
          bw,
          bh,
          meta,
          confThreshold
        );
      };

      const fullDets = await inferBuffer(rgba, width, height);
      let detections = fullDets;

      // SAHI 2-tile overlapping inference (sequentially, as onnxruntime-web disallows concurrent session.run)
      if (width / height >= 1.45 && width >= 800) {
        const leftTile = cropRgbaTile(rgba, width, height, { x: 0, y: 0.08, w: 0.56, h: 0.84 });
        const rightTile = cropRgbaTile(rgba, width, height, { x: 0.44, y: 0.08, w: 0.56, h: 0.84 });
        const leftDets = await inferBuffer(leftTile.rgba, leftTile.width, leftTile.height);
        const rightDets = await inferBuffer(rightTile.rgba, rightTile.width, rightTile.height);
        detections = mergeTiledOnnxDetections(
          [
            { detections: fullDets, cropRect: { x: 0, y: 0, w: 1, h: 1 } },
            { detections: leftDets, cropRect: leftTile.cropRect },
            { detections: rightDets, cropRect: rightTile.cropRect },
          ],
          0.35
        );
      }

      return {
        detections,
        backend,
        elapsedMs: Date.now() - startMs,
      };
    });
  } catch (err) {
    console.warn('[onnxDentalDetector] Inference error:', err);
    return {
      detections: [],
      backend: 'none',
      elapsedMs: Date.now() - startMs,
    };
  }
}

/**
 * Runs the optional local 32-class FDI tooth detector (`/models/dental-teeth-fdi.onnx`)
 * when self-hosted in `public/models/`. Supports both YOLO (`[1, 36, N]` / `[1, N, 6]`)
 * and D-FINE (`logits`, `pred_boxes`) architectures.
 */
export async function runOnnxFdiToothDetection(
  input: { rgba: Uint8ClampedArray; width: number; height: number } | { dataUrl: string },
  options?: { confThreshold?: number; timeoutMs?: number }
): Promise<OnnxFdiToothResult> {
  const startMs = Date.now();
  const timeoutMs = options?.timeoutMs ?? 12000;

  if (
    typeof window === 'undefined' ||
    (typeof navigator !== 'undefined' && navigator.onLine === false && !('caches' in window))
  ) {
    return { teeth: [], backend: 'none', elapsedMs: Date.now() - startMs };
  }

  try {
    const decoded = await decodeInputToRgba(input);
    if (!decoded) {
      return { teeth: [], backend: 'none', elapsedMs: Date.now() - startMs };
    }

    const ort = await import('onnxruntime-web');
    return await withOnnxExecutionLock(async () => {
      const { session, backend } = await getOrCreateFdiSession(ort, timeoutMs);
      if (!session || backend === 'none') {
        return { teeth: [], backend: 'none' as const, elapsedMs: Date.now() - startMs };
      }

      const inputName = session.inputNames?.[0] || 'images';
      const isDfine =
        inputName === 'pixel_values' || (session.outputNames && session.outputNames.length >= 2);
      const confThreshold = options?.confThreshold ?? (isDfine ? 0.25 : 0.22);

      if (isDfine) {
        const tensorData = resizeRgbForRtdetr(decoded.rgba, decoded.width, decoded.height, 640);
        const inputTensor = new ort.Tensor('float32', tensorData, [1, 3, 640, 640]);
        const outputs = await session.run({ [inputName]: inputTensor });
        const logitsTensor = outputs['logits'] || outputs[session.outputNames?.[0] || Object.keys(outputs)[0]];
        const boxesTensor = outputs['pred_boxes'] || outputs[session.outputNames?.[1] || Object.keys(outputs)[1]];
        if (!logitsTensor?.data || !boxesTensor?.data) {
          return { teeth: [], backend, elapsedMs: Date.now() - startMs };
        }
        const teeth = parseDfineFdiTeethOutput(
          logitsTensor.data as Float32Array,
          logitsTensor.dims as readonly number[],
          boxesTensor.data as Float32Array,
          boxesTensor.dims as readonly number[],
          confThreshold
        );
        return { teeth, backend, elapsedMs: Date.now() - startMs };
      }

      const { tensorData, meta } = letterboxRgbForYolo(decoded.rgba, decoded.width, decoded.height, 640);
      const inputTensor = new ort.Tensor('float32', tensorData, [1, 3, 640, 640]);
      const outputs = await session.run({ [inputName]: inputTensor });
      const outputName = session.outputNames?.[0] || Object.keys(outputs)[0];
      const outTensor = outputs[outputName];

      if (!outTensor || !outTensor.data) {
        return { teeth: [], backend, elapsedMs: Date.now() - startMs };
      }

      const teeth = parseYoloFdiTeethOutput(
        outTensor.data as Float32Array,
        outTensor.dims as readonly number[],
        decoded.width,
        decoded.height,
        meta,
        confThreshold
      );

      return {
        teeth,
        backend,
        elapsedMs: Date.now() - startMs,
      };
    });
  } catch (err) {
    console.warn('[onnxDentalDetector] FDI inference error:', err);
    return {
      teeth: [],
      backend: 'none',
      elapsedMs: Date.now() - startMs,
    };
  }
}

/**
 * Runs the optional local specialist multi-class dental conditions detector
 * (`/models/dental-conditions.onnx`) when self-hosted in `public/models/`.
 * Supports YOLO (8, 13, or 31 classes) and D-FINE (`logits`, `pred_boxes`).
 */
export async function runOnnxSpecialistConditionsDetection(
  input: { rgba: Uint8ClampedArray; width: number; height: number } | { dataUrl: string },
  options?: { confThreshold?: number; timeoutMs?: number }
): Promise<OnnxConditionsResult> {
  const startMs = Date.now();
  const timeoutMs = options?.timeoutMs ?? 12000;

  if (
    typeof window === 'undefined' ||
    (typeof navigator !== 'undefined' && navigator.onLine === false && !('caches' in window))
  ) {
    return { detections: [], backend: 'none', elapsedMs: Date.now() - startMs };
  }

  try {
    const decoded = await decodeInputToRgba(input);
    if (!decoded) {
      return { detections: [], backend: 'none', elapsedMs: Date.now() - startMs };
    }

    const ort = await import('onnxruntime-web');
    return await withOnnxExecutionLock(async () => {
      const { session, backend } = await getOrCreateConditionsSession(ort, timeoutMs);
      if (!session || backend === 'none') {
        return { detections: [], backend: 'none' as const, elapsedMs: Date.now() - startMs };
      }

      const inputName = session.inputNames?.[0] || 'images';
      const isDfine =
        inputName === 'pixel_values' ||
        (session.outputNames &&
          session.outputNames.includes('logits') &&
          session.outputNames.includes('pred_boxes'));
      const confThreshold = options?.confThreshold ?? 0.25;

      if (isDfine) {
        const tensorData = resizeRgbForRtdetr(decoded.rgba, decoded.width, decoded.height, 640);
        const inputTensor = new ort.Tensor('float32', tensorData, [1, 3, 640, 640]);
        const outputs = await session.run({ [inputName]: inputTensor });
        const logitsTensor = outputs['logits'] || outputs[session.outputNames?.[0] || Object.keys(outputs)[0]];
        const boxesTensor = outputs['pred_boxes'] || outputs[session.outputNames?.[1] || Object.keys(outputs)[1]];
        if (!logitsTensor?.data || !boxesTensor?.data) {
          return { detections: [], backend, elapsedMs: Date.now() - startMs };
        }
        const detections = parseDfineConditionsOutput(
          logitsTensor.data as Float32Array,
          logitsTensor.dims as readonly number[],
          boxesTensor.data as Float32Array,
          boxesTensor.dims as readonly number[],
          confThreshold
        );
        return { detections, backend, elapsedMs: Date.now() - startMs };
      }

      const { tensorData, meta } = letterboxRgbForYolo(decoded.rgba, decoded.width, decoded.height, 640);
      const inputTensor = new ort.Tensor('float32', tensorData, [1, 3, 640, 640]);
      const outputs = await session.run({ [inputName]: inputTensor });
      const outputName = session.outputNames?.[0] || Object.keys(outputs)[0];
      const outTensor = outputs[outputName];
      if (!outTensor?.data) {
        return { detections: [], backend, elapsedMs: Date.now() - startMs };
      }

      const detections = parseYoloMultiConditionsOutput(
        outTensor.data as Float32Array,
        outTensor.dims as readonly number[],
        decoded.width,
        decoded.height,
        meta,
        confThreshold
      );
      return { detections, backend, elapsedMs: Date.now() - startMs };
    });
  } catch {
    return { detections: [], backend: 'none', elapsedMs: Date.now() - startMs };
  }
}
