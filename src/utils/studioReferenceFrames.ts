import { estimateSceneCutsFromSignatures } from './marketingStudioUtils';

export interface ExtractedReferenceFrames {
  frames: Array<{ dataUrl: string; timeSec: number }>;
  durationSec: number;
  estimatedCuts: number;
  /** Cena(s) detectada(s) pela sondagem densa (cortes + 1). */
  sceneCount: number;
  /** Intensidade média de movimento entre sondagens fora de cortes (0..1). */
  motionScore: number;
}

const MAX_FRAME_WIDTH = 480;
const SIGNATURE_GRID = 8;
const CUT_THRESHOLD = 0.16;

function meanAbsDiff(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let sum = 0;
  for (let i = 0; i < len; i++) sum += Math.abs(b[i] - a[i]);
  return sum / len;
}

/**
 * Tempos de corte detectados comparando assinaturas consecutivas da sondagem.
 * Pura e testável (sem DOM).
 */
export function detectCutTimesFromSignatures(
  signatures: number[][],
  probeTimesSec: number[],
  threshold = CUT_THRESHOLD
): { cutTimesSec: number[]; cutIndices: number[] } {
  const cutTimesSec: number[] = [];
  const cutIndices: number[] = [];
  for (let i = 1; i < signatures.length; i++) {
    if (meanAbsDiff(signatures[i - 1], signatures[i]) > threshold && probeTimesSec[i] != null) {
      cutIndices.push(i);
      cutTimesSec.push(probeTimesSec[i]);
    }
  }
  return { cutTimesSec, cutIndices };
}

/** Movimento médio (0..1) entre sondagens consecutivas que não são corte. */
export function motionScoreFromSignatures(
  signatures: number[][],
  cutIndices: number[] = []
): number {
  const cutSet = new Set(cutIndices);
  let sum = 0;
  let count = 0;
  for (let i = 1; i < signatures.length; i++) {
    if (cutSet.has(i)) continue;
    sum += meanAbsDiff(signatures[i - 1], signatures[i]);
    count += 1;
  }
  return count > 0 ? Math.min(1, sum / count) : 0;
}

/**
 * Escolhe os instantes dos frames enviados à IA:
 * - 3+ cenas: o meio de cada cena (amostra representativa por cena), até maxFrames;
 * - 1-2 cenas longas: amostras espaçadas uniformes para revelar progresso/zoom.
 * Pura e testável (sem DOM).
 */
export function selectSceneSampleTimes(
  durationSec: number,
  cutTimesSec: number[],
  maxFrames = 12
): number[] {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return [];
  const cap = Math.max(1, Math.min(24, Math.round(maxFrames)));
  const cuts = Array.from(
    new Set(
      cutTimesSec
        .filter((t) => Number.isFinite(t) && t > 0.3 && t < durationSec - 0.3)
        .map((t) => Number(t.toFixed(3)))
    )
  ).sort((a, b) => a - b);

  const clamp = (t: number) => Math.min(durationSec - 0.05, Math.max(0.05, t));
  let picks: number[];
  if (cuts.length >= 2) {
    const boundaries = [0, ...cuts, durationSec];
    const mids: number[] = [];
    for (let i = 0; i < boundaries.length - 1; i++) {
      mids.push(clamp((boundaries[i] + boundaries[i + 1]) / 2));
    }
    if (mids.length <= cap) {
      picks = mids;
    } else {
      picks = [];
      for (let i = 0; i < cap; i++) {
        const idx = Math.round((i * (mids.length - 1)) / Math.max(1, cap - 1));
        picks.push(mids[idx]);
      }
    }
  } else {
    picks = [];
    for (let i = 0; i < cap; i++) {
      picks.push(clamp(((i + 0.5) / cap) * durationSec));
    }
  }
  return Array.from(new Set(picks.map((t) => Number(t.toFixed(3))))).sort((a, b) => a - b);
}

function waitForSeek(video: HTMLVideoElement, targetSec: number, timeoutMs = 2500): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      resolve(ok);
    };
    video.addEventListener('seeked', () => finish(true), { once: true });
    video.addEventListener('error', () => finish(false), { once: true });
    setTimeout(() => finish(false), timeoutMs);
    try {
      video.currentTime = targetSec;
    } catch {
      finish(false);
    }
  });
}

function frameSignature(source: HTMLCanvasElement, grid = SIGNATURE_GRID): number[] {
  const small = document.createElement('canvas');
  small.width = grid;
  small.height = grid;
  const smallCtx = small.getContext('2d', { willReadFrequently: true });
  if (!smallCtx) return [];
  smallCtx.drawImage(source, 0, 0, grid, grid);
  const data = smallCtx.getImageData(0, 0, grid, grid).data;
  const signature: number[] = [];
  let i = 0;
  while (i < data.length) {
    signature.push((0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255);
    i += 4;
  }
  return signature;
}

/**
 * Análise de referência de um vídeo enviado:
 * 1) sonda o vídeo a cada 0,5s (1s em vídeos longos) só com assinaturas pequenas
 *    para detectar CORTES e medir MOVIMENTO — barato e denso;
 * 2) captura frames nítidos no meio de cada cena detectada (até maxFrames).
 * Frames isolados não mostram easing/velocidade; por isso as métricas de
 * sondagem (cortes/min e movimento) acompanham as amostras no prompt da IA.
 */
export async function extractFramesFromVideoFile(
  file: File,
  maxFrames = 12
): Promise<ExtractedReferenceFrames> {
  if (typeof document === 'undefined') {
    throw new Error('Extração de frames disponível apenas no navegador.');
  }
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Tempo esgotado ao abrir o vídeo.')), 15000);
      video.onloadedmetadata = () => {
        clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        clearTimeout(timer);
        reject(new Error('Não foi possível abrir este arquivo de vídeo.'));
      };
    });
    const durationSec = Number.isFinite(video.duration) ? video.duration : 0;
    if (durationSec <= 0) throw new Error('Vídeo sem duração válida.');

    // 1) Sondagem densa (só assinaturas) em ordem crescente de tempo
    const probeInterval = durationSec > 45 ? 1 : 0.5;
    const maxProbes = 90;
    const probeTimesAll: number[] = [];
    for (let t = probeInterval / 2; t < durationSec && probeTimesAll.length < maxProbes; t += probeInterval) {
      probeTimesAll.push(Number(t.toFixed(3)));
    }
    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = 96;
    probeCanvas.height = 54;
    const probeCtx = probeCanvas.getContext('2d', { willReadFrequently: true });
    if (!probeCtx) throw new Error('Canvas indisponível para analisar o vídeo.');
    const probeTimes: number[] = [];
    const signatures: number[][] = [];
    for (const timeSec of probeTimesAll) {
      const ok = await waitForSeek(video, Math.min(durationSec - 0.05, timeSec));
      if (!ok) continue;
      probeCtx.drawImage(video, 0, 0, probeCanvas.width, probeCanvas.height);
      probeTimes.push(timeSec);
      signatures.push(frameSignature(probeCanvas));
    }
    const { cutTimesSec, cutIndices } = detectCutTimesFromSignatures(signatures, probeTimes);
    const estimatedCuts = estimateSceneCutsFromSignatures(signatures, CUT_THRESHOLD);
    const motionScore = motionScoreFromSignatures(signatures, cutIndices);

    // 2) Capturas nítidas nos instantes escolhidos por cena
    const selectedTimes = selectSceneSampleTimes(durationSec, cutTimesSec, maxFrames);
    const width = Math.min(MAX_FRAME_WIDTH, video.videoWidth || MAX_FRAME_WIDTH);
    const height = Math.max(2, Math.round((video.videoHeight || 270) * (width / (video.videoWidth || MAX_FRAME_WIDTH))));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas indisponível para capturar os frames.');
    const frames: Array<{ dataUrl: string; timeSec: number }> = [];
    for (const timeSec of selectedTimes) {
      const ok = await waitForSeek(video, timeSec);
      if (!ok) continue;
      ctx.drawImage(video, 0, 0, width, height);
      frames.push({ dataUrl: canvas.toDataURL('image/jpeg', 0.8), timeSec });
    }
    if (frames.length === 0) throw new Error('Não foi possível extrair frames deste vídeo.');
    return {
      frames,
      durationSec,
      estimatedCuts,
      sceneCount: cutTimesSec.length + 1,
      motionScore,
    };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}
