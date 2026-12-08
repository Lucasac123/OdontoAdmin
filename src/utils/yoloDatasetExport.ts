import { RadiographicExam } from '../data/radiologyMockData';
import { ONNX_FDI_TOOTH_CLASSES } from '../services/onnxDentalDetector';

export const YOLO_PATHOLOGY_CLASSES = [
  'caries',
  'restoration',
  'endodontic',
  'periapical',
  'impacted',
  'implant',
  'bone_loss',
  'tooth_germ',
] as const;

export interface YoloExportAnnotations {
  teethYoloTxt: string;
  findingsYoloTxt: string;
  classes: {
    teeth: readonly number[];
    findings: readonly string[];
  };
  anonymizedManifestJson: string;
  teethCount: number;
  findingsCount: number;
}

const FDI_CLASS_INDEX = new Map<number, number>(
  ONNX_FDI_TOOTH_CLASSES.map((fdi, idx) => [fdi, idx])
);

const PATHOLOGY_CLASS_INDEX = new Map<string, number>(
  YOLO_PATHOLOGY_CLASSES.map((cls, idx) => [cls, idx])
);

function boxToYoloCoords(box2d: [number, number, number, number]): {
  cx: string;
  cy: string;
  w: string;
  h: string;
} | null {
  const [y1, x1, y2, x2] = box2d;
  const minY = Math.max(0, Math.min(1000, Math.min(y1, y2)));
  const minX = Math.max(0, Math.min(1000, Math.min(x1, x2)));
  const maxY = Math.max(0, Math.min(1000, Math.max(y1, y2)));
  const maxX = Math.max(0, Math.min(1000, Math.max(x1, x2)));
  const bw = (maxX - minX) / 1000;
  const bh = (maxY - minY) / 1000;
  if (bw < 0.004 || bh < 0.004) return null;
  const cx = Math.max(0, Math.min(1, (minX + maxX) / 2000));
  const cy = Math.max(0, Math.min(1, (minY + maxY) / 2000));
  return {
    cx: cx.toFixed(6),
    cy: cy.toFixed(6),
    w: bw.toFixed(6),
    h: bh.toFixed(6),
  };
}

/**
 * Converts clinician-reviewed exam boxes into LGPD-safe anonymized YOLO annotations
 * (never emits patientName, patientId, or exam title).
 */
export function buildYoloAnnotationsForExam(exam: RadiographicExam): YoloExportAnnotations {
  const findings = Array.isArray(exam.findings) ? exam.findings : [];

  const rejectedToothNumbers = new Set<number>();
  const activeToothNumbers = new Set<number>();
  for (const f of findings) {
    if (!f.toothNumber) continue;
    if (f.verificationStatus === 'rejected') {
      rejectedToothNumbers.add(f.toothNumber);
    } else {
      activeToothNumbers.add(f.toothNumber);
    }
  }

  const teethLines: string[] = [];
  for (const dt of exam.detectedTeeth || []) {
    if (!dt.box2d) continue;
    // Exclude a tooth only if it had finding(s) that were ALL rejected
    if (rejectedToothNumbers.has(dt.toothNumber) && !activeToothNumbers.has(dt.toothNumber)) {
      continue;
    }
    const clsIdx = FDI_CLASS_INDEX.get(dt.toothNumber);
    if (clsIdx === undefined) continue;
    const coords = boxToYoloCoords(dt.box2d);
    if (!coords) continue;
    teethLines.push(`${clsIdx} ${coords.cx} ${coords.cy} ${coords.w} ${coords.h}`);
  }

  const findingLines: string[] = [];
  let verifiedCount = 0;
  for (const f of findings) {
    if (f.verificationStatus === 'rejected') continue;
    if (f.verificationStatus === 'confirmed') verifiedCount++;
    if (!f.box2d) continue;
    const clsIdx = PATHOLOGY_CLASS_INDEX.get(f.type);
    if (clsIdx === undefined) continue;
    const targetBox = f.lesionOverlay?.box2d || f.box2d;
    const coords = boxToYoloCoords(targetBox);
    if (!coords) continue;
    findingLines.push(`${clsIdx} ${coords.cx} ${coords.cy} ${coords.w} ${coords.h}`);
  }

  const teethYoloTxt = teethLines.join('\n');
  const findingsYoloTxt = findingLines.join('\n');

  const manifest = {
    schema: 'odontoadmin-yolo-v1',
    exportedAt: new Date().toISOString(),
    modality: exam.modality,
    dentitionType: exam.dentitionType || 'permanent',
    archGeometry: exam.archGeometry || null,
    verifiedCount,
    classes: {
      teeth: ONNX_FDI_TOOTH_CLASSES,
      findings: YOLO_PATHOLOGY_CLASSES,
    },
    teethYoloTxt,
    findingsYoloTxt,
  };

  return {
    teethYoloTxt,
    findingsYoloTxt,
    classes: manifest.classes,
    anonymizedManifestJson: JSON.stringify(manifest, null, 2),
    teethCount: teethLines.length,
    findingsCount: findingLines.length,
  };
}

/**
 * Triggers a browser download of an anonymized YOLO manifest JSON compatible with `scripts/train_dental_fdi_onnx.py`.
 */
export function downloadYoloTrainingSample(exam: RadiographicExam): boolean {
  if (typeof document === 'undefined' || typeof Blob === 'undefined' || !exam) {
    return false;
  }

  const built = buildYoloAnnotationsForExam(exam);
  if (built.teethCount === 0 && built.findingsCount === 0) {
    return false;
  }

  const blob = new Blob([built.anonymizedManifestJson], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = `odontoadmin-yolo-${exam.id || Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return true;
  } finally {
    URL.revokeObjectURL(url);
  }
}
