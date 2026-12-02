import { RadiographicExam } from '../data/radiologyMockData';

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

/**
 * Optional Level-2 specialist segmentation adapter (e.g., serverless YOLOv8-seg / YOLO11-seg
 * trained on Tufts/DENTEX). Returns null immediately when no endpoint is configured.
 */
export async function runSpecialistToothSegmentation(
  base64: string,
  modality: RadiographicExam['modality']
): Promise<SpecialistToothSegment[] | null> {
  const endpoint = getSpecialistSegEndpoint();
  if (!endpoint || !base64) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (endpoint.apiKey) {
      headers['Authorization'] = `Bearer ${endpoint.apiKey}`;
    }

    const res = await fetch(endpoint.url, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({ imageBase64: base64, modality }),
    });
    if (!res.ok) return null;

    const data = await res.json();
    const rawItems = Array.isArray(data) ? data : Array.isArray(data?.segments) ? data.segments : [];
    if (rawItems.length === 0) return null;

    const segments: SpecialistToothSegment[] = [];
    for (const item of rawItems) {
      const box = item?.box_2d ?? item?.box2d;
      if (!Array.isArray(box) || box.length !== 4) continue;
      const nums = box.map((v: any) => Number(v));
      if (nums.some((v: number) => !Number.isFinite(v))) continue;

      const clamp = (v: number) => Math.max(0, Math.min(1000, Math.round(v)));
      const y1 = clamp(Math.min(nums[0], nums[2]));
      const x1 = clamp(Math.min(nums[1], nums[3]));
      const y2 = clamp(Math.max(nums[0], nums[2]));
      const x2 = clamp(Math.max(nums[1], nums[3]));
      if (x2 - x1 < 4 || y2 - y1 < 4) continue;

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
        box2d: [y1, x1, y2, x2],
        mask,
        label: String(item?.label || (toothNumber ? `tooth ${toothNumber}` : 'tooth')).trim(),
        toothNumber,
      });
    }

    return segments.length > 0 ? segments : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
