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
  detectAndCropLetterbox,
  remapBoxFromCrop,
} from '../utils/aiFileUtils';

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
  requested?: string
): 'gemini-3.1-pro-preview' | 'gemini-2.5-flash' {
  if (requested === 'gemini-2.5-pro' || requested === 'gemini-3.1-pro-preview') {
    return 'gemini-3.1-pro-preview';
  }
  return 'gemini-2.5-flash';
}

function clampCoord(v: number): number {
  return Math.max(0, Math.min(1000, Math.round(v)));
}

function parseBox2d(box2d: unknown): [number, number, number, number] | null {
  if (!Array.isArray(box2d) || box2d.length !== 4) return null;
  const nums = box2d.map((n) => Number(n));
  if (nums.some((n) => !Number.isFinite(n))) return null;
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

interface RawSegmentationMask {
  box2d: [number, number, number, number];
  mask?: string;
  label: string;
  toothNumber?: number;
}

function parseSegmentationResponse(rawText: string): RawSegmentationMask[] {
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
    const mask =
      typeof item?.mask === 'string' && item.mask.startsWith('data:image/')
        ? item.mask
        : undefined;
    const label = String(item?.label || '').trim();
    const toothNumber =
      normalizeToothNumber(item?.toothNumber) ?? normalizeToothNumber(label);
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

async function runNativeSegmentation(
  base64: string,
  prompt: string,
  maxOutputTokens = 4096
): Promise<RawSegmentationMask[]> {
  const models = ['gemini-2.5-flash', 'gemini-3.1-flash-lite-preview', 'gemini-3-flash-preview'];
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

function deduplicateSegments(
  items: RawSegmentationMask[],
  mode: 'panoramica' | 'periapical' | 'radiodontica' = 'panoramica'
): RawSegmentationMask[] {
  const limits =
    mode === 'periapical'
      ? { minW: 35, maxW: 960, minH: 55, maxH: 995, iou: 0.6 }
      : mode === 'radiodontica'
        ? { minW: 8, maxW: 260, minH: 12, maxH: 390, iou: 0.5 }
        : { minW: 12, maxW: 220, minH: 18, maxH: 460, iou: 0.55 };

  // Filter out giant full-jaw / tiny noise boxes according to radiograph framing
  const valid = items.filter((it) => {
    const w = it.box2d[3] - it.box2d[1];
    const h = it.box2d[2] - it.box2d[0];
    return w >= limits.minW && w <= limits.maxW && h >= limits.minH && h <= limits.maxH;
  });

  const kept: RawSegmentationMask[] = [];
  for (const cand of valid) {
    const dupIdx = kept.findIndex((k) => boxIoU(k.box2d, cand.box2d) > limits.iou);
    if (dupIdx === -1) {
      kept.push(cand);
    } else {
      if (!kept[dupIdx].mask && cand.mask) kept[dupIdx] = cand;
      else if (!kept[dupIdx].toothNumber && cand.toothNumber) {
        kept[dupIdx] = { ...kept[dupIdx], toothNumber: cand.toothNumber };
      }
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
 * Assigns FDI tooth numbers deterministically in permanent panoramic radiographs
 * by splitting segmented teeth into 4 anatomical quadrants around (midX, occY)
 * and ordering each quadrant from midline toward distal.
 */
function assignFdiToSegmentedTeeth(
  segments: RawSegmentationMask[],
  archGeom: ArchGeometry,
  dentitionType: 'permanent' | 'mixed' | 'deciduous',
  modality: RadiographicExam['modality'],
  visibleTeeth: number[] = []
): DetectedTooth[] {
  if (modality === 'periapical') {
    return assignFdiForPeriapical(segments, visibleTeeth, archGeom.occlusalPlaneY);
  }
  if (modality === 'radiodontica') {
    return assignFdiForRadiodontica(segments, archGeom.midlineX, archGeom.occlusalPlaneY);
  }

  const deduped = deduplicateSegments(segments, 'panoramica');
  if (deduped.length === 0) return [];

  const midX = archGeom.midlineX;
  const occY = archGeom.occlusalPlaneY;

  if (modality !== 'panoramica' || dentitionType === 'mixed' || dentitionType === 'deciduous') {
    // For mixed/deciduous or non-panoramic images, keep exact segmented masks and infer rough tooth numbers or placeholder
    const qBuckets: Record<1 | 2 | 3 | 4, RawSegmentationMask[]> = { 1: [], 2: [], 3: [], 4: [] };
    for (const s of deduped) {
      const { cx, cy } = boxCenter(s.box2d);
      const isUpper = s.label.toLowerCase().includes('upper')
        ? true
        : s.label.toLowerCase().includes('lower')
          ? false
          : cy <= occY;
      const q: 1 | 2 | 3 | 4 = isUpper ? (cx <= midX ? 1 : 2) : cx <= midX ? 4 : 3;
      qBuckets[q].push(s);
    }

    const result: DetectedTooth[] = [];
    for (const q of [1, 2, 3, 4] as const) {
      const sorted = qBuckets[q].sort(
        (a, b) => Math.abs(boxCenter(a.box2d).cx - midX) - Math.abs(boxCenter(b.box2d).cx - midX)
      );
      sorted.slice(0, 8).forEach((seg, idx) => {
        const toothNumber = q * 10 + (idx + 1);
        result.push({
          toothNumber,
          box2d: seg.box2d,
          polygon: box2dToPolygon(seg.box2d),
          maskDataUrl: seg.mask,
          status: 'healthy',
        });
      });
    }
    return result;
  }

  // Permanent panoramic dentition: split into upper and lower arches first
  const upperRaw: RawSegmentationMask[] = [];
  const lowerRaw: RawSegmentationMask[] = [];
  for (const s of deduped) {
    const { cy } = boxCenter(s.box2d);
    const labelLow = s.label.toLowerCase();
    const isUpper = labelLow.includes('upper')
      ? cy <= occY + 70
      : labelLow.includes('lower')
        ? cy < occY - 70
        : cy <= occY;
    if (isUpper) upperRaw.push(s);
    else lowerRaw.push(s);
  }

  upperRaw.sort((a, b) => boxCenter(a.box2d).cx - boxCenter(b.box2d).cx);
  lowerRaw.sort((a, b) => boxCenter(a.box2d).cx - boxCenter(b.box2d).cx);

  // If an arch has all 16 teeth, exact midline for that arch lies cleanly between tooth index 7 and 8
  const upperMidX =
    upperRaw.length === 16
      ? (boxCenter(upperRaw[7].box2d).cx + boxCenter(upperRaw[8].box2d).cx) / 2
      : midX;
  const lowerMidX =
    lowerRaw.length === 16
      ? (boxCenter(lowerRaw[7].box2d).cx + boxCenter(lowerRaw[8].box2d).cx) / 2
      : midX;

  const qBuckets: Record<1 | 2 | 3 | 4, RawSegmentationMask[]> = { 1: [], 2: [], 3: [], 4: [] };
  for (const s of upperRaw) {
    const q = boxCenter(s.box2d).cx <= upperMidX ? 1 : 2;
    qBuckets[q].push(s);
  }
  for (const s of lowerRaw) {
    const q = boxCenter(s.box2d).cx <= lowerMidX ? 4 : 3;
    qBuckets[q].push(s);
  }

  // Compute median tooth width for gap detection
  const widths = deduped.map((s) => s.box2d[3] - s.box2d[1]).sort((a, b) => a - b);
  const medianW = widths[Math.floor(widths.length / 2)] || 42;

  const detected: DetectedTooth[] = [];
  for (const q of [1, 2, 3, 4] as const) {
    const qMid = q === 1 || q === 2 ? upperMidX : lowerMidX;
    const sorted = qBuckets[q].sort(
      (a, b) => Math.abs(boxCenter(a.box2d).cx - qMid) - Math.abs(boxCenter(b.box2d).cx - qMid)
    );

    // Find any single unusually large step when a quadrant has 7 detected teeth (e.g. merged premolar or missed tooth)
    let forcedSkipIndex = -1;
    if (sorted.length === 7) {
      let maxGap = 0;
      let maxGapIdx = -1;
      for (let i = 1; i < sorted.length; i++) {
        const g =
          Math.abs(boxCenter(sorted[i].box2d).cx - qMid) -
          Math.abs(boxCenter(sorted[i - 1].box2d).cx - qMid);
        if (g > maxGap) {
          maxGap = g;
          maxGapIdx = i;
        }
      }
      if (maxGap > medianW * 1.45) {
        forcedSkipIndex = maxGapIdx;
      }
    }

    let slot = 1;
    let prevDist = 0;
    for (let i = 0; i < sorted.length && slot <= 8; i++) {
      const seg = sorted[i];
      const dist = Math.abs(boxCenter(seg.box2d).cx - qMid);

      // Check for a clear missing/merged-tooth gap before this tooth (only if fewer than 8 teeth in quadrant)
      if (sorted.length < 8 && i > 0) {
        const gap = dist - prevDist;
        if ((gap > medianW * 1.62 || i === forcedSkipIndex) && slot < 8) {
          slot++;
        }
      } else if (sorted.length < 8 && i === 0 && dist > medianW * 1.65) {
        // Central incisor missing
        slot++;
      }

      if (slot > 8) break;
      detected.push({
        toothNumber: q * 10 + slot,
        box2d: seg.box2d,
        polygon: box2dToPolygon(seg.box2d),
        maskDataUrl: seg.mask,
        status: 'healthy',
      });
      prevDist = dist;
      slot++;
    }
  }

  return detected.sort((a, b) => a.toothNumber - b.toothNumber);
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
  const effectiveModel = resolveVisualModel(model);
  const thinkingBudget = effectiveModel === 'gemini-3.1-pro-preview' ? 2048 : 1024;

  // Step 0: Auto-crop dark/white letterbox bars before AI inference
  let aiBase64 = base64;
  let segBase64 = base64;
  let highResSegBase64 = base64;
  let cropRect: CropRectNormalized = { x: 0, y: 0, w: 1, h: 1 };
  if (!isStl && dataUrl) {
    const cropped = await detectAndCropLetterbox(dataUrl, base64);
    aiBase64 = cropped.base64 || base64;
    segBase64 = cropped.segBase64 || aiBase64;
    highResSegBase64 = cropped.highResSegBase64 || segBase64;
    cropRect = cropped.cropRect;
  }

  const clinicalPrompt = `Você é um especialista sênior em Radiologia Odontológica, Estomatologia, Estética Orofacial e Odontologia Digital.
Analise o exame enviado (${isStl ? 'modelo 3D STL' : fileType === 'dcm' ? 'imagem DICOM' : 'imagem clínica ou radiográfica'}).
${patientContext ? `\nContexto clínico do paciente:\n${patientContext}\n` : ''}
${userQuestion ? `\nPergunta/solicitação do dentista: "${userQuestion}"\n` : ''}
${isStl && stlSummary ? `\nDados geométricos da malha 3D STL:\n${stlSummary}\n` : ''}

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
5. Em "briefChatReply", escreva um resumo curto (2 a 4 frases em português do Brasil) para o chat.`;

  const clinicalParts: any[] = [];
  if (!isStl && aiBase64) {
    clinicalParts.push({ inlineData: { mimeType: 'image/jpeg', data: aiBase64 } });
  }
  clinicalParts.push({ text: clinicalPrompt });

  // Call 1: Clinical Diagnosis & Modality classification FIRST so Stage 2 adapts to panoramic / periapical / radiodôntica
  const clinicalRes = await generateContent(effectiveModel, [{ role: 'user', parts: clinicalParts }], {
    temperature: 0.1,
    maxOutputTokens: 8192,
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
  const modality = normalizeModality(parsed.modality, fileType);
  const modalityLabel = parsed.modalityLabel || MODALITY_LABELS[modality];
  const dentitionType: 'permanent' | 'mixed' | 'deciduous' =
    parsed.dentitionType === 'mixed' || parsed.dentitionType === 'deciduous'
      ? parsed.dentitionType
      : 'permanent';
  const visibleTeeth: number[] = Array.isArray(parsed.visibleTeeth)
    ? parsed.visibleTeeth
        .map((n: any) => normalizeToothNumber(n))
        .filter((n: number | undefined): n is number => typeof n === 'number')
    : [];
  const summary = parsed.summary || 'Análise visual concluída.';
  const briefChatReply =
    parsed.briefChatReply || `Identifiquei este arquivo como **${modalityLabel}**. ${summary}`;

  // Call 2: Modality-tailored individual tooth detection
  let rawToothSegments: RawSegmentationMask[] = [];
  const isSegmentableRadiograph =
    modality === 'panoramica' || modality === 'periapical' || modality === 'radiodontica';
  if (!isStl && isSegmentableRadiograph && (segBase64 || highResSegBase64)) {
    await new Promise((r) => setTimeout(r, 350));
    let segInputBase64 = segBase64;
    let segMaxTokens = 4096;
    let teethSegPrompt =
      'Detect every individual tooth (crown and roots) in this panoramic or dental X-ray. Output ONLY a JSON array where each entry has "box_2d": [ymin, xmin, ymax, xmax] (0..1000) and "label": "upper tooth" or "lower tooth".';

    if (modality === 'periapical') {
      const hint =
        visibleTeeth.length > 0
          ? ` Visible FDI teeth from left to right likely include: ${visibleTeeth.join(', ')}.`
          : '';
      teethSegPrompt =
        `Localize EVERY visible tooth completely from biting crown tip (incisal/occlusal edge) all the way to root apex in this isolated periapical or bitewing radiograph.${hint} Return box_2d=[ymin,xmin,ymax,xmax] (0..1000), toothNumber (FDI), and label ("upper tooth <FDI>" or "lower tooth <FDI>").`;
    } else if (modality === 'radiodontica') {
      segInputBase64 = highResSegBase64 || segBase64;
      segMaxTokens = 8192;
      teethSegPrompt =
        'This is a full-mouth dental radiograph series (FMX / radiodontica montage). Localize up to 28 clearest individual teeth inside the mounted X-ray frames (each box_2d=[ymin,xmin,ymax,xmax] 0..1000 covering crown and roots inside its frame, skipping black/white frame borders), with FDI toothNumber and label.';
    }

    rawToothSegments = await runNativeSegmentation(segInputBase64, teethSegPrompt, segMaxTokens).catch((err) => {
      console.warn('Tooth detection pass skipped:', err);
      return [] as RawSegmentationMask[];
    });
  }

  // Estimate archGeometry using clinical output refined by actual segmented tooth geometry
  let midX = clampCoord(Number(parsed.archGeometry?.midlineX) || 500);
  let occY = clampCoord(Number(parsed.archGeometry?.occlusalPlaneY) || 500);
  if (midX < 320 || midX > 680) midX = 500;
  if (occY < 260 || occY > 740) occY = 500;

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

  const croppedArchGeom: ArchGeometry = { midlineX: midX, occlusalPlaneY: occY };
  const rawFindings = Array.isArray(parsed.findings) ? parsed.findings : [];

  // Assign FDI deterministically to segmented teeth (in cropped coordinates)
  const segmentedTeethCropped: DetectedTooth[] = !isStl
    ? assignFdiToSegmentedTeeth(
        rawToothSegments,
        croppedArchGeom,
        dentitionType,
        modality,
        visibleTeeth
      )
    : [];

  let wasRefined = false;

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

      // Priority 1: exact FDI tooth lookup for single-arch/panoramic or isolated periapical maps
      if (
        (modality === 'panoramica' && dentitionType === 'permanent' || modality === 'periapical') &&
        toothNumber &&
        segmentedToothByNum.has(toothNumber)
      ) {
        const mapped = segmentedToothByNum.get(toothNumber)!;
        chosenBox = mapped.box2d;
        chosenMask = mapped.maskDataUrl;
      } else if (chosenBox) {
        // Priority 2 (Mixed dentition / radiodôntica multi-frame / missing tooth in map): match by IoU or nearest center
        let bestToothMatch: DetectedTooth | undefined;
        let bestScore = -1;
        const { cx, cy } = boxCenter(chosenBox);

        for (const dt of segmentedTeethCropped) {
          if (modality !== 'radiodontica' && expectedQ && getExpectedQuadrant(dt.toothNumber) !== expectedQ) {
            continue;
          }
          if (
            dentitionType === 'permanent' &&
            modality === 'panoramica' &&
            toothNumber &&
            (Math.abs(dt.toothNumber - toothNumber) > 1 ||
              (dt.toothNumber !== toothNumber && claimedToothNumbers.has(dt.toothNumber)))
          ) {
            continue;
          }
          const iou = boxIoU(chosenBox, dt.box2d);
          const dtC = boxCenter(dt.box2d);
          const dist = Math.hypot(cx - dtC.cx, cy - dtC.cy);
          const sameNumBonus = modality === 'radiodontica' && toothNumber && dt.toothNumber === toothNumber ? 1.5 : 0;
          const score = iou > 0.08 ? 10 + iou + sameNumBonus : dist < 95 ? 1 / (1 + dist) + sameNumBonus * 0.1 : -1;
          if (score > bestScore) {
            bestScore = score;
            bestToothMatch = dt;
          }
        }

        if (bestToothMatch && bestScore > 0) {
          chosenBox = bestToothMatch.box2d;
          chosenMask = bestToothMatch.maskDataUrl;
        }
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
        effectiveModel === 'gemini-3.1-pro-preview' ? 'IA Multimodal Pro' : 'Segmentação Nativa IA',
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

    for (const finding of findings) {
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

    for (const finding of findings) {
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
    findingsCount: findings.length,
    criticalAlertsCount: findings.filter((f) => f.severity === 'critical').length,
    findings,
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
