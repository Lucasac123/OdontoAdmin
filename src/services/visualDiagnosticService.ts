import { generateContent } from './gemini';
import {
  ArchGeometry,
  DetectedTooth,
  RadiographicExam,
  RadiographicFinding,
} from '../data/radiologyMockData';
import {
  CropRectNormalized,
  cropRegionForAI,
  detectAndCropLetterbox,
  OptimizedImageMime,
  remapBoxFromCrop,
} from '../utils/aiFileUtils';
import { isValidSegmentationMask } from '../utils/maskRenderer';
import {
  remapSheetBoxToOriginal,
  renderToothCropContactSheet,
} from '../utils/somCanvasRenderer';
import {
  computeExamCacheKey,
  getCachedExamAnalysis,
  setCachedExamAnalysis,
  updateCachedExam,
} from '../utils/examAnalysisCache';
import { runSpecialistToothSegmentation } from './specialistDentalSegmentation';
import {
  assignFdiToSegmentedTeeth,
  assignFdiWithMissingInfo,
  box2dToPolygon,
  boxCenter,
  boxIoU,
  clampCoord,
  correctToothQuadrant,
  deduplicateSegments,
  type FindingCategory,
  type FindingVisualStyle,
  getActualQuadrant,
  getExpectedQuadrant,
  getFindingVisualStyle,
  MODALITY_LABELS,
  normalizeFindingType,
  normalizeModality,
  normalizeToothNumber,
  parseBox2d,
  parseSegmentationResponse,
  type RawSegmentationMask,
  resolveVisualModel,
  shouldRunBackgroundZoom,
  TYPE_PRIORITY,
  updateFindingOverlayFromBox2d,
} from './visualDiagnosticCore';

export {
  assignFdiToSegmentedTeeth,
  assignFdiWithMissingInfo,
  deduplicateSegments,
  type FindingCategory,
  type FindingVisualStyle,
  getFindingVisualStyle,
  normalizeFindingType,
  parseSegmentationResponse,
  type RawSegmentationMask,
  resolveVisualModel,
  shouldRunBackgroundZoom,
  updateFindingOverlayFromBox2d,
};

export type ExamAnalysisStage =
  | 'preprocessing'
  | 'cache_hit'
  | 'triage'
  | 'analyzing'
  | 'zoom_background'
  | 'done';

export interface ExamAnalysisProgress {
  stage: ExamAnalysisStage;
  label: string;
  stepIndex: number;
  totalSteps: number;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
}

function isAbortError(err: unknown): boolean {
  return (err as any)?.name === 'AbortError';
}

function inferMimeFromDataUrl(dataUrl?: string, fallback: OptimizedImageMime = 'image/jpeg'): OptimizedImageMime {
  if (dataUrl && dataUrl.startsWith('data:image/webp')) return 'image/webp';
  if (dataUrl && dataUrl.startsWith('data:image/jpeg')) return 'image/jpeg';
  return fallback;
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
  mimeType: OptimizedImageMime,
  prompt: string,
  maxOutputTokens = 8192,
  signal?: AbortSignal
): Promise<RawSegmentationMask[]> {
  throwIfAborted(signal);
  // Gemini 2.5 Flash native pixel-level segmentation requires omitting responseSchema/responseMimeType
  const res = await generateContent(
    'gemini-2.5-flash',
    [
      {
        role: 'user',
        parts: [
          { inlineData: { mimeType, data: base64 } },
          { text: prompt },
        ],
      },
    ],
    {
      temperature: 0.2,
      maxOutputTokens,
      mediaResolution: 'MEDIA_RESOLUTION_HIGH',
      thinkingConfig: { thinkingBudget: 0 },
    },
    signal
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

async function runFastBoxDetection(
  base64: string,
  mimeType: OptimizedImageMime,
  prompt: string,
  maxOutputTokens = 4096,
  signal?: AbortSignal
): Promise<RawSegmentationMask[]> {
  const models = ['tier:lite', 'tier:balanced'];
  let lastError: any = null;

  for (let attempt = 0; attempt < models.length; attempt++) {
    throwIfAborted(signal);
    try {
      const res = await generateContent(
        models[attempt],
        [
          {
            role: 'user',
            parts: [
              { inlineData: { mimeType, data: base64 } },
              { text: prompt },
            ],
          },
        ],
        {
          temperature: 0.1,
          maxOutputTokens,
          mediaResolution: 'MEDIA_RESOLUTION_MEDIUM',
          responseMimeType: 'application/json',
          responseSchema: TOOTH_SEG_RESPONSE_SCHEMA,
          thinkingConfig: { thinkingBudget: 0 },
        },
        signal
      );

      const parsed = parseSegmentationResponse(res.text || '');
      if (parsed.length > 0 || attempt === models.length - 1) {
        return parsed;
      }
    } catch (err: any) {
      if (isAbortError(err) || signal?.aborted) throw err;
      lastError = err;
      if (attempt < models.length - 1) {
        const msg = String(err?.message || '');
        const isRateLimit =
          err?.status === 429 || msg.includes('429') || msg.toLowerCase().includes('quota');
        await new Promise((r) => setTimeout(r, isRateLimit ? 1000 : 250));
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
  mimeType: OptimizedImageMime,
  model: string,
  signal?: AbortSignal
): Promise<{ side: 'right' | 'left'; confidence: number; note: string; points: { x: number; y: number }[] }[]> {
  throwIfAborted(signal);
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
          parts: [{ inlineData: { mimeType, data: base64 } }, { text: prompt }],
        },
      ],
      {
        temperature: 0.1,
        maxOutputTokens: 4096,
        responseMimeType: 'application/json',
        responseSchema: NERVE_TRACE_SCHEMA,
        thinkingConfig: { thinkingBudget: 512 },
      },
      signal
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
    if (isAbortError(err) || signal?.aborted) throw err;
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
  boxesBase64?: string;
  mimeType?: OptimizedImageMime;
  croppedDataUrl: string;
  archBox2d?: unknown;
  midlineX: number;
  visibleTeeth: number[];
  mode?: 'fast_boxes' | 'native_masks';
  signal?: AbortSignal;
}): Promise<RawSegmentationMask[]> {
  const {
    modality,
    segBase64,
    highResSegBase64,
    boxesBase64,
    mimeType = 'image/jpeg',
    croppedDataUrl,
    archBox2d,
    midlineX,
    visibleTeeth,
    mode = 'fast_boxes',
    signal,
  } = params;

  throwIfAborted(signal);

  // Level 2 pluggable specialist model (e.g. YOLOv8-seg / YOLO11-seg endpoint), if configured
  const specialist = await runSpecialistToothSegmentation(
    boxesBase64 || highResSegBase64 || segBase64,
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

  const runRegion = async (
    regionBase64: string,
    regionMime: OptimizedImageMime,
    nativePrompt: string,
    boxPrompt: string,
    maxTokens: number
  ): Promise<RawSegmentationMask[]> => {
    try {
      if (mode === 'native_masks') {
        return await runNativeMaskPass(regionBase64, regionMime, nativePrompt, maxTokens, signal);
      }
      return await runFastBoxDetection(regionBase64, regionMime, boxPrompt, maxTokens, signal);
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) throw err;
      return [];
    }
  };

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

    const tileMaxDim = mode === 'native_masks' ? 1280 : 1024;
    const tileQuality = mode === 'native_masks' ? 0.88 : 0.84;

    const [leftTile, rightTile] = croppedDataUrl
      ? await Promise.all([
          cropRegionForAI(croppedDataUrl, leftCropRect, tileMaxDim, tileQuality),
          cropRegionForAI(croppedDataUrl, rightCropRect, tileMaxDim, tileQuality),
        ])
      : [null, null];

    if (leftTile && rightTile) {
      const leftPrompt =
        'Give the segmentation masks for every individual tooth (including full crown, roots, and any impacted/wisdom teeth) visible in this right-side dental panoramic radiograph crop. Output a JSON list of segmentation masks where each entry contains the 2D bounding box in the key "box_2d", the segmentation mask in key "mask", and the text label in the key "label" (formatted as "upper tooth <FDI>" for Q1/Q5 or "lower tooth <FDI>" for Q4/Q8). Do not group multiple teeth into one mask.';
      const rightPrompt =
        'Give the segmentation masks for every individual tooth (including full crown, roots, and any impacted/wisdom teeth) visible in this left-side dental panoramic radiograph crop. Output a JSON list of segmentation masks where each entry contains the 2D bounding box in the key "box_2d", the segmentation mask in key "mask", and the text label in the key "label" (formatted as "upper tooth <FDI>" for Q2/Q6 or "lower tooth <FDI>" for Q3/Q7). Do not group multiple teeth into one mask.';

      const leftBoxPrompt = `${fallbackBoxRules} Focus on the right-side arch crop (upper Q1/Q5 and lower Q4/Q8).`;
      const rightBoxPrompt = `${fallbackBoxRules} Focus on the left-side arch crop (upper Q2/Q6 and lower Q3/Q7).`;
      const maxTok = mode === 'native_masks' ? 8192 : 3072;

      const [leftSegs, rightSegs] = await Promise.all([
        runRegion(leftTile.base64, leftTile.mimeType, leftPrompt, leftBoxPrompt, maxTok),
        runRegion(rightTile.base64, rightTile.mimeType, rightPrompt, rightBoxPrompt, maxTok),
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
    return runRegion(
      boxesBase64 || segBase64,
      mimeType,
      singlePanoPrompt,
      fallbackBoxRules,
      mode === 'native_masks' ? 8192 : 4096
    );
  }

  if (modality === 'radiodontica') {
    const fmxPrompt =
      'This is a full-mouth dental radiograph series (FMX / radiodontica montage). Give the segmentation masks for every individual tooth visible inside the mounted X-ray frames (covering crown and roots, skipping black/white frame borders). Output a JSON list of segmentation masks where each entry contains "box_2d" (0..1000), "mask", and "label" formatted as "upper tooth <FDI>" or "lower tooth <FDI>".';
    const tileMaxDim = mode === 'native_masks' ? 1536 : 1280;
    const tileQuality = mode === 'native_masks' ? 0.88 : 0.84;

    const [leftHalf, rightHalf] = croppedDataUrl
      ? await Promise.all([
          cropRegionForAI(croppedDataUrl, { x: 0, y: 0, w: 0.55, h: 1 }, tileMaxDim, tileQuality),
          cropRegionForAI(croppedDataUrl, { x: 0.45, y: 0, w: 0.55, h: 1 }, tileMaxDim, tileQuality),
        ])
      : [null, null];

    if (leftHalf && rightHalf) {
      const maxTok = mode === 'native_masks' ? 8192 : 3584;
      const [leftSegs, rightSegs] = await Promise.all([
        runRegion(leftHalf.base64, leftHalf.mimeType, fmxPrompt, fallbackBoxRules, maxTok),
        runRegion(rightHalf.base64, rightHalf.mimeType, fmxPrompt, fallbackBoxRules, maxTok),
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

    return runRegion(
      mode === 'native_masks' ? highResSegBase64 || segBase64 : boxesBase64 || segBase64,
      mimeType,
      fmxPrompt,
      fallbackBoxRules,
      mode === 'native_masks' ? 8192 : 4096
    );
  }

  if (modality === 'periapical') {
    const hint =
      visibleTeeth.length > 0
        ? ` Visible FDI teeth from left to right likely include: ${visibleTeeth.join(', ')}.`
        : '';
    const periPrompt = `Give the segmentation masks for EVERY visible individual tooth completely from biting crown tip (incisal/occlusal edge) all the way to root apex in this isolated periapical or bitewing radiograph.${hint} Output a JSON list of segmentation masks where each entry contains "box_2d" (0..1000), "mask", and "label" formatted as "upper tooth <FDI>" or "lower tooth <FDI>".`;
    return runRegion(
      mode === 'native_masks' ? highResSegBase64 || segBase64 : boxesBase64 || segBase64,
      mimeType,
      periPrompt,
      `${fallbackBoxRules}${hint}`,
      mode === 'native_masks' ? 4096 : 2048
    );
  }

  if (modality === 'intraoral') {
    const intraPrompt =
      'Give the segmentation masks for every individual tooth crown clearly visible in this intraoral clinical photograph (ignore lips, gingiva, tongue, cheek retractors, and dental mirrors). Output a JSON list of segmentation masks where each entry contains "box_2d" (0..1000), "mask", and "label" formatted as "upper tooth <FDI>" or "lower tooth <FDI>".';
    return runRegion(
      mode === 'native_masks' ? highResSegBase64 || segBase64 : boxesBase64 || segBase64,
      mimeType,
      intraPrompt,
      fallbackBoxRules,
      mode === 'native_masks' ? 6144 : 2560
    );
  }

  return [];
}

async function verifyFindingsWithZoomCrops(
  originalDataUrl: string,
  findings: RadiographicFinding[],
  signal?: AbortSignal
): Promise<{ findings: RadiographicFinding[]; verified: boolean }> {
  throwIfAborted(signal);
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

  throwIfAborted(signal);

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
    'tier:balanced',
    [
      {
        role: 'user',
        parts: [
          { inlineData: { mimeType: sheet.mimeType, data: sheet.base64 } },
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
      thinkingConfig: { thinkingBudget: 256 },
    },
    signal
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
  signal?: AbortSignal;
  bypassCache?: boolean;
  onProgress?: (progress: ExamAnalysisProgress) => void;
}

export interface AnalyzeVisualExamResult {
  exam: RadiographicExam;
  briefChatReply: string;
  fromCache?: boolean;
  cacheKey?: string;
  backgroundRefinement?: Promise<RadiographicExam | null>;
}

function syncDetectedTeethWithFindings(
  baseTeeth: DetectedTooth[],
  findings: RadiographicFinding[],
  modality: RadiographicExam['modality'],
  remapCrop?: CropRectNormalized
): DetectedTooth[] {
  if (modality === 'radiodontica') {
    const instances: DetectedTooth[] = baseTeeth.map((dt, idx) => {
      const box2d = remapCrop ? remapBoxFromCrop(dt.box2d, remapCrop) : dt.box2d;
      return {
        ...dt,
        id: dt.id || `dt-${dt.toothNumber}-${idx}`,
        box2d,
        polygon: box2dToPolygon(box2d),
        status: 'healthy',
      };
    });

    for (const finding of findings) {
      if (!finding.toothNumber && !finding.box2d) continue;
      let target: DetectedTooth | undefined;
      if (finding.box2d && instances.length > 0) {
        let bestScore = 0;
        for (const inst of instances) {
          const iou = boxIoU(finding.box2d, inst.box2d);
          if (iou > bestScore) {
            bestScore = iou;
            target = inst;
          }
        }
      }
      if (!target && finding.toothNumber) {
        target = instances.find((inst) => inst.toothNumber === finding.toothNumber);
      }
      if (target) {
        const currentPrio = TYPE_PRIORITY[target.status || 'healthy'] ?? 99;
        const nextPrio = TYPE_PRIORITY[finding.type] ?? 99;
        if (nextPrio < currentPrio) target.status = finding.type;
        if (!target.maskDataUrl && finding.maskDataUrl) target.maskDataUrl = finding.maskDataUrl;
      } else if (finding.box2d && finding.toothNumber) {
        instances.push({
          id: `dt-${finding.toothNumber}-${instances.length}`,
          toothNumber: finding.toothNumber,
          box2d: finding.box2d,
          polygon: box2dToPolygon(finding.box2d),
          maskDataUrl: finding.maskDataUrl,
          status: finding.type,
        });
      }
    }
    return instances.sort((a, b) => a.toothNumber - b.toothNumber);
  }

  const finalTeethMap = new Map<number, DetectedTooth>();
  for (const dt of baseTeeth) {
    const box2d = remapCrop ? remapBoxFromCrop(dt.box2d, remapCrop) : dt.box2d;
    finalTeethMap.set(dt.toothNumber, {
      ...dt,
      id: dt.id || `dt-${dt.toothNumber}`,
      box2d,
      polygon: box2dToPolygon(box2d),
      status: 'healthy',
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

  return Array.from(finalTeethMap.values()).sort((a, b) => a.toothNumber - b.toothNumber);
}

export async function analyzeVisualExamWithAI(
  params: AnalyzeVisualExamParams
): Promise<AnalyzeVisualExamResult> {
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
    signal,
    bypassCache = false,
    onProgress,
  } = params;

  throwIfAborted(signal);

  const isStl = fileType === 'stl';
  const effectiveModel = resolveVisualModel(model, userQuestion);
  const thinkingBudget = effectiveModel === 'tier:pro' ? 1024 : 512;
  const cleanTitle = fileName.replace(/\.[^/.]+$/, '') || 'Exame Clínico';

  // Step 0A: Local SHA-256 cache check
  const imageSignature = isStl ? stlSummary || base64.slice(0, 4096) : base64 || dataUrl;
  const cacheKey = await computeExamCacheKey({
    imageSignature,
    model: effectiveModel,
    userQuestion,
    fileType,
  }).catch(() => '');

  if (!bypassCache && cacheKey) {
    const cached = await getCachedExamAnalysis(cacheKey);
    if (cached) {
      throwIfAborted(signal);
      onProgress?.({
        stage: 'cache_hit',
        label: 'Resultado recuperado instantaneamente do cache local',
        stepIndex: 1,
        totalSteps: 1,
      });
      const rehydrated: RadiographicExam = {
        ...cached.exam,
        id: `exam-${Date.now()}`,
        patientId,
        patientName,
        title: cleanTitle,
        date: new Date().toLocaleDateString('pt-BR'),
        imageUrl: isStl ? '' : dataUrl,
        imageBase64: isStl ? undefined : base64,
        stlBase64: isStl ? base64 : undefined,
        stlSummary: isStl ? stlSummary : undefined,
        qaHistory: [],
      };
      onProgress?.({
        stage: 'done',
        label: 'Análise concluída',
        stepIndex: 1,
        totalSteps: 1,
      });
      return {
        exam: rehydrated,
        briefChatReply: cached.briefChatReply,
        fromCache: true,
        cacheKey,
      };
    }
  }

  // Step 0B: Off-thread letterbox crop + multi-resolution WebP/JPEG encoding
  onProgress?.({
    stage: 'preprocessing',
    label: 'Otimizando imagem em segundo plano...',
    stepIndex: 1,
    totalSteps: 4,
  });

  let aiBase64 = base64;
  let boxesBase64 = base64;
  let triageBase64 = base64;
  let aiMimeType: OptimizedImageMime = inferMimeFromDataUrl(dataUrl, 'image/jpeg');
  let croppedDataUrl = dataUrl;
  let cropRect: CropRectNormalized = { x: 0, y: 0, w: 1, h: 1 };

  if (!isStl && dataUrl) {
    const cropped = await detectAndCropLetterbox(dataUrl, base64);
    throwIfAborted(signal);
    aiBase64 = cropped.base64 || base64;
    boxesBase64 = cropped.boxesBase64 || cropped.segBase64 || aiBase64;
    triageBase64 = cropped.triageBase64 || boxesBase64;
    aiMimeType = cropped.mimeType || aiMimeType;
    croppedDataUrl = cropped.dataUrl || dataUrl;
    cropRect = cropped.cropRect;
  }

  // Stage 1: Ultra-fast Triage on 512px payload using tier:lite
  let triageParsed: any = null;
  if (!isStl && (triageBase64 || aiBase64)) {
    onProgress?.({
      stage: 'triage',
      label: 'Classificando modalidade e arcada...',
      stepIndex: 2,
      totalSteps: 4,
    });

    const triagePrompt = `Classifique rapidamente este exame odontológico (${fileType === 'dcm' ? 'imagem DICOM' : 'imagem clínica ou radiográfica'}):
- "modality": "panoramica" | "periapical" | "radiodontica" | "tomografia" | "intraoral" | "extraoral" | "escaneamento" | "teleradiografia".
- "dentitionType": "permanent", "mixed" ou "deciduous".
- "visibleTeeth": em periapical/bitewing isolada, lista FDI da esquerda para a direita na tela.
- "archGeometry": { "midlineX": 0..1000, "occlusalPlaneY": 0..1000, "archBox2d": [ymin, xmin, ymax, xmax] englobando toda a arcada (coroas e raízes, incluindo sisos) }.`;

    try {
      const triageRes = await generateContent(
        'tier:lite',
        [
          {
            role: 'user',
            parts: [
              { inlineData: { mimeType: aiMimeType, data: triageBase64 || aiBase64 } },
              { text: triagePrompt },
            ],
          },
        ],
        {
          temperature: 0.1,
          maxOutputTokens: 512,
          mediaResolution: 'MEDIA_RESOLUTION_LOW',
          responseMimeType: 'application/json',
          responseSchema: TRIAGE_RESPONSE_SCHEMA,
          thinkingConfig: { thinkingBudget: 0 },
        },
        signal
      );
      const triageMatch = (triageRes.text || '').match(/\{[\s\S]*\}/);
      if (triageMatch) {
        triageParsed = JSON.parse(triageMatch[0]);
      }
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) throw err;
      console.warn('Stage 1 fast triage failed, falling back to single-pass clinical call:', err);
    }
  }

  throwIfAborted(signal);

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

  // Stage 2: Parallel Clinical Diagnosis + Fast FDI Box Detection + Nerve Tracing (for tomography)
  onProgress?.({
    stage: 'analyzing',
    label: 'Analisando achados clínicos e dentes FDI em paralelo...',
    stepIndex: 3,
    totalSteps: 4,
  });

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
   - Em TOMOGRAFIA: descreva também a relação do canal mandibular (nervo alveolar inferior) com dentes/lesões/inclusos (ex: 38/48), em "proximityAlert".
5. Em "briefChatReply", escreva um resumo curto (2 a 4 frases em português do Brasil) para o chat.`;

  const clinicalParts: any[] = [];
  if (!isStl && aiBase64) {
    clinicalParts.push({ inlineData: { mimeType: aiMimeType, data: aiBase64 } });
  }
  clinicalParts.push({ text: clinicalPrompt });

  const clinicalPromise = generateContent(
    effectiveModel,
    [{ role: 'user', parts: clinicalParts }],
    {
      temperature: 0.1,
      maxOutputTokens: 6144,
      mediaResolution: 'MEDIA_RESOLUTION_HIGH',
      responseMimeType: 'application/json',
      responseSchema: CLINICAL_EXAM_RESPONSE_SCHEMA,
      thinkingConfig: { thinkingBudget },
    },
    signal
  );

  const shouldRunFastBoxes =
    !isStl &&
    triageParsed &&
    SEGMENTABLE_MODALITIES.has(modality) &&
    Boolean(boxesBase64 || aiBase64);

  const boxesPromise: Promise<RawSegmentationMask[]> = shouldRunFastBoxes
    ? segmentTeethForExam({
        modality,
        segBase64: boxesBase64,
        highResSegBase64: aiBase64,
        boxesBase64,
        mimeType: aiMimeType,
        croppedDataUrl,
        archBox2d: triageParsed?.archGeometry?.archBox2d,
        midlineX: midX,
        visibleTeeth,
        mode: 'fast_boxes',
        signal,
      }).catch((err) => {
        if (isAbortError(err) || signal?.aborted) throw err;
        console.warn('Parallel fast box detection skipped:', err);
        return [] as RawSegmentationMask[];
      })
    : Promise.resolve([]);

  const nervePromise =
    !isStl && modality === 'tomografia' && aiBase64
      ? traceInferiorAlveolarNerve(aiBase64, aiMimeType, effectiveModel, signal)
      : Promise.resolve([] as { side: 'right' | 'left'; confidence: number; note: string; points: { x: number; y: number }[] }[]);

  const [clinicalRes, initialRawSegments, initialNerveTraces] = await Promise.all([
    clinicalPromise,
    boxesPromise,
    nervePromise,
  ]);

  throwIfAborted(signal);

  const rawText = clinicalRes.text || '';
  const jsonMatch = rawText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error('A IA retornou uma resposta fora do formato JSON esperado.');
  }

  const parsed = JSON.parse(jsonMatch[0]);
  let rawToothSegments = initialRawSegments;
  let nerveTraces = initialNerveTraces;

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

    if (!isStl && SEGMENTABLE_MODALITIES.has(modality) && (boxesBase64 || aiBase64)) {
      rawToothSegments = await segmentTeethForExam({
        modality,
        segBase64: boxesBase64,
        highResSegBase64: aiBase64,
        boxesBase64,
        mimeType: aiMimeType,
        croppedDataUrl,
        archBox2d: parsed.archGeometry?.archBox2d,
        midlineX: midX,
        visibleTeeth,
        mode: 'fast_boxes',
        signal,
      }).catch((err) => {
        if (isAbortError(err) || signal?.aborted) throw err;
        return [] as RawSegmentationMask[];
      });
    }
    if (!isStl && modality === 'tomografia' && nerveTraces.length === 0 && aiBase64) {
      nerveTraces = await traceInferiorAlveolarNerve(aiBase64, aiMimeType, effectiveModel, signal);
    }
  } else if (parsed.modalityLabel) {
    modalityLabel = parsed.modalityLabel;
  }

  if (!isStl && modality === 'panoramica' && rawToothSegments.length > 0) {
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
  const fdiAligned =
    !isStl && rawToothSegments.length > 0
      ? assignFdiWithMissingInfo(
          rawToothSegments,
          croppedArchGeom,
          dentitionType,
          modality,
          visibleTeeth
        )
      : { teeth: [] as DetectedTooth[], inferredMissingTeeth: [] as number[] };

  const segmentedTeethCropped = fdiAligned.teeth;

  const summary = parsed.summary || 'Análise visual concluída.';
  const briefChatReply =
    parsed.briefChatReply || `Identifiquei este arquivo como **${modalityLabel}**. ${summary}`;

  const rawFindings = Array.isArray(parsed.findings) ? parsed.findings : [];
  let wasRefined = segmentedTeethCropped.length > 0;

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
        ((modality === 'panoramica' && dentitionType === 'permanent') || modality === 'periapical') &&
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

    const remappedBox =
      !isStl && chosenBox ? remapBoxFromCrop(chosenBox, cropRect) : undefined;
    const remappedLesionBox =
      !isStl && rawLesionBox ? remapBoxFromCrop(rawLesionBox, cropRect) : undefined;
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
        effectiveModel === 'tier:pro' ? 'IA Multimodal Avançada' : 'Análise Rápida IA',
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

  const detectedTeeth = syncDetectedTeethWithFindings(
    segmentedTeethCropped,
    findings,
    modality,
    cropRect
  );

  const remappedArch: ArchGeometry | undefined = !isStl
    ? {
        midlineX: clampCoord(cropRect.x * 1000 + (midX / 1000) * cropRect.w * 1000),
        occlusalPlaneY: clampCoord(cropRect.y * 1000 + (occY / 1000) * cropRect.h * 1000),
      }
    : undefined;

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

  if (cacheKey) {
    void setCachedExamAnalysis(cacheKey, { exam, briefChatReply });
  }

  onProgress?.({
    stage: 'done',
    label: 'Análise concluída',
    stepIndex: 4,
    totalSteps: 4,
  });

  // Non-blocking background high-zoom verification for critical / uncertain findings
  let backgroundRefinement: Promise<RadiographicExam | null> | undefined;
  if (!isStl && dataUrl && shouldRunBackgroundZoom(modality, findings) && !signal?.aborted) {
    backgroundRefinement = (async () => {
      try {
        onProgress?.({
          stage: 'zoom_background',
          label: 'Refinando achados críticos em alta ampliação...',
          stepIndex: 4,
          totalSteps: 4,
        });
        const zoomRes = await verifyFindingsWithZoomCrops(dataUrl, findings, signal);
        if (!zoomRes.verified || signal?.aborted) return null;

        const refinedTeeth = syncDetectedTeethWithFindings(
          exam.detectedTeeth || [],
          zoomRes.findings,
          exam.modality
        );
        const refinedExam: RadiographicExam = {
          ...exam,
          findings: zoomRes.findings,
          findingsCount: zoomRes.findings.length,
          criticalAlertsCount: zoomRes.findings.filter((f) => f.severity === 'critical').length,
          detectedTeeth: refinedTeeth,
          wasRefined: true,
        };
        if (cacheKey) {
          void updateCachedExam(cacheKey, refinedExam, briefChatReply);
        }
        return refinedExam;
      } catch (err) {
        if (!isAbortError(err)) {
          console.warn('Background zoom refinement skipped:', err);
        }
        return null;
      }
    })();
  }

  return {
    exam,
    briefChatReply,
    fromCache: false,
    cacheKey: cacheKey || undefined,
    backgroundRefinement,
  };
}

const TOOTH_ZOOM_INSPECT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    confirmed: { type: 'BOOLEAN' },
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
    summary: { type: 'STRING' },
    lesion_box_2d: {
      type: 'ARRAY',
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
  required: ['confirmed', 'type', 'label', 'probability', 'severity', 'locationDesc', 'summary'],
};

/**
 * On-demand single-tooth / region high-zoom AI inspection with CLAHE enhancement.
 */
export async function inspectToothWithZoomAI(params: {
  exam: RadiographicExam;
  toothNumber?: number;
  findingId?: string;
  box2d?: [number, number, number, number];
  model?: string;
  signal?: AbortSignal;
}): Promise<{ exam: RadiographicExam; finding: RadiographicFinding | null; summary: string }> {
  const { exam, toothNumber, findingId, box2d, model, signal } = params;
  throwIfAborted(signal);

  if (exam.isStl || !exam.imageUrl) {
    throw new Error('Inspeção em zoom disponível apenas para exames de imagem 2D.');
  }

  const existingFinding = findingId
    ? exam.findings.find((f) => f.id === findingId)
    : toothNumber
      ? exam.findings.find((f) => f.toothNumber === toothNumber)
      : undefined;

  const targetTooth = toothNumber ?? existingFinding?.toothNumber;
  const matchedTooth = targetTooth
    ? exam.detectedTeeth?.find((dt) => dt.toothNumber === targetTooth)
    : undefined;
  const targetBox = existingFinding?.box2d || matchedTooth?.box2d || box2d;

  if (!targetBox) {
    throw new Error('Região do dente não delimitada para inspeção em zoom.');
  }

  const bw = Math.max(12, targetBox[3] - targetBox[1]);
  const bh = Math.max(12, targetBox[2] - targetBox[0]);
  const padX = Math.max(20, bw * 0.35);
  const padY = Math.max(24, bh * 0.32);

  const rx1 = Math.max(0, targetBox[1] - padX) / 1000;
  const ry1 = Math.max(0, targetBox[0] - padY) / 1000;
  const rx2 = Math.min(1000, targetBox[3] + padX) / 1000;
  const ry2 = Math.min(1000, targetBox[2] + padY) / 1000;

  const cropRes = await cropRegionForAI(
    exam.imageUrl,
    {
      x: rx1,
      y: ry1,
      w: Math.max(0.05, rx2 - rx1),
      h: Math.max(0.05, ry2 - ry1),
    },
    1024,
    0.9,
    { enhanceClahe: true }
  );
  if (!cropRes) {
    throw new Error('Não foi possível gerar o recorte em alta ampliação.');
  }

  throwIfAborted(signal);

  const prompt = `Você está avaliando um recorte em ALTA AMPLIAÇÃO com realce CLAHE de ${
    targetTooth ? `região do Dente FDI ${targetTooth}` : existingFinding?.structureName || 'região odontológica'
  } (${exam.modalityLabel}).
${existingFinding ? `Achado prévio: ${existingFinding.label} — ${existingFinding.locationDesc}\n` : 'Dente inicialmente sem achado patológico mapeado.\n'}
Analise coroa, faces proximais, câmara pulpar, condutos radiculares, ápice, ligamento periodontal e crista óssea.
- Diferencie lesão real de artefato/sobreposição (espaço aéreo, burnout cervical, forame mentual).
- Se houver lesão focal, delimite "lesion_box_2d": [ymin, xmin, ymax, xmax] (0..1000 neste recorte).
- Responda em português do Brasil seguindo exatamente o schema JSON.`;

  const effectiveModel = resolveVisualModel(model || exam.modelUsed);
  const res = await generateContent(
    effectiveModel,
    [
      {
        role: 'user',
        parts: [
          { inlineData: { mimeType: cropRes.mimeType, data: cropRes.base64 } },
          { text: prompt },
        ],
      },
    ],
    {
      temperature: 0.1,
      maxOutputTokens: 1536,
      mediaResolution: 'MEDIA_RESOLUTION_HIGH',
      responseMimeType: 'application/json',
      responseSchema: TOOTH_ZOOM_INSPECT_SCHEMA,
      thinkingConfig: { thinkingBudget: 256 },
    },
    signal
  );

  const match = (res.text || '').match(/\{[\s\S]*\}/);
  if (!match) {
    throw new Error('Resposta inválida da inspeção em zoom.');
  }
  const parsed = JSON.parse(match[0]);

  const confirmed = Boolean(parsed.confirmed);
  const nextType = normalizeFindingType(parsed.type, parsed.label || '', parsed.locationDesc || '');
  const nextSeverity: RadiographicFinding['severity'] =
    parsed.severity === 'low' ||
    parsed.severity === 'moderate' ||
    parsed.severity === 'high' ||
    parsed.severity === 'critical'
      ? parsed.severity
      : existingFinding?.severity || 'moderate';

  let prob = Number(parsed.probability);
  if (!Number.isFinite(prob) || prob <= 0) prob = existingFinding?.probability || 85;
  else if (prob <= 1) prob *= 100;
  prob = Math.max(1, Math.min(100, Math.round(prob)));

  const parsedLesion = parseBox2d(parsed.lesion_box_2d);
  const origLesionBox = parsedLesion ? remapBoxFromCrop(parsedLesion, cropRes.cropRect) : undefined;
  const style = getFindingVisualStyle(nextType, nextSeverity);

  const mappedTreatments = Array.isArray(parsed.treatments)
    ? parsed.treatments.map((t: any, idx: number) => ({
        id: `treat-zoom-${Date.now()}-${idx}`,
        title: t?.title || 'Avaliação Clínica',
        description: t?.description || '',
        tooth: targetTooth,
        estimatedValue: Number(t?.value) || 0,
        urgency: t?.urgency || 'eletivo',
      }))
    : existingFinding?.suggestedTreatments || [];

  let updatedFindings = [...exam.findings];
  let resultFinding: RadiographicFinding | null = null;

  if (existingFinding) {
    resultFinding = {
      ...existingFinding,
      type: confirmed ? nextType : existingFinding.type,
      label: String(parsed.label || existingFinding.label),
      probability: prob,
      severity: nextSeverity,
      locationDesc: String(parsed.locationDesc || existingFinding.locationDesc),
      anatomicalProximityAlert:
        typeof parsed.proximityAlert === 'string' && parsed.proximityAlert.trim()
          ? parsed.proximityAlert.trim()
          : existingFinding.anatomicalProximityAlert,
      confidenceLabel: 'Zoom IA Focal',
      lesionOverlay: origLesionBox
        ? {
            type: 'ellipse',
            box2d: origLesionBox,
            strokeColor: style.strokeColor,
            fillColor: style.fillColor,
          }
        : existingFinding.lesionOverlay,
      suggestedTreatments:
        mappedTreatments.length > 0 ? mappedTreatments : existingFinding.suggestedTreatments,
      overlay: {
        ...existingFinding.overlay,
        strokeColor: style.strokeColor,
        fillColor: style.fillColor,
      },
    };
    updatedFindings = updatedFindings.map((f) =>
      f.id === existingFinding.id ? resultFinding! : f
    );
  } else if (confirmed && nextType !== 'healthy') {
    resultFinding = {
      id: `ai-zoom-${Date.now()}`,
      toothNumber: targetTooth,
      structureName: targetTooth ? `Dente ${targetTooth}` : 'Região Inspecionada',
      type: nextType,
      label: String(parsed.label || 'Achado identificado em Zoom IA'),
      probability: prob,
      confidenceLabel: 'Zoom IA Focal',
      severity: nextSeverity,
      locationDesc: String(parsed.locationDesc || parsed.summary || ''),
      anatomicalProximityAlert:
        typeof parsed.proximityAlert === 'string' && parsed.proximityAlert.trim()
          ? parsed.proximityAlert.trim()
          : undefined,
      box2d: targetBox,
      maskDataUrl: matchedTooth?.maskDataUrl,
      suggestedTreatments: mappedTreatments,
      lesionOverlay: origLesionBox
        ? {
            type: 'ellipse',
            box2d: origLesionBox,
            strokeColor: style.strokeColor,
            fillColor: style.fillColor,
          }
        : undefined,
      overlay: {
        type: 'polygon',
        points: box2dToPolygon(targetBox),
        strokeColor: style.strokeColor,
        fillColor: style.fillColor,
        strokeWidth: 2.5,
      },
    };
    updatedFindings.unshift(resultFinding);
  }

  const updatedTeeth = syncDetectedTeethWithFindings(
    exam.detectedTeeth || [],
    updatedFindings,
    exam.modality
  );

  const updatedExam: RadiographicExam = {
    ...exam,
    findings: updatedFindings,
    findingsCount: updatedFindings.length,
    criticalAlertsCount: updatedFindings.filter((f) => f.severity === 'critical').length,
    detectedTeeth: updatedTeeth,
    wasRefined: true,
  };

  return {
    exam: updatedExam,
    finding: resultFinding,
    summary: String(parsed.summary || parsed.label || 'Inspeção concluída.'),
  };
}

/**
 * On-demand pixel-level mask refinement (populates maskDataUrl on detectedTeeth & findings).
 */
export async function refineExamContoursWithMasksAI(params: {
  exam: RadiographicExam;
  signal?: AbortSignal;
}): Promise<{ exam: RadiographicExam; masksCount: number }> {
  const { exam, signal } = params;
  throwIfAborted(signal);

  const sourceDataUrl =
    exam.imageUrl?.startsWith('data:image/')
      ? exam.imageUrl
      : exam.imageBase64
        ? `data:image/jpeg;base64,${exam.imageBase64}`
        : '';

  if (exam.isStl || !sourceDataUrl) {
    throw new Error('Refinamento de contornos disponível apenas para exames de imagem 2D.');
  }

  if (!SEGMENTABLE_MODALITIES.has(exam.modality)) {
    throw new Error('Contornos pixel-a-pixel disponíveis para panorâmica, periapical, radiodôntica e intraoral.');
  }

  const cropped = await detectAndCropLetterbox(sourceDataUrl, exam.imageBase64 || '');
  throwIfAborted(signal);

  const midX = exam.archGeometry?.midlineX ?? 500;
  const visibleTeeth = (exam.detectedTeeth || []).map((t) => t.toothNumber);

  const rawMasks = await segmentTeethForExam({
    modality: exam.modality,
    segBase64: cropped.highResSegBase64 || cropped.base64,
    highResSegBase64: cropped.highResSegBase64 || cropped.base64,
    boxesBase64: cropped.boxesBase64,
    mimeType: cropped.mimeType,
    croppedDataUrl: cropped.dataUrl,
    midlineX: midX,
    visibleTeeth,
    mode: 'native_masks',
    signal,
  });

  throwIfAborted(signal);

  const aligned = assignFdiWithMissingInfo(
    rawMasks,
    {
      midlineX: midX,
      occlusalPlaneY: exam.archGeometry?.occlusalPlaneY ?? 500,
    },
    exam.dentitionType || 'permanent',
    exam.modality,
    visibleTeeth
  );

  const remappedMasks: DetectedTooth[] = aligned.teeth.map((dt) => {
    const box2d = remapBoxFromCrop(dt.box2d, cropped.cropRect);
    return {
      ...dt,
      box2d,
      polygon: box2dToPolygon(box2d),
    };
  });

  let masksCount = 0;
  const existingTeeth = [...(exam.detectedTeeth || [])];
  const updatedTeeth: DetectedTooth[] =
    existingTeeth.length > 0
      ? existingTeeth.map((dt) => {
          let best: DetectedTooth | undefined;
          let bestIou = 0;
          for (const candidate of remappedMasks) {
            if (!candidate.maskDataUrl) continue;
            const iou = boxIoU(dt.box2d, candidate.box2d);
            if (iou > bestIou) {
              bestIou = iou;
              best = candidate;
            }
          }
          if (!best || bestIou < 0.25) {
            best = remappedMasks.find(
              (m) => m.toothNumber === dt.toothNumber && Boolean(m.maskDataUrl)
            );
          }
          if (best?.maskDataUrl) {
            masksCount++;
            return { ...dt, maskDataUrl: best.maskDataUrl };
          }
          return dt;
        })
      : remappedMasks.map((m) => {
          if (m.maskDataUrl) masksCount++;
          return m;
        });

  const updatedFindings = exam.findings.map((f) => {
    if (f.type === 'anatomical') return f;
    let matched: DetectedTooth | undefined;
    if (f.box2d) {
      let bestIou = 0;
      for (const dt of updatedTeeth) {
        if (!dt.maskDataUrl) continue;
        const iou = boxIoU(f.box2d, dt.box2d);
        if (iou > bestIou) {
          bestIou = iou;
          matched = dt;
        }
      }
      if (bestIou < 0.2) matched = undefined;
    }
    if (!matched && f.toothNumber) {
      matched = updatedTeeth.find((dt) => dt.toothNumber === f.toothNumber && Boolean(dt.maskDataUrl));
    }
    return matched?.maskDataUrl ? { ...f, maskDataUrl: matched.maskDataUrl } : f;
  });

  const updatedExam: RadiographicExam = {
    ...exam,
    detectedTeeth: syncDetectedTeethWithFindings(updatedTeeth, updatedFindings, exam.modality),
    findings: updatedFindings,
    wasRefined: true,
  };

  return { exam: updatedExam, masksCount };
}

export async function askAboutVisualExam(
  exam: RadiographicExam,
  question: string,
  model?: string,
  signal?: AbortSignal
): Promise<string> {
  const base64 =
    exam.imageBase64 ||
    (exam.imageUrl?.startsWith('data:image/') ? exam.imageUrl.split(',')[1] : '');
  const mimeType = inferMimeFromDataUrl(exam.imageUrl, 'image/jpeg');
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
        mimeType,
        data: base64,
      },
    });
  }
  parts.push({ text: prompt });

  const effectiveModel = resolveVisualModel(model || exam.modelUsed);
  const res = await generateContent(effectiveModel, [{ role: 'user', parts }], undefined, signal);
  return res.text?.trim() || 'Não foi possível gerar uma resposta para esta pergunta.';
}
