/**
 * TEST-ONLY loader for the candidate FDI segmentation model
 * (Waheed007/dental-teeth-yolo26s-seg, AGPL-3.0).
 *
 * Rules for this module:
 * - OFF by default. It only runs when `odonto:fdiCandidateTest` is '1' in
 *   localStorage (set via the comparison screen URL ?fdiCandidateTest=1).
 * - Runs 100% in the browser from a LOCAL file
 *   (/test-models/waheed-fdi-seg-fp16.onnx). No patient image is sent to any
 *   external API and no Vercel function is involved.
 * - The weights file is deliberately NOT committed (download it locally with
 *   `node scripts/download-fdi-candidate.mjs`). It must not be shipped in the
 *   product without complying with AGPL-3.0 (see PR / public/models README).
 * - The current bundled FDI model stays the default everywhere else; this
 *   module is only used by the owner-only comparison screen.
 */
export const FDI_CANDIDATE_TEST_STORAGE_KEY = 'odonto:fdiCandidateTest';
export const CANDIDATE_MODEL_URL = '/test-models/waheed-fdi-seg-fp16.onnx';
export const CANDIDATE_MODEL_REPO = 'Waheed007/dental-teeth-yolo26s-seg';
export const CANDIDATE_MODEL_LICENSE = 'AGPL-3.0';
export const CANDIDATE_MODEL_FILE_BYTES = 21060140;
/** Class index -> FDI, as embedded in the model's own `names` metadata. */
export const CANDIDATE_FDI_CLASSES: number[] = [
  18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28,
  38, 37, 36, 35, 34, 33, 32, 31, 41, 42, 43, 44, 45, 46, 47, 48,
];
export const CANDIDATE_INPUT_WIDTH = 1024;
export const CANDIDATE_INPUT_HEIGHT = 512;

export interface CandidateTooth {
  toothNumber: number;
  confidence: number;
  /** [ymin, xmin, ymax, xmax] in 0..1000, same convention as the current FDI model. */
  box2d: [number, number, number, number];
}

export interface CandidateLetterboxMeta {
  origW: number;
  origH: number;
  inputW: number;
  inputH: number;
  scale: number;
  padX: number;
  padY: number;
}

export interface CandidateFdiResult {
  teeth: CandidateTooth[];
  backend: 'wasm' | 'none';
  elapsedMs: number;
  modelLoadMs: number;
  modelBytes: number;
  available: boolean;
  message: string;
}

export function isFdiCandidateTestEnabled(): boolean {
  try {
    return localStorage.getItem(FDI_CANDIDATE_TEST_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

const clamp1000 = (v: number) => Math.max(0, Math.min(1000, Math.round(v)));

function iou(a: CandidateTooth['box2d'], b: CandidateTooth['box2d']): number {
  const y1 = Math.max(a[0], b[0]);
  const x1 = Math.max(a[1], b[1]);
  const y2 = Math.min(a[2], b[2]);
  const x2 = Math.min(a[3], b[3]);
  const inter = Math.max(0, y2 - y1) * Math.max(0, x2 - x1);
  const areaA = Math.max(0, a[2] - a[0]) * Math.max(0, a[3] - a[1]);
  const areaB = Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
  const union = areaA + areaB - inter;
  return union > 0 ? inter / union : 0;
}

/**
 * Pure parser for the candidate YOLO-seg detection output.
 * Handles [1, C, N] and [1, N, C] layouts where C = 4 + 32 classes + mask
 * coefficients (ignored here: this test mode compares NUMBERING, and boxes
 * carry the FDI class). Coordinates are cxcywh in input-image pixels.
 */
export function parseCandidateSegOutput(
  data: Float32Array | number[],
  dims: readonly number[],
  meta: CandidateLetterboxMeta,
  confThreshold = 0.25
): CandidateTooth[] {
  if (!data || data.length === 0 || !dims || dims.length < 2) return [];
  const numClasses = CANDIDATE_FDI_CLASSES.length;
  let rows: number;
  let channels: number;
  let transposed: boolean; // true when layout is [1, C, N]
  if (dims.length === 3 && dims[1] >= 4 + numClasses) {
    channels = dims[1];
    rows = dims[2];
    transposed = true;
  } else if (dims.length === 3 && dims[2] >= 4 + numClasses) {
    rows = dims[1];
    channels = dims[2];
    transposed = false;
  } else if (dims.length === 2 && dims[1] >= 4 + numClasses) {
    rows = dims[0];
    channels = dims[1];
    transposed = false;
  } else {
    return [];
  }
  const at = (r: number, c: number) => Number(data[transposed ? c * rows + r : r * channels + c]);
  const candidates: CandidateTooth[] = [];
  for (let i = 0; i < rows; i++) {
    let bestCls = -1;
    let bestConf = confThreshold;
    for (let c = 0; c < numClasses; c++) {
      const conf = at(i, 4 + c);
      if (Number.isFinite(conf) && conf > bestConf) {
        bestConf = conf;
        bestCls = c;
      }
    }
    if (bestCls < 0) continue;
    const cx = at(i, 0);
    const cy = at(i, 1);
    const w = at(i, 2);
    const h = at(i, 3);
    if (![cx, cy, w, h].every(Number.isFinite) || w <= 0 || h <= 0) continue;
    const toOrig = (px: number, py: number): [number, number] => [
      ((px - meta.padX) / meta.scale / Math.max(1, meta.origW)) * 1000,
      ((py - meta.padY) / meta.scale / Math.max(1, meta.origH)) * 1000,
    ];
    const [xmin, ymin] = toOrig(cx - w / 2, cy - h / 2);
    const [xmax, ymax] = toOrig(cx + w / 2, cy + h / 2);
    const box2d: CandidateTooth['box2d'] = [
      clamp1000(ymin),
      clamp1000(xmin),
      clamp1000(ymax),
      clamp1000(xmax),
    ];
    if (box2d[3] - box2d[1] < 4 || box2d[2] - box2d[0] < 4) continue;
    candidates.push({
      toothNumber: CANDIDATE_FDI_CLASSES[bestCls],
      confidence: Number(Math.min(1, bestConf).toFixed(4)),
      box2d,
    });
  }
  candidates.sort((a, b) => b.confidence - a.confidence);
  const kept: CandidateTooth[] = [];
  for (const cand of candidates) {
    if (kept.some(k => iou(k.box2d, cand.box2d) > 0.5)) continue;
    kept.push(cand);
  }
  return kept;
}

let cachedSession: any = null;
let cachedModelBytes = 0;
let sessionPromise: Promise<{ session: any; modelLoadMs: number; modelBytes: number }> | null = null;

async function getOrCreateCandidateSession(): Promise<{
  session: any;
  modelLoadMs: number;
  modelBytes: number;
}> {
  if (cachedSession) return { session: cachedSession, modelLoadMs: 0, modelBytes: cachedModelBytes };
  if (sessionPromise) return sessionPromise;
  const loadStart = Date.now();
  sessionPromise = (async () => {
    const ort = await import('onnxruntime-web');
    (ort as any).env.wasm.wasmPaths = '/models/ort/';
    const res = await fetch(CANDIDATE_MODEL_URL);
    if (!res.ok) {
      throw new Error(
        `Modelo candidato não encontrado em ${CANDIDATE_MODEL_URL} (HTTP ${res.status}). Baixe com: node scripts/download-fdi-candidate.mjs`
      );
    }
    const buffer = await res.arrayBuffer();
    cachedModelBytes = buffer.byteLength;
    const session = await ort.InferenceSession.create(buffer, {
      executionProviders: ['wasm'],
    });
    cachedSession = session;
    return { session, modelLoadMs: Date.now() - loadStart, modelBytes: cachedModelBytes };
  })();
  try {
    return await sessionPromise;
  } catch (err) {
    sessionPromise = null;
    throw err;
  }
}

/** Runs the candidate model locally on a data-URL image. Never sends the image anywhere. */
export async function runCandidateFdiDetection(dataUrl: string): Promise<CandidateFdiResult> {
  const startMs = Date.now();
  const unavailable = (message: string): CandidateFdiResult => ({
    teeth: [],
    backend: 'none',
    elapsedMs: Date.now() - startMs,
    modelLoadMs: 0,
    modelBytes: cachedModelBytes,
    available: false,
    message,
  });
  if (!isFdiCandidateTestEnabled()) {
    return unavailable('Teste do modelo candidato desligado (padrão). Ative com ?fdiCandidateTest=1 na URL.');
  }
  if (typeof window === 'undefined' || !dataUrl) return unavailable('Imagem não carregada.');
  try {
    const bitmap = await createImageBitmap(
      await (await fetch(dataUrl)).blob()
    ).catch(async () => {
      const img = new Image();
      img.src = dataUrl;
      await img.decode();
      return img;
    });
    const origW = (bitmap as ImageBitmap).width || (bitmap as HTMLImageElement).naturalWidth;
    const origH = (bitmap as ImageBitmap).height || (bitmap as HTMLImageElement).naturalHeight;
    if (!origW || !origH) return unavailable('Não foi possível ler as dimensões da imagem.');
    const scale = Math.min(CANDIDATE_INPUT_WIDTH / origW, CANDIDATE_INPUT_HEIGHT / origH);
    const resizedW = Math.round(origW * scale);
    const resizedH = Math.round(origH * scale);
    const padX = (CANDIDATE_INPUT_WIDTH - resizedW) / 2;
    const padY = (CANDIDATE_INPUT_HEIGHT - resizedH) / 2;
    const canvas = document.createElement('canvas');
    canvas.width = CANDIDATE_INPUT_WIDTH;
    canvas.height = CANDIDATE_INPUT_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) return unavailable('Canvas 2D indisponível neste navegador.');
    ctx.fillStyle = 'rgb(114,114,114)';
    ctx.fillRect(0, 0, CANDIDATE_INPUT_WIDTH, CANDIDATE_INPUT_HEIGHT);
    ctx.drawImage(bitmap as any, padX, padY, resizedW, resizedH);
    const imageData = ctx.getImageData(0, 0, CANDIDATE_INPUT_WIDTH, CANDIDATE_INPUT_HEIGHT);
    const ort = await import('onnxruntime-web');
    const { session, modelLoadMs, modelBytes } = await getOrCreateCandidateSession();
    const inputName = session.inputNames?.[0] || 'images';
    const tensorData = new Float32Array(3 * CANDIDATE_INPUT_WIDTH * CANDIDATE_INPUT_HEIGHT);
    const pixels = CANDIDATE_INPUT_WIDTH * CANDIDATE_INPUT_HEIGHT;
    for (let i = 0; i < pixels; i++) {
      tensorData[i] = imageData.data[i * 4] / 255;
      tensorData[pixels + i] = imageData.data[i * 4 + 1] / 255;
      tensorData[2 * pixels + i] = imageData.data[i * 4 + 2] / 255;
    }
    const inputTensor = new ort.Tensor('float32', tensorData, [
      1,
      3,
      CANDIDATE_INPUT_HEIGHT,
      CANDIDATE_INPUT_WIDTH,
    ]);
    const outputs = await session.run({ [inputName]: inputTensor });
    const detTensor = Object.values(outputs).find((t: any) =>
      Array.isArray(t?.dims) && t.dims.length === 3 && t.dims[1] >= 4 + CANDIDATE_FDI_CLASSES.length
    ) as any;
    if (!detTensor?.data) return unavailable('Saída de detecções não encontrada no modelo candidato.');
    const teeth = parseCandidateSegOutput(
      detTensor.data as Float32Array,
      detTensor.dims as readonly number[],
      {
        origW,
        origH,
        inputW: CANDIDATE_INPUT_WIDTH,
        inputH: CANDIDATE_INPUT_HEIGHT,
        scale,
        padX,
        padY,
      }
    );
    return {
      teeth,
      backend: 'wasm',
      elapsedMs: Date.now() - startMs,
      modelLoadMs,
      modelBytes,
      available: true,
      message: teeth.length ? '' : 'Modelo rodou, mas não encontrou dentes acima do limiar.',
    };
  } catch (err) {
    return unavailable(err instanceof Error ? err.message : 'Falha ao rodar o modelo candidato em teste.');
  }
}
