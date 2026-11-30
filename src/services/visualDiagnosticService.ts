import { generateContent } from './gemini';
import {
  ArchGeometry,
  DENTAL_ELEMENTS,
  DetectedTooth,
  RadiographicExam,
  RadiographicFinding,
} from '../data/radiologyMockData';

const MODALITY_LABELS: Record<RadiographicExam['modality'], string> = {
  panoramica: 'Panorâmica Digital',
  periapical: 'Radiografia Periapical',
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

const VALID_FDI_SET = new Set<number>(DENTAL_ELEMENTS);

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

  // Check strong clinical keywords first if rawType is missing or ambiguous
  const inferFromText = (): FindingCategory | null => {
    if (/(periapical|les[aã]o apical|rarefa[cç][aã]o|granuloma|cisto|abscesso)/.test(combined)) {
      return 'periapical';
    }
    if (/(endod[oô]nt|tratamento de canal|canal radicular|obturad|guta|pino intrarradicular)/.test(combined)) {
      return 'endodontic';
    }
    if (/(inclus[oa]|impactad|semi-?inclus|retid[oa])/.test(combined)) {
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

export function resolveVisualModel(requested?: string): 'gemini-2.5-pro' | 'gemini-2.5-flash' {
  if (requested === 'gemini-2.5-pro' || requested === 'gemini-3.1-pro-preview') {
    return 'gemini-2.5-pro';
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

function sanitizePolygonAndBox(
  rawBox: unknown,
  rawPolygon: unknown
): { box2d: [number, number, number, number] | undefined; points: { x: number; y: number }[] | null } {
  const parsedBox = parseBox2d(rawBox);

  let parsedPoly: { x: number; y: number }[] | null = null;
  if (Array.isArray(rawPolygon) && rawPolygon.length >= 3) {
    const pts: { x: number; y: number }[] = [];
    for (const item of rawPolygon) {
      if (Array.isArray(item) && item.length >= 2) {
        const py = Number(item[0]);
        const px = Number(item[1]);
        if (Number.isFinite(py) && Number.isFinite(px)) {
          pts.push({ x: clampCoord(px), y: clampCoord(py) });
        }
      } else if (item && typeof item === 'object' && 'x' in item && 'y' in item) {
        const px = Number((item as any).x);
        const py = Number((item as any).y);
        if (Number.isFinite(py) && Number.isFinite(px)) {
          pts.push({ x: clampCoord(px), y: clampCoord(py) });
        }
      }
    }
    if (pts.length >= 3) {
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);

      if (maxX - minX >= 4 && maxY - minY >= 4) {
        if (parsedBox) {
          const [by1, bx1, by2, bx2] = parsedBox;
          const margin = 40;
          const allInside = pts.every(
            (p) =>
              p.x >= bx1 - margin &&
              p.x <= bx2 + margin &&
              p.y >= by1 - margin &&
              p.y <= by2 + margin
          );
          if (allInside) {
            parsedPoly = pts;
          }
        } else {
          parsedPoly = pts;
        }
      }
    }
  }

  if (parsedBox) {
    return {
      box2d: parsedBox,
      points: parsedPoly || box2dToPolygon(parsedBox),
    };
  }

  if (parsedPoly) {
    const xs = parsedPoly.map((p) => p.x);
    const ys = parsedPoly.map((p) => p.y);
    const derivedBox: [number, number, number, number] = [
      Math.min(...ys),
      Math.min(...xs),
      Math.max(...ys),
      Math.max(...xs),
    ];
    return { box2d: derivedBox, points: parsedPoly };
  }

  return { box2d: undefined, points: null };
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
  if (val.includes('periapical')) return 'periapical';
  if (val.includes('tomo') || val.includes('cbct') || val.includes('dicom')) return 'tomografia';
  if (val.includes('intra')) return 'intraoral';
  if (val.includes('extra') || val.includes('hof') || val.includes('facial')) return 'extraoral';
  if (val.includes('tele') || val.includes('cefal')) return 'teleradiografia';
  if (val.includes('escan') || val.includes('stl') || val.includes('3d')) return 'escaneamento';
  if (fileType === 'dcm') return 'tomografia';
  return 'panoramica';
}

const VISUAL_EXAM_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    modality: {
      type: 'STRING',
      enum: [
        'panoramica',
        'periapical',
        'tomografia',
        'intraoral',
        'extraoral',
        'escaneamento',
        'teleradiografia',
      ],
    },
    modalityLabel: { type: 'STRING' },
    archGeometry: {
      type: 'OBJECT',
      description: 'Coordenadas de referencia espacial 0..1000 da arcada na imagem',
      properties: {
        midlineX: {
          type: 'INTEGER',
          description: 'Coordenada X (0..1000) da linha media entre incisivos centrais 11/21 e 41/31',
        },
        occlusalPlaneY: {
          type: 'INTEGER',
          description: 'Coordenada Y (0..1000) do plano oclusal separando arcada superior e inferior',
        },
      },
      required: ['midlineX', 'occlusalPlaneY'],
    },
    detectedTeeth: {
      type: 'ARRAY',
      description: 'Mapa dos dentes permanentes visiveis com FDI e bounding box justo [ymin,xmin,ymax,xmax]',
      items: {
        type: 'OBJECT',
        properties: {
          toothNumber: { type: 'INTEGER' },
          box_2d: {
            type: 'ARRAY',
            items: { type: 'INTEGER' },
          },
          status: {
            type: 'STRING',
            enum: [
              'healthy',
              'caries',
              'endodontic',
              'periapical',
              'bone_loss',
              'impacted',
              'restoration',
              'missing',
            ],
          },
        },
        required: ['toothNumber', 'box_2d'],
      },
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
          proximityAlert: { type: 'STRING' },
          box_2d: {
            type: 'ARRAY',
            items: { type: 'INTEGER' },
          },
          polygon: {
            type: 'ARRAY',
            description: 'Opcional: 6 a 10 pares [y, x] (0..1000) contornando o dente/estrutura',
            items: {
              type: 'ARRAY',
              items: { type: 'INTEGER' },
            },
          },
          lesion_box_2d: {
            type: 'ARRAY',
            description: 'Opcional: [ymin, xmin, ymax, xmax] focal da lesao dentro do dente',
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
          'treatments',
        ],
      },
    },
    summary: { type: 'STRING' },
    briefChatReply: { type: 'STRING' },
  },
  required: ['modality', 'modalityLabel', 'findings', 'summary', 'briefChatReply'],
};

interface GeometryValidationResult {
  discrepancies: string[];
  midX: number;
  occY: number;
}

function validatePanoramicGeometry(
  archGeometry: ArchGeometry | undefined,
  rawTeeth: any[],
  rawFindings: any[]
): GeometryValidationResult {
  const discrepancies: string[] = [];

  // Infer anchor midlineX / occlusalPlaneY, sanity-checked against central incisors if available
  let midX = Number(archGeometry?.midlineX);
  let occY = Number(archGeometry?.occlusalPlaneY);
  if (!Number.isFinite(midX) || midX < 250 || midX > 750) midX = 500;
  if (!Number.isFinite(occY) || occY < 250 || occY > 750) occY = 500;

  const toothBoxMap = new Map<number, [number, number, number, number]>();

  for (const t of rawTeeth) {
    const num = normalizeToothNumber(t?.toothNumber);
    const box = parseBox2d(t?.box_2d);
    if (!num || !box) continue;
    toothBoxMap.set(num, box);

    const [y1, x1, y2, x2] = box;
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const q = Math.floor(num / 10);

    if (q === 1 && (cx > midX + 35 || cy > occY + 35)) {
      discrepancies.push(
        `detectedTeeth dente ${num} (Q1: esperado esquerda cx<=${midX} e superior cy<=${occY}) esta em cx=${Math.round(cx)}, cy=${Math.round(cy)}`
      );
    } else if (q === 2 && (cx < midX - 35 || cy > occY + 35)) {
      discrepancies.push(
        `detectedTeeth dente ${num} (Q2: esperado direita cx>=${midX} e superior cy<=${occY}) esta em cx=${Math.round(cx)}, cy=${Math.round(cy)}`
      );
    } else if (q === 3 && (cx < midX - 35 || cy < occY - 35)) {
      discrepancies.push(
        `detectedTeeth dente ${num} (Q3: esperado direita cx>=${midX} e inferior cy>=${occY}) esta em cx=${Math.round(cx)}, cy=${Math.round(cy)}`
      );
    } else if (q === 4 && (cx > midX + 35 || cy < occY - 35)) {
      discrepancies.push(
        `detectedTeeth dente ${num} (Q4: esperado esquerda cx<=${midX} e inferior cy>=${occY}) esta em cx=${Math.round(cx)}, cy=${Math.round(cy)}`
      );
    }
  }

  for (const f of rawFindings) {
    const num = normalizeToothNumber(f?.toothNumber);
    const box = parseBox2d(f?.box_2d);
    if (!num || !box) continue;

    const [y1, x1, y2, x2] = box;
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const q = Math.floor(num / 10);

    if (q === 1 && (cx > midX + 35 || cy > occY + 35)) {
      discrepancies.push(
        `Achado dente ${num} ("${f?.label || ''}") declarado como Q1 (esquerda/superior), mas box_2d esta em cx=${Math.round(cx)}, cy=${Math.round(cy)} (midX=${midX}, occY=${occY})`
      );
    } else if (q === 2 && (cx < midX - 35 || cy > occY + 35)) {
      discrepancies.push(
        `Achado dente ${num} ("${f?.label || ''}") declarado como Q2 (direita/superior), mas box_2d esta em cx=${Math.round(cx)}, cy=${Math.round(cy)} (midX=${midX}, occY=${occY})`
      );
    } else if (q === 3 && (cx < midX - 35 || cy < occY - 35)) {
      discrepancies.push(
        `Achado dente ${num} ("${f?.label || ''}") declarado como Q3 (direita/inferior), mas box_2d esta em cx=${Math.round(cx)}, cy=${Math.round(cy)} (midX=${midX}, occY=${occY})`
      );
    } else if (q === 4 && (cx > midX + 35 || cy < occY - 35)) {
      discrepancies.push(
        `Achado dente ${num} ("${f?.label || ''}") declarado como Q4 (esquerda/inferior), mas box_2d esta em cx=${Math.round(cx)}, cy=${Math.round(cy)} (midX=${midX}, occY=${occY})`
      );
    }

    const mappedToothBox = toothBoxMap.get(num);
    if (mappedToothBox) {
      const tcx = (mappedToothBox[1] + mappedToothBox[3]) / 2;
      const tcy = (mappedToothBox[0] + mappedToothBox[2]) / 2;
      const dist = Math.hypot(cx - tcx, cy - tcy);
      if (dist > 120) {
        discrepancies.push(
          `Achado dente ${num} tem box_2d distante (${Math.round(dist)}px norm.) do dente ${num} mapeado em detectedTeeth (cx=${Math.round(tcx)}, cy=${Math.round(tcy)})`
        );
      }
    }
  }

  return { discrepancies, midX, occY };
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
  const thinkingBudget = effectiveModel === 'gemini-2.5-pro' ? 2048 : 1536;

  const prompt = `Você é um especialista sênior em Radiologia Odontológica, Estomatologia, Estética Orofacial e Odontologia Digital.
Analise o exame enviado (${isStl ? 'modelo 3D STL' : fileType === 'dcm' ? 'imagem DICOM' : 'imagem clínica ou radiográfica'}) e produza um mapeamento odontológico espacialmente preciso.
${patientContext ? `\nContexto clínico do paciente:\n${patientContext}\n` : ''}
${userQuestion ? `\nPergunta/solicitação do dentista: "${userQuestion}"\n` : ''}
${isStl && stlSummary ? `\nDados geométricos da malha 3D STL:\n${stlSummary}\n` : ''}

CONVENÇÃO RADIOGRÁFICA OBRIGATÓRIA DE LATERALIDADE E ARCADAS (Notação FDI, coordenadas normalizadas 0..1000 onde [0,0] é o topo-esquerdo da imagem e [1000,1000] é o canto inferior-direito):
- LADO ESQUERDO da imagem (x < midlineX) = LADO DIREITO do paciente:
  • Quadrante 1 (Superior Direito): dentes 18, 17, 16, 15, 14, 13, 12, 11 (da esquerda para a linha média, ACIMA do plano oclusal: y < occlusalPlaneY).
  • Quadrante 4 (Inferior Direito): dentes 48, 47, 46, 45, 44, 43, 42, 41 (da esquerda para a linha média, ABAIXO do plano oclusal: y > occlusalPlaneY).
- LADO DIREITO da imagem (x > midlineX) = LADO ESQUERDO do paciente:
  • Quadrante 2 (Superior Esquerdo): dentes 21, 22, 23, 24, 25, 26, 27, 28 (da linha média para a direita, ACIMA do plano oclusal: y < occlusalPlaneY).
  • Quadrante 3 (Inferior Esquerdo): dentes 31, 32, 33, 34, 35, 36, 37, 38 (da linha média para a direita, ABAIXO do plano oclusal: y > occlusalPlaneY).
NUNCA inverta esquerda/direita (ex.: um molar inferior no lado DIREITO da imagem pertence ao Q3: 36/37/38, JAMAIS 46/47/48; incisivos superiores ficam acima de occlusalPlaneY, JAMAIS abaixo).

ETAPAS OBRIGATÓRIAS DE ANÁLISE:
1. Classifique "modality" exatamente como: "panoramica", "periapical", "tomografia", "intraoral", "extraoral", "escaneamento" ou "teleradiografia".
2. Para imagens 2D dentárias (panorâmica, periapical, intraoral):
   - Defina "archGeometry" com "midlineX" (entre 11/21 e 41/31) e "occlusalPlaneY" (linha horizontal entre coroas superiores e inferiores).
   - Preencha "detectedTeeth" mapeando os dentes permanentes visíveis com "toothNumber" FDI e "box_2d": [ymin, xmin, ymax, xmax] JUSTO à coroa e raiz do dente (sem margem larga).
3. Liste em "findings" todos os achados clínicos ou radiográficos relevantes (cáries, restaurações, tratamentos endodônticos, lesões periapicais, dentes inclusos/impactados, perdas ósseas, ausências ou estruturas anatômicas de risco).
   - Use "type" estritamente conforme a natureza do achado: "endodontic" para tratamento de canal/obturação radicular, "periapical" para lesão/rarefação apical, "impacted" para dente incluso/impactado, "caries" para cárie, "restoration" para restauração/coroa/implante, "bone_loss" para perda óssea, "missing" para ausência, "anatomical" para estruturas anatômicas.
   - Para imagens 2D, cada achado DEVE ter "box_2d": [ymin, xmin, ymax, xmax] alinhado exatamente ao dente/estrutura correspondente, e opcionalmente "polygon" (6 a 10 pares [y, x] contornando a silhueta do dente) e "lesion_box_2d" para foco específico (cárie ou lesão apical).
4. Em "summary", escreva o parecer técnico estruturado em português do Brasil.
5. Em "briefChatReply", escreva um resumo curto e objetivo (2 a 4 frases em português do Brasil) para o chat.`;

  const baseParts: any[] = [];
  if (!isStl && base64) {
    baseParts.push({
      inlineData: {
        mimeType: 'image/jpeg',
        data: base64,
      },
    });
  }
  baseParts.push({ text: prompt });

  const generationConfig: Record<string, any> = {
    temperature: 0.1,
    maxOutputTokens: 8192,
    responseMimeType: 'application/json',
    responseSchema: VISUAL_EXAM_RESPONSE_SCHEMA,
    thinkingConfig: { thinkingBudget },
  };

  const res = await generateContent(effectiveModel, [{ role: 'user', parts: baseParts }], generationConfig);

  const rawText = res.text || '';
  const jsonMatch = rawText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error('A IA retornou uma resposta fora do formato JSON esperado.');
  }

  let parsed = JSON.parse(jsonMatch[0]);
  let modality = normalizeModality(parsed.modality, fileType);
  let wasRefined = false;

  // Geometric validation & 1-pass auto-refinement for panoramic radiographs
  if (modality === 'panoramica' && !isStl && base64) {
    const rawTeeth = Array.isArray(parsed.detectedTeeth) ? parsed.detectedTeeth : [];
    const rawFindings = Array.isArray(parsed.findings) ? parsed.findings : [];
    const archGeom: ArchGeometry | undefined = parsed.archGeometry
      ? {
          midlineX: clampCoord(Number(parsed.archGeometry.midlineX) || 500),
          occlusalPlaneY: clampCoord(Number(parsed.archGeometry.occlusalPlaneY) || 500),
        }
      : undefined;

    const validation = validatePanoramicGeometry(archGeom, rawTeeth, rawFindings);
    if (validation.discrepancies.length > 0) {
      try {
        const refinePrompt = `REVISÃO GEOMÉTRICA CRÍTICA DA RADIOPANORÂMICA:
Sua resposta JSON anterior apresentou inconsistências entre o número FDI do dente e a posição (box_2d) na imagem:
${validation.discrepancies.map((d, i) => `${i + 1}. ${d}`).join('\n')}

Relembre a regra anatômica absoluta da radiografia panorâmica:
- LADO ESQUERDO da imagem (x < midlineX) = Q1 (18..11 acima de occlusalPlaneY) e Q4 (48..41 abaixo de occlusalPlaneY).
- LADO DIREITO da imagem (x > midlineX) = Q2 (21..28 acima de occlusalPlaneY) e Q3 (31..38 abaixo de occlusalPlaneY).

Re-inspecione a imagem com atenção e corrija os números FDI e/ou as coordenadas box_2d de "archGeometry", "detectedTeeth" e "findings" mantendo todos os achados clínicos reais.
JSON anterior para correção:
${JSON.stringify({
  modality: parsed.modality,
  modalityLabel: parsed.modalityLabel,
  archGeometry: parsed.archGeometry,
  detectedTeeth: rawTeeth.slice(0, 36),
  findings: rawFindings,
  summary: parsed.summary,
  briefChatReply: parsed.briefChatReply,
})}`;

        const refineRes = await generateContent(
          effectiveModel,
          [
            {
              role: 'user',
              parts: [
                { inlineData: { mimeType: 'image/jpeg', data: base64 } },
                { text: refinePrompt },
              ],
            },
          ],
          {
            ...generationConfig,
            temperature: 0.05,
          }
        );

        const refineMatch = (refineRes.text || '').match(/\{[\s\S]*\}/);
        if (refineMatch) {
          const refinedParsed = JSON.parse(refineMatch[0]);
          const refinedTeeth = Array.isArray(refinedParsed.detectedTeeth)
            ? refinedParsed.detectedTeeth
            : [];
          const refinedFindings = Array.isArray(refinedParsed.findings)
            ? refinedParsed.findings
            : [];
          const refinedArch: ArchGeometry | undefined = refinedParsed.archGeometry
            ? {
                midlineX: clampCoord(Number(refinedParsed.archGeometry.midlineX) || 500),
                occlusalPlaneY: clampCoord(Number(refinedParsed.archGeometry.occlusalPlaneY) || 500),
              }
            : archGeom;
          const recheck = validatePanoramicGeometry(refinedArch, refinedTeeth, refinedFindings);
          if (recheck.discrepancies.length <= validation.discrepancies.length) {
            parsed = refinedParsed;
            modality = normalizeModality(parsed.modality, fileType);
            wasRefined = true;
          }
        }
      } catch (refineErr) {
        console.warn('Auto-refinement pass skipped due to error:', refineErr);
      }
    }
  }

  const modalityLabel = parsed.modalityLabel || MODALITY_LABELS[modality];
  const summary = parsed.summary || 'Análise visual concluída.';
  const briefChatReply =
    parsed.briefChatReply || `Identifiquei este arquivo como **${modalityLabel}**. ${summary}`;

  const archGeometry: ArchGeometry | undefined =
    !isStl && parsed.archGeometry
      ? {
          midlineX: clampCoord(Number(parsed.archGeometry.midlineX) || 500),
          occlusalPlaneY: clampCoord(Number(parsed.archGeometry.occlusalPlaneY) || 500),
        }
      : undefined;

  // Build detectedTeeth map first
  const detectedTeethMap = new Map<number, DetectedTooth>();
  if (!isStl && Array.isArray(parsed.detectedTeeth)) {
    for (const rawT of parsed.detectedTeeth) {
      const toothNumber = normalizeToothNumber(rawT?.toothNumber);
      const box = parseBox2d(rawT?.box_2d);
      if (!toothNumber || !box) continue;
      const status = rawT?.status
        ? normalizeFindingType(rawT.status, '', '')
        : ('healthy' as FindingCategory);
      detectedTeethMap.set(toothNumber, {
        toothNumber,
        box2d: box,
        polygon: box2dToPolygon(box),
        status,
      });
    }
  }

  const rawFindings = Array.isArray(parsed.findings) ? parsed.findings : [];
  const findings: RadiographicFinding[] = rawFindings.map((f: any, idx: number) => {
    const toothNumber = normalizeToothNumber(f?.toothNumber);
    const label = String(f?.label || 'Achado Clínico');
    const locationDesc = String(f?.locationDesc || '');
    const findingType = normalizeFindingType(f?.type, label, locationDesc);
    const visualStyle = getFindingVisualStyle(findingType, f?.severity);

    let { box2d, points } = !isStl
      ? sanitizePolygonAndBox(f?.box_2d, f?.polygon)
      : { box2d: undefined, points: null };

    // Inherit box from detectedTeeth if missing on finding
    if (!isStl && !box2d && toothNumber && detectedTeethMap.has(toothNumber)) {
      const mapped = detectedTeethMap.get(toothNumber)!;
      box2d = mapped.box2d;
      points = box2dToPolygon(mapped.box2d);
    }

    // Sync tooth back into detectedTeeth if it had a valid box2d
    if (!isStl && toothNumber && box2d && !detectedTeethMap.has(toothNumber)) {
      detectedTeethMap.set(toothNumber, {
        toothNumber,
        box2d,
        polygon: box2dToPolygon(box2d),
        status: findingType,
      });
    }

    const lesionBox = !isStl ? parseBox2d(f?.lesion_box_2d) : null;
    const lesionOverlay: RadiographicFinding['overlay'] | undefined = lesionBox
      ? {
          type: 'polygon',
          points: box2dToPolygon(lesionBox),
          strokeColor: visualStyle.strokeColor,
          fillColor: visualStyle.fillColor,
          strokeWidth: 2,
          strokeDasharray: '4 3',
        }
      : undefined;

    return {
      id: `ai-find-${Date.now()}-${idx}`,
      toothNumber,
      structureName:
        f?.structureName || (toothNumber ? `Dente ${toothNumber}` : `Achado ${idx + 1}`),
      type: findingType,
      label,
      probability: Number(f?.probability) || 85,
      confidenceLabel:
        effectiveModel === 'gemini-2.5-pro' ? 'IA Multimodal Pro' : 'IA Multimodal',
      severity: f?.severity || 'moderate',
      locationDesc,
      anatomicalProximityAlert: f?.proximityAlert || undefined,
      box2d,
      lesionOverlay,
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

  // Update each DetectedTooth.status based on highest-priority finding for that tooth
  for (const finding of findings) {
    if (!finding.toothNumber) continue;
    const existing = detectedTeethMap.get(finding.toothNumber);
    if (!existing) continue;
    const currentPrio = TYPE_PRIORITY[existing.status || 'healthy'] ?? 99;
    const nextPrio = TYPE_PRIORITY[finding.type] ?? 99;
    if (nextPrio < currentPrio) {
      existing.status = finding.type;
    }
  }

  const detectedTeeth = Array.from(detectedTeethMap.values()).sort(
    (a, b) => a.toothNumber - b.toothNumber
  );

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
    archGeometry,
    detectedTeeth,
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
