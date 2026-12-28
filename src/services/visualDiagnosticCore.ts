import {
  ALL_DENTAL_ELEMENTS,
  ArchGeometry,
  DetectedTooth,
  RadiographicExam,
  RadiographicFinding,
} from '../data/radiologyMockData';
import { alignQuadrantFdiDP, coupleInterArchMidlines } from '../utils/fdiAlignment';
import type { ToothRadiopacitySignal } from '../utils/radiopacityAnalyzer';

export const MODALITY_LABELS: Record<RadiographicExam['modality'], string> = {
  panoramica: 'Panorâmica Digital',
  periapical: 'Radiografia Periapical / Interproximal',
  radiodontica: 'Radiodôntica Completa (Periapicais)',
  tomografia: 'Tomografia / DICOM',
  intraoral: 'Fotografia Intraoral',
  extraoral: 'Fotografia Extraoral / HOF',
  escaneamento: 'Escaneamento 3D (STL)',
  teleradiografia: 'Telerradiografia',
};

export type FindingCategory = RadiographicFinding['type'];

export interface FindingVisualStyle {
  strokeColor: string;
  fillColor: string;
  shortTag: string;
  labelPt: string;
  badgeClass: string;
}

const FINDING_STYLES: Record<FindingCategory, FindingVisualStyle> = {
  caries: {
    strokeColor: '#ec4899',
    fillColor: 'rgba(236, 72, 153, 0.24)',
    shortTag: 'CÁRIE',
    labelPt: 'Cárie',
    badgeClass: 'bg-pink-100 text-pink-700 dark:bg-pink-950/60 dark:text-pink-300',
  },
  periapical: {
    strokeColor: '#ef4444',
    fillColor: 'rgba(239, 68, 68, 0.24)',
    shortTag: 'PERI',
    labelPt: 'Periapical',
    badgeClass: 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300',
  },
  endodontic: {
    strokeColor: '#06b6d4',
    fillColor: 'rgba(6, 182, 212, 0.22)',
    shortTag: 'ENDO',
    labelPt: 'Endodontia',
    badgeClass: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-300',
  },
  impacted: {
    strokeColor: '#a855f7',
    fillColor: 'rgba(168, 85, 247, 0.22)',
    shortTag: 'INCL',
    labelPt: 'Incluso',
    badgeClass: 'bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300',
  },
  implant: {
    strokeColor: '#6366f1',
    fillColor: 'rgba(99, 102, 241, 0.22)',
    shortTag: 'IMPL',
    labelPt: 'Implante',
    badgeClass: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300',
  },
  pontic: {
    strokeColor: '#0ea5e9',
    fillColor: 'rgba(14, 165, 233, 0.20)',
    shortTag: 'PONT',
    labelPt: 'Pôntico',
    badgeClass: 'bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300',
  },
  tooth_germ: {
    strokeColor: '#14b8a6',
    fillColor: 'rgba(20, 184, 166, 0.20)',
    shortTag: 'GERM',
    labelPt: 'Germe Dentário',
    badgeClass: 'bg-teal-100 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300',
  },
  restoration: {
    strokeColor: '#3b82f6',
    fillColor: 'rgba(59, 130, 246, 0.20)',
    shortTag: 'REST',
    labelPt: 'Restauração',
    badgeClass: 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300',
  },
  bone_loss: {
    strokeColor: '#f59e0b',
    fillColor: 'rgba(245, 158, 11, 0.22)',
    shortTag: 'ÓSSEA',
    labelPt: 'Perda Óssea',
    badgeClass: 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
  },
  missing: {
    strokeColor: '#f87171',
    fillColor: 'rgba(248, 113, 113, 0.16)',
    shortTag: 'AUS',
    labelPt: 'Ausente',
    badgeClass: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
  },
  anatomical: {
    strokeColor: '#22c55e',
    fillColor: 'rgba(34, 197, 94, 0.16)',
    shortTag: 'ANAT',
    labelPt: 'Anatômico',
    badgeClass: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
  healthy: {
    strokeColor: '#10b981',
    fillColor: 'rgba(16, 185, 129, 0.14)',
    shortTag: 'HÍG',
    labelPt: 'Hígido',
    badgeClass: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
};

export const TYPE_PRIORITY: Record<FindingCategory, number> = {
  periapical: 1,
  caries: 2,
  bone_loss: 3,
  impacted: 4,
  endodontic: 5,
  implant: 6,
  pontic: 7,
  restoration: 8,
  tooth_germ: 9,
  missing: 10,
  anatomical: 11,
  healthy: 12,
};

export const VALID_FDI_SET = new Set<number>(ALL_DENTAL_ELEMENTS);

const HIGH_IMPACT_ZOOM_TYPES = new Set<FindingCategory>([
  'implant',
  'impacted',
  'endodontic',
  'periapical',
  'caries',
  'bone_loss',
]);

/**
 * Determines whether high-zoom verification should run for high-impact,
 * confusion-prone, or lower-confidence findings on panoramic/FMX exams.
 */
export function shouldRunBackgroundZoom(
  modality: RadiographicExam['modality'],
  findings: RadiographicFinding[]
): boolean {
  if (modality !== 'panoramica' && modality !== 'radiodontica') {
    return false;
  }
  return findings.some(
    (f) =>
      Array.isArray(f.box2d) &&
      f.type !== 'anatomical' &&
      f.type !== 'missing' &&
      f.type !== 'healthy' &&
      (HIGH_IMPACT_ZOOM_TYPES.has(f.type) ||
        f.severity === 'critical' ||
        f.severity === 'high' ||
        f.probability < 85)
  );
}

export function getFindingVisualStyle(
  type: FindingCategory,
  severity?: RadiographicFinding['severity']
): FindingVisualStyle {
  const base = FINDING_STYLES[type] || FINDING_STYLES.restoration;
  if (severity === 'critical' && (type === 'caries' || type === 'periapical')) {
    return {
      ...base,
      fillColor: type === 'periapical' ? 'rgba(239, 68, 68, 0.30)' : 'rgba(236, 72, 153, 0.30)',
    };
  }
  return base;
}

export function normalizeFindingType(
  rawType: unknown,
  label = '',
  locationDesc = ''
): FindingCategory {
  const validTypes = new Set<FindingCategory>([
    'caries',
    'endodontic',
    'periapical',
    'bone_loss',
    'impacted',
    'implant',
    'pontic',
    'tooth_germ',
    'restoration',
    'missing',
    'anatomical',
    'healthy',
  ]);
  const raw = typeof rawType === 'string' ? rawType.trim().toLowerCase() : '';
  const combined = `${raw} ${label} ${locationDesc}`.toLowerCase();

  const inferFromText = (): FindingCategory | null => {
    if (/(periapical|les[aã]o apical|rarefa[cç][aã]o|granuloma|cisto|abscesso)/.test(combined)) {
      return 'periapical';
    }
    if (/(endod[oô]nt|tratamento de canal|canal radicular|obturad|guta|pino intrarradicular|retentor)/.test(combined)) {
      return 'endodontic';
    }
    if (/(germe dent|tooth_germ|cripta [oó]ssea|odontog[eê]nese|dente em forma[cç][aã]o|fol[ií]culo pericoron)/.test(combined)) {
      return 'tooth_germ';
    }
    if (/(inclus[oa]|impactad|semi-?inclus|retid[oa])/.test(combined)) {
      return 'impacted';
    }
    if (/(implante|osseointegra|tit[aâ]nio|parafuso prot[eé]tico)/.test(combined)) {
      return 'implant';
    }
    if (/(p[oô]ntico|pr[oó]tese fixa suspensa|coroa suspensa)/.test(combined)) {
      return 'pontic';
    }
    if (/(perda [oó]ssea|reabsor[cç][aã]o [oó]ssea|periodont|defeito [oó]sseo)/.test(combined)) {
      return 'bone_loss';
    }
    if (/(c[aá]rie|cariosa|radiolucidez coron[aá]ria|desmineraliza[cç][aã]o)/.test(combined)) {
      return 'caries';
    }
    if (/(restaura[cç][aã]o|am[aá]lgama|resina|coroa prot[eé]tica|pr[oó]tese|radiopac[oa] coron)/.test(combined)) {
      return 'restoration';
    }
    if (/(aus[eê]ncia|ausente|agenesia|extra[ií]do|ed[eê]ntulo)/.test(combined)) {
      return 'missing';
    }
    if (/(nervo|canal mandibular|seio maxilar|forame|anatom)/.test(combined)) {
      return 'anatomical';
    }
    return null;
  };

  if (validTypes.has(raw as FindingCategory)) {
    const typed = raw as FindingCategory;
    if (typed === 'healthy') {
      const inferred = inferFromText();
      if (inferred) return inferred;
    }
    if (typed === 'restoration') {
      const inferred = inferFromText();
      if (inferred === 'implant' || inferred === 'pontic') return inferred;
    }
    if (typed === 'impacted') {
      const inferred = inferFromText();
      if (inferred === 'tooth_germ') return 'tooth_germ';
    }
    return typed;
  }

  return inferFromText() || 'restoration';
}

/**
 * Generates a clear, reassuring Portuguese explanation of a radiographic finding for patients.
 */
export function buildPatientFriendlyExplanation(
  finding: Pick<
    RadiographicFinding,
    'type' | 'toothNumber' | 'structureName' | 'label' | 'severity' | 'locationDesc'
  >
): string {
  const target = finding.toothNumber
    ? `no dente ${finding.toothNumber}`
    : finding.structureName
      ? `na região de ${finding.structureName}`
      : 'nesta região';

  switch (finding.type) {
    case 'caries':
      return `Foi identificada uma área compatível com cárie ${target}. A avaliação clínica confirma se é necessária uma restauração para evitar que a lesão avance até o nervo do dente.`;
    case 'periapical':
      return `Há um sinal de inflamação ou infecção na ponta da raiz ${target}. O dentista avaliará a necessidade de tratamento de canal ou retratamento para preservar o dente.`;
    case 'endodontic':
      return `O dente ${finding.toothNumber || ''} apresenta tratamento de canal já realizado${
        finding.severity === 'high' || finding.severity === 'critical'
          ? ', com ponto de atenção que merece acompanhamento radiográfico.'
          : ', com aspecto compatível com acompanhamento de rotina.'
      }`.trim();
    case 'bone_loss':
      return `Observa-se redução do osso de suporte ao redor ${target}. Cuidados periodontais e higiene direcionada ajudam a estabilizar a saúde da gengiva e do osso.`;
    case 'impacted':
      return `Este dente (${finding.toothNumber || finding.structureName}) está retido ou inclinado dentro do osso e não conseguiu erupcionar normalmente. O dentista avaliará se há indicação de acompanhamento ou remoção.`;
    case 'implant':
      return `Há um implante dentário de titânio posicionado no osso ${target}, substituindo a raiz de um dente perdido para suportar uma coroa protética.`;
    case 'pontic':
      return `Nota-se um dente protético suspenso (pôntico) apoiado nos dentes vizinhos ${target}, preenchendo o espaço de um dente ausente.`;
    case 'tooth_germ':
      return `Observa-se um dente permanente em formação dentro do osso (${finding.toothNumber || finding.structureName}), etapa natural do desenvolvimento infantil na troca dos dentes de leite.`;
    case 'restoration':
      return `O dente ${finding.toothNumber || ''} possui uma restauração ou coroa protética visível na radiografia, mantida em acompanhamento para checar vedação e integridade.`;
    case 'missing':
      return `O espaço ${target} encontra-se sem dente presente na arcada; o dentista pode orientar sobre opções de reabilitação caso haja indicação funcional ou estética.`;
    case 'anatomical':
      return `Estrutura anatômica normal visualizada na radiografia (${finding.structureName}), importante como referência de segurança nos planejamentos odontológicos.`;
    case 'healthy':
    default:
      return `O dente ${finding.toothNumber || ''} apresenta aspecto radiográfico preservado, sem sinais evidentes de alterações agudas.`;
  }
}

export function resolveVisualModel(
  requested?: string,
  userQuestion = ''
): 'tier:pro' | 'tier:balanced' {
  if (
    requested === 'tier:pro' ||
    requested === 'gemini-2.5-pro' ||
    requested === 'gemini-3.1-pro-preview'
  ) {
    return 'tier:pro';
  }
  if (!requested || requested === 'auto') {
    const complexVisualCue =
      /(diagn[oó]stico\s+diferencial|planejamento\s+(?:cir[uú]rgico|reabilitador|implant)|les[aã]o\s+(?:extensa|c[ií]stica|tumoral)|tomografia\s+complexa)/i;
    if (complexVisualCue.test(userQuestion) || userQuestion.length >= 450) {
      return 'tier:pro';
    }
    return 'tier:balanced';
  }
  return 'tier:balanced';
}

export function clampCoord(v: number): number {
  return Math.max(0, Math.min(1000, Math.round(v)));
}

export function parseBox2d(box2d: unknown): [number, number, number, number] | null {
  if (!Array.isArray(box2d) || box2d.length !== 4) return null;
  let nums = box2d.map((n) => Number(n));
  if (nums.some((n) => !Number.isFinite(n))) return null;
  const maxVal = Math.max(...nums);
  const minVal = Math.min(...nums);
  if (minVal >= 0 && maxVal > 0 && maxVal <= 1) {
    nums = nums.map((n) => n * 1000);
  }
  const y1 = clampCoord(Math.min(nums[0], nums[2]));
  const x1 = clampCoord(Math.min(nums[1], nums[3]));
  const y2 = clampCoord(Math.max(nums[0], nums[2]));
  const x2 = clampCoord(Math.max(nums[1], nums[3]));
  if (x2 - x1 < 4 || y2 - y1 < 4) return null;
  return [y1, x1, y2, x2];
}

export function box2dToPolygon(box: [number, number, number, number]): { x: number; y: number }[] {
  const [y1, x1, y2, x2] = box;
  return [
    { x: x1, y: y1 },
    { x: x2, y: y1 },
    { x: x2, y: y2 },
    { x: x1, y: y2 },
  ];
}

export function boxIoU(
  a: [number, number, number, number],
  b: [number, number, number, number]
): number {
  const interY1 = Math.max(a[0], b[0]);
  const interX1 = Math.max(a[1], b[1]);
  const interY2 = Math.min(a[2], b[2]);
  const interX2 = Math.min(a[3], b[3]);
  const interW = Math.max(0, interX2 - interX1);
  const interH = Math.max(0, interY2 - interY1);
  const interArea = interW * interH;
  if (interArea <= 0) return 0;
  const areaA = Math.max(1, (a[3] - a[1]) * (a[2] - a[0]));
  const areaB = Math.max(1, (b[3] - b[1]) * (b[2] - b[0]));
  return interArea / (areaA + areaB - interArea);
}

export function boxCenter(b: [number, number, number, number]): { cx: number; cy: number } {
  return { cx: (b[1] + b[3]) / 2, cy: (b[0] + b[2]) / 2 };
}

export function updateFindingOverlayFromBox2d(
  finding: RadiographicFinding,
  nextBox2d: [number, number, number, number]
): RadiographicFinding {
  const clamped: [number, number, number, number] = [
    clampCoord(Math.min(nextBox2d[0], nextBox2d[2])),
    clampCoord(Math.min(nextBox2d[1], nextBox2d[3])),
    clampCoord(Math.max(nextBox2d[0], nextBox2d[2])),
    clampCoord(Math.max(nextBox2d[1], nextBox2d[3])),
  ];
  return {
    ...finding,
    box2d: clamped,
    maskDataUrl: undefined,
    overlay: {
      ...finding.overlay,
      type: 'polygon',
      points: box2dToPolygon(clamped),
    },
  };
}

export function normalizeToothNumber(raw: unknown): number | undefined {
  const n = Number(raw);
  if (!Number.isInteger(n)) return undefined;
  return VALID_FDI_SET.has(n) ? n : undefined;
}

function extractFdiFromLabel(label: string): number | undefined {
  if (!label) return undefined;
  const matches = label.match(/\b([1-8][1-8])\b/g);
  if (!matches) return undefined;
  for (const m of matches) {
    const n = Number(m);
    if (VALID_FDI_SET.has(n)) return n;
  }
  return undefined;
}

export function normalizeModality(
  raw: string | undefined,
  fileType: 'image' | 'dcm' | 'stl'
): RadiographicExam['modality'] {
  if (fileType === 'stl') return 'escaneamento';
  const val = (raw || '').toLowerCase();
  if (
    val.includes('radiod') ||
    val.includes('fmx') ||
    val.includes('full mouth') ||
    val.includes('full-mouth') ||
    val.includes('boca toda') ||
    val.includes('boca completa') ||
    val.includes('levantamento') ||
    val.includes('serie') ||
    val.includes('série')
  ) {
    return 'radiodontica';
  }
  if (val.includes('periapical') || val.includes('bitewing') || val.includes('interproximal')) {
    return 'periapical';
  }
  if (val.includes('tomo') || val.includes('cbct') || val.includes('dicom')) return 'tomografia';
  if (val.includes('intra')) return 'intraoral';
  if (val.includes('extra') || val.includes('hof') || val.includes('facial')) return 'extraoral';
  if (val.includes('tele') || val.includes('cefal')) return 'teleradiografia';
  if (val.includes('escan') || val.includes('stl') || val.includes('3d')) return 'escaneamento';
  if (fileType === 'dcm') return 'tomografia';
  return 'panoramica';
}

export interface RawSegmentationMask {
  box2d: [number, number, number, number];
  mask?: string;
  label: string;
  toothNumber?: number;
  confidence?: number;
  touchesCutEdge?: boolean;
}

function normalizeMaskDataUrl(rawMask: unknown): string | undefined {
  if (typeof rawMask !== 'string') return undefined;
  const trimmed = rawMask.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('data:image/')) return trimmed;
  if (/^iVBOR[A-Za-z0-9+/=]{30,}$/.test(trimmed)) {
    return `data:image/png;base64,${trimmed}`;
  }
  return undefined;
}

export function parseSegmentationResponse(rawText: string): RawSegmentationMask[] {
  let clean = (rawText || '').trim();
  if (!clean) return [];

  const fence = clean.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) {
    clean = fence[1].trim();
  } else {
    const startIdx = clean.indexOf('[');
    if (startIdx !== -1) clean = clean.slice(startIdx);
  }

  let items: any[] = [];
  try {
    const parsed = JSON.parse(clean);
    if (Array.isArray(parsed)) items = parsed;
  } catch {
    const objRegex = /\{[^{}]*"box_2d"\s*:\s*\[[^\]]+\][^{}]*\}/g;
    let m: RegExpExecArray | null;
    while ((m = objRegex.exec(clean)) !== null) {
      try {
        items.push(JSON.parse(m[0]));
      } catch {
        // skip malformed entry
      }
    }
  }

  const results: RawSegmentationMask[] = [];
  for (const item of items) {
    const box2d = parseBox2d(item?.box_2d);
    if (!box2d) continue;
    const mask = normalizeMaskDataUrl(item?.mask);
    const label = String(item?.label || '').trim();
    const toothNumber =
      normalizeToothNumber(item?.toothNumber) ?? extractFdiFromLabel(label);
    results.push({ box2d, mask, label, toothNumber });
  }
  return results;
}

function boxArea(b: [number, number, number, number]): number {
  return Math.max(1, (b[3] - b[1]) * (b[2] - b[0]));
}

function boxInterArea(
  a: [number, number, number, number],
  b: [number, number, number, number]
): number {
  const interW = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const interH = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
  return interW * interH;
}

function segmentPriorityScore(seg: RawSegmentationMask): [number, number, number, number, number] {
  return [
    seg.touchesCutEdge ? 0 : 1,
    seg.mask ? 1 : 0,
    seg.toothNumber ? 1 : 0,
    Math.round((seg.confidence ?? 0) * 1000),
    -boxArea(seg.box2d),
  ];
}

function pickBetterSegment(a: RawSegmentationMask, b: RawSegmentationMask): RawSegmentationMask {
  const sa = segmentPriorityScore(a);
  const sb = segmentPriorityScore(b);
  let winner = a;
  let loser = b;
  for (let i = 0; i < sa.length; i++) {
    if (sb[i] !== sa[i]) {
      if (sb[i] > sa[i]) {
        winner = b;
        loser = a;
      }
      break;
    }
  }
  const mergedConfidence = Math.max(winner.confidence ?? 0, loser.confidence ?? 0);
  return {
    ...winner,
    mask: winner.mask || loser.mask,
    toothNumber: winner.toothNumber ?? loser.toothNumber,
    confidence: mergedConfidence > 0 ? mergedConfidence : undefined,
  };
}

export function deduplicateSegments(
  items: RawSegmentationMask[],
  mode: 'panoramica' | 'periapical' | 'radiodontica' | 'intraoral' = 'panoramica'
): RawSegmentationMask[] {
  const limits =
    mode === 'periapical'
      ? { minW: 35, maxW: 960, minH: 55, maxH: 995, iou: 0.6 }
      : mode === 'radiodontica'
        ? { minW: 8, maxW: 260, minH: 12, maxH: 390, iou: 0.5 }
        : mode === 'intraoral'
          ? { minW: 18, maxW: 420, minH: 22, maxH: 520, iou: 0.5 }
          : { minW: 12, maxW: 220, minH: 35, maxH: 460, iou: 0.55 };

  const sizeValid = items.filter((it) => {
    const w = it.box2d[3] - it.box2d[1];
    const h = it.box2d[2] - it.box2d[0];
    if (w < limits.minW || w > limits.maxW || h < limits.minH || h > limits.maxH) return false;
    if (mode === 'panoramica' && w / Math.max(1, h) > 2.6) return false;
    return true;
  });

  const nonContainers = sizeValid.filter((outer, outerIdx) => {
    const outerArea = boxArea(outer.box2d);
    let enclosedSmallerCount = 0;
    for (let innerIdx = 0; innerIdx < sizeValid.length; innerIdx++) {
      if (innerIdx === outerIdx) continue;
      const inner = sizeValid[innerIdx];
      const innerArea = boxArea(inner.box2d);
      if (innerArea >= outerArea * 0.72) continue;
      if (boxInterArea(outer.box2d, inner.box2d) / innerArea >= 0.7) {
        enclosedSmallerCount++;
        if (enclosedSmallerCount >= 2) return false;
      }
    }
    return true;
  });

  const kept: RawSegmentationMask[] = [];
  for (const cand of nonContainers) {
    const dupIdx = kept.findIndex((k) => {
      if (boxIoU(k.box2d, cand.box2d) > limits.iou) return true;
      const minArea = Math.min(boxArea(k.box2d), boxArea(cand.box2d));
      if (boxInterArea(k.box2d, cand.box2d) / minArea > 0.72) return true;

      if (mode === 'panoramica') {
        const xOverlap = Math.max(
          0,
          Math.min(k.box2d[3], cand.box2d[3]) - Math.max(k.box2d[1], cand.box2d[1])
        );
        const minW = Math.max(1, Math.min(k.box2d[3] - k.box2d[1], cand.box2d[3] - cand.box2d[1]));
        const cy1 = (k.box2d[0] + k.box2d[2]) / 2;
        const cy2 = (cand.box2d[0] + cand.box2d[2]) / 2;
        if (xOverlap / minW >= 0.72 && Math.abs(cy1 - cy2) <= 55) {
          return true;
        }
      }
      return false;
    });
    if (dupIdx === -1) {
      kept.push(cand);
    } else {
      kept[dupIdx] = pickBetterSegment(kept[dupIdx], cand);
    }
  }
  return kept;
}

function radiographicXOrderKey(fdi: number): number {
  const q = Math.floor(fdi / 10);
  const pos = fdi % 10;
  return q === 1 || q === 4 || q === 5 || q === 8 ? -pos : pos;
}

/**
 * Rejects panoramic tooth segments whose centers drift into orbits/cranial base,
 * submandibular neck margin, extreme lateral borders, or >1.85x median tooth height
 * outside the vertical dental arch envelope.
 */
export function filterAnatomicalOutliers(
  segments: RawSegmentationMask[],
  modality: RadiographicExam['modality'],
  occY = 500
): RawSegmentationMask[] {
  if (modality !== 'panoramica' || segments.length === 0) {
    return segments;
  }

  const boundFiltered = segments.filter((seg) => {
    const { cx, cy } = boxCenter(seg.box2d);
    return cy >= 210 && cy <= 880 && cx >= 45 && cx <= 955;
  });

  if (boundFiltered.length < 4) {
    return boundFiltered;
  }

  const uppers: RawSegmentationMask[] = [];
  const lowers: RawSegmentationMask[] = [];
  for (const seg of boundFiltered) {
    const lbl = seg.label.toLowerCase();
    const isUp = lbl.includes('upper')
      ? true
      : lbl.includes('lower')
        ? false
        : boxCenter(seg.box2d).cy <= occY;
    if (isUp) uppers.push(seg);
    else lowers.push(seg);
  }

  const getMedStats = (list: RawSegmentationMask[]) => {
    const cys = list.map((s) => boxCenter(s.box2d).cy).sort((a, b) => a - b);
    const hs = list.map((s) => s.box2d[2] - s.box2d[0]).sort((a, b) => a - b);
    return {
      medY: cys[Math.floor(cys.length / 2)],
      medH: Math.max(40, hs[Math.floor(hs.length / 2)]),
    };
  };

  const upperStats = uppers.length >= 4 ? getMedStats(uppers) : null;
  const lowerStats = lowers.length >= 4 ? getMedStats(lowers) : null;

  return boundFiltered.filter((seg) => {
    const { cy } = boxCenter(seg.box2d);
    const isUpper = uppers.includes(seg);
    if (isUpper && upperStats) {
      return cy >= upperStats.medY - 1.85 * upperStats.medH;
    }
    if (!isUpper && lowerStats) {
      return cy <= lowerStats.medY + 1.85 * lowerStats.medH;
    }
    return true;
  });
}

/**
 * Fits a symmetric panoramic arch parabola `y(x) = c + a * ((x - midX) / 400)^2`
 * from at least 3 tooth centroids.
 */
export function fitArchParabola(
  teeth: { box2d: [number, number, number, number] }[],
  midX = 500
): ((x: number) => number) | null {
  if (!teeth || teeth.length < 3) return null;
  const pts = teeth.map((t) => {
    const { cx, cy } = boxCenter(t.box2d);
    const u = Math.pow((cx - midX) / 400, 2);
    return { u, y: cy };
  });

  const n = pts.length;
  let sumU = 0;
  let sumY = 0;
  let sumUU = 0;
  let sumUY = 0;
  for (const p of pts) {
    sumU += p.u;
    sumY += p.y;
    sumUU += p.u * p.u;
    sumUY += p.u * p.y;
  }

  const denom = n * sumUU - sumU * sumU;
  if (Math.abs(denom) < 1e-6) {
    const meanY = sumY / n;
    return () => meanY;
  }
  const a = (n * sumUY - sumU * sumY) / denom;
  const c = (sumY - a * sumU) / n;
  return (x: number) => c + a * Math.pow((x - midX) / 400, 2);
}

/**
 * Enforces hard panoramic anatomical geometry after reconciliation:
 * 1) Never leaves tooth findings stranded inside orbital/cranial zones (`cy < 215`).
 * 2) Enforces the mesial -> distal third-molar rule (`18/28/38/48` cannot sit mesial to
 *    another detected molar in the same quadrant when a more distal molar anchor exists).
 */
export function enforceFindingAnatomicalGeometry(params: {
  findings: RadiographicFinding[];
  detectedTeeth: DetectedTooth[];
  modality: RadiographicExam['modality'];
  dentitionType: 'permanent' | 'mixed' | 'deciduous';
  midX: number;
  occY: number;
}): RadiographicFinding[] {
  const { findings, detectedTeeth, modality, dentitionType, midX } = params;
  if (modality !== 'panoramica' || findings.length === 0) {
    return findings;
  }

  const validTeeth = detectedTeeth.filter((dt) => boxCenter(dt.box2d).cy >= 215);
  const upperTeeth = validTeeth.filter(
    (dt) => dt.toothNumber < 30 || (dt.toothNumber >= 50 && dt.toothNumber < 70)
  );
  const upperParabola = fitArchParabola(upperTeeth, midX);
  const hs = validTeeth.map((dt) => dt.box2d[2] - dt.box2d[0]).sort((a, b) => a - b);
  const medH = hs.length > 0 ? Math.max(60, hs[Math.floor(hs.length / 2)]) : 135;

  const thirdMolarSet = new Set([18, 28, 38, 48]);
  const out = findings.map((f) => ({ ...f }));

  for (const f of out) {
    if (f.type === 'anatomical' || f.type === 'missing' || !f.box2d) continue;

    const { cx, cy } = boxCenter(f.box2d);
    const isUpperTooth = !f.toothNumber || f.toothNumber < 30 || (f.toothNumber >= 50 && f.toothNumber < 70);
    const isOrbitDrift =
      cy < 215 ||
      (upperParabola !== null && isUpperTooth && cy < upperParabola(cx) - 1.75 * medH);

    if (isOrbitDrift) {
      const anchor = f.toothNumber
        ? validTeeth.find((dt) => dt.toothNumber === f.toothNumber)
        : undefined;
      if (anchor) {
        f.box2d = anchor.box2d;
        f.maskDataUrl = anchor.maskDataUrl || f.maskDataUrl;
        f.overlay = {
          ...f.overlay,
          type: 'polygon',
          points: box2dToPolygon(anchor.box2d),
        };
      } else {
        f.box2d = undefined;
        f.overlay = {
          ...f.overlay,
          type: f.overlay?.type || 'polygon',
          points: undefined,
        };
        continue;
      }
    }

    if (
      dentitionType === 'permanent' &&
      f.toothNumber &&
      thirdMolarSet.has(f.toothNumber) &&
      f.box2d
    ) {
      const q = Math.floor(f.toothNumber / 10);
      const qTeeth = validTeeth.filter((dt) => Math.floor(dt.toothNumber / 10) === q);
      if (qTeeth.length > 0) {
        const mostDistal = qTeeth.reduce((best, dt) =>
          Math.abs(boxCenter(dt.box2d).cx - midX) > Math.abs(boxCenter(best.box2d).cx - midX)
            ? dt
            : best
        );
        const findingDist = Math.abs(boxCenter(f.box2d).cx - midX);
        const distalDist = Math.abs(boxCenter(mostDistal.box2d).cx - midX);
        const targetIsDistalMolar =
          mostDistal.toothNumber === q * 10 + 8 || mostDistal.toothNumber === q * 10 + 7;
        const alreadyClaimedByImpacted = out.some(
          (other) =>
            other.id !== f.id &&
            other.type === 'impacted' &&
            other.toothNumber !== f.toothNumber &&
            other.box2d &&
            boxIoU(other.box2d, mostDistal.box2d) > 0.3
        );
        if (targetIsDistalMolar && !alreadyClaimedByImpacted && distalDist - findingDist >= 35) {
          f.box2d = mostDistal.box2d;
          f.maskDataUrl = mostDistal.maskDataUrl || f.maskDataUrl;
          f.overlay = {
            ...f.overlay,
            type: 'polygon',
            points: box2dToPolygon(mostDistal.box2d),
          };
        }
      }
    }
  }

  return out;
}

function isUpperFdi(fdi: number): boolean {
  const q = Math.floor(fdi / 10);
  return q === 1 || q === 2 || q === 5 || q === 6;
}

function assignFdiForPeriapical(
  segments: RawSegmentationMask[],
  visibleTeeth: number[],
  occY: number
): DetectedTooth[] {
  const deduped = deduplicateSegments(segments, 'periapical');
  if (deduped.length === 0) return [];

  const cleanVisible = Array.from(
    new Set(visibleTeeth.filter((n) => VALID_FDI_SET.has(n)))
  );
  const visibleUpper = cleanVisible
    .filter((n) => isUpperFdi(n))
    .sort((a, b) => radiographicXOrderKey(a) - radiographicXOrderKey(b));
  const visibleLower = cleanVisible
    .filter((n) => !isUpperFdi(n))
    .sort((a, b) => radiographicXOrderKey(a) - radiographicXOrderKey(b));
  const hasBothRows = visibleUpper.length > 0 && visibleLower.length > 0;

  const pairRow = (
    rowSegs: RawSegmentationMask[],
    rowVisible: number[],
    defaultQ: 1 | 2 | 3 | 4
  ): DetectedTooth[] => {
    const sortedSegs = [...rowSegs].sort(
      (a, b) => boxCenter(a.box2d).cx - boxCenter(b.box2d).cx
    );
    return sortedSegs.map((seg, idx) => {
      let toothNumber =
        seg.toothNumber && VALID_FDI_SET.has(seg.toothNumber) ? seg.toothNumber : undefined;
      if (rowVisible.length > 0) {
        if (sortedSegs.length === rowVisible.length) {
          toothNumber = rowVisible[idx];
        } else if (!toothNumber || !rowVisible.includes(toothNumber)) {
          const mappedIdx = Math.min(
            rowVisible.length - 1,
            Math.round((idx / Math.max(1, sortedSegs.length - 1)) * (rowVisible.length - 1))
          );
          toothNumber = rowVisible[mappedIdx];
        }
      }
      if (!toothNumber) {
        toothNumber = defaultQ * 10 + Math.min(8, idx + 1);
      }
      return {
        id: `dt-${toothNumber}-${idx}`,
        toothNumber,
        box2d: seg.box2d,
        polygon: box2dToPolygon(seg.box2d),
        maskDataUrl: seg.mask,
        status: 'healthy',
      };
    });
  };

  if (hasBothRows) {
    const upperSegs: RawSegmentationMask[] = [];
    const lowerSegs: RawSegmentationMask[] = [];
    for (const seg of deduped) {
      const labelLow = seg.label.toLowerCase();
      const { cy } = boxCenter(seg.box2d);
      const isUp = labelLow.includes('upper')
        ? true
        : labelLow.includes('lower')
          ? false
          : cy <= occY;
      if (isUp) upperSegs.push(seg);
      else lowerSegs.push(seg);
    }
    return [
      ...pairRow(upperSegs, visibleUpper, 1),
      ...pairRow(lowerSegs, visibleLower, 4),
    ];
  }

  const singleRowVisible = visibleUpper.length > 0 ? visibleUpper : visibleLower;
  const fallbackQ: 1 | 2 | 3 | 4 = singleRowVisible[0]
    ? ((Math.floor(singleRowVisible[0] / 10) % 4 || 4) as 1 | 2 | 3 | 4)
    : 4;
  return pairRow(deduped, singleRowVisible, fallbackQ);
}

function assignFdiForRadiodontica(
  segments: RawSegmentationMask[],
  midX: number,
  occY: number
): DetectedTooth[] {
  const deduped = deduplicateSegments(segments, 'radiodontica');
  if (deduped.length === 0) return [];

  const qCounters: Record<1 | 2 | 3 | 4, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  return deduped.map((seg, idx) => {
    const { cx, cy } = boxCenter(seg.box2d);
    let toothNumber =
      seg.toothNumber && VALID_FDI_SET.has(seg.toothNumber) ? seg.toothNumber : undefined;
    if (!toothNumber) {
      const q = getActualQuadrant(cx, cy, midX, occY);
      const slot = (qCounters[q] % 8) + 1;
      qCounters[q]++;
      toothNumber = q * 10 + slot;
    }
    return {
      id: `dt-${toothNumber}-${idx}`,
      toothNumber,
      box2d: seg.box2d,
      polygon: box2dToPolygon(seg.box2d),
      maskDataUrl: seg.mask,
      status: 'healthy',
    };
  });
}

export function getExpectedQuadrant(toothNumber: number): 1 | 2 | 3 | 4 | null {
  const q = Math.floor(toothNumber / 10);
  if (q === 1 || q === 5) return 1;
  if (q === 2 || q === 6) return 2;
  if (q === 3 || q === 7) return 3;
  if (q === 4 || q === 8) return 4;
  return null;
}

export function getActualQuadrant(
  cx: number,
  cy: number,
  midX: number,
  occY: number
): 1 | 2 | 3 | 4 {
  if (cy <= occY) {
    return cx <= midX ? 1 : 2;
  }
  return cx <= midX ? 4 : 3;
}

export function correctToothQuadrant(
  toothNumber: number,
  actualQ: 1 | 2 | 3 | 4
): number {
  const pos = toothNumber % 10;
  const isDeciduous = toothNumber >= 51;
  const baseQ = isDeciduous ? actualQ + 4 : actualQ;
  const candidate = baseQ * 10 + pos;
  return VALID_FDI_SET.has(candidate) ? candidate : toothNumber;
}

function buildLocalOcclusalPlaneFn(
  segments: RawSegmentationMask[],
  globalOccY: number
): (x: number) => number {
  const bands: [number, number][] = [
    [0, 320],
    [320, 500],
    [500, 680],
    [680, 1001],
  ];

  const bandAnchors: { x: number; y: number }[] = [];
  for (const [bStart, bEnd] of bands) {
    const inBand = segments.filter((s) => {
      const { cx } = boxCenter(s.box2d);
      return cx >= bStart && cx < bEnd;
    });
    const uppers = inBand.filter((s) => {
      const lbl = s.label.toLowerCase();
      return lbl.includes('upper') || (!lbl.includes('lower') && boxCenter(s.box2d).cy <= globalOccY);
    });
    const lowers = inBand.filter((s) => {
      const lbl = s.label.toLowerCase();
      return lbl.includes('lower') || (!lbl.includes('upper') && boxCenter(s.box2d).cy > globalOccY);
    });

    if (uppers.length > 0 && lowers.length > 0) {
      const maxUpperBot = uppers.reduce((m, s) => Math.max(m, s.box2d[2]), 0);
      const minLowerTop = lowers.reduce((m, s) => Math.min(m, s.box2d[0]), 1000);
      const meanUpperBot = uppers.reduce((acc, s) => acc + s.box2d[2], 0) / uppers.length;
      const meanLowerTop = lowers.reduce((acc, s) => acc + s.box2d[0], 0) / lowers.length;
      const bandY = Math.round(((meanUpperBot + meanLowerTop) / 2 + (maxUpperBot + minLowerTop) / 2) / 2);
      if (bandY >= 250 && bandY <= 750) {
        bandAnchors.push({ x: (bStart + bEnd) / 2, y: bandY });
      }
    }
  }

  if (bandAnchors.length === 0) {
    // Parabolic occlusal curve fallback (Smile Curve / Curve of Spee)
    return (x: number) => globalOccY - Math.round(32 * Math.pow((x - 500) / 450, 2));
  }

  return (x: number) => {
    if (x <= bandAnchors[0].x) return bandAnchors[0].y;
    if (x >= bandAnchors[bandAnchors.length - 1].x) {
      return bandAnchors[bandAnchors.length - 1].y;
    }
    for (let i = 0; i < bandAnchors.length - 1; i++) {
      const a = bandAnchors[i];
      const b = bandAnchors[i + 1];
      if (x >= a.x && x <= b.x) {
        const t = (x - a.x) / Math.max(1, b.x - a.x);
        return a.y + t * (b.y - a.y);
      }
    }
    return globalOccY;
  };
}

function findBestCentralIncisorPair(
  archSegs: RawSegmentationMask[],
  fallbackMidX: number,
  maxDeltaFromFallback = 65
): { left: RawSegmentationMask; right: RawSegmentationMask; mid: number } | null {
  const slot1 = archSegs
    .filter((s) => s.toothNumber !== undefined && s.toothNumber >= 11 && s.toothNumber <= 48 && s.toothNumber % 10 === 1)
    .sort((a, b) => boxCenter(a.box2d).cx - boxCenter(b.box2d).cx);

  let best: { left: RawSegmentationMask; right: RawSegmentationMask; mid: number; score: number } | null = null;
  for (let i = 0; i < slot1.length - 1; i++) {
    const a = slot1[i];
    const b = slot1[i + 1];
    const ca = boxCenter(a.box2d);
    const cb = boxCenter(b.box2d);
    if (Math.abs(ca.cy - cb.cy) > 100) continue;
    const avgW = ((a.box2d[3] - a.box2d[1]) + (b.box2d[3] - b.box2d[1])) / 2;
    const gap = Math.max(0, b.box2d[1] - a.box2d[3]);
    if (gap > Math.max(45, avgW * 1.4)) continue;
    const mid = (ca.cx + cb.cx) / 2;
    const dist = Math.abs(mid - fallbackMidX);
    if (dist > maxDeltaFromFallback) continue;
    const confBonus = ((a.confidence ?? 0.7) + (b.confidence ?? 0.7)) * 15;
    const distinctBonus = a.toothNumber !== b.toothNumber ? 8 : 0;
    const score = confBonus + distinctBonus - dist;
    if (!best || score > best.score) {
      best = { left: a, right: b, mid, score };
    }
  }
  return best ? { left: best.left, right: best.right, mid: best.mid } : null;
}

function refineArchMidlineX(
  archSegs: RawSegmentationMask[],
  leftCentralFdi: number,
  rightCentralFdi: number,
  fallbackMidX: number
): number {
  const pair = findBestCentralIncisorPair(archSegs, fallbackMidX, 65);
  if (pair) {
    return pair.mid;
  }
  const leftCentral = archSegs.find((s) => s.toothNumber === leftCentralFdi);
  const rightCentral = archSegs.find((s) => s.toothNumber === rightCentralFdi);
  if (leftCentral && rightCentral) {
    const mid = (boxCenter(leftCentral.box2d).cx + boxCenter(rightCentral.box2d).cx) / 2;
    if (Math.abs(mid - fallbackMidX) <= 65) {
      return mid;
    }
  }
  if (archSegs.length === 16) {
    const pairMid = (boxCenter(archSegs[7].box2d).cx + boxCenter(archSegs[8].box2d).cx) / 2;
    if (Math.abs(pairMid - fallbackMidX) <= 65) {
      return pairMid;
    }
  }
  return fallbackMidX;
}

/**
 * Estimates the panoramic dental midline X from anterior central incisor anchors
 * (`11/21` and `41/31`, mirror-invariant on slot 1) or central inter-incisal gap near x=500,
 * avoiding posterior asymmetric edentulism bias caused by `(minX + maxX) / 2`.
 */
export function estimateAnteriorMidlineX(
  segments: RawSegmentationMask[],
  fallbackMidX = 500
): number {
  if (!segments || segments.length === 0) return fallbackMidX;

  const upperSegs = segments.filter((s) => {
    const lbl = s.label.toLowerCase();
    if (lbl.includes('upper')) return true;
    if (lbl.includes('lower')) return false;
    return s.toothNumber !== undefined ? isUpperFdi(s.toothNumber) : boxCenter(s.box2d).cy <= 500;
  });
  const lowerSegs = segments.filter((s) => !upperSegs.includes(s));

  const upperPair = findBestCentralIncisorPair(upperSegs, 500, 55);
  const lowerPair = findBestCentralIncisorPair(lowerSegs, 500, 55);
  const upperPairMid = upperPair ? upperPair.mid : null;
  const lowerPairMid = lowerPair ? lowerPair.mid : null;

  if (upperPairMid !== null && lowerPairMid !== null) {
    if (Math.abs(upperPairMid - lowerPairMid) <= 45) {
      return clampCoord((upperPairMid + lowerPairMid) / 2);
    }
    return clampCoord(
      Math.abs(upperPairMid - 500) <= Math.abs(lowerPairMid - 500) ? upperPairMid : lowerPairMid
    );
  }
  if (upperPairMid !== null) return clampCoord(upperPairMid);
  if (lowerPairMid !== null) return clampCoord(lowerPairMid);

  // Fallback: look for adjacent central teeth straddling x in [445..555]
  const widths = segments.map((s) => s.box2d[3] - s.box2d[1]).sort((a, b) => a - b);
  const medW = widths[Math.floor(widths.length / 2)] || 42;
  const centrals = segments
    .filter((s) => {
      const { cx } = boxCenter(s.box2d);
      const w = s.box2d[3] - s.box2d[1];
      return cx >= 415 && cx <= 585 && w <= medW * 1.18;
    })
    .sort((a, b) => boxCenter(a.box2d).cx - boxCenter(b.box2d).cx);

  let bestGapMid: number | null = null;
  let bestScore = Infinity;
  for (let i = 0; i < centrals.length - 1; i++) {
    const c1 = boxCenter(centrals[i].box2d);
    const c2 = boxCenter(centrals[i + 1].box2d);
    if (Math.abs(c1.cy - c2.cy) > 120) continue;
    const mid = (c1.cx + c2.cx) / 2;
    const distFromCenter = Math.abs(mid - 500);
    if (mid >= 445 && mid <= 555 && distFromCenter < bestScore) {
      bestScore = distFromCenter;
      bestGapMid = mid;
    }
  }
  if (bestGapMid !== null) return clampCoord(bestGapMid);

  return clampCoord(fallbackMidX);
}

export function assignFdiWithMissingInfo(
  segments: RawSegmentationMask[],
  archGeom: ArchGeometry,
  dentitionType: 'permanent' | 'mixed' | 'deciduous',
  modality: RadiographicExam['modality'],
  visibleTeeth: number[] = []
): { teeth: DetectedTooth[]; inferredMissingTeeth: number[] } {
  if (modality === 'periapical') {
    return {
      teeth: assignFdiForPeriapical(segments, visibleTeeth, archGeom.occlusalPlaneY),
      inferredMissingTeeth: [],
    };
  }
  if (modality === 'radiodontica') {
    return {
      teeth: assignFdiForRadiodontica(segments, archGeom.midlineX, archGeom.occlusalPlaneY),
      inferredMissingTeeth: [],
    };
  }

  const dedupeMode = modality === 'intraoral' ? 'intraoral' : 'panoramica';
  const deduped = filterAnatomicalOutliers(
    deduplicateSegments(segments, dedupeMode),
    modality,
    archGeom.occlusalPlaneY
  );
  if (deduped.length === 0) return { teeth: [], inferredMissingTeeth: [] };

  const midX =
    modality === 'panoramica'
      ? estimateAnteriorMidlineX(deduped, archGeom.midlineX)
      : archGeom.midlineX;
  const occY = archGeom.occlusalPlaneY;
  const localOccY = buildLocalOcclusalPlaneFn(deduped, occY);

  if (modality !== 'panoramica' || dentitionType === 'mixed' || dentitionType === 'deciduous') {
    const qBuckets: Record<1 | 2 | 3 | 4, RawSegmentationMask[]> = { 1: [], 2: [], 3: [], 4: [] };
    for (const s of deduped) {
      const { cx, cy } = boxCenter(s.box2d);
      const localY = localOccY(cx);
      const labelLow = s.label.toLowerCase();
      const fdiIsUpper = s.toothNumber ? isUpperFdi(s.toothNumber) : undefined;
      const isUpper = labelLow.includes('upper')
        ? true
        : labelLow.includes('lower')
          ? false
          : fdiIsUpper !== undefined
            ? fdiIsUpper
            : cy <= localY;
      const q: 1 | 2 | 3 | 4 = isUpper ? (cx <= midX ? 1 : 2) : cx <= midX ? 4 : 3;
      qBuckets[q].push(s);
    }

    const usedNumbers = new Set<number>();
    const result: DetectedTooth[] = [];
    for (const q of [1, 2, 3, 4] as const) {
      const sorted = qBuckets[q].sort(
        (a, b) => Math.abs(boxCenter(a.box2d).cx - midX) - Math.abs(boxCenter(b.box2d).cx - midX)
      );

      // Compute median vertical distance from occlusal curve to distinguish erupted deciduous vs deep permanent germs
      const occDists = sorted.map((s) => {
        const { cx, cy } = boxCenter(s.box2d);
        return Math.abs(cy - localOccY(cx));
      });
      const sortedDists = [...occDists].sort((a, b) => a - b);
      const medianOccDist = sortedDists[Math.floor(sortedDists.length / 2)] || 90;

      let nextPermSlot = 1;
      let nextDecidSlot = 1;
      const maxPerm = dentitionType === 'deciduous' ? 0 : 8;
      const maxDecid = dentitionType === 'permanent' ? 0 : 5;

      const allocSlot = (baseQ: number, maxSlot: number, startHint: number): number | undefined => {
        for (let s = Math.max(1, startHint); s <= maxSlot; s++) {
          const candidate = baseQ * 10 + s;
          if (!usedNumbers.has(candidate)) return candidate;
        }
        for (let s = 1; s < Math.min(startHint, maxSlot + 1); s++) {
          const candidate = baseQ * 10 + s;
          if (!usedNumbers.has(candidate)) return candidate;
        }
        return undefined;
      };

      for (let i = 0; i < sorted.length; i++) {
        const seg = sorted[i];
        const labelLow = seg.label.toLowerCase();
        const isGermOrDeep =
          /(germe|germ|unerupted|inclus)/.test(labelLow) ||
          (dentitionType === 'mixed' && occDists[i] > medianOccDist * 1.25);
        const isDecidHint =
          /(decidu|dec[ií]duo|primary|milk)/.test(labelLow) ||
          (seg.toothNumber !== undefined && seg.toothNumber >= 51);

        let toothNumber: number | undefined;
        if (seg.toothNumber && VALID_FDI_SET.has(seg.toothNumber)) {
          const expectedQ = getExpectedQuadrant(seg.toothNumber);
          if (modality === 'panoramica' && expectedQ && expectedQ !== q) {
            toothNumber = correctToothQuadrant(seg.toothNumber, q);
          } else {
            toothNumber = seg.toothNumber;
          }
        }

        if (!toothNumber || usedNumbers.has(toothNumber)) {
          if (dentitionType === 'deciduous') {
            toothNumber = allocSlot(q + 4, maxDecid, nextDecidSlot);
            if (toothNumber) nextDecidSlot = (toothNumber % 10) + 1;
          } else if (dentitionType === 'mixed') {
            // Dual-tier mixed dentition: assign deciduous (51..85) or permanent (11..48) up to 13 per quadrant
            if (isDecidHint || (!isGermOrDeep && nextDecidSlot <= maxDecid)) {
              toothNumber = allocSlot(q + 4, maxDecid, nextDecidSlot);
              if (toothNumber) nextDecidSlot = (toothNumber % 10) + 1;
              if (!toothNumber) {
                toothNumber = allocSlot(q, maxPerm, nextPermSlot);
                if (toothNumber) nextPermSlot = (toothNumber % 10) + 1;
              }
            } else {
              toothNumber = allocSlot(q, maxPerm, nextPermSlot);
              if (toothNumber) nextPermSlot = (toothNumber % 10) + 1;
              if (!toothNumber) {
                toothNumber = allocSlot(q + 4, maxDecid, nextDecidSlot);
                if (toothNumber) nextDecidSlot = (toothNumber % 10) + 1;
              }
            }
          } else {
            toothNumber = allocSlot(q, maxPerm, nextPermSlot);
            if (toothNumber) nextPermSlot = (toothNumber % 10) + 1;
          }
        }

        if (!toothNumber || usedNumbers.has(toothNumber)) continue;
        usedNumbers.add(toothNumber);
        result.push({
          toothNumber,
          box2d: seg.box2d,
          polygon: box2dToPolygon(seg.box2d),
          maskDataUrl: seg.mask,
          status: isGermOrDeep && dentitionType === 'mixed' ? 'tooth_germ' : 'healthy',
        });
      }
    }
    return {
      teeth: result.sort((a, b) => a.toothNumber - b.toothNumber),
      inferredMissingTeeth: [],
    };
  }
  const upperRaw: RawSegmentationMask[] = [];
  const lowerRaw: RawSegmentationMask[] = [];
  for (const s of deduped) {
    const { cx, cy } = boxCenter(s.box2d);
    const localY = localOccY(cx);
    const labelLow = s.label.toLowerCase();
    const isUpper = labelLow.includes('upper')
      ? cy <= localY + 60
      : labelLow.includes('lower')
        ? cy < localY - 60
        : cy <= localY;
    if (isUpper) upperRaw.push(s);
    else lowerRaw.push(s);
  }

  upperRaw.sort((a, b) => boxCenter(a.box2d).cx - boxCenter(b.box2d).cx);
  lowerRaw.sort((a, b) => boxCenter(a.box2d).cx - boxCenter(b.box2d).cx);

  const rawUpperMidX = refineArchMidlineX(upperRaw, 11, 21, midX);
  const rawLowerMidX = refineArchMidlineX(lowerRaw, 41, 31, midX);

  const upperHasCentralAnchor = Boolean(findBestCentralIncisorPair(upperRaw, midX, 55));
  const lowerHasCentralAnchor = Boolean(findBestCentralIncisorPair(lowerRaw, midX, 55));

  const { upperMidX, lowerMidX } = coupleInterArchMidlines({
    upperBoxes: upperRaw.map((s) => s.box2d),
    lowerBoxes: lowerRaw.map((s) => s.box2d),
    upperMidX: rawUpperMidX,
    lowerMidX: rawLowerMidX,
    fallbackMidX: midX,
    upperHasCentralAnchor,
    lowerHasCentralAnchor,
    maxDelta: 18,
  });

  const qBuckets: Record<1 | 2 | 3 | 4, RawSegmentationMask[]> = { 1: [], 2: [], 3: [], 4: [] };
  for (const s of upperRaw) {
    const q = boxCenter(s.box2d).cx <= upperMidX ? 1 : 2;
    qBuckets[q].push(s);
  }
  for (const s of lowerRaw) {
    const q = boxCenter(s.box2d).cx <= lowerMidX ? 4 : 3;
    qBuckets[q].push(s);
  }

  const widths = deduped.map((s) => s.box2d[3] - s.box2d[1]).sort((a, b) => a - b);
  const medianW = widths[Math.floor(widths.length / 2)] || 42;
  const minArchX = Math.min(...deduped.map((s) => s.box2d[1]));
  const maxArchX = Math.max(...deduped.map((s) => s.box2d[3]));
  const archHalfSpan = Math.max(220, (maxArchX - minArchX) / 2);

  const detected: DetectedTooth[] = [];
  const inferredMissingTeeth: number[] = [];

  for (const q of [1, 2, 3, 4] as const) {
    const qMid = q === 1 || q === 2 ? upperMidX : lowerMidX;
    const sorted = qBuckets[q].sort(
      (a, b) => Math.abs(boxCenter(a.box2d).cx - qMid) - Math.abs(boxCenter(b.box2d).cx - qMid)
    );

    const alignment = alignQuadrantFdiDP(
      sorted.map((seg) => ({
        box2d: seg.box2d,
        aiToothNumber: seg.toothNumber,
        aiConfidence: seg.confidence,
        label: seg.label,
      })),
      q,
      qMid,
      archHalfSpan,
      medianW
    );

    for (const assign of alignment.assignments) {
      const seg = sorted[assign.candidateIndex];
      if (!seg) continue;
      detected.push({
        toothNumber: assign.toothNumber,
        box2d: seg.box2d,
        polygon: box2dToPolygon(seg.box2d),
        maskDataUrl: seg.mask,
        status: 'healthy',
      });
    }
    inferredMissingTeeth.push(...alignment.inferredMissing);
  }

  return {
    teeth: detected.sort((a, b) => a.toothNumber - b.toothNumber),
    inferredMissingTeeth: Array.from(new Set(inferredMissingTeeth)).sort((a, b) => a - b),
  };
}

export function assignFdiToSegmentedTeeth(
  segments: RawSegmentationMask[],
  archGeom: ArchGeometry,
  dentitionType: 'permanent' | 'mixed' | 'deciduous',
  modality: RadiographicExam['modality'],
  visibleTeeth: number[] = []
): DetectedTooth[] {
  return assignFdiWithMissingInfo(segments, archGeom, dentitionType, modality, visibleTeeth).teeth;
}

function findingRankScore(f: RadiographicFinding): number {
  const isZoom = Boolean(f.confidenceLabel && /zoom/i.test(f.confidenceLabel));
  const isHybrid = f.source === 'hybrid';
  return (isZoom ? 1000 : 0) + (isHybrid ? 150 : 0) + (f.probability || 0);
}

function sameToothOrOverlap(a: RadiographicFinding, b: RadiographicFinding): boolean {
  if (a.toothNumber && b.toothNumber && a.toothNumber === b.toothNumber) return true;
  if (a.box2d && b.box2d && boxIoU(a.box2d, b.box2d) >= 0.35) return true;
  return false;
}

/**
 * Reconciles biological contradictions and duplicates after multi-stage / zoom fusion:
 * - Never keeps both `implant` and `endodontic` on the same tooth (uses thin_canal vs wide_metallic profile).
 * - Never keeps `implant` + `caries`/`tooth_germ` on the same tooth.
 * - Never keeps `missing` on a tooth that has present-tooth findings.
 * - Deduplicates overlapping same-type findings.
 */
export function reconcileBiologicalConflicts(
  findings: RadiographicFinding[],
  _detectedTeeth: DetectedTooth[] = [],
  radiopacitySignals: ToothRadiopacitySignal[] = []
): RadiographicFinding[] {
  if (!findings || findings.length === 0) return [];
  const radByTooth = new Map<number, ToothRadiopacitySignal>(
    radiopacitySignals.map((s) => [s.toothNumber, s])
  );

  const dropped = new Set<number>();

  for (let i = 0; i < findings.length; i++) {
    if (dropped.has(i)) continue;
    const a = findings[i];
    if (a.type === 'anatomical') continue;

    for (let j = i + 1; j < findings.length; j++) {
      if (dropped.has(j)) continue;
      const b = findings[j];
      if (b.type === 'anatomical') continue;
      if (!sameToothOrOverlap(a, b)) continue;

      // 1. Same type duplicate
      if (a.type === b.type) {
        if (findingRankScore(a) >= findingRankScore(b)) dropped.add(j);
        else dropped.add(i);
        if (dropped.has(i)) break;
        continue;
      }

      // 2. Missing vs present-tooth finding
      if (a.type === 'missing' && b.type !== 'missing' && b.type !== 'healthy') {
        dropped.add(i);
        break;
      }
      if (b.type === 'missing' && a.type !== 'missing' && a.type !== 'healthy') {
        dropped.add(j);
        continue;
      }

      // 3. Implant vs Endodontic conflict
      if (
        (a.type === 'implant' && b.type === 'endodontic') ||
        (a.type === 'endodontic' && b.type === 'implant')
      ) {
        const toothNum = a.toothNumber || b.toothNumber;
        const rad = toothNum ? radByTooth.get(toothNum) : undefined;
        const implIdx = a.type === 'implant' ? i : j;
        const endoIdx = a.type === 'endodontic' ? i : j;

        if (rad?.rootMaterialProfile === 'thin_canal') {
          dropped.add(implIdx);
        } else if (rad?.rootMaterialProfile === 'wide_metallic') {
          dropped.add(endoIdx);
        } else if (findingRankScore(findings[endoIdx]) >= findingRankScore(findings[implIdx])) {
          dropped.add(implIdx);
        } else {
          dropped.add(endoIdx);
        }
        if (dropped.has(i)) break;
        continue;
      }

      // 4. Implant vs Caries / Tooth germ conflict
      if (
        (a.type === 'implant' && (b.type === 'caries' || b.type === 'tooth_germ')) ||
        (b.type === 'implant' && (a.type === 'caries' || a.type === 'tooth_germ'))
      ) {
        const implIdx = a.type === 'implant' ? i : j;
        const otherIdx = implIdx === i ? j : i;
        const toothNum = a.toothNumber || b.toothNumber;
        const rad = toothNum ? radByTooth.get(toothNum) : undefined;
        if (rad?.rootMaterialProfile === 'thin_canal') {
          dropped.add(implIdx);
        } else if (findingRankScore(findings[implIdx]) >= findingRankScore(findings[otherIdx])) {
          dropped.add(otherIdx);
        } else {
          dropped.add(implIdx);
        }
        if (dropped.has(i)) break;
      }
    }
  }

  return findings.filter((_, idx) => !dropped.has(idx));
}

/**
 * Verifies whether `originalSummary` still matches the final reconciled/zoom-verified
 * findings. Whenever dropped or reclassified findings contradict the raw summary,
 * deterministically rebuilds a grounded clinical summary in Portuguese.
 */
export function buildGroundedClinicalSummary(params: {
  findings: RadiographicFinding[];
  detectedTeeth: DetectedTooth[];
  modalityLabel: string;
  originalSummary: string;
}): string {
  const { findings, detectedTeeth, modalityLabel, originalSummary } = params;
  const cleanOriginal = (originalSummary || '').trim();

  const countOf = (t: FindingCategory) => findings.filter((f) => f.type === t).length;
  const hasImplants = countOf('implant') > 0;
  const hasImpacted = countOf('impacted') > 0;
  const hasEndo = countOf('endodontic') > 0;
  const hasPeriapical = countOf('periapical') > 0;
  const hasCaries = countOf('caries') > 0;

  const mentionsImplants =
    /\bimplante/i.test(cleanOriginal) &&
    !/n[aã]o\s+h[aá][^.]*implante|sem\s+(?:evid[eê]ncias?\s+de\s+|sinais?\s+de\s+)?implante|aus[eê]ncia\s+de\s+implante/i.test(
      cleanOriginal
    );
  const mentionsImpacted =
    /\b(inclus[oa]s?|impactad[oa]s?|semi-?inclus[oa]s?)\b/i.test(cleanOriginal) &&
    !/sem\s+(?:dentes?\s+)?(?:inclus|impactad)/i.test(cleanOriginal);
  const mentionsEndo =
    /\b(endod[oô]ntic|tratamento(?:s)?\s+de\s+canal)\b/i.test(cleanOriginal) &&
    !/sem\s+(?:tratamento(?:s)?\s+de\s+canal|endod)/i.test(cleanOriginal);
  const mentionsPeriapical =
    /\b(les[aã]o\s+periapical|rarefa[cç][aã]o\s+apical)\b/i.test(cleanOriginal) &&
    !/sem\s+(?:les[aã]o|rarefa[cç][aã]o)/i.test(cleanOriginal);
  const mentionsCaries =
    /\bc[aá]rie/i.test(cleanOriginal) &&
    !/sem\s+(?:sinais?\s+de\s+|evid[eê]ncias?\s+de\s+)?c[aá]rie/i.test(cleanOriginal);

  const hasContradiction =
    !cleanOriginal ||
    cleanOriginal.length < 20 ||
    (mentionsImplants && !hasImplants) ||
    (mentionsImpacted && !hasImpacted) ||
    (mentionsEndo && !hasEndo) ||
    (mentionsPeriapical && !hasPeriapical) ||
    (mentionsCaries && !hasCaries);

  if (!hasContradiction) {
    return cleanOriginal;
  }

  const formatTeethList = (type: FindingCategory): string => {
    const nums = Array.from(
      new Set(
        findings
          .filter((f) => f.type === type && typeof f.toothNumber === 'number')
          .map((f) => f.toothNumber as number)
      )
    ).sort((a, b) => a - b);
    return nums.join(', ');
  };

  const clauses: string[] = [];
  if (countOf('periapical') > 0) {
    const list = formatTeethList('periapical');
    clauses.push(list ? `alteração periapical nos dentes ${list}` : 'alteração periapical localizada');
  }
  if (countOf('caries') > 0) {
    const list = formatTeethList('caries');
    clauses.push(list ? `imagem compatível com cárie nos dentes ${list}` : 'área sugestiva de cárie');
  }
  if (countOf('endodontic') > 0) {
    const list = formatTeethList('endodontic');
    clauses.push(
      list ? `tratamento endodôntico prévio nos dentes ${list}` : 'tratamento endodôntico prévio'
    );
  }
  if (countOf('implant') > 0) {
    const list = formatTeethList('implant');
    clauses.push(list ? `implante dentário na região de ${list}` : 'implante dentário osseointegrado');
  }
  if (countOf('impacted') > 0) {
    const list = formatTeethList('impacted');
    clauses.push(list ? `dente incluso/impactado (${list})` : 'dente incluso/impactado');
  }
  if (countOf('bone_loss') > 0) {
    const list = formatTeethList('bone_loss');
    clauses.push(list ? `perda óssea alveolar associada a ${list}` : 'perda óssea alveolar');
  }
  if (countOf('restoration') > 0) {
    const list = formatTeethList('restoration');
    clauses.push(list ? `restaurações coronárias nos dentes ${list}` : 'restaurações coronárias');
  }
  if (countOf('missing') > 0) {
    const list = formatTeethList('missing');
    if (list) clauses.push(`ausência dentária em ${list}`);
  }

  const teethCountNote =
    detectedTeeth.length > 0 ? ` (${detectedTeeth.length} elementos dentários mapeados)` : '';
  if (clauses.length === 0) {
    return `${modalityLabel}${teethCountNote} sem achados patológicos confirmados após verificação em alta ampliação. Recomenda-se correlação clínica direta.`;
  }

  const joined =
    clauses.length === 1
      ? clauses[0]
      : `${clauses.slice(0, -1).join('; ')} e ${clauses[clauses.length - 1]}`;
  return `${modalityLabel}${teethCountNote} evidenciando ${joined}. Achados validados por inspeção radiográfica focal; recomenda-se correlação clínica e periodontal complementar.`;
}

export interface SpecialistConditionInput {
  className: string;
  confidence: number;
  box2d: [number, number, number, number];
  toothNumber?: number;
}

export function computeBoxIoMin(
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

export interface MappedSpecialistClass {
  type: RadiographicFinding['type'];
  label: string;
  severity: RadiographicFinding['severity'];
  minInjectConf: number;
}

export function mapSpecialistConditionClass(className: string): MappedSpecialistClass | null {
  const key = className.trim().toLowerCase();
  switch (key) {
    case 'implant':
      return {
        type: 'implant',
        label: 'Implante dentário (triagem especialista)',
        severity: 'low',
        minInjectConf: 0.45,
      };
    case 'rc-treated':
    case 'root canal treatment':
    case 'post - core':
    case 'endodontic':
      return {
        type: 'endodontic',
        label:
          key === 'post - core'
            ? 'Núcleo metálico / tratamento endodôntico'
            : 'Tratamento endodôntico',
        severity: 'low',
        minInjectConf: 0.4,
      };
    case 'impacted':
    case 'impacted tooth':
      return {
        type: 'impacted',
        label: 'Dente incluso / impactado',
        severity: 'moderate',
        minInjectConf: 0.45,
      };
    case 'crown':
    case 'filling':
    case 'restoration':
      return {
        type: 'restoration',
        label: key === 'crown' ? 'Coroa protética' : 'Restauração coronária',
        severity: 'low',
        minInjectConf: 0.55,
      };
    case 'bridge':
      return {
        type: 'pontic',
        label: 'Pôntico de prótese fixa',
        severity: 'low',
        minInjectConf: 0.55,
      };
    case 'retained root':
    case 'root piece':
    case 'root-stump':
      return {
        type: 'periapical',
        label: 'Raiz residual / fragmento radicular',
        severity: 'high',
        minInjectConf: 0.45,
      };
    case 'periapical lesion':
    case 'periapical-radiolucency':
    case 'cyst':
      return {
        type: 'periapical',
        label: key === 'cyst' ? 'Lesão cística / periapical' : 'Lesão periapical',
        severity: 'high',
        minInjectConf: 0.45,
      };
    case 'caries':
      return {
        type: 'caries',
        label: 'Suspeita de lesão cariosa',
        severity: 'moderate',
        minInjectConf: 0.48,
      };
    case 'bone loss':
    case 'bone_loss':
      return {
        type: 'bone_loss',
        label: 'Perda óssea alveolar',
        severity: 'moderate',
        minInjectConf: 0.45,
      };
    case 'root resorption':
      return {
        type: 'periapical',
        label: 'Reabsorção radicular',
        severity: 'moderate',
        minInjectConf: 0.5,
      };
    default:
      return null;
  }
}

/**
 * Fuses multi-class specialist detections (local YOLO/D-FINE `/models/dental-conditions.onnx`
 * or remote HF Space `VITE_DENTAL_SEG_ENDPOINT`) with Stage-2 findings via symmetric IoMin overlap,
 * suppressing pediatric `tooth-bud` on adult OPGs and surfacing missed implants/endodontics for Zoom.
 */
export function fuseSpecialistConditionsWithFindings(params: {
  findings: RadiographicFinding[];
  detectedTeeth: DetectedTooth[];
  conditions: SpecialistConditionInput[];
  modality: RadiographicExam['modality'];
  dentitionType: 'permanent' | 'mixed' | 'deciduous';
  nowTs: number;
}): RadiographicFinding[] {
  const { findings, detectedTeeth, conditions, modality, dentitionType, nowTs } = params;
  if (
    (modality !== 'panoramica' && modality !== 'periapical' && modality !== 'radiodontica') ||
    !conditions ||
    conditions.length === 0
  ) {
    return findings;
  }

  const isAdultOpg = dentitionType === 'permanent' && detectedTeeth.length >= 20;
  const out = findings.map((f) => ({ ...f }));
  let addedIdx = 0;

  for (const rawCond of conditions) {
    const lowerCls = rawCond.className.trim().toLowerCase();
    if (isAdultOpg && (lowerCls === 'tooth-bud' || lowerCls === 'primary teeth')) {
      continue;
    }

    const mapped = mapSpecialistConditionClass(rawCond.className);
    if (!mapped) continue;

    let matchedToothNumber: number | undefined =
      typeof rawCond.toothNumber === 'number'
        ? normalizeToothNumber(rawCond.toothNumber)
        : undefined;
    if (!matchedToothNumber && detectedTeeth.length > 0) {
      let bestIoMin = 0;
      const minOverlap = mapped.type === 'implant' ? 0.35 : 0.48;
      for (const dt of detectedTeeth) {
        const iomin = computeBoxIoMin(rawCond.box2d, dt.box2d);
        if (iomin >= minOverlap && iomin > bestIoMin) {
          bestIoMin = iomin;
          matchedToothNumber = dt.toothNumber;
        }
      }
    }

    const condCenter = boxCenter(rawCond.box2d);
    const sameTypeExisting = out.find((f) => {
      if (f.type !== mapped.type) return false;
      if (matchedToothNumber && f.toothNumber === matchedToothNumber) return true;
      if (!f.box2d) return false;
      const fCenter = boxCenter(f.box2d);
      return (
        boxIoU(rawCond.box2d, f.box2d) >= 0.15 ||
        computeBoxIoMin(rawCond.box2d, f.box2d) >= 0.5 ||
        Math.hypot(condCenter.cx - fCenter.cx, condCenter.cy - fCenter.cy) < 42
      );
    });

    if (sameTypeExisting) {
      sameTypeExisting.source = 'hybrid';
      if (
        mapped.type === 'implant' &&
        rawCond.confidence >= 0.65 &&
        sameTypeExisting.probability < 85
      ) {
        sameTypeExisting.probability = Math.round(Math.min(98, rawCond.confidence * 100));
      }
      continue;
    }

    if (mapped.type === 'implant' && rawCond.confidence >= 0.55) {
      const conflictingEndo = out.find(
        (f) =>
          f.type === 'endodontic' &&
          ((matchedToothNumber && f.toothNumber === matchedToothNumber) ||
            (f.box2d && computeBoxIoMin(rawCond.box2d, f.box2d) >= 0.45))
      );
      if (conflictingEndo) {
        conflictingEndo.type = 'implant';
        conflictingEndo.label = mapped.label;
        conflictingEndo.source = 'hybrid';
        conflictingEndo.confidenceLabel = 'Especialista ONNX (validar em Zoom)';
        conflictingEndo.probability = Math.round(Math.min(96, rawCond.confidence * 100));
        const st = getFindingVisualStyle('implant', conflictingEndo.severity);
        conflictingEndo.overlay = {
          ...conflictingEndo.overlay,
          type: 'polygon',
          points: box2dToPolygon(conflictingEndo.box2d || rawCond.box2d),
          strokeColor: st.strokeColor,
          fillColor: st.fillColor,
        };
        continue;
      }
    }

    if (rawCond.confidence < mapped.minInjectConf) continue;

    const alreadyCovered = out.some((f) => {
      if (matchedToothNumber && f.toothNumber === matchedToothNumber) {
        if (f.type === mapped.type) return true;
        if (
          (mapped.type === 'implant' && f.type === 'endodontic') ||
          (mapped.type === 'endodontic' && f.type === 'implant')
        ) {
          return true;
        }
      }
      if (!f.box2d) return false;
      const dist = Math.hypot(
        condCenter.cx - boxCenter(f.box2d).cx,
        condCenter.cy - boxCenter(f.box2d).cy
      );
      return boxIoU(rawCond.box2d, f.box2d) >= 0.42 || dist < 24;
    });
    if (alreadyCovered) continue;

    const prob = Math.round(Math.min(98, Math.max(50, rawCond.confidence * 100)));
    const style = getFindingVisualStyle(mapped.type, mapped.severity);
    const structureName = matchedToothNumber ? `Dente ${matchedToothNumber}` : mapped.label;
    const locationDesc = `Detecção especialista local/remota (${prob}% de confiança) para verificação clínica.`;

    out.push({
      id: `spec-find-${nowTs}-${addedIdx++}`,
      toothNumber: matchedToothNumber,
      structureName,
      type: mapped.type,
      label: mapped.label,
      probability: prob,
      confidenceLabel: 'Detector Especialista',
      severity: mapped.severity,
      locationDesc,
      verificationStatus: 'pending',
      source: 'onnx',
      patientFriendlyExplanation: buildPatientFriendlyExplanation({
        type: mapped.type,
        toothNumber: matchedToothNumber,
        structureName,
        label: mapped.label,
        severity: mapped.severity,
        locationDesc,
      }),
      box2d: rawCond.box2d,
      suggestedTreatments: [],
      overlay: {
        type: 'polygon',
        points: box2dToPolygon(rawCond.box2d),
        strokeColor: style.strokeColor,
        fillColor: style.fillColor,
        strokeWidth: 2.5,
      },
    });
  }

  return out;
}
