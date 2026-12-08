import {
  applyClaheToRgba,
  applyWallisBandNormalization,
  convertToLuminanceGrayscale,
  detectLetterboxBounds,
} from '../utils/imageProcessingCore';

export type WorkerEncodeMime = 'image/webp' | 'image/jpeg';

export interface WorkerLetterboxRequest {
  id: number;
  type: 'letterbox';
  blob: Blob;
  maxDim?: number;
  quality?: number;
}

export interface WorkerClaheRequest {
  id: number;
  type: 'clahe';
  width: number;
  height: number;
  buffer: ArrayBuffer;
  gridSize?: number;
  clipLimit?: number;
  blend?: number;
}

export type ExamImageWorkerRequest = WorkerLetterboxRequest | WorkerClaheRequest;

export interface WorkerCropBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
  origWidth: number;
  origHeight: number;
}

export interface WorkerLetterboxResult {
  base64: string;
  highResBase64?: string;
  segBase64: string;
  highResSegBase64: string;
  triageBase64: string;
  boxesBase64: string;
  mimeType: WorkerEncodeMime;
  dataUrl: string;
  cropRect: { x: number; y: number; w: number; h: number };
  cropBounds: WorkerCropBounds;
  wasCropped: boolean;
  width: number;
  height: number;
}

export interface WorkerClaheResult {
  buffer: ArrayBuffer;
  width: number;
  height: number;
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return self.btoa(binary);
}

let cachedSupportedMime: WorkerEncodeMime | null = null;

async function encodeOffscreen(
  canvas: OffscreenCanvas,
  quality: number
): Promise<{ base64: string; dataUrl: string; mimeType: WorkerEncodeMime }> {
  let blob: Blob | null = null;
  let mimeType: WorkerEncodeMime = 'image/jpeg';

  if (cachedSupportedMime !== 'image/jpeg') {
    try {
      const candidate = await canvas.convertToBlob({ type: 'image/webp', quality });
      if (candidate && candidate.type === 'image/webp') {
        blob = candidate;
        mimeType = 'image/webp';
        cachedSupportedMime = 'image/webp';
      } else {
        cachedSupportedMime = 'image/jpeg';
      }
    } catch {
      cachedSupportedMime = 'image/jpeg';
    }
  }

  if (!blob) {
    blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
    mimeType = 'image/jpeg';
  }

  const ab = await blob.arrayBuffer();
  const base64 = uint8ToBase64(new Uint8Array(ab));
  return {
    base64,
    dataUrl: `data:${mimeType};base64,${base64}`,
    mimeType,
  };
}

async function encodeScaledOffscreen(
  source: OffscreenCanvas,
  maxDim: number,
  quality: number,
  enhanceForAi = false
): Promise<{ base64: string; dataUrl: string; mimeType: WorkerEncodeMime }> {
  const sw = source.width;
  const sh = source.height;
  let tw = sw;
  let th = sh;
  if (tw > maxDim || th > maxDim) {
    const scale = maxDim / Math.max(tw, th);
    tw = Math.max(1, Math.round(tw * scale));
    th = Math.max(1, Math.round(th * scale));
  }
  const c = new OffscreenCanvas(tw, th);
  const ctx = c.getContext('2d');
  if (!ctx) {
    throw new Error('2D context unavailable in worker');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, tw, th);
  if (enhanceForAi && tw >= 16 && th >= 16) {
    const imgData = ctx.getImageData(0, 0, tw, th);
    convertToLuminanceGrayscale(imgData.data, tw, th);
    applyWallisBandNormalization(imgData.data, tw, th);
    applyClaheToRgba(imgData.data, tw, th, 8, 1.8, 0.68, true);
    ctx.putImageData(imgData, 0, 0);
  }
  return encodeOffscreen(c, quality);
}

async function handleLetterbox(req: WorkerLetterboxRequest): Promise<WorkerLetterboxResult> {
  const maxDim = req.maxDim ?? 1280;
  const quality = req.quality ?? 0.85;

  const bitmap = await createImageBitmap(req.blob);
  const w = bitmap.width;
  const h = bitmap.height;

  const fullCanvas = new OffscreenCanvas(w, h);
  const fullCtx = fullCanvas.getContext('2d');
  if (!fullCtx) {
    bitmap.close();
    throw new Error('OffscreenCanvas 2D context unavailable');
  }

  fullCtx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();

  const imgData = fullCtx.getImageData(0, 0, w, h);
  const bounds = detectLetterboxBounds(imgData.data, w, h);

  let activeCanvas = fullCanvas;
  let cropRect = { x: 0, y: 0, w: 1, h: 1 };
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
    const cropCanvas = new OffscreenCanvas(cw, ch);
    const cropCtx = cropCanvas.getContext('2d');
    if (cropCtx) {
      cropCtx.drawImage(fullCanvas, bounds.left, bounds.top, cw, ch, 0, 0, cw, ch);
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

  const aiEncoded = await encodeScaledOffscreen(activeCanvas, maxDim, quality, true);
  const needsHighRes = Math.max(activeCanvas.width, activeCanvas.height) > maxDim;
  const [displayEncoded, highResEncoded] = await Promise.all([
    bounds.wasCropped
      ? encodeScaledOffscreen(activeCanvas, Math.max(maxDim, 1536), 0.9, false)
      : Promise.resolve(null),
    needsHighRes
      ? encodeScaledOffscreen(activeCanvas, 1920, Math.min(0.9, quality + 0.03), true)
      : Promise.resolve(aiEncoded),
  ]);

  const highResB64 = highResEncoded.base64 || aiEncoded.base64;

  return {
    base64: aiEncoded.base64,
    highResBase64: highResB64,
    segBase64: aiEncoded.base64,
    highResSegBase64: highResB64,
    triageBase64: aiEncoded.base64,
    boxesBase64: aiEncoded.base64,
    mimeType: aiEncoded.mimeType,
    dataUrl: displayEncoded ? displayEncoded.dataUrl : '',
    cropRect,
    cropBounds,
    wasCropped: bounds.wasCropped,
    width: activeCanvas.width,
    height: activeCanvas.height,
  };
}

self.onmessage = async (event: MessageEvent<ExamImageWorkerRequest>) => {
  const req = event.data;
  try {
    if (req.type === 'letterbox') {
      const result = await handleLetterbox(req);
      self.postMessage({ id: req.id, result });
      return;
    }

    if (req.type === 'clahe') {
      const view = new Uint8ClampedArray(req.buffer);
      applyClaheToRgba(
        view,
        req.width,
        req.height,
        req.gridSize ?? 8,
        req.clipLimit ?? 1.8,
        req.blend ?? 0.68,
        true
      );
      const outBuffer = view.buffer;
      self.postMessage(
        { id: req.id, result: { buffer: outBuffer, width: req.width, height: req.height } },
        [outBuffer] as any
      );
      return;
    }
  } catch (err: any) {
    self.postMessage({
      id: req.id,
      error: err?.message || 'Erro ao processar imagem no Web Worker.',
    });
  }
};
