import { generateContent } from './gemini';
import {
  ALL_DENTAL_ELEMENTS,
  ArchGeometry,
  DetectedTooth,
  RadiographicExam,
  RadiographicFinding,
} from '../data/radiologyMockData';
import {
  CropRectNormalized,
  cropRegionForAI,
  detectAndCropLetterbox,
  remapBoxFromCrop,
} from '../utils/aiFileUtils';
import { isValidSegmentationMask } from '../utils/maskRenderer';
import { alignQuadrantFdiDP } from '../utils/fdiAlignment';
import {
  remapSheetBoxToOriginal,
  renderSetOfMarkImage,
  renderToothCropContactSheet,
} from '../utils/somCanvasRenderer';
import { runSpecialistToothSegmentation } from './specialistDentalSegmentation';

const MODALITY_LABELS: Record<RadiographicExam['modality'], string> = {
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

const TYPE_PRIORITY: Record<FindingCategory, number> = {
  periapical: 1,
  caries: 2,
  bone_loss: 3,
  impacted: 4,
  endodontic: 5,
  restoration: 6,
  missing: 7,
  anatomical: 8,
  healthy: 9,
};

const VALID_FDI_SET = new Set<number>(ALL_DENTAL_ELEMENTS);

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
    if (/(endod[oô]nt|tratamento de canal|canal radicular|obturad|guta|pino intrarradicular)/.test(combined)) {
      return 'endodontic';
    }
    if (/(inclus[oa]|impactad|semi-?inclus|retid[oa]|germe dent)/.test(combined)) {
      return 'impacted';
    }
    if (/(perda [oó]ssea|reabsor[cç][aã]o [oó]ssea|periodont|defeito [oó]sseo)/.test(combined)) {
      return 'bone_loss';
    }
    if (/(c[aá]rie|cariosa|radiolucidez coron[aá]ria|desmineraliza[cç][aã]o)/.test(combined)) {
      return 'caries';
    }
    if (/(restaura[cç][aã]o|am[aá]lgama|resina|coroa prot[eé]tica|pr[oó]tese|implante|radiopac[oa] coron)/.test(combined)) {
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
    return typed;
  }

  return inferFromText() || 'restoration';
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

function clampCoord(v: number): number {
  return Math.max(0, Math.min(1000, Math.round(v)));
}

function parseBox2d(box2d: unknown): [number, number, number, number] | null {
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

function box2dToPolygon(box: [number, number, number, number]): { x: number; y: number }[] {
  const [y1, x1, y2, x2] = box;
  return [
    { x: x1, y: y1 },
    { x: x2, y: y1 },
    { x: x2, y: y2 },
    { x: x1, y: y2 },
  ];
}

function boxIoU(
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

function boxCenter(b: [number, number, number, number]): { cx: number; cy: number } {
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

function normalizeToothNumber(raw: unknown): number | undefined {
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

function normalizeModality(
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
    // Tolerant recovery for truncated JSON arrays: extract every complete object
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

const TOOTH_SEG_RESPONSE_SCHEMA = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: {
      toothNumber: { type: 'INTEGER' },
      label: { type: 'STRING' },
      box_2d: {
        type: 'ARRAY',
        items: { type: 'INTEGER' },
      },
    },
    required: ['box_2d', 'label'],
  },
};

async function runNativeMaskPass(
  base64: string,
  prompt: string,
  maxOutputTokens = 8192
): Promise<RawSegmentationMask[]> {
  // Gemini 2.5 Flash native pixel-level segmentation requires omitting responseSchema/responseMimeType
  const res = await generateContent(
    'gemini-2.5-flash',
    [
      {
        role: 'user',
        parts: [
          { inlineData: { mimeType: 'image/jpeg', data: base64 } },
          { text: prompt },
        ],
      },
    ],
    {
      temperature: 0.2,
      maxOutputTokens,
      mediaResolution: 'MEDIA_RESOLUTION_HIGH',
      thinkingConfig: { thinkingBudget: 0 },
    }
  );

  const parsed = parseSegmentationResponse(res.text || '');
  if (parsed.length === 0) return [];

  return Promise.all(
    parsed.map(async (seg) => {
      if (!seg.mask) return seg;
      const valid = await isValidSegmentationMask(seg.mask).catch(() => false);
      return valid ? seg : { ...seg, mask: undefined };
    })
  );
}

async function runBoxDetectionFallback(
  base64: string,
  prompt: string,
  maxOutputTokens = 4096
): Promise<RawSegmentationMask[]> {
  const models = ['gemini-2.5-flash', 'gemini-3-flash-preview', 'gemini-3.1-flash-lite-preview'];
  let lastError: any = null;

  for (let attempt = 0; attempt < models.length; attempt++) {
    try {
      const res = await generateContent(
        models[attempt],
        [
          {
            role: 'user',
            parts: [
              { inlineData: { mimeType: 'image/jpeg', data: base64 } },
              { text: prompt },
            ],
          },
        ],
        {
          temperature: 0.1,
          maxOutputTokens,
          mediaResolution: 'MEDIA_RESOLUTION_HIGH',
          responseMimeType: 'application/json',
          responseSchema: TOOTH_SEG_RESPONSE_SCHEMA,
          thinkingConfig: { thinkingBudget: 0 },
        }
      );

      const parsed = parseSegmentationResponse(res.text || '');
      if (parsed.length > 0 || attempt === models.length - 1) {
        return parsed;
      }
    } catch (err: any) {
      lastError = err;
      const msg = String(err?.message || '');
      const isRateLimit = err?.status === 429 || msg.includes('429') || msg.toLowerCase().includes('quota');
      if (attempt < models.length - 1) {
        await new Promise((r) => setTimeout(r, isRateLimit ? 1500 : 400));
        continue;
      }
    }
  }

  if (lastError) throw lastError;
  return [];
}

async function detectTeethInRegion(
  base64: string,
  nativePrompt: string,
  fallbackPrompt: string,
  minExpectedCount = 4,
  maxTokens = 8192
): Promise<RawSegmentationMask[]> {
  let nativeSegs: RawSegmentationMask[] = [];
  try {
    nativeSegs = await runNativeMaskPass(base64, nativePrompt, maxTokens);
  } catch (err) {
    console.warn('Native mask pass failed, trying structured box fallback:', err);
  }

  if (nativeSegs.length >= minExpectedCount) {
    return nativeSegs;
  }

  try {
    const fallbackSegs = await runBoxDetectionFallback(
      base64,
      fallbackPrompt,
      Math.min(maxTokens, 4096)
    );
    if (nativeSegs.length === 0) return fallbackSegs;

    const merged = [...nativeSegs];
    for (const fb of fallbackSegs) {
      const overlapsNative = merged.some((nat) => boxIoU(nat.box2d, fb.box2d) >= 0.45);
      if (!overlapsNative) {
        merged.push(fb);
      }
    }
    return merged;
  } catch (err) {
    if (nativeSegs.length > 0) return nativeSegs;
    throw err;
  }
}

function quadrantSpatialHint(toothNumber?: number): string {
  if (!toothNumber) return '';
  const q = getExpectedQuadrant(toothNumber);
  if (q === 1) return ' (upper-left quadrant of image)';
  if (q === 2) return ' (upper-right quadrant of image)';
  if (q === 3) return ' (lower-right quadrant of image)';
  if (q === 4) return ' (lower-left quadrant of image)';
  return '';
}

const CLINICAL_EXAM_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    modality: {
      type: 'STRING',
      enum: [
        'panoramica',
        'periapical',
        'radiodontica',
        'tomografia',
        'intraoral',
        'extraoral',
        'escaneamento',
        'teleradiografia',
      ],
    },
    modalityLabel: { type: 'STRING' },
    dentitionType: {
      type: 'STRING',
      enum: ['permanent', 'mixed', 'deciduous'],
    },
    visibleTeeth: {
      type: 'ARRAY',
      description:
        'Para periapical/bitewing isolada: lista FDI da esquerda para a direita na tela (ex: [46, 45] ou [75, 35, 36])',
      items: { type: 'INTEGER' },
    },
    archGeometry: {
      type: 'OBJECT',
      description: 'Ancoras espaciais 0..1000 na imagem',
      properties: {
        midlineX: {
          type: 'INTEGER',
          description: 'Coordenada X (0..1000) da linha media entre 11/21 e 41/31',
        },
        occlusalPlaneY: {
          type: 'INTEGER',
          description: 'Coordenada Y (0..1000) do plano oclusal entre arcada superior e inferior',
        },
        archBox2d: {
          type: 'ARRAY',
          description:
            'Caixa [ymin, xmin, ymax, xmax] (0..1000) englobando toda a arcada dentária (coroas e raízes, incluindo sisos)',
          items: { type: 'INTEGER' },
        },
      },
      required: ['midlineX', 'occlusalPlaneY'],
    },
    findings: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          toothNumber: { type: 'INTEGER' },
          structureName: { type: 'STRING' },
          type: {
            type: 'STRING',
            enum: [
              'caries',
              'endodontic',
              'periapical',
              'bone_loss',
              'impacted',
              'restoration',
              'missing',
              'anatomical',
              'healthy',
            ],
          },
          label: { type: 'STRING' },
          probability: { type: 'NUMBER' },
          severity: {
            type: 'STRING',
            enum: ['low', 'moderate', 'high', 'critical'],
          },
          locationDesc: { type: 'STRING' },
          visualCue: {
            type: 'STRING',
            description:
              'Descricao visual curta em ingles para segmentacao (ex: "impacted lower left wisdom tooth", "molar with bright white root canal filling and white crown", "upper central incisor with bright restoration")',
          },
          proximityAlert: { type: 'STRING' },
          box_2d: {
            type: 'ARRAY',
            items: { type: 'INTEGER' },
          },
          lesion_box_2d: {
            type: 'ARRAY',
            description:
              'Caixa [ymin, xmin, ymax, xmax] (0..1000) focada apenas na lesao especifica (ex: area radiolucida apical ou carie), menor que o dente inteiro',
            items: { type: 'INTEGER' },
          },
          treatments: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                title: { type: 'STRING' },
                description: { type: 'STRING' },
                value: { type: 'NUMBER' },
                urgency: {
                  type: 'STRING',
                  enum: ['preventivo', 'urgente', 'eletivo'],
                },
              },
              required: ['title', 'description', 'value', 'urgency'],
            },
          },
        },
        required: [
          'structureName',
          'type',
          'label',
          'probability',
          'severity',
          'locationDesc',
          'visualCue',
          'treatments',
        ],
      },
    },
    summary: { type: 'STRING' },
    briefChatReply: { type: 'STRING' },
  },
  required: ['modality', 'modalityLabel', 'dentitionType', 'findings', 'summary', 'briefChatReply'],
};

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

function segmentPriorityScore(seg: RawSegmentationMask): [number, number, number, number] {
  return [
    seg.touchesCutEdge ? 0 : 1,
    seg.mask ? 1 : 0,
    seg.toothNumber ? 1 : 0,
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
  return {
    ...winner,
    mask: winner.mask || loser.mask,
    toothNumber: winner.toothNumber ?? loser.toothNumber,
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
          : { minW: 12, maxW: 220, minH: 18, maxH: 460, iou: 0.55 };

  // Filter out giant full-jaw / tiny noise boxes according to framing
  const sizeValid = items.filter((it) => {
    const w = it.box2d[3] - it.box2d[1];
    const h = it.box2d[2] - it.box2d[0];
    return w >= limits.minW && w <= limits.maxW && h >= limits.minH && h <= limits.maxH;
  });

  // Suppress giant container boxes that enclose >=2 distinct smaller valid tooth boxes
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
      return boxInterArea(k.box2d, cand.box2d) / minArea > 0.72;
    });
    if (dupIdx === -1) {
      kept.push(cand);
    } else {
      kept[dupIdx] = pickBetterSegment(kept[dupIdx], cand);
    }
  }
  return kept;
}

/**
 * Radiographic left-to-right arch ordering key (labial mounting):
 * Right quadrants (1/4/5/8) order distal->mesial (-8..-1); left quadrants (2/3/6/7) order mesial->distal (+1..+8).
 */
function radiographicXOrderKey(fdi: number): number {
  const q = Math.floor(fdi / 10);
  const pos = fdi % 10;
  return q === 1 || q === 4 || q === 5 || q === 8 ? -pos : pos;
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

function getExpectedQuadrant(toothNumber: number): 1 | 2 | 3 | 4 | null {
  const q = Math.floor(toothNumber / 10);
  if (q === 1 || q === 5) return 1; // Left-Upper on image (patient right upper)
  if (q === 2 || q === 6) return 2; // Right-Upper on image (patient left upper)
  if (q === 3 || q === 7) return 3; // Right-Lower on image (patient left lower)
  if (q === 4 || q === 8) return 4; // Left-Lower on image (patient right lower)
  return null;
}

function getActualQuadrant(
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

function correctToothQuadrant(
  toothNumber: number,
  actualQ: 1 | 2 | 3 | 4
): number {
  const pos = toothNumber % 10;
  const isDeciduous = toothNumber >= 51;
  const baseQ = isDeciduous ? actualQ + 4 : actualQ;
  const candidate = baseQ * 10 + pos;
  return VALID_FDI_SET.has(candidate) ? candidate : toothNumber;
}

/**
 * Builds a piecewise local occlusal curve across X bands so curved panoramic smiles
 * don't misclassify posterior lower molars as upper or anterior incisors as lower.
 */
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
    return () => globalOccY;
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

function refineArchMidlineX(
  archSegs: RawSegmentationMask[],
  leftCentralFdi: number,
  rightCentralFdi: number,
  fallbackMidX: number
): number {
  const leftCentral = archSegs.find((s) => s.toothNumber === leftCentralFdi);
  const rightCentral = archSegs.find((s) => s.toothNumber === rightCentralFdi);
  if (leftCentral && rightCentral) {
    const mid = (boxCenter(leftCentral.box2d).cx + boxCenter(rightCentral.box2d).cx) / 2;
    if (Math.abs(mid - fallbackMidX) <= 120) {
      return mid;
    }
  }
  if (archSegs.length === 16) {
    return (boxCenter(archSegs[7].box2d).cx + boxCenter(archSegs[8].box2d).cx) / 2;
  }
  return fallbackMidX;
}

/**
 * Assigns FDI tooth numbers deterministically in permanent panoramic radiographs
 * by splitting segmented teeth into 4 anatomical quadrants around a curved occlusal plane
 * and midline, then aligning each quadrant globally via Dynamic Programming.
 */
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
  const deduped = deduplicateSegments(segments, dedupeMode);
  if (deduped.length === 0) return { teeth: [], inferredMissingTeeth: [] };

  const midX = archGeom.midlineX;
  const occY = archGeom.occlusalPlaneY;

  if (modality !== 'panoramica' || dentitionType === 'mixed' || dentitionType === 'deciduous') {
    // Preserve valid AI-extracted FDI toothNumbers (checking quadrant consistency on panoramics)
    const qBuckets: Record<1 | 2 | 3 | 4, RawSegmentationMask[]> = { 1: [], 2: [], 3: [], 4: [] };
    for (const s of deduped) {
      const { cx, cy } = boxCenter(s.box2d);
      const labelLow = s.label.toLowerCase();
      const isUpper = labelLow.includes('upper')
        ? true
        : labelLow.includes('lower')
          ? false
          : cy <= occY;
      const q: 1 | 2 | 3 | 4 = isUpper ? (cx <= midX ? 1 : 2) : cx <= midX ? 4 : 3;
      qBuckets[q].push(s);
    }

    const usedNumbers = new Set<number>();
    const result: DetectedTooth[] = [];
    for (const q of [1, 2, 3, 4] as const) {
      const sorted = qBuckets[q].sort(
        (a, b) => Math.abs(boxCenter(a.box2d).cx - midX) - Math.abs(boxCenter(b.box2d).cx - midX)
      );
      const maxPerQ = dentitionType === 'deciduous' ? 5 : 8;
      let nextSlot = 1;
      for (const seg of sorted) {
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
          const baseQ = dentitionType === 'deciduous' ? q + 4 : q;
          while (nextSlot <= maxPerQ && usedNumbers.has(baseQ * 10 + nextSlot)) {
            nextSlot++;
          }
          if (nextSlot <= maxPerQ) {
            toothNumber = baseQ * 10 + nextSlot;
            nextSlot++;
          } else {
            continue;
          }
        }
        usedNumbers.add(toothNumber);
        result.push({
          toothNumber,
          box2d: seg.box2d,
          polygon: box2dToPolygon(seg.box2d),
          maskDataUrl: seg.mask,
          status: 'healthy',
        });
      }
    }
    return {
      teeth: result.sort((a, b) => a.toothNumber - b.toothNumber),
      inferredMissingTeeth: [],
    };
  }

  // Permanent panoramic dentition: split into upper and lower arches using curved local occlusal plane
  const localOccY = buildLocalOcclusalPlaneFn(deduped, occY);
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

  const upperMidX = refineArchMidlineX(upperRaw, 11, 21, midX);
  const lowerMidX = refineArchMidlineX(lowerRaw, 41, 31, midX);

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

const NERVE_TRACE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    nerves: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          side: { type: 'STRING', enum: ['right', 'left'] },
          confidence: { type: 'NUMBER' },
          points: {
            type: 'ARRAY',
            description: 'Polyline do centro do canal mandibular, de posterior (forame mandibular) a anterior (forame mentual)',
            items: {
              type: 'OBJECT',
              properties: { x: { type: 'INTEGER' }, y: { type: 'INTEGER' } },
              required: ['x', 'y'],
            },
          },
          note: { type: 'STRING' },
        },
        required: ['side', 'points'],
      },
    },
  },
  required: ['nerves'],
};

/**
 * Dedicated tomography pass: traces the inferior alveolar nerve (mandibular canal)
 * as a polyline (0..1000 coords, in cropped image space).
 */
async function traceInferiorAlveolarNerve(
  base64: string,
  model: string
): Promise<{ side: 'right' | 'left'; confidence: number; note: string; points: { x: number; y: number }[] }[]> {
  const prompt = `Esta é uma imagem de tomografia computadorizada odontológica (CBCT: corte panorâmico reformatado, corte parassagital/transversal ou MPR).
Identifique e delimite o NERVO ALVEOLAR INFERIOR, ou seja, o canal mandibular (estrutura tubular radiolúcida corticalizada que percorre a mandíbula do forame mandibular, no ramo, até o forame mentual, na região de pré-molares).
Regras:
- Para cada lado visível, retorne UMA polilinha "points" seguindo o CENTRO do canal, com 8 a 24 pontos ordenados do posterior ao anterior, em coordenadas x,y normalizadas 0..1000 (x da esquerda para a direita da imagem, y de cima para baixo).
- "side": "right" = lado direito do paciente (esquerda da tela em convenção radiográfica), "left" = lado esquerdo do paciente.
- Se a imagem for um corte transversal (seção da mandíbula), retorne a posição do canal como uma pequena polilinha/círculo de 6 a 8 pontos em volta do canal.
- Só delimite o que for realmente visível. Se não houver mandíbula/canal visível, retorne "nerves": [].
- "confidence": 0..100. "note": breve observação em português (ex: relação com raízes do 38/48, distância à crista óssea).`;
  try {
    const res = await generateContent(
      model,
      [
        {
          role: 'user',
          parts: [{ inlineData: { mimeType: 'image/jpeg', data: base64 } }, { text: prompt }],
        },
      ],
      {
        temperature: 0.1,
        maxOutputTokens: 4096,
        responseMimeType: 'application/json',
        responseSchema: NERVE_TRACE_SCHEMA,
        thinkingConfig: { thinkingBudget: 1024 },
      }
    );
    const match = (res.text || '').match(/\{[\s\S]*\}/);
    if (!match) return [];
    const parsed = JSON.parse(match[0]);
    const out: { side: 'right' | 'left'; confidence: number; note: string; points: { x: number; y: number }[] }[] = [];
    for (const n of Array.isArray(parsed.nerves) ? parsed.nerves : []) {
      const pts = (Array.isArray(n?.points) ? n.points : [])
        .map((p: any) => ({ x: clampCoord(Number(p?.x)), y: clampCoord(Number(p?.y)) }))
        .filter((p: { x: number; y: number }) => Number.isFinite(p.x) && Number.isFinite(p.y));
      if (pts.length < 3) continue;
      let conf = Number(n?.confidence);
      if (!Number.isFinite(conf) || conf <= 0) conf = 80;
      else if (conf <= 1) conf *= 100;
      out.push({
        side: n?.side === 'left' ? 'left' : 'right',
        confidence: Math.round(Math.min(100, conf)),
        note: String(n?.note || ''),
        points: pts,
      });
    }
    return out;
  } catch (err) {
    console.warn('Inferior alveolar nerve tracing skipped:', err);
    return [];
  }
}

const TRIAGE_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    modality: {
      type: 'STRING',
      enum: [
        'panoramica',
        'periapical',
        'radiodontica',
        'tomografia',
        'intraoral',
        'extraoral',
        'escaneamento',
        'teleradiografia',
      ],
    },
    modalityLabel: { type: 'STRING' },
    dentitionType: {
      type: 'STRING',
      enum: ['permanent', 'mixed', 'deciduous'],
    },
    visibleTeeth: {
      type: 'ARRAY',
      items: { type: 'INTEGER' },
    },
    archGeometry: {
      type: 'OBJECT',
      properties: {
        midlineX: { type: 'INTEGER' },
        occlusalPlaneY: { type: 'INTEGER' },
        archBox2d: {
          type: 'ARRAY',
          items: { type: 'INTEGER' },
        },
      },
      required: ['midlineX', 'occlusalPlaneY'],
    },
  },
  required: ['modality', 'modalityLabel', 'dentitionType', 'archGeometry'],
};

const CROP_VERIFICATION_SCHEMA = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: {
      toothNumber: { type: 'INTEGER' },
      confirmed: { type: 'BOOLEAN' },
      refinedProbability: { type: 'NUMBER' },
      refinedSeverity: {
        type: 'STRING',
        enum: ['low', 'moderate', 'high', 'critical'],
      },
      refinedLabel: { type: 'STRING' },
      refinedLocationDesc: { type: 'STRING' },
      lesion_box_2d: {
        type: 'ARRAY',
        items: { type: 'INTEGER' },
      },
    },
    required: ['toothNumber', 'confirmed', 'refinedProbability', 'refinedSeverity'],
  },
};

const SEGMENTABLE_MODALITIES = new Set<RadiographicExam['modality']>([
  'panoramica',
  'periapical',
  'radiodontica',
  'intraoral',
]);

async function segmentTeethForExam(params: {
  modality: RadiographicExam['modality'];
  segBase64: string;
  highResSegBase64: string;
  croppedDataUrl: string;
  archBox2d?: unknown;
  midlineX: number;
  visibleTeeth: number[];
}): Promise<RawSegmentationMask[]> {
  const {
    modality,
    segBase64,
    highResSegBase64,
    croppedDataUrl,
    archBox2d,
    midlineX,
    visibleTeeth,
  } = params;

  // Level 2 pluggable specialist model (e.g. YOLOv8-seg / YOLO11-seg endpoint), if configured
  const specialist = await runSpecialistToothSegmentation(
    highResSegBase64 || segBase64,
    modality
  ).catch(() => null);
  if (specialist && specialist.length > 0) {
    return specialist.map((s) => ({
      box2d: s.box2d,
      mask: s.mask,
      label: s.label,
      toothNumber: normalizeToothNumber(s.toothNumber),
    }));
  }

  const fallbackBoxRules =
    'Detect every individual tooth (complete crown and roots, never merging two teeth and never splitting one tooth; ignore jawbone, implants unless replacing a tooth, and soft tissue). Output ONLY a JSON array where each entry has "box_2d": [ymin, xmin, ymax, xmax] (0..1000), "toothNumber" (FDI integer), and "label" ("upper tooth <FDI>" or "lower tooth <FDI>").';

  if (modality === 'panoramica') {
    const rawArchBox = parseBox2d(archBox2d);
    let [ry1, rx1, ry2, rx2] = [60, 40, 940, 960];
    if (rawArchBox && rawArchBox[3] - rawArchBox[1] >= 350 && rawArchBox[2] - rawArchBox[0] >= 200) {
      let px1 = Math.max(0, rawArchBox[1] - 80);
      let px2 = Math.min(1000, rawArchBox[3] + 80);
      let py1 = Math.max(0, rawArchBox[0] - 80);
      let py2 = Math.min(1000, rawArchBox[2] + 80);
      if (px2 - px1 < 650) {
        const cx = (px1 + px2) / 2;
        px1 = Math.max(0, Math.round(cx - 325));
        px2 = Math.min(1000, px1 + 650);
      }
      if (py2 - py1 < 550) {
        const cy = (py1 + py2) / 2;
        py1 = Math.max(0, Math.round(cy - 275));
        py2 = Math.min(1000, py1 + 550);
      }
      [ry1, rx1, ry2, rx2] = [py1, px1, py2, px2];
    }

    const splitX = Math.max(380, Math.min(620, clampCoord(midlineX)));
    const leftTileX2 = Math.min(rx2, splitX + 75);
    const rightTileX1 = Math.max(rx1, splitX - 75);

    const leftCropRect: CropRectNormalized = {
      x: rx1 / 1000,
      y: ry1 / 1000,
      w: Math.max(0.2, (leftTileX2 - rx1) / 1000),
      h: Math.max(0.2, (ry2 - ry1) / 1000),
    };
    const rightCropRect: CropRectNormalized = {
      x: rightTileX1 / 1000,
      y: ry1 / 1000,
      w: Math.max(0.2, (rx2 - rightTileX1) / 1000),
      h: Math.max(0.2, (ry2 - ry1) / 1000),
    };

    const [leftTile, rightTile] = croppedDataUrl
      ? await Promise.all([
          cropRegionForAI(croppedDataUrl, leftCropRect, 1280, 0.88),
          cropRegionForAI(croppedDataUrl, rightCropRect, 1280, 0.88),
        ])
      : [null, null];

    if (leftTile && rightTile) {
      const leftPrompt =
        'Give the segmentation masks for every individual tooth (including full crown, roots, and any impacted/wisdom teeth) visible in this right-side dental panoramic radiograph crop. Output a JSON list of segmentation masks where each entry contains the 2D bounding box in the key "box_2d", the segmentation mask in key "mask", and the text label in the key "label" (formatted as "upper tooth <FDI>" for Q1/Q5 or "lower tooth <FDI>" for Q4/Q8). Do not group multiple teeth into one mask.';
      const rightPrompt =
        'Give the segmentation masks for every individual tooth (including full crown, roots, and any impacted/wisdom teeth) visible in this left-side dental panoramic radiograph crop. Output a JSON list of segmentation masks where each entry contains the 2D bounding box in the key "box_2d", the segmentation mask in key "mask", and the text label in the key "label" (formatted as "upper tooth <FDI>" for Q2/Q6 or "lower tooth <FDI>" for Q3/Q7). Do not group multiple teeth into one mask.';

      const [leftSegs, rightSegs] = await Promise.all([
        detectTeethInRegion(leftTile.base64, leftPrompt, fallbackBoxRules, 6, 8192).catch(
          () => [] as RawSegmentationMask[]
        ),
        (async () => {
          await new Promise((r) => setTimeout(r, 250));
          return detectTeethInRegion(rightTile.base64, rightPrompt, fallbackBoxRules, 6, 8192).catch(
            () => [] as RawSegmentationMask[]
          );
        })(),
      ]);

      return [
        ...leftSegs.map((seg) => ({
          ...seg,
          touchesCutEdge: seg.box2d[3] > 982,
          box2d: remapBoxFromCrop(seg.box2d, leftTile.cropRect),
        })),
        ...rightSegs.map((seg) => ({
          ...seg,
          touchesCutEdge: seg.box2d[1] < 18,
          box2d: remapBoxFromCrop(seg.box2d, rightTile.cropRect),
        })),
      ];
    }

    const singlePanoPrompt =
      'Give the segmentation masks for every individual tooth (including full crown, roots, and any impacted/wisdom teeth) in this panoramic dental X-ray. Output a JSON list of segmentation masks where each entry contains the 2D bounding box in the key "box_2d", the segmentation mask in key "mask", and the text label in the key "label" (formatted as "upper tooth <FDI>" or "lower tooth <FDI>"). Do not group multiple teeth into one mask.';
    return detectTeethInRegion(segBase64, singlePanoPrompt, fallbackBoxRules, 10, 8192).catch(
      () => [] as RawSegmentationMask[]
    );
  }

  if (modality === 'radiodontica') {
    const fmxPrompt =
      'This is a full-mouth dental radiograph series (FMX / radiodontica montage). Give the segmentation masks for every individual tooth visible inside the mounted X-ray frames (covering crown and roots, skipping black/white frame borders). Output a JSON list of segmentation masks where each entry contains "box_2d" (0..1000), "mask", and "label" formatted as "upper tooth <FDI>" or "lower tooth <FDI>".';
    const [leftHalf, rightHalf] = croppedDataUrl
      ? await Promise.all([
          cropRegionForAI(croppedDataUrl, { x: 0, y: 0, w: 0.55, h: 1 }, 1536, 0.88),
          cropRegionForAI(croppedDataUrl, { x: 0.45, y: 0, w: 0.55, h: 1 }, 1536, 0.88),
        ])
      : [null, null];

    if (leftHalf && rightHalf) {
      const [leftSegs, rightSegs] = await Promise.all([
        detectTeethInRegion(leftHalf.base64, fmxPrompt, fallbackBoxRules, 6, 8192).catch(
          () => [] as RawSegmentationMask[]
        ),
        (async () => {
          await new Promise((r) => setTimeout(r, 250));
          return detectTeethInRegion(rightHalf.base64, fmxPrompt, fallbackBoxRules, 6, 8192).catch(
            () => [] as RawSegmentationMask[]
          );
        })(),
      ]);

      return [
        ...leftSegs.map((seg) => ({
          ...seg,
          touchesCutEdge: seg.box2d[3] > 982,
          box2d: remapBoxFromCrop(seg.box2d, leftHalf.cropRect),
        })),
        ...rightSegs.map((seg) => ({
          ...seg,
          touchesCutEdge: seg.box2d[1] < 18,
          box2d: remapBoxFromCrop(seg.box2d, rightHalf.cropRect),
        })),
      ];
    }

    return detectTeethInRegion(
      highResSegBase64 || segBase64,
      fmxPrompt,
      fallbackBoxRules,
      8,
      8192
    ).catch(() => [] as RawSegmentationMask[]);
  }

  if (modality === 'periapical') {
    const hint =
      visibleTeeth.length > 0
        ? ` Visible FDI teeth from left to right likely include: ${visibleTeeth.join(', ')}.`
        : '';
    const periPrompt = `Give the segmentation masks for EVERY visible individual tooth completely from biting crown tip (incisal/occlusal edge) all the way to root apex in this isolated periapical or bitewing radiograph.${hint} Output a JSON list of segmentation masks where each entry contains "box_2d" (0..1000), "mask", and "label" formatted as "upper tooth <FDI>" or "lower tooth <FDI>".`;
    return detectTeethInRegion(
      segBase64,
      periPrompt,
      `${fallbackBoxRules}${hint}`,
      1,
      4096
    ).catch(() => [] as RawSegmentationMask[]);
  }

  if (modality === 'intraoral') {
    const intraPrompt =
      'Give the segmentation masks for every individual tooth crown clearly visible in this intraoral clinical photograph (ignore lips, gingiva, tongue, cheek retractors, and dental mirrors). Output a JSON list of segmentation masks where each entry contains "box_2d" (0..1000), "mask", and "label" formatted as "upper tooth <FDI>" or "lower tooth <FDI>".';
    return detectTeethInRegion(segBase64, intraPrompt, fallbackBoxRules, 2, 6144).catch(
      () => [] as RawSegmentationMask[]
    );
  }

  return [];
}

async function verifyFindingsWithZoomCrops(
  originalDataUrl: string,
  findings: RadiographicFinding[]
): Promise<{ findings: RadiographicFinding[]; verified: boolean }> {
  const priorityTypes = new Set<FindingCategory>([
    'periapical',
    'caries',
    'bone_loss',
    'endodontic',
  ]);
  const candidates = findings
    .filter(
      (f) =>
        typeof f.toothNumber === 'number' &&
        Array.isArray(f.box2d) &&
        f.type !== 'anatomical' &&
        f.type !== 'missing' &&
        (priorityTypes.has(f.type) || f.probability < 88)
    )
    .sort((a, b) => (TYPE_PRIORITY[a.type] ?? 99) - (TYPE_PRIORITY[b.type] ?? 99))
    .slice(0, 6);

  if (candidates.length === 0) {
    return { findings, verified: false };
  }

  const sheet = await renderToothCropContactSheet(
    originalDataUrl,
    candidates.map((c) => ({
      findingId: c.id,
      toothNumber: c.toothNumber!,
      box2d: c.box2d!,
      hint: getFindingVisualStyle(c.type, c.severity).shortTag,
    }))
  );
  if (!sheet || sheet.tiles.length === 0) {
    return { findings, verified: false };
  }

  const summaryLines = candidates
    .map((c) => `- Dente ${c.toothNumber} (${getFindingVisualStyle(c.type, c.severity).labelPt}): ${c.label}`)
    .join('\n');

  const zoomPrompt = `Você está revisando recortes em ALTA AMPLIAÇÃO (contact sheet) dos dentes suspeitos identificados anteriormente:
${summaryLines}

Para cada quadro identificado como "DENTE <FDI>" na imagem:
1. Avalie cuidadosamente se há evidência radiográfica real (cárie em esmalte/dentina, rarefação/lesão periapical, tratamento endodôntico, perda óssea) ou se trata-se de falso positivo por sobreposição anatômica (ex: espaço aéreo palatoglosso, forame mentual, sombra cervical/burnout).
2. Retorne JSON array com um item por dente analisado:
   - "toothNumber": número FDI inteiro do quadro.
   - "confirmed": true se o achado é real, false se for falso positivo ou artefato.
   - "refinedProbability": inteiro 0..100 após inspeção em zoom.
   - "refinedSeverity": "low" | "moderate" | "high" | "critical".
   - "refinedLabel" / "refinedLocationDesc": opcional em português caso precise refinar o achado.
   - "lesion_box_2d": opcional [ymin, xmin, ymax, xmax] (0..1000 nas coordenadas DA PRÓPRIA FOLHA DE RECORTE) delimitando apenas a lesão focal confirmada dentro daquele quadro.`;

  const res = await generateContent(
    'gemini-2.5-flash',
    [
      {
        role: 'user',
        parts: [
          { inlineData: { mimeType: 'image/jpeg', data: sheet.base64 } },
          { text: zoomPrompt },
        ],
      },
    ],
    {
      temperature: 0.1,
      maxOutputTokens: 2048,
      mediaResolution: 'MEDIA_RESOLUTION_HIGH',
      responseMimeType: 'application/json',
      responseSchema: CROP_VERIFICATION_SCHEMA,
      thinkingConfig: { thinkingBudget: 512 },
    }
  );

  const rawText = res.text || '';
  const arrMatch = rawText.match(/\[[\s\S]*\]/);
  if (!arrMatch) return { findings, verified: false };

  const items: any[] = JSON.parse(arrMatch[0]);
  if (!Array.isArray(items) || items.length === 0) {
    return { findings, verified: false };
  }

  const verifByFindingId = new Map<string, { item: any; tile: (typeof sheet.tiles)[number] }>();
  for (const item of items) {
    const toothNum = normalizeToothNumber(item?.toothNumber);
    if (!toothNum) continue;
    const tile = sheet.tiles.find((t) => t.toothNumber === toothNum);
    if (!tile) continue;
    verifByFindingId.set(tile.findingId, { item, tile });
  }

  if (verifByFindingId.size === 0) {
    return { findings, verified: false };
  }

  const updated: RadiographicFinding[] = [];
  for (const f of findings) {
    const match = verifByFindingId.get(f.id);
    if (!match) {
      updated.push(f);
      continue;
    }

    const { item, tile } = match;
    const confirmed = Boolean(item?.confirmed);
    let refinedProb = Number(item?.refinedProbability);
    if (!Number.isFinite(refinedProb)) refinedProb = f.probability;
    else if (refinedProb > 0 && refinedProb <= 1) refinedProb *= 100;
    refinedProb = Math.max(1, Math.min(100, Math.round(refinedProb)));

    // Drop confirmed false positives (e.g. palatoglossal air space or cervical burnout)
    if (!confirmed && refinedProb < 35) {
      continue;
    }

    const nextSeverity =
      item?.refinedSeverity === 'low' ||
      item?.refinedSeverity === 'moderate' ||
      item?.refinedSeverity === 'high' ||
      item?.refinedSeverity === 'critical'
        ? item.refinedSeverity
        : f.severity;

    const style = getFindingVisualStyle(f.type, nextSeverity);
    let nextLesionOverlay = f.lesionOverlay;
    const parsedSheetBox = parseBox2d(item?.lesion_box_2d);
    if (confirmed && parsedSheetBox) {
      const origLesionBox = remapSheetBoxToOriginal(parsedSheetBox, tile);
      if (origLesionBox) {
        nextLesionOverlay = {
          type: 'ellipse',
          box2d: origLesionBox,
          strokeColor: style.strokeColor,
          fillColor: style.fillColor,
        };
      }
    }

    updated.push({
      ...f,
      probability: refinedProb,
      severity: nextSeverity,
      label:
        typeof item?.refinedLabel === 'string' && item.refinedLabel.trim()
          ? item.refinedLabel.trim()
          : f.label,
      locationDesc:
        typeof item?.refinedLocationDesc === 'string' && item.refinedLocationDesc.trim()
          ? item.refinedLocationDesc.trim()
          : f.locationDesc,
      confidenceLabel: 'Set-of-Mark + Zoom Clínico',
      lesionOverlay: nextLesionOverlay,
    });
  }

  return { findings: updated, verified: true };
}

export interface AnalyzeVisualExamParams {
  fileType: 'image' | 'dcm' | 'stl';
  dataUrl: string;
  base64: string;
  fileName: string;
  stlSummary?: string;
  patientId?: string;
  patientName?: string;
  patientContext?: string;
  userQuestion?: string;
  model?: string;
}

export async function analyzeVisualExamWithAI(
  params: AnalyzeVisualExamParams
): Promise<{ exam: RadiographicExam; briefChatReply: string }> {
  const {
    fileType,
    dataUrl,
    base64,
    fileName,
    stlSummary,
    patientId = '',
    patientName = 'Sem paciente vinculado',
    patientContext = '',
    userQuestion = '',
    model,
  } = params;

  const isStl = fileType === 'stl';
  const effectiveModel = resolveVisualModel(model, userQuestion);
  const thinkingBudget = effectiveModel === 'tier:pro' ? 2048 : 1024;

  // Step 0: Auto-crop dark/white letterbox bars before AI inference
  let aiBase64 = base64;
  let segBase64 = base64;
  let highResSegBase64 = base64;
  let croppedDataUrl = dataUrl;
  let cropRect: CropRectNormalized = { x: 0, y: 0, w: 1, h: 1 };
  if (!isStl && dataUrl) {
    const cropped = await detectAndCropLetterbox(dataUrl, base64);
    aiBase64 = cropped.base64 || base64;
    segBase64 = cropped.segBase64 || aiBase64;
    highResSegBase64 = cropped.highResSegBase64 || segBase64;
    croppedDataUrl = cropped.dataUrl || dataUrl;
    cropRect = cropped.cropRect;
  }

  // Stage 1: Fast Triage (modality, dentitionType, visibleTeeth, archGeometry) BEFORE clinical diagnosis
  let triageParsed: any = null;
  if (!isStl && (segBase64 || aiBase64)) {
    const triagePrompt = `Classifique rapidamente este exame odontológico (${fileType === 'dcm' ? 'imagem DICOM' : 'imagem clínica ou radiográfica'}):
- "modality": "panoramica" | "periapical" | "radiodontica" | "tomografia" | "intraoral" | "extraoral" | "escaneamento" | "teleradiografia".
- "dentitionType": "permanent", "mixed" ou "deciduous".
- "visibleTeeth": em periapical/bitewing isolada, lista FDI da esquerda para a direita na tela.
- "archGeometry": { "midlineX": 0..1000, "occlusalPlaneY": 0..1000, "archBox2d": [ymin, xmin, ymax, xmax] englobando toda a arcada (coroas e raízes, incluindo sisos) }.`;

    try {
      const triageRes = await generateContent(
        'gemini-2.5-flash',
        [
          {
            role: 'user',
            parts: [
              { inlineData: { mimeType: 'image/jpeg', data: segBase64 || aiBase64 } },
              { text: triagePrompt },
            ],
          },
        ],
        {
          temperature: 0.1,
          maxOutputTokens: 1024,
          mediaResolution: 'MEDIA_RESOLUTION_HIGH',
          responseMimeType: 'application/json',
          responseSchema: TRIAGE_RESPONSE_SCHEMA,
          thinkingConfig: { thinkingBudget: 0 },
        }
      );
      const triageMatch = (triageRes.text || '').match(/\{[\s\S]*\}/);
      if (triageMatch) {
        triageParsed = JSON.parse(triageMatch[0]);
      }
    } catch (err) {
      console.warn('Stage 1 fast triage failed, falling back to single-pass clinical call:', err);
    }
  }

  let modality: RadiographicExam['modality'] = triageParsed
    ? normalizeModality(triageParsed.modality, fileType)
    : fileType === 'stl'
      ? 'escaneamento'
      : fileType === 'dcm'
        ? 'tomografia'
        : 'panoramica';
  let modalityLabel = triageParsed?.modalityLabel || MODALITY_LABELS[modality];
  let dentitionType: 'permanent' | 'mixed' | 'deciduous' =
    triageParsed?.dentitionType === 'mixed' || triageParsed?.dentitionType === 'deciduous'
      ? triageParsed.dentitionType
      : 'permanent';
  let visibleTeeth: number[] = Array.isArray(triageParsed?.visibleTeeth)
    ? triageParsed.visibleTeeth
        .map((n: any) => normalizeToothNumber(n))
        .filter((n: number | undefined): n is number => typeof n === 'number')
    : [];

  let midX = clampCoord(Number(triageParsed?.archGeometry?.midlineX) || 500);
  let occY = clampCoord(Number(triageParsed?.archGeometry?.occlusalPlaneY) || 500);
  if (midX < 320 || midX > 680) midX = 500;
  if (occY < 260 || occY > 740) occY = 500;

  // Stage 2: Tooth Segmentation + Global DP FDI Alignment (BEFORE Clinical Diagnosis so we can build Set-of-Mark!)
  let rawToothSegments: RawSegmentationMask[] = [];
  if (!isStl && triageParsed && SEGMENTABLE_MODALITIES.has(modality) && (segBase64 || highResSegBase64)) {
    rawToothSegments = await segmentTeethForExam({
      modality,
      segBase64,
      highResSegBase64,
      croppedDataUrl,
      archBox2d: triageParsed?.archGeometry?.archBox2d,
      midlineX: midX,
      visibleTeeth,
    });

    if (modality === 'panoramica') {
      const validForMid = deduplicateSegments(rawToothSegments, 'panoramica');
      if (validForMid.length >= 10) {
        const minSegX = Math.min(...validForMid.map((s) => s.box2d[1]));
        const maxSegX = Math.max(...validForMid.map((s) => s.box2d[3]));
        const archCenterX = clampCoord((minSegX + maxSegX) / 2);
        if (archCenterX >= 360 && archCenterX <= 640) {
          midX = clampCoord(midX * 0.35 + archCenterX * 0.65);
        }

        const upperSegs = validForMid.filter((s) => s.label.toLowerCase().includes('upper'));
        const lowerSegs = validForMid.filter((s) => s.label.toLowerCase().includes('lower'));
        if (upperSegs.length >= 4 && lowerSegs.length >= 4) {
          const meanUpperBottom =
            upperSegs.reduce((acc, s) => acc + s.box2d[2], 0) / upperSegs.length;
          const meanLowerTop =
            lowerSegs.reduce((acc, s) => acc + s.box2d[0], 0) / lowerSegs.length;
          const inferredOccY = clampCoord((meanUpperBottom + meanLowerTop) / 2);
          if (inferredOccY >= 300 && inferredOccY <= 700) {
            occY = inferredOccY;
          }
        }
      }
    }
  }

  let croppedArchGeom: ArchGeometry = { midlineX: midX, occlusalPlaneY: occY };
  let fdiAligned = !isStl && rawToothSegments.length > 0
    ? assignFdiWithMissingInfo(
        rawToothSegments,
        croppedArchGeom,
        dentitionType,
        modality,
        visibleTeeth
      )
    : { teeth: [] as DetectedTooth[], inferredMissingTeeth: [] as number[] };

  let segmentedTeethCropped = fdiAligned.teeth;
  const inferredMissingTeeth = fdiAligned.inferredMissingTeeth;

  // Stage 3: Render Set-of-Mark (SoM) annotated image for grounded clinical diagnosis
  const somBase64 =
    !isStl && segmentedTeethCropped.length > 0 && croppedDataUrl
      ? await renderSetOfMarkImage(croppedDataUrl, segmentedTeethCropped, 1536)
      : null;

  const somGroundingBlock = somBase64
    ? `\nANCORAGEM SET-OF-MARK (OBRIGATÓRIO):
Você recebeu DUAS imagens:
- Imagem 1: exame limpo original (use para ler detalhes sutis como cáries, lesões periapicais, crista óssea e obturações).
- Imagem 2: mesma imagem com os dentes pré-delimitados e numerados em FDI (${segmentedTeethCropped.map((t) => t.toothNumber).join(', ')}).
${inferredMissingTeeth.length > 0 ? `- Possíveis lacunas de dentes ausentes detectadas geometricamente: ${inferredMissingTeeth.join(', ')} (confirme visualmente antes de reportar "missing").\n` : ''}Use os rótulos FDI da Imagem 2 como âncora estrita ao preencher "toothNumber" e "box_2d" em "findings".\n`
    : '';

  const clinicalPrompt = `Você é um especialista sênior em Radiologia Odontológica, Estomatologia, Estética Orofacial e Odontologia Digital.
Analise o exame enviado (${isStl ? 'modelo 3D STL' : fileType === 'dcm' ? 'imagem DICOM' : 'imagem clínica ou radiográfica'}).
${patientContext ? `\nContexto clínico do paciente:\n${patientContext}\n` : ''}
${userQuestion ? `\nPergunta/solicitação do dentista: "${userQuestion}"\n` : ''}
${isStl && stlSummary ? `\nDados geométricos da malha 3D STL:\n${stlSummary}\n` : ''}
${somGroundingBlock}
CLASSIFICAÇÃO DA MODALIDADE (OBRIGATÓRIO):
- "panoramica": radiografia panorâmica de toda a arcada em tomada única contínua.
- "periapical": radiografia periapical isolada ou interproximal/bitewing mostrando de 1 a 5 dentes próximos em detalhe.
- "radiodontica": levantamento periapical completo / série radiográfica / FMX (montagem/grade com vários quadros periapicais e bitewings na mesma imagem).
- Demais: "tomografia", "intraoral", "extraoral", "escaneamento", "teleradiografia".

CONVENÇÃO RADIOGRÁFICA OBRIGATÓRIA DE LATERALIDADE E ARCADAS (Notação FDI, coordenadas 0..1000):
- Montagem labial padrão: LADO ESQUERDO da tela = LADO DIREITO do paciente (Q1 18..11 superior / Q4 48..41 inferior / decíduos 55..51, 85..81).
- LADO DIREITO da tela = LADO ESQUERDO do paciente (Q2 21..28 superior / Q3 31..38 inferior / decíduos 61..65, 71..75).
- Em PERIAPICAL ISOLADA: identifique corretamente grupo dental e arcada pela anatomia (raízes para cima + seio maxilar/fossa nasal = superior; raízes para baixo + canal mandibular/forame mentual = inferior; molar multirradicular vs pré-molar vs incisivo) e NÃO rotule um molar posterior como incisivo central (11/21). Preencha "visibleTeeth" com os FDI visíveis da esquerda para a direita na imagem!
- Em RADIODÔNTICA COMPLETA: os quadros estão organizados anatomicamente (anteriores no centro, posteriores nas laterais, bitewings geralmente ao meio/laterais). Associe o "toothNumber" FDI exato ao dente alterado de cada quadro e coloque "box_2d" exatamente sobre aquele dente dentro do respectivo quadro.
- Quando houver marcador "L" na direita da imagem, os dentes desse lado são 21–28 (sup.) e 31–38 (inf.) — NUNCA 11–18 ou 41–48!
- Só reporte restaurações, canais ou lesões nos dentes em que forem claramente visíveis; não presuma simetria bilateral sem evidência visual.

INSTRUÇÕES:
1. Classifique "modality" e "dentitionType" ("permanent", "mixed" para dentição mista infantil com decíduos + germes permanentes, ou "deciduous"). Em "periapical", preencha "visibleTeeth".
2. Defina "archGeometry" com "midlineX" e "occlusalPlaneY" (0..1000).
3. Em "findings", liste todos os achados clínicos/radiográficos relevantes em dentes individuais ou estruturas focais (NÃO crie um achado genérico cobrindo toda a boca/arcada):
   - Use "type" exato: "endodontic" (canal tratado/obturação radicular), "periapical" (lesão/rarefação apical), "impacted" (incluso/impactado), "caries" (cárie), "restoration" (restauração/coroa/implante), "bone_loss" (perda óssea), "missing" (ausência), "anatomical" (estrutura anatômica).
   - "probability": número inteiro de 0 a 100 (ex: 92, 85, nunca 0.92).
   - Em "treatments", "value": valor estimado inteiro em Reais BRL (ex: 450, 800, 1200) ou 0 se apenas acompanhamento.
   - Em "visualCue", descreva brevemente o achado e posição.
   - Inclua "box_2d": [ymin, xmin, ymax, xmax] justo ao dente inteiro envolvido (coroa + raiz), e quando houver lesão focal (ex: rarefação periapical, cárie proximal, perda óssea localizada), preencha TAMBÉM "lesion_box_2d": [ymin, xmin, ymax, xmax] justo apenas à área alterada.
4. Em "summary", escreva o parecer técnico estruturado em português do Brasil.
   - Em TOMOGRAFIA: descreva também a relação do canal mandibular (nervo alveolar inferior) com dentes/lesões/inclusos (ex: 38/48), em "proximityAlert".
5. Em "briefChatReply", escreva um resumo curto (2 a 4 frases em português do Brasil) para o chat.`;

  const clinicalParts: any[] = [];
  if (!isStl && aiBase64) {
    clinicalParts.push({ inlineData: { mimeType: 'image/jpeg', data: aiBase64 } });
  }
  if (!isStl && somBase64) {
    clinicalParts.push({ inlineData: { mimeType: 'image/jpeg', data: somBase64 } });
  }
  clinicalParts.push({ text: clinicalPrompt });

  // Stage 4: Grounded Clinical Diagnosis & Odontogram
  const clinicalRes = await generateContent(effectiveModel, [{ role: 'user', parts: clinicalParts }], {
    temperature: 0.1,
    maxOutputTokens: 8192,
    mediaResolution: 'MEDIA_RESOLUTION_HIGH',
    responseMimeType: 'application/json',
    responseSchema: CLINICAL_EXAM_RESPONSE_SCHEMA,
    thinkingConfig: { thinkingBudget },
  });

  const rawText = clinicalRes.text || '';
  const jsonMatch = rawText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error('A IA retornou uma resposta fora do formato JSON esperado.');
  }

  const parsed = JSON.parse(jsonMatch[0]);
  if (!triageParsed) {
    modality = normalizeModality(parsed.modality, fileType);
    modalityLabel = parsed.modalityLabel || MODALITY_LABELS[modality];
    dentitionType =
      parsed.dentitionType === 'mixed' || parsed.dentitionType === 'deciduous'
        ? parsed.dentitionType
        : 'permanent';
    visibleTeeth = Array.isArray(parsed.visibleTeeth)
      ? parsed.visibleTeeth
          .map((n: any) => normalizeToothNumber(n))
          .filter((n: number | undefined): n is number => typeof n === 'number')
      : [];
    midX = clampCoord(Number(parsed.archGeometry?.midlineX) || 500);
    occY = clampCoord(Number(parsed.archGeometry?.occlusalPlaneY) || 500);
    if (midX < 320 || midX > 680) midX = 500;
    if (occY < 260 || occY > 740) occY = 500;

    if (!isStl && SEGMENTABLE_MODALITIES.has(modality) && (segBase64 || highResSegBase64)) {
      rawToothSegments = await segmentTeethForExam({
        modality,
        segBase64,
        highResSegBase64,
        croppedDataUrl,
        archBox2d: parsed.archGeometry?.archBox2d,
        midlineX: midX,
        visibleTeeth,
      });
      fdiAligned = assignFdiWithMissingInfo(
        rawToothSegments,
        { midlineX: midX, occlusalPlaneY: occY },
        dentitionType,
        modality,
        visibleTeeth
      );
      segmentedTeethCropped = fdiAligned.teeth;
    }
  } else if (parsed.modalityLabel) {
    modalityLabel = parsed.modalityLabel;
  }

  const summary = parsed.summary || 'Análise visual concluída.';
  const briefChatReply =
    parsed.briefChatReply || `Identifiquei este arquivo como **${modalityLabel}**. ${summary}`;

  // Tomography: dedicated inferior alveolar nerve (mandibular canal) tracing
  const nerveTraces =
    !isStl && modality === 'tomografia'
      ? await traceInferiorAlveolarNerve(aiBase64, effectiveModel)
      : [];

  croppedArchGeom = { midlineX: midX, occlusalPlaneY: occY };
  const rawFindings = Array.isArray(parsed.findings) ? parsed.findings : [];

  let wasRefined = Boolean(somBase64);

  // Map each finding to its pixel-accurate tooth mask from Pass 2A + validate FDI quadrant
  const segmentedToothByNum = new Map<number, DetectedTooth>();
  for (const dt of segmentedTeethCropped) {
    segmentedToothByNum.set(dt.toothNumber, dt);
  }
  const claimedToothNumbers = new Set<number>(
    rawFindings
      .map((item: any) => normalizeToothNumber(item?.toothNumber))
      .filter((n: number | undefined): n is number => typeof n === 'number')
  );

  const findings: RadiographicFinding[] = rawFindings.map((f: any, idx: number) => {
    let toothNumber = normalizeToothNumber(f?.toothNumber);
    const label = String(f?.label || 'Achado Clínico');
    const locationDesc = String(f?.locationDesc || '');
    const findingType = normalizeFindingType(f?.type, label, locationDesc);
    const visualStyle = getFindingVisualStyle(findingType, f?.severity);

    let prob = Number(f?.probability);
    if (!Number.isFinite(prob) || prob <= 0) prob = 88;
    else if (prob <= 1) prob = prob * 100;
    prob = Math.max(1, Math.min(100, Math.round(prob)));

    const clinicalBox = !isStl ? parseBox2d(f?.box_2d) : null;
    const rawLesionBox = !isStl ? parseBox2d(f?.lesion_box_2d) : null;

    let chosenBox: [number, number, number, number] | undefined = clinicalBox || undefined;
    let chosenMask: string | undefined;

    if (!isStl && segmentedTeethCropped.length > 0 && findingType !== 'anatomical') {
      const expectedQ = toothNumber ? getExpectedQuadrant(toothNumber) : null;

      let bestToothMatch: DetectedTooth | undefined;
      let bestScore = -1;
      let bestIou = 0;
      let bestDist = Infinity;

      if (chosenBox) {
        const { cx, cy } = boxCenter(chosenBox);
        for (const dt of segmentedTeethCropped) {
          if (modality !== 'radiodontica' && expectedQ && getExpectedQuadrant(dt.toothNumber) !== expectedQ) {
            continue;
          }
          if (
            dentitionType === 'permanent' &&
            modality === 'panoramica' &&
            toothNumber &&
            (Math.abs(dt.toothNumber - toothNumber) > 2 ||
              (dt.toothNumber !== toothNumber && claimedToothNumbers.has(dt.toothNumber)))
          ) {
            continue;
          }
          const iou = boxIoU(chosenBox, dt.box2d);
          const dtC = boxCenter(dt.box2d);
          const dist = Math.hypot(cx - dtC.cx, cy - dtC.cy);
          const sameNumBonus =
            toothNumber && dt.toothNumber === toothNumber
              ? modality === 'radiodontica'
                ? 1.5
                : 0.2
              : 0;
          const score =
            iou > 0.08 ? 10 + iou + sameNumBonus : dist < 95 ? 1 / (1 + dist) + sameNumBonus * 0.1 : -1;
          if (score > bestScore) {
            bestScore = score;
            bestToothMatch = dt;
            bestIou = iou;
            bestDist = dist;
          }
        }
      }

      const mapped =
        (modality === 'panoramica' && dentitionType === 'permanent' || modality === 'periapical') &&
        toothNumber
          ? segmentedToothByNum.get(toothNumber)
          : undefined;

      if (mapped) {
        if (!chosenBox) {
          chosenBox = mapped.box2d;
          chosenMask = mapped.maskDataUrl;
        } else {
          const { cx, cy } = boxCenter(chosenBox);
          const mC = boxCenter(mapped.box2d);
          const mappedIou = boxIoU(chosenBox, mapped.box2d);
          const mappedDist = Math.hypot(cx - mC.cx, cy - mC.cy);

          if (mappedIou > 0.12 || mappedDist < 85) {
            chosenBox = mapped.box2d;
            chosenMask = mapped.maskDataUrl;
          } else if (
            bestToothMatch &&
            (bestIou > 0.25 || bestDist < 55) &&
            toothNumber &&
            Math.abs(bestToothMatch.toothNumber - toothNumber) <= 2 &&
            getExpectedQuadrant(bestToothMatch.toothNumber) === expectedQ
          ) {
            chosenBox = bestToothMatch.box2d;
            chosenMask = bestToothMatch.maskDataUrl;
            if (bestToothMatch.toothNumber !== toothNumber) {
              toothNumber = bestToothMatch.toothNumber;
              wasRefined = true;
            }
          } else {
            chosenBox = mapped.box2d;
            chosenMask = mapped.maskDataUrl;
          }
        }
      } else if (bestToothMatch && bestScore > 0) {
        chosenBox = bestToothMatch.box2d;
        chosenMask = bestToothMatch.maskDataUrl;
      }
    }

    // Fallback quadrant consistency check when no segmentation mask matched
    if (
      !isStl &&
      !chosenMask &&
      modality === 'panoramica' &&
      toothNumber &&
      chosenBox &&
      findingType !== 'anatomical'
    ) {
      const { cx, cy } = boxCenter(chosenBox);
      const expectedQ = getExpectedQuadrant(toothNumber);
      const actualQ = getActualQuadrant(cx, cy, midX, occY);

      if (
        expectedQ &&
        actualQ !== expectedQ &&
        Math.abs(cx - midX) > 40 &&
        Math.abs(cy - occY) > 30
      ) {
        const fixedTooth = correctToothQuadrant(toothNumber, actualQ);
        if (fixedTooth !== toothNumber) {
          toothNumber = fixedTooth;
          wasRefined = true;
        }
      }
    }

    // 4. Remap cropped coordinates back to original image space
    const remappedBox =
      !isStl && chosenBox ? remapBoxFromCrop(chosenBox, cropRect) : undefined;
    const remappedLesionBox =
      !isStl && rawLesionBox ? remapBoxFromCrop(rawLesionBox, cropRect) : undefined;
    // Suppress giant full-arch boxes so they never obscure the individual tooth contours
    const isGiantArchBox =
      remappedBox &&
      findingType === 'anatomical' &&
      remappedBox[3] - remappedBox[1] > 420 &&
      remappedBox[2] - remappedBox[0] > 180;
    const finalBox = isGiantArchBox ? undefined : remappedBox;
    const points = finalBox ? box2dToPolygon(finalBox) : null;

    const structureName =
      toothNumber && findingType !== 'anatomical'
        ? `Dente ${toothNumber}`
        : String(f?.structureName || (toothNumber ? `Dente ${toothNumber}` : `Achado ${idx + 1}`));

    return {
      id: `ai-find-${Date.now()}-${idx}`,
      toothNumber,
      structureName,
      type: findingType,
      label,
      probability: prob,
      confidenceLabel:
        effectiveModel === 'tier:pro' ? 'IA Multimodal Avançada' : 'Segmentação Nativa IA',
      severity: f?.severity || 'moderate',
      locationDesc,
      anatomicalProximityAlert: f?.proximityAlert || undefined,
      box2d: finalBox,
      maskDataUrl: chosenMask,
      suggestedTreatments: Array.isArray(f?.treatments)
        ? f.treatments.map((t: any, tidx: number) => ({
            id: `treat-${Date.now()}-${idx}-${tidx}`,
            title: t?.title || 'Avaliação Clínica',
            description: t?.description || '',
            tooth: toothNumber,
            estimatedValue: Number(t?.value) || 0,
            urgency: t?.urgency || 'eletivo',
          }))
        : [],
      lesionOverlay: remappedLesionBox
        ? {
            type: 'ellipse',
            box2d: remappedLesionBox,
            strokeColor: visualStyle.strokeColor,
            fillColor: visualStyle.fillColor,
          }
        : undefined,
      overlay: points
        ? {
            type: 'polygon',
            points,
            strokeColor: visualStyle.strokeColor,
            fillColor: visualStyle.fillColor,
            strokeWidth: 2.5,
          }
        : {
            type: 'polygon',
            strokeColor: visualStyle.strokeColor,
            fillColor: visualStyle.fillColor,
          },
    };
  });

  if (nerveTraces.length > 0) {
    // Replace generic anatomical findings about the canal with the traced nerve findings
    for (let i = findings.length - 1; i >= 0; i--) {
      const f = findings[i];
      if (
        f.type === 'anatomical' &&
        /(alveolar inferior|canal mandibular|nervo)/i.test(`${f.structureName} ${f.label} ${f.locationDesc}`)
      ) {
        findings.splice(i, 1);
      }
    }
    nerveTraces.forEach((n, i) => {
      const pts = n.points.map((p) => ({
        x: clampCoord(cropRect.x * 1000 + (p.x / 1000) * cropRect.w * 1000),
        y: clampCoord(cropRect.y * 1000 + (p.y / 1000) * cropRect.h * 1000),
      }));
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      const sideLabel = n.side === 'right' ? 'direito' : 'esquerdo';
      findings.push({
        id: `ai-nerve-${Date.now()}-${i}`,
        structureName: `N. alveolar inferior (${sideLabel})`,
        type: 'anatomical',
        label: `Nervo alveolar inferior ${sideLabel} delimitado (canal mandibular)`,
        probability: n.confidence,
        confidenceLabel: 'Traçado IA — conferir manualmente',
        severity: 'low',
        locationDesc: n.note || `Trajeto do canal mandibular ${sideLabel}, do forame mandibular ao forame mentual.`,
        box2d: [Math.min(...ys), Math.min(...xs), Math.max(...ys), Math.max(...xs)],
        suggestedTreatments: [],
        overlay: {
          type: 'path',
          points: pts,
          strokeColor: '#facc15',
          strokeWidth: 3,
        },
      });
    });
    wasRefined = true;
  }

  // Stage 5: High-Zoom Crop-and-Classify Verification for panoramic / FMX findings
  let finalFindings = findings;
  if (!isStl && dataUrl && (modality === 'panoramica' || modality === 'radiodontica') && findings.length > 0) {
    try {
      const zoomRes = await verifyFindingsWithZoomCrops(dataUrl, findings);
      finalFindings = zoomRes.findings;
      if (zoomRes.verified) {
        wasRefined = true;
      }
    } catch (err) {
      console.warn('Stage 5 zoom verification skipped:', err);
    }
  }

  // Remap all detectedTeeth boxes from cropped space -> original image space and sync statuses
  let detectedTeeth: DetectedTooth[] = [];
  if (modality === 'radiodontica') {
    const remappedInstances: DetectedTooth[] = segmentedTeethCropped.map((dt, idx) => {
      const remappedBox = remapBoxFromCrop(dt.box2d, cropRect);
      return {
        ...dt,
        id: dt.id || `dt-${dt.toothNumber}-${idx}`,
        box2d: remappedBox,
        polygon: box2dToPolygon(remappedBox),
      };
    });

    for (const finding of finalFindings) {
      if (!finding.toothNumber && !finding.box2d) continue;
      let target: DetectedTooth | undefined;
      if (finding.box2d && remappedInstances.length > 0) {
        let bestScore = 0;
        for (const inst of remappedInstances) {
          const iou = boxIoU(finding.box2d, inst.box2d);
          if (iou > bestScore) {
            bestScore = iou;
            target = inst;
          }
        }
      }
      if (!target && finding.toothNumber) {
        target = remappedInstances.find((inst) => inst.toothNumber === finding.toothNumber);
      }
      if (target) {
        const currentPrio = TYPE_PRIORITY[target.status || 'healthy'] ?? 99;
        const nextPrio = TYPE_PRIORITY[finding.type] ?? 99;
        if (nextPrio < currentPrio) target.status = finding.type;
        if (!target.maskDataUrl && finding.maskDataUrl) target.maskDataUrl = finding.maskDataUrl;
      } else if (finding.box2d && finding.toothNumber) {
        remappedInstances.push({
          id: `dt-${finding.toothNumber}-${remappedInstances.length}`,
          toothNumber: finding.toothNumber,
          box2d: finding.box2d,
          polygon: box2dToPolygon(finding.box2d),
          maskDataUrl: finding.maskDataUrl,
          status: finding.type,
        });
      }
    }
    detectedTeeth = remappedInstances.sort((a, b) => a.toothNumber - b.toothNumber);
  } else {
    const finalTeethMap = new Map<number, DetectedTooth>();
    for (const dt of segmentedTeethCropped) {
      const remappedBox = remapBoxFromCrop(dt.box2d, cropRect);
      finalTeethMap.set(dt.toothNumber, {
        ...dt,
        id: dt.id || `dt-${dt.toothNumber}`,
        box2d: remappedBox,
        polygon: box2dToPolygon(remappedBox),
      });
    }

    for (const finding of finalFindings) {
      if (!finding.toothNumber) continue;
      const existing = finalTeethMap.get(finding.toothNumber);
      if (existing) {
        const currentPrio = TYPE_PRIORITY[existing.status || 'healthy'] ?? 99;
        const nextPrio = TYPE_PRIORITY[finding.type] ?? 99;
        if (nextPrio < currentPrio) {
          existing.status = finding.type;
        }
        if (!existing.maskDataUrl && finding.maskDataUrl) {
          existing.maskDataUrl = finding.maskDataUrl;
        }
      } else if (finding.box2d) {
        finalTeethMap.set(finding.toothNumber, {
          id: `dt-${finding.toothNumber}`,
          toothNumber: finding.toothNumber,
          box2d: finding.box2d,
          polygon: box2dToPolygon(finding.box2d),
          maskDataUrl: finding.maskDataUrl,
          status: finding.type,
        });
      }
    }

    detectedTeeth = Array.from(finalTeethMap.values()).sort(
      (a, b) => a.toothNumber - b.toothNumber
    );
  }

  const remappedArch: ArchGeometry | undefined = !isStl
    ? {
        midlineX: clampCoord(cropRect.x * 1000 + (midX / 1000) * cropRect.w * 1000),
        occlusalPlaneY: clampCoord(cropRect.y * 1000 + (occY / 1000) * cropRect.h * 1000),
      }
    : undefined;

  if (segmentedTeethCropped.length > 0) {
    wasRefined = true;
  }

  const cleanTitle = fileName.replace(/\.[^/.]+$/, '') || 'Exame Clínico';
  const exam: RadiographicExam = {
    id: `exam-${Date.now()}`,
    patientId,
    patientName,
    date: new Date().toLocaleDateString('pt-BR'),
    title: cleanTitle,
    modality,
    modalityLabel,
    imageUrl: isStl ? '' : dataUrl,
    imageBase64: isStl ? undefined : base64,
    isStl,
    stlBase64: isStl ? base64 : undefined,
    stlSummary: isStl ? stlSummary : undefined,
    isAiAnalyzed: true,
    aiError: null,
    analyzedAt: new Date().toLocaleString('pt-BR'),
    findingsCount: finalFindings.length,
    criticalAlertsCount: finalFindings.filter((f) => f.severity === 'critical').length,
    findings: finalFindings,
    clinicalSummary: summary,
    qaHistory: [],
    archGeometry: remappedArch,
    detectedTeeth,
    dentitionType,
    modelUsed: effectiveModel,
    wasRefined,
  };

  return { exam, briefChatReply };
}

export async function askAboutVisualExam(
  exam: RadiographicExam,
  question: string,
  model?: string
): Promise<string> {
  const base64 =
    exam.imageBase64 ||
    (exam.imageUrl?.startsWith('data:image/') ? exam.imageUrl.split(',')[1] : '');
  const historyText = (exam.qaHistory || [])
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'Dentista' : 'IA'}: ${m.text}`)
    .join('\n');

  const prompt = `Você está no módulo Diagnóstico Visual analisando o exame "${exam.title}" (${exam.modalityLabel}).
Resumo já gerado: ${exam.clinicalSummary}
${exam.stlSummary ? `Dados 3D STL: ${exam.stlSummary}\n` : ''}
${
  exam.findings.length > 0
    ? `Achados mapeados:\n${exam.findings
        .map((f) => `- ${f.structureName}: ${f.label} (${f.locationDesc})`)
        .join('\n')}\n`
    : ''
}
${historyText ? `Histórico recente da discussão sobre este exame:\n${historyText}\n` : ''}
Pergunta do cirurgião-dentista: "${question}"

Responda de forma clara, técnica e objetiva em português do Brasil (use Notação FDI considerando esquerda da imagem = Q1/Q4 direito do paciente, direita da imagem = Q2/Q3 esquerdo do paciente).`;

  const parts: any[] = [];
  if (!exam.isStl && base64) {
    parts.push({
      inlineData: {
        mimeType: 'image/jpeg',
        data: base64,
      },
    });
  }
  parts.push({ text: prompt });

  const effectiveModel = resolveVisualModel(model || exam.modelUsed);
  const res = await generateContent(effectiveModel, [{ role: 'user', parts }]);
  return res.text?.trim() || 'Não foi possível gerar uma resposta para esta pergunta.';
}
