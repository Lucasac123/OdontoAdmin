import { RadiographicExam } from '../data/radiologyMockData';
import {
  getActiveSpecialistModelForExam,
  resolveDentalSpecialistModality,
} from './specializedDentalAiRegistry';

/**
 * Maps Universal tooth numbering (1..32) to FDI notation (18..11, 21..28, 38..31, 41..48).
 */
export const UNIVERSAL_TO_FDI: Record<number, number> = {
  1: 18, 2: 17, 3: 16, 4: 15, 5: 14, 6: 13, 7: 12, 8: 11,
  9: 21, 10: 22, 11: 23, 12: 24, 13: 25, 14: 26, 15: 27, 16: 28,
  17: 38, 18: 37, 19: 36, 20: 35, 21: 34, 22: 33, 23: 32, 24: 31,
  25: 41, 26: 42, 27: 43, 28: 44, 29: 45, 30: 46, 31: 47, 32: 48,
};

export function universalToFdi(n: number): number | undefined {
  if (!Number.isInteger(n)) return undefined;
  return UNIVERSAL_TO_FDI[n];
}

export interface SpecialistToothSegment {
  box2d: [number, number, number, number];
  mask?: string;
  label: string;
  toothNumber?: number;
}

export interface SpecialistConditionDetection {
  className: string;
  confidence: number;
  box2d: [number, number, number, number];
  toothNumber?: number;
}

export interface SpecialistDentalAnalysisResult {
  segments: SpecialistToothSegment[];
  conditions: SpecialistConditionDetection[];
  modelInfo?: string;
}

export function getSpecialistSegEndpoint(): { url: string; apiKey: string } | null {
  const envUrl =
    typeof import.meta !== 'undefined' && (import.meta as any).env
      ? String((import.meta as any).env.VITE_DENTAL_SEG_ENDPOINT || '').trim()
      : '';
  const localUrl =
    typeof window !== 'undefined' && typeof localStorage !== 'undefined'
      ? (localStorage.getItem('odontoadmin_dental_seg_endpoint') || '').trim()
      : '';

  const url = localUrl || envUrl;
  if (!url) return null;

  const envKey =
    typeof import.meta !== 'undefined' && (import.meta as any).env
      ? String((import.meta as any).env.VITE_DENTAL_SEG_API_KEY || '').trim()
      : '';
  const localKey =
    typeof window !== 'undefined' && typeof localStorage !== 'undefined'
      ? (localStorage.getItem('odontoadmin_dental_seg_api_key') || '').trim()
      : '';

  return { url, apiKey: localKey || envKey };
}

function normalizeBox1000(box: unknown): [number, number, number, number] | null {
  if (!Array.isArray(box) || box.length !== 4) return null;
  const nums = box.map((v: any) => Number(v));
  if (nums.some((v: number) => !Number.isFinite(v))) return null;

  const clamp = (v: number) => Math.max(0, Math.min(1000, Math.round(v)));
  const y1 = clamp(Math.min(nums[0], nums[2]));
  const x1 = clamp(Math.min(nums[1], nums[3]));
  const y2 = clamp(Math.max(nums[0], nums[2]));
  const x2 = clamp(Math.max(nums[1], nums[3]));
  if (x2 - x1 < 4 || y2 - y1 < 4) return null;
  return [y1, x1, y2, x2];
}

/**
 * Parses JSON payload from a specialist segmentation/detection endpoint (supports both
 * legacy `[segments...]` arrays and `{ segments, conditions, modelInfo }` from Argos-DentSight).
 */
export function parseSpecialistAnalysisPayload(
  data: any
): SpecialistDentalAnalysisResult | null {
  if (!data || typeof data !== 'object') return null;

  const rawItems = Array.isArray(data)
    ? data
    : Array.isArray(data?.segments)
      ? data.segments
      : [];
  const rawConditions = Array.isArray(data?.conditions) ? data.conditions : [];

  const segments: SpecialistToothSegment[] = [];
  for (const item of rawItems) {
    const box2d = normalizeBox1000(item?.box_2d ?? item?.box2d);
    if (!box2d) continue;

    let toothNumber: number | undefined;
    if (Number.isInteger(Number(item?.toothNumber))) {
      toothNumber = Number(item.toothNumber);
    } else if (Number.isInteger(Number(item?.universalNumber))) {
      toothNumber = universalToFdi(Number(item.universalNumber));
    }

    const rawMask = typeof item?.mask === 'string' ? item.mask.trim() : '';
    const mask = rawMask.startsWith('data:image/')
      ? rawMask
      : /^iVBOR[A-Za-z0-9+/=]{30,}$/.test(rawMask)
        ? `data:image/png;base64,${rawMask}`
        : undefined;

    segments.push({
      box2d,
      mask,
      label: String(item?.label || (toothNumber ? `tooth ${toothNumber}` : 'tooth')).trim(),
      toothNumber,
    });
  }

  const conditions: SpecialistConditionDetection[] = [];
  for (const cond of rawConditions) {
    const box2d = normalizeBox1000(cond?.box_2d ?? cond?.box2d);
    const className = String(cond?.className || cond?.condition || '').trim();
    const confidence = Number(cond?.confidence ?? cond?.score ?? 0);
    if (!box2d || !className || !Number.isFinite(confidence)) continue;

    const rawTooth = Number(cond?.toothNumber);
    const toothNumber = Number.isInteger(rawTooth) && rawTooth >= 11 ? rawTooth : undefined;
    conditions.push({
      className,
      confidence,
      box2d,
      ...(toothNumber ? { toothNumber } : {}),
    });
  }

  if (segments.length === 0 && conditions.length === 0) return null;
  return {
    segments,
    conditions,
    modelInfo: typeof data?.modelInfo === 'string' ? data.modelInfo : undefined,
  };
}

/**
 * Modality-routed specialist dental AI inference:
 * - Panorâmica -> Argos-DentSight / DENTEX / Diagnocat 2D
 * - Periapical / Interproximal -> Periapical Caries & Apex YOLO / Pearl / VideaAI
 * - Tomografia CBCT -> ToothFairy2/3 (nnU-Net / U-Mamba2) / Diagnocat 3D
 * - Modelo 3D STL -> 3DTeethSeg / MeshSegNet
 *
 * Calls our server-side proxy (/api/dental-specialist) which resolves either server env secrets
 * (`DENTAL_AI_{MODALITY}_ENDPOINT`) or user-configured specialty endpoints safely.
 */
export async function runSpecialistDentalAnalysis(
  base64: string,
  modality: RadiographicExam['modality'],
  signal?: AbortSignal
): Promise<SpecialistDentalAnalysisResult | null> {
  if (!base64) return null;

  const specialistModality = resolveDentalSpecialistModality(
    modality,
    modality === 'escaneamento'
  );
  const active = getActiveSpecialistModelForExam(modality, modality === 'escaneamento');
  const legacyEndpoint = getSpecialistSegEndpoint();
  const customEndpointUrl =
    active.config.endpointUrl ||
    (specialistModality === 'panoramic' ? legacyEndpoint?.url || '' : '');
  const customApiKey =
    active.config.apiKey ||
    (specialistModality === 'panoramic' ? legacyEndpoint?.apiKey || '' : '');

  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  signal?.addEventListener('abort', onParentAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), 35000);

  try {
    const res = await fetch('/api/dental-specialist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        modality: specialistModality,
        imageBase64: base64,
        customEndpoint: customEndpointUrl || undefined,
        customApiKey: customApiKey || undefined,
        modelId: active.model.id,
      }),
    });
    if (!res.ok) return null;

    const data = await res.json();
    if (!data?.configured) return null;
    const parsed = parseSpecialistAnalysisPayload(data);
    if (!parsed) return null;
    return {
      ...parsed,
      modelInfo:
        parsed.modelInfo ||
        `${active.model.name} (${active.track.shortLabel})`,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onParentAbort);
  }
}

/**
 * Backward-compatible wrapper returning only Stage-1 tooth segments.
 */
export async function runSpecialistToothSegmentation(
  base64: string,
  modality: RadiographicExam['modality']
): Promise<SpecialistToothSegment[] | null> {
  const result = await runSpecialistDentalAnalysis(base64, modality);
  return result && result.segments.length > 0 ? result.segments : null;
}
