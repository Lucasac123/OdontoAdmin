import { Allow, parse as parsePartialJson } from 'partial-json';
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
  generateQuadrantCrops,
  OptimizedImageMime,
  type QuadrantCropTile,
  remapBoxFromCrop,
} from '../utils/aiFileUtils';
import { isValidSegmentationMask } from '../utils/maskRenderer';
import {
  remapSheetBoxToOriginal,
  renderSetOfMarkImage,
  renderToothCropContactSheet,
} from '../utils/somCanvasRenderer';
import {
  computeExamCacheKey,
  computeFileSha256,
  getCachedExamAnalysis,
  setCachedExamAnalysis,
  updateCachedExam,
} from '../utils/examAnalysisCache';
import {
  runSpecialistDentalAnalysis,
  type SpecialistConditionDetection,
} from './specialistDentalSegmentation';
import {
  type OnnxConditionDetection,
  type OnnxDentalDetection,
  remapBoxToCropSpace,
  runOnnxDentalDetection,
  runOnnxFdiToothDetection,
  runOnnxSpecialistConditionsDetection,
} from './onnxDentalDetector';
import {
  analyzeRadiopacityFromDataUrl,
  type ArchRadiopacityAnalysis,
  type ToothRadiopacitySignal,
} from '../utils/radiopacityAnalyzer';
import {
  assignFdiToSegmentedTeeth,
  assignFdiWithMissingInfo,
  box2dToPolygon,
  boxCenter,
  boxIoU,
  buildGroundedClinicalSummary,
  buildPatientFriendlyExplanation,
  clampCoord,
  computeBoxIoMin,
  correctToothQuadrant,
  deduplicateSegments,
  enforceFindingAnatomicalGeometry,
  estimateAnteriorMidlineX,
  type FindingCategory,
  type FindingVisualStyle,
  fuseSpecialistConditionsWithFindings,
  getActualQuadrant,
  getExpectedQuadrant,
  getFindingVisualStyle,
  mapSpecialistConditionClass,
  MODALITY_LABELS,
  normalizeFindingType,
  normalizeModality,
  normalizeToothNumber,
  parseBox2d,
  parseSegmentationResponse,
  type RawSegmentationMask,
  reconcileBiologicalConflicts,
  resolveVisualModel,
  shouldRunBackgroundZoom,
  TYPE_PRIORITY,
  updateFindingOverlayFromBox2d,
} from './visualDiagnosticCore';

export {
  assignFdiToSegmentedTeeth,
  assignFdiWithMissingInfo,
  buildGroundedClinicalSummary,
  buildPatientFriendlyExplanation,
  deduplicateSegments,
  type FindingCategory,
  type FindingVisualStyle,
  getFindingVisualStyle,
  normalizeFindingType,
  parseSegmentationResponse,
  type RawSegmentationMask,
  reconcileBiologicalConflicts,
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
  // Omit responseSchema/responseMimeType so model can emit pixel-level PNG masks
  const res = await generateContent(
    'tier:balanced',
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
  throwIfAborted(signal);
  const res = await generateContent(
    'tier:balanced',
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
      mediaResolution: 'MEDIA_RESOLUTION_HIGH',
      responseMimeType: 'application/json',
      responseSchema: TOOTH_SEG_RESPONSE_SCHEMA,
      thinkingConfig: { thinkingBudget: 512 },
    },
    signal
  );

  return parseSegmentationResponse(res.text || '');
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
          toothNumber: {
            type: 'INTEGER',
            description:
              'Número FDI inteiro do dente envolvido (11..48 ou 51..85); use 0 apenas para estruturas anatômicas sem dente específico',
          },
          structureName: { type: 'STRING' },
          type: {
            type: 'STRING',
            enum: [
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
          'toothNumber',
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

const CROP_VERIFICATION_SCHEMA = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: {
      findingId: { type: 'STRING' },
      toothNumber: { type: 'INTEGER' },
      correctedToothNumber: { type: 'INTEGER' },
      confirmed: { type: 'BOOLEAN' },
      refinedType: {
        type: 'STRING',
        enum: [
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
          'healthy',
        ],
      },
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
    required: ['findingId', 'confirmed', 'refinedProbability', 'refinedSeverity'],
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

  const specialist = await runSpecialistDentalAnalysis(
    boxesBase64 || highResSegBase64 || segBase64,
    modality,
    signal
  ).catch(() => null);
  if (specialist && specialist.segments.length > 0) {
    return specialist.segments.map((s) => ({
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
    'Detect every individual tooth, dental implant, pontic, or developing tooth germ. Each box MUST span BOTH the full crown AND full root apex (typical tooth height in this strip is 350..680 out of 1000, never tiny partial crown-only slices; never merge two teeth and never split one tooth; ignore jawbone and soft tissue). Output ONLY a JSON array where each entry has "box_2d": [ymin, xmin, ymax, xmax] (0..1000), "toothNumber" (FDI integer), and "label" ("upper tooth <FDI>" or "lower tooth <FDI>").';

  if (modality === 'panoramica') {
    if (mode === 'fast_boxes' && croppedDataUrl) {
      // Two-Stage Horizontal Arch Strips: strip out eye orbits, cranial base, and chin
      // to dedicate high spatial resolution exclusively to upper (Q1/Q2) and lower (Q4/Q3) arches.
      const upperStripRect: CropRectNormalized = { x: 0.05, y: 0.19, w: 0.9, h: 0.39 };
      const lowerStripRect: CropRectNormalized = { x: 0.05, y: 0.43, w: 0.9, h: 0.43 };
      const stripMaxDim = 1408;
      const stripQuality = 0.88;

      const [upperTile, lowerTile] = await Promise.all([
        cropRegionForAI(croppedDataUrl, upperStripRect, stripMaxDim, stripQuality, {
          enhanceClahe: true,
        }),
        cropRegionForAI(croppedDataUrl, lowerStripRect, stripMaxDim, stripQuality, {
          enhanceClahe: true,
        }),
      ]);

      if (upperTile && lowerTile) {
        const upperBoxPrompt = `${fallbackBoxRules} Focus ONLY on the UPPER dental arch (maxilla: patient right Q1 18..11 / 55..51 on the left side of the image to patient left Q2 21..28 / 61..65 on the right side). Anchor the anatomical dental midline first (11 and 21), count mesial-to-distal skipping any edentulous gaps, and ONLY assign 18 or 28 if a genuine 3rd molar exists distal to the 2nd molar; ignore eye orbits and cranial bone. Format every label strictly as "upper tooth <FDI>".`;
        const lowerBoxPrompt = `${fallbackBoxRules} Focus ONLY on the LOWER dental arch (mandible: patient right Q4 48..41 / 85..81 on the left side of the image to patient left Q3 31..38 / 71..75 on the right side). Anchor the anatomical dental midline first (41 and 31), count mesial-to-distal skipping any edentulous gaps, and ONLY assign 38 or 48 if a genuine 3rd molar exists distal to the 2nd molar; ignore lower mandible cortex border. Format every label strictly as "lower tooth <FDI>".`;

        // Run sequentially to stay gentle on free-tier RPM while maximizing per-tooth accuracy
        const upperSegs = await runRegion(
          upperTile.base64,
          upperTile.mimeType,
          upperBoxPrompt,
          upperBoxPrompt,
          4096
        );
        const lowerSegs = await runRegion(
          lowerTile.base64,
          lowerTile.mimeType,
          lowerBoxPrompt,
          lowerBoxPrompt,
          4096
        );

        return [
          ...upperSegs.map((seg) => ({
            ...seg,
            label: seg.label?.toLowerCase().includes('upper')
              ? seg.label
              : `upper tooth ${seg.toothNumber || ''}`.trim(),
            touchesCutEdge: seg.box2d[2] > 982,
            box2d: remapBoxFromCrop(seg.box2d, upperTile.cropRect),
          })),
          ...lowerSegs.map((seg) => ({
            ...seg,
            label: seg.label?.toLowerCase().includes('lower')
              ? seg.label
              : `lower tooth ${seg.toothNumber || ''}`.trim(),
            touchesCutEdge: seg.box2d[0] < 18,
            box2d: remapBoxFromCrop(seg.box2d, lowerTile.cropRect),
          })),
        ];
      }
    }

    if (mode === 'fast_boxes' && !croppedDataUrl) {
      const fastPanoBoxPrompt = `${fallbackBoxRules} This is a full panoramic dental X-ray; detect all visible upper (Q1/Q2/Q5/Q6) and lower (Q3/Q4/Q7/Q8) teeth.`;
      return runRegion(
        boxesBase64 || segBase64,
        mimeType,
        fastPanoBoxPrompt,
        fastPanoBoxPrompt,
        4096
      );
    }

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

    const tileMaxDim = mode === 'native_masks' ? 1280 : 1152;
    const tileQuality = mode === 'native_masks' ? 0.88 : 0.86;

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
      const maxTok = mode === 'native_masks' ? 8192 : 4096;

      const [leftSegs, rightSegs] =
        mode === 'fast_boxes'
          ? [
              await runRegion(leftTile.base64, leftTile.mimeType, leftPrompt, leftBoxPrompt, maxTok),
              await runRegion(
                rightTile.base64,
                rightTile.mimeType,
                rightPrompt,
                rightBoxPrompt,
                maxTok
              ),
            ]
          : await Promise.all([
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
  signal?: AbortSignal,
  radiopacitySignals: ToothRadiopacitySignal[] = []
): Promise<{ findings: RadiographicFinding[]; verified: boolean }> {
  throwIfAborted(signal);
  const priorityTypes = new Set<FindingCategory>([
    'implant',
    'impacted',
    'endodontic',
    'periapical',
    'caries',
    'bone_loss',
  ]);
  const zoomPriorityOrder: Record<FindingCategory, number> = {
    implant: 1,
    impacted: 2,
    periapical: 3,
    endodontic: 4,
    caries: 5,
    bone_loss: 6,
    pontic: 7,
    restoration: 8,
    tooth_germ: 9,
    missing: 10,
    anatomical: 11,
    healthy: 12,
  };
  const candidates = findings
    .filter(
      (f) =>
        Array.isArray(f.box2d) &&
        f.type !== 'anatomical' &&
        f.type !== 'missing' &&
        f.type !== 'healthy' &&
        (priorityTypes.has(f.type) || f.probability < 88)
    )
    .sort((a, b) => (zoomPriorityOrder[a.type] ?? 99) - (zoomPriorityOrder[b.type] ?? 99))
    .slice(0, 6);

  if (candidates.length === 0) {
    return { findings, verified: false };
  }

  const sheet = await renderToothCropContactSheet(
    originalDataUrl,
    candidates.map((c) => ({
      findingId: c.id,
      toothNumber: c.toothNumber,
      box2d: c.box2d!,
      hint: getFindingVisualStyle(c.type, c.severity).shortTag,
    }))
  );
  if (!sheet || sheet.tiles.length === 0) {
    return { findings, verified: false };
  }

  throwIfAborted(signal);

  const radByTooth = new Map<number, ToothRadiopacitySignal>(
    radiopacitySignals.map((s) => [s.toothNumber, s])
  );
  const summaryLines = candidates
    .map((c) => {
      const rad = c.toothNumber ? radByTooth.get(c.toothNumber) : undefined;
      const radParts: string[] = [];
      if (rad?.rootMaterialProfile === 'thin_canal') {
        radParts.push('material radiopaco fino central — compatível com canal/pino');
      } else if (rad?.rootMaterialProfile === 'wide_metallic') {
        radParts.push('bloco metálico largo na região radicular');
      }
      if (c.type === 'impacted' && rad?.isEruptedVerticalMolar) {
        radParts.push('molar erupcionado verticalizado no plano oclusal — só confirme impacted se estiver claramente retido/submerso no osso');
      }
      const radHint = radParts.length > 0 ? ` [Física local: ${radParts.join('; ')}]` : '';
      const targetDesc = c.toothNumber ? `Dente ${c.toothNumber}` : `Região (${c.structureName})`;
      return `- [findingId: ${c.id}] ${targetDesc} (${getFindingVisualStyle(c.type, c.severity).labelPt}, tipo=${c.type}): ${c.label}${radHint}`;
    })
    .join('\n');

  const zoomPrompt = `Você é um auditor sênior em Radiologia Odontológica revisando recortes em ALTA AMPLIAÇÃO (contact sheet) dos achados suspeitos abaixo:
${summaryLines}

SEJA RIGOROSO E ADVERSARIAL (elimine falsos positivos e corrija confusões):
Para cada quadro identificado como "DENTE <FDI>" na folha:
1. Se o achado prévio for IMPLANTE ("implant"): verifique se há roscas metálicas sólidas de titânio diretamente no osso SEM raiz dentária natural nem ligamento periodontal. Se na verdade houver raiz dentária natural com obturação endodôntica fina (guta-percha) e/ou pino metálico intrarradicular, defina "confirmed": true e "refinedType": "endodontic", reescrevendo "refinedLabel" e "refinedLocationDesc". Se for dente hígido/restaurado sem implante nem canal, defina "confirmed": false e "refinedType": "healthy" (ou "restoration").
2. Se o achado prévio for INCLUSO/IMPACTADO ("impacted"): verifique se o dente está realmente retido dentro do osso/submerso ou severamente angulado contra o vizinho. Se for um molar normalmente erupcionado no plano oclusal e verticalizado, defina "confirmed": false e "refinedType": "healthy" (ou "restoration").
3. Se o achado prévio for ENDODONTIA ("endodontic"): confirme se há material obturador branco radiopaco visível dentro do(s) conduto(s) radicular(es). Se a polpa/canal estiver radiolúcido normal (sem obturação), defina "confirmed": false e "refinedType": "healthy". Se em vez de raiz natural com canal houver um parafuso/cilindro metálico largo de titânio com roscas diretamente no osso (sem raiz natural nem ligamento periodontal), defina "confirmed": true e "refinedType": "implant".
4. Se for CÁRIE ("caries") ou PERIAPICAL ("periapical") ou PERDA ÓSSEA ("bone_loss"): diferencie lesão real de artefatos/sobreposição anatômica (espaço aéreo palatoglosso, forame mentual, recesso do seio maxilar, burnout cervical).
5. Retorne JSON array com um item por achado analisado:
   - "findingId": ID exato listado acima (ex: "${candidates[0]?.id || ''}").
   - "toothNumber": número FDI inteiro do quadro (mantenha exatamente o número do quadro; NÃO renumere FDI a partir de recorte isolado).
   - "confirmed": true se existe achado real (mesmo se reclassificado via refinedType), false se o dente está normal/falso positivo.
   - "refinedType": categoria final correta ("caries" | "endodontic" | "periapical" | "bone_loss" | "impacted" | "implant" | "pontic" | "tooth_germ" | "restoration" | "missing" | "healthy").
   - "refinedProbability": inteiro 0..100 após inspeção em zoom.
   - "refinedSeverity": "low" | "moderate" | "high" | "critical".
   - "refinedLabel" / "refinedLocationDesc": descrição precisa em português do Brasil.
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
    const rawFindingId = typeof item?.findingId === 'string' ? item.findingId.trim() : '';
    const toothNum = normalizeToothNumber(item?.toothNumber);
    let tile = rawFindingId
      ? sheet.tiles.find((t) => t.findingId === rawFindingId)
      : undefined;
    if (!tile && toothNum) {
      tile =
        sheet.tiles.find((t) => t.toothNumber === toothNum && !verifByFindingId.has(t.findingId)) ||
        sheet.tiles.find((t) => t.toothNumber === toothNum);
    }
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

    const nextLabel =
      typeof item?.refinedLabel === 'string' && item.refinedLabel.trim()
        ? item.refinedLabel.trim()
        : f.label;
    const nextLocationDesc =
      typeof item?.refinedLocationDesc === 'string' && item.refinedLocationDesc.trim()
        ? item.refinedLocationDesc.trim()
        : f.locationDesc;

    const rawRefinedType = typeof item?.refinedType === 'string' ? item.refinedType.trim().toLowerCase() : '';
    const nextType: FindingCategory = rawRefinedType
      ? normalizeFindingType(rawRefinedType, nextLabel, nextLocationDesc)
      : f.type;

    // Drop confirmed false positives or teeth reclassified as healthy
    if (nextType === 'healthy' || !confirmed || refinedProb < 40) {
      continue;
    }

    // Never renumber FDI from an isolated single-tooth zoom tile (lacks full-arch context and
    // would desynchronize toothNumber from box2d). Keep the Stage-1 anchored toothNumber.
    const nextToothNumber = f.toothNumber;
    const nextStructureName =
      nextToothNumber && nextType !== 'anatomical'
        ? `Dente ${nextToothNumber}`
        : f.structureName;

    const nextSeverity =
      item?.refinedSeverity === 'low' ||
      item?.refinedSeverity === 'moderate' ||
      item?.refinedSeverity === 'high' ||
      item?.refinedSeverity === 'critical'
        ? item.refinedSeverity
        : f.severity;

    const style = getFindingVisualStyle(nextType, nextSeverity);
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

    const finalLabel =
      nextType !== f.type && nextLabel === f.label
        ? style.labelPt
        : nextLabel;

    updated.push({
      ...f,
      toothNumber: nextToothNumber,
      structureName: nextStructureName,
      type: nextType,
      probability: refinedProb,
      severity: nextSeverity,
      label: finalLabel,
      locationDesc: nextLocationDesc,
      confidenceLabel: 'Set-of-Mark + Zoom Clínico',
      patientFriendlyExplanation: buildPatientFriendlyExplanation({
        type: nextType,
        toothNumber: nextToothNumber,
        structureName: nextStructureName,
        label: finalLabel,
        severity: nextSeverity,
        locationDesc: nextLocationDesc,
      }),
      lesionOverlay: nextLesionOverlay,
      overlay: {
        ...f.overlay,
        strokeColor: style.strokeColor,
        fillColor: style.fillColor,
      },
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
  onPartialFindings?: (findings: RadiographicFinding[]) => void;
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

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function normalizeRawFindingRecord(params: {
  f: any;
  idx: number;
  nowTs: number;
  segmentedTeethCropped: DetectedTooth[];
  segmentedToothByNum: Map<number, DetectedTooth>;
  claimedToothNumbers: Set<number>;
  modality: RadiographicExam['modality'];
  dentitionType: 'permanent' | 'mixed' | 'deciduous';
  midX: number;
  occY: number;
  cropRect: CropRectNormalized;
  isStl: boolean;
  effectiveModel: 'tier:pro' | 'tier:balanced';
  idPrefix?: string;
}): { finding: RadiographicFinding; refinedByMatch: boolean } {
  const {
    f,
    idx,
    nowTs,
    segmentedTeethCropped,
    segmentedToothByNum,
    claimedToothNumbers,
    modality,
    dentitionType,
    midX,
    occY,
    cropRect,
    isStl,
    effectiveModel,
    idPrefix = 'ai-find',
  } = params;

  let refinedByMatch = false;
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

  if (findingType === 'missing') {
    // Missing teeth belong in edentulous gaps, NEVER snapped onto adjacent present teeth
    if (chosenBox && segmentedTeethCropped.length > 0) {
      const overlapsPresentTooth = segmentedTeethCropped.some(
        (dt) => boxIoU(chosenBox!, dt.box2d) > 0.4
      );
      if (overlapsPresentTooth) {
        chosenBox = undefined;
      }
    }
  } else if (!isStl && segmentedTeethCropped.length > 0 && findingType !== 'anatomical') {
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
        const mappedIoMin = computeBoxIoMin(chosenBox, mapped.box2d);
        const mappedDist = Math.hypot(cx - mC.cx, cy - mC.cy);
        const sameColumnWrongArch =
          expectedQ != null &&
          Math.abs(cx - mC.cx) <= 55 &&
          getActualQuadrant(cx, cy, midX, occY) !== expectedQ;
        const rootFindingShortBox =
          (findingType === 'endodontic' || findingType === 'implant') &&
          Math.abs(cx - mC.cx) <= 45 &&
          chosenBox[2] - chosenBox[0] < (mapped.box2d[2] - mapped.box2d[0]) * 0.65;

        const stronglyPointsElsewhere =
          bestToothMatch &&
          bestToothMatch.toothNumber !== toothNumber &&
          bestIou >= 0.45 &&
          mappedIou < 0.08 &&
          mappedDist > 55 &&
          Math.abs(bestToothMatch.toothNumber - (toothNumber || 0)) <= 1 &&
          getExpectedQuadrant(bestToothMatch.toothNumber) === expectedQ &&
          !claimedToothNumbers.has(bestToothMatch.toothNumber);

        if (stronglyPointsElsewhere && bestToothMatch) {
          chosenBox = bestToothMatch.box2d;
          chosenMask = bestToothMatch.maskDataUrl;
          toothNumber = bestToothMatch.toothNumber;
          refinedByMatch = true;
        } else if (
          mappedIou >= 0.12 ||
          mappedIoMin >= 0.25 ||
          mappedDist < 68 ||
          sameColumnWrongArch ||
          rootFindingShortBox
        ) {
          // Snap VLM box cleanly onto the exact Stage-1 ONNX tooth box so narrow incisors/premolars
          // never drift off the tooth when Gemini's box_2d is off by 20–50 normalized units.
          chosenBox = mapped.box2d;
          chosenMask = mapped.maskDataUrl;
        } else if (
          bestToothMatch &&
          bestIou >= 0.35 &&
          bestDist < 38 &&
          toothNumber &&
          Math.abs(bestToothMatch.toothNumber - toothNumber) <= 1 &&
          getExpectedQuadrant(bestToothMatch.toothNumber) === expectedQ &&
          !claimedToothNumbers.has(bestToothMatch.toothNumber)
        ) {
          chosenBox = bestToothMatch.box2d;
          chosenMask = bestToothMatch.maskDataUrl;
          if (bestToothMatch.toothNumber !== toothNumber) {
            toothNumber = bestToothMatch.toothNumber;
            refinedByMatch = true;
          }
        }
        // Keep Gemini's clinical chosenBox intact rather than teleporting across the arch
      }
    } else if (bestToothMatch && bestIou >= 0.35 && bestDist < 38) {
      chosenBox = bestToothMatch.box2d;
      chosenMask = bestToothMatch.maskDataUrl;
      if (!toothNumber) {
        toothNumber = bestToothMatch.toothNumber;
        refinedByMatch = true;
      }
    } else if (!toothNumber && bestToothMatch && bestIou >= 0.22) {
      toothNumber = bestToothMatch.toothNumber;
      refinedByMatch = true;
    }
  }

  if (
    !isStl &&
    !chosenMask &&
    modality === 'panoramica' &&
    toothNumber &&
    chosenBox &&
    findingType !== 'anatomical' &&
    findingType !== 'missing'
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
        refinedByMatch = true;
      }
    }
  }

  // Discard drifted lesion_box_2d that does not overlap or sit near the anchored tooth box
  let validatedRawLesionBox = rawLesionBox;
  if (validatedRawLesionBox && chosenBox && findingType !== 'anatomical') {
    const lc = boxCenter(validatedRawLesionBox);
    const margin = 30;
    const withinTooth =
      lc.cx >= chosenBox[1] - margin &&
      lc.cx <= chosenBox[3] + margin &&
      lc.cy >= chosenBox[0] - margin &&
      lc.cy <= chosenBox[2] + margin;
    if (!withinTooth && boxIoU(validatedRawLesionBox, chosenBox) < 0.05) {
      validatedRawLesionBox = null;
    }
  }

  const remappedBox =
    !isStl && chosenBox ? remapBoxFromCrop(chosenBox, cropRect) : undefined;
  const remappedLesionBox =
    !isStl && validatedRawLesionBox ? remapBoxFromCrop(validatedRawLesionBox, cropRect) : undefined;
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

  const severity: RadiographicFinding['severity'] =
    f?.severity === 'low' ||
    f?.severity === 'moderate' ||
    f?.severity === 'high' ||
    f?.severity === 'critical'
      ? f.severity
      : 'moderate';

  const finding: RadiographicFinding = {
    id: `${idPrefix}-${nowTs}-${idx}`,
    toothNumber,
    structureName,
    type: findingType,
    label,
    probability: prob,
    confidenceLabel:
      effectiveModel === 'tier:pro' ? 'IA Multimodal Avançada' : 'Análise Rápida IA',
    severity,
    locationDesc,
    anatomicalProximityAlert: f?.proximityAlert || undefined,
    verificationStatus: 'pending',
    source: 'gemini',
    patientFriendlyExplanation: buildPatientFriendlyExplanation({
      type: findingType,
      toothNumber,
      structureName,
      label,
      severity,
      locationDesc,
    }),
    box2d: finalBox,
    maskDataUrl: chosenMask,
    suggestedTreatments: Array.isArray(f?.treatments)
      ? f.treatments.map((t: any, tidx: number) => ({
          id: `treat-${nowTs}-${idx}-${tidx}`,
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

  return { finding, refinedByMatch };
}

function mapOnnxClassToFindingType(cls: OnnxDentalDetection['className']): FindingCategory {
  switch (cls) {
    case 'Cavity':
      return 'caries';
    case 'Periapical Lesion':
      return 'periapical';
    case 'Fillings':
      return 'restoration';
    case 'Impacted Tooth':
      return 'impacted';
    case 'Implant':
      return 'implant';
  }
}

function fuseOnnxDetectionsWithFindings(params: {
  findings: RadiographicFinding[];
  detectedTeeth: DetectedTooth[];
  onnxDetections: OnnxDentalDetection[];
  radiopacityByTooth?: Map<number, ToothRadiopacitySignal>;
  modality: RadiographicExam['modality'];
  dentitionType: 'permanent' | 'mixed' | 'deciduous';
  clinicalSummary?: string;
  nowTs: number;
}): RadiographicFinding[] {
  const {
    findings,
    detectedTeeth,
    onnxDetections,
    modality,
    dentitionType,
    nowTs,
  } = params;
  if (modality !== 'panoramica' || dentitionType === 'mixed' || onnxDetections.length === 0) {
    return findings;
  }

  const findingsTeethSet = new Set(
    findings.filter((f) => f.type !== 'healthy' && f.toothNumber).map((f) => f.toothNumber as number)
  );

  const out = findings.map((f) => ({ ...f }));
  let addedIdx = 0;

  for (const det of onnxDetections) {
    const mappedType = mapOnnxClassToFindingType(det.className);
    const detCenter = boxCenter(det.box2d);

    let matchedFinding: RadiographicFinding | undefined;
    for (const f of out) {
      if (!f.box2d) continue;
      const iou = boxIoU(det.box2d, f.box2d);
      const fCenter = boxCenter(f.box2d);
      const dist = Math.hypot(detCenter.cx - fCenter.cx, detCenter.cy - fCenter.cy);
      if (f.type === mappedType && (iou >= 0.15 || dist < 45)) {
        matchedFinding = f;
        break;
      }
    }

    if (matchedFinding) {
      matchedFinding.source = 'hybrid';
      continue;
    }

    // Never force-inject standalone unverified ONNX Implant, Impacted, or Fillings boxes
    if (mappedType === 'implant' || mappedType === 'impacted' || mappedType === 'restoration') {
      continue;
    }

    let matchedTooth: DetectedTooth | undefined;
    let bestToothIou = 0;
    for (const dt of detectedTeeth) {
      const iou = boxIoU(det.box2d, dt.box2d);
      if (iou > bestToothIou) {
        bestToothIou = iou;
        matchedTooth = dt;
      }
    }
    const toothNumber = bestToothIou >= 0.25 ? matchedTooth?.toothNumber : undefined;

    const highConfThreshold = mappedType === 'periapical' ? 0.65 : 0.68;
    if (det.confidence < highConfThreshold) continue;

    // Skip if any existing finding already covers the exact same box
    const alreadyCovered = out.some(
      (f) => f.box2d && (boxIoU(det.box2d, f.box2d) >= 0.28 || Math.hypot(detCenter.cx - boxCenter(f.box2d).cx, detCenter.cy - boxCenter(f.box2d).cy) < 35)
    );
    if (alreadyCovered) continue;
    if (toothNumber && findingsTeethSet.has(toothNumber)) {
      continue;
    }
    if (toothNumber) findingsTeethSet.add(toothNumber);
    const style = getFindingVisualStyle(mappedType, 'moderate');
    const prob = Math.round(Math.min(99, det.confidence * 100));
    const labelMap: Partial<Record<OnnxDentalDetection['className'], string>> = {
      Cavity: 'Suspeita de lesão cariosa (triagem ONNX)',
      'Periapical Lesion': 'Suspeita de lesão periapical (triagem ONNX)',
    };
    const label = labelMap[det.className] || 'Achado de triagem ONNX';
    const structureName = toothNumber ? `Dente ${toothNumber}` : label;
    const severity: RadiographicFinding['severity'] = 'moderate';
    const locationDesc = `Detecção geométrica local ONNX (${prob}% de confiança) para validação clínica.`;

    out.push({
      id: `onnx-find-${nowTs}-${addedIdx++}`,
      toothNumber,
      structureName,
      type: mappedType,
      label,
      probability: prob,
      confidenceLabel: 'Detector Local ONNX',
      severity,
      locationDesc,
      verificationStatus: 'pending',
      source: 'onnx',
      patientFriendlyExplanation: buildPatientFriendlyExplanation({
        type: mappedType,
        toothNumber,
        structureName,
        label,
        severity,
        locationDesc,
      }),
      box2d: det.box2d,
      suggestedTreatments: [],
      overlay: {
        type: 'polygon',
        points: box2dToPolygon(det.box2d),
        strokeColor: style.strokeColor,
        fillColor: style.fillColor,
        strokeWidth: 2.5,
      },
    });
  }

  return out;
}

function buildReconciledExamData(params: {
  rawFindings: any[];
  rawToothSegments: RawSegmentationMask[];
  nerveTraces: { side: 'right' | 'left'; confidence: number; note: string; points: { x: number; y: number }[] }[];
  onnxDetections?: OnnxDentalDetection[];
  specialistConditions?: (OnnxConditionDetection | SpecialistConditionDetection)[];
  radiopacitySignals?: ToothRadiopacitySignal[];
  modality: RadiographicExam['modality'];
  dentitionType: 'permanent' | 'mixed' | 'deciduous';
  clinicalSummary?: string;
  visibleTeeth: number[];
  midX: number;
  occY: number;
  cropRect: CropRectNormalized;
  isStl: boolean;
  effectiveModel: 'tier:pro' | 'tier:balanced';
}): {
  findings: RadiographicFinding[];
  detectedTeeth: DetectedTooth[];
  remappedArch?: ArchGeometry;
  wasRefined: boolean;
} {
  const {
    rawFindings,
    rawToothSegments,
    nerveTraces,
    onnxDetections = [],
    specialistConditions = [],
    radiopacitySignals = [],
    modality,
    dentitionType,
    clinicalSummary = '',
    visibleTeeth,
    cropRect,
    isStl,
    effectiveModel,
  } = params;
  let { midX, occY } = params;

  if (!isStl && modality === 'panoramica' && rawToothSegments.length > 0) {
    const validForMid = deduplicateSegments(rawToothSegments, 'panoramica');
    if (validForMid.length >= 6) {
      const anteriorMid = estimateAnteriorMidlineX(validForMid, midX);
      if (anteriorMid >= 360 && anteriorMid <= 640) {
        midX = anteriorMid;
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

  const nowTs = Date.now();
  let findings: RadiographicFinding[] = rawFindings.map((f: any, idx: number) => {
    const res = normalizeRawFindingRecord({
      f,
      idx,
      nowTs,
      segmentedTeethCropped,
      segmentedToothByNum,
      claimedToothNumbers,
      modality,
      dentitionType,
      midX,
      occY,
      cropRect,
      isStl,
      effectiveModel,
    });
    if (res.refinedByMatch) wasRefined = true;
    return res.finding;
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
      const structureName = `N. alveolar inferior (${sideLabel})`;
      const label = `Nervo alveolar inferior ${sideLabel} delimitado (canal mandibular)`;
      const locationDesc =
        n.note || `Trajeto do canal mandibular ${sideLabel}, do forame mandibular ao forame mentual.`;
      findings.push({
        id: `ai-nerve-${nowTs}-${i}`,
        structureName,
        type: 'anatomical',
        label,
        probability: n.confidence,
        confidenceLabel: 'Traçado IA — conferir manualmente',
        severity: 'low',
        locationDesc,
        verificationStatus: 'pending',
        source: 'gemini',
        patientFriendlyExplanation: buildPatientFriendlyExplanation({
          type: 'anatomical',
          structureName,
          label,
          severity: 'low',
          locationDesc,
        }),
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

  let detectedTeeth = syncDetectedTeethWithFindings(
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

  if (!isStl && onnxDetections.length > 0) {
    const radiopacityByTooth =
      radiopacitySignals.length > 0
        ? new Map(radiopacitySignals.map((s) => [s.toothNumber, s]))
        : undefined;
    findings = fuseOnnxDetectionsWithFindings({
      findings,
      detectedTeeth,
      onnxDetections,
      radiopacityByTooth,
      modality,
      dentitionType,
      clinicalSummary,
      nowTs,
    });
  }

  if (!isStl && specialistConditions.length > 0) {
    findings = fuseSpecialistConditionsWithFindings({
      findings,
      detectedTeeth,
      conditions: specialistConditions,
      modality,
      dentitionType,
      nowTs,
    });
  }

  if (!isStl) {
    findings = enforceFindingAnatomicalGeometry({
      findings,
      detectedTeeth,
      modality,
      dentitionType,
      midX: remappedArch?.midlineX ?? midX,
      occY: remappedArch?.occlusalPlaneY ?? occY,
    });
  }

  findings = reconcileBiologicalConflicts(findings, detectedTeeth, radiopacitySignals);

  detectedTeeth = syncDetectedTeethWithFindings(
    segmentedTeethCropped,
    findings,
    modality,
    cropRect
  );

  return { findings, detectedTeeth, remappedArch, wasRefined };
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
    onPartialFindings,
  } = params;

  throwIfAborted(signal);

  const isStl = fileType === 'stl';
  const effectiveModel = resolveVisualModel(model, userQuestion);
  const isProMode = effectiveModel === 'tier:pro';
  // Never zero out spatial thinking when user explicitly triggers Diagnóstico IA
  const thinkingBudget = isProMode ? 1024 : 512;
  const clinicalMediaResolution = 'MEDIA_RESOLUTION_HIGH';
  const clinicalMaxTokens = 6144;
  const cleanTitle = fileName.replace(/\.[^/.]+$/, '') || 'Exame Clínico';

  // Step 0A: Local SHA-256 cache check (includes patientContext hash)
  const imageSignature = isStl ? stlSummary || base64.slice(0, 4096) : base64 || dataUrl;
  const [cacheKey, fileHash] = await Promise.all([
    computeExamCacheKey({
      imageSignature,
      model: effectiveModel,
      userQuestion,
      patientContext,
      fileType,
    }).catch(() => ''),
    computeFileSha256(base64 || dataUrl).catch(() => ''),
  ]);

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
        fileHash: cached.exam.fileHash || fileHash || undefined,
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

  // Step 1/3: Off-thread letterbox crop + Wallis/CLAHE AI payload + parallel local ONNX detector
  onProgress?.({
    stage: 'preprocessing',
    label: 'Otimizando imagem...',
    stepIndex: 1,
    totalSteps: 3,
  });

  let aiBase64 = base64;
  let aiMimeType: OptimizedImageMime = inferMimeFromDataUrl(dataUrl, 'image/jpeg');
  let croppedDataUrl = dataUrl;
  let cropRect: CropRectNormalized = { x: 0, y: 0, w: 1, h: 1 };
  let cropBounds: RadiographicExam['cropBounds'] | undefined;
  let imgWidth = 0;
  let imgHeight = 0;

  if (!isStl && dataUrl) {
    const cropped = await detectAndCropLetterbox(
      dataUrl,
      base64,
      1536,
      0.88
    );
    throwIfAborted(signal);
    aiBase64 = cropped.base64 || base64;
    aiMimeType = cropped.mimeType || aiMimeType;
    croppedDataUrl = cropped.dataUrl || dataUrl;
    cropRect = cropped.cropRect;
    cropBounds = cropped.cropBounds;
    imgWidth = cropped.width || 0;
    imgHeight = cropped.height || 0;
  }

  // Instant 0ms initial modality heuristic (refined before Stage 2 when panoramic)
  const aspectRatio = imgWidth > 0 && imgHeight > 0 ? imgWidth / imgHeight : 1.7;
  const guessedModality: RadiographicExam['modality'] = isStl
    ? 'escaneamento'
    : fileType === 'dcm'
      ? 'tomografia'
      : aspectRatio >= 1.45
        ? 'panoramica'
        : 'periapical';

  const isLikelyMixedContext = /(pediatr|crian[cç]a|denti[cç][aã]o\s+mista|dec[ií]du|6\s*a|7\s*a|8\s*a)/i.test(
    `${patientContext} ${userQuestion}`
  );
  // Both local ONNX models were trained exclusively on panoramic radiographs (OPG).
  // Skipping them on periapical/bitewing/intraoral exams avoids wasting ~21MB download + WASM time.
  const shouldRunOnnx =
    !isStl &&
    fileType !== 'dcm' &&
    guessedModality === 'panoramica' &&
    Boolean(dataUrl) &&
    !isLikelyMixedContext;

  // Stage 1/2: Anchor teeth (local 32-FDI ONNX or 2-Band arch strips) + Canvas radiopacity physics
  let stage1Segments: RawSegmentationMask[] = [];
  let stage1Teeth: DetectedTooth[] = [];
  let stage1MidX = 500;
  let stage1OccY = 500;
  let radiopacityAnalysis: ArchRadiopacityAnalysis | null = null;
  let somBase64: string | null = null;

  const shouldRunStage1 =
    !isStl &&
    fileType !== 'dcm' &&
    SEGMENTABLE_MODALITIES.has(guessedModality) &&
    Boolean(aiBase64);

  let onnxFdiBackend: 'webgpu' | 'wasm' | 'none' = 'none';
  let specialistConditions: (OnnxConditionDetection | SpecialistConditionDetection)[] = [];
  const onnxConditionsPromise =
    shouldRunOnnx && dataUrl
      ? runOnnxSpecialistConditionsDetection({ dataUrl }, { timeoutMs: 12000 }).catch(() => ({
          detections: [] as OnnxConditionDetection[],
          backend: 'none' as const,
          elapsedMs: 0,
        }))
      : Promise.resolve({
          detections: [] as OnnxConditionDetection[],
          backend: 'none' as const,
          elapsedMs: 0,
        });

  const remoteSpecialistPromise =
    !isStl && fileType !== 'dcm' && aiBase64
      ? runSpecialistDentalAnalysis(aiBase64, guessedModality, signal).catch(() => null)
      : Promise.resolve(null);

  // Start FDI tooth detector first on panoramic exams so it does not compete for bandwidth/WASM init
  const onnxFdiPromise =
    shouldRunStage1 && guessedModality === 'panoramica' && croppedDataUrl
      ? runOnnxFdiToothDetection({ dataUrl: croppedDataUrl }, { confThreshold: 0.22, timeoutMs: 20000 }).catch(
          () => ({ teeth: [], backend: 'none' as const, elapsedMs: 0 })
        )
      : Promise.resolve({ teeth: [], backend: 'none' as const, elapsedMs: 0 });

  let onnxSettled = !shouldRunOnnx;
  let onnxPromise: Promise<{
    detections: OnnxDentalDetection[];
    backend: 'webgpu' | 'wasm' | 'none';
    elapsedMs: number;
  }> = Promise.resolve({
    detections: [] as OnnxDentalDetection[],
    backend: 'none' as const,
    elapsedMs: 0,
  });

  if (shouldRunStage1) {
    onProgress?.({
      stage: 'preprocessing',
      label: 'Mapeando arcadas e dentes FDI (Estágio 1/2)...',
      stepIndex: 1,
      totalSteps: 3,
    });

    const [onnxFdiRes, remoteSpecialist] = await Promise.all([
      onnxFdiPromise,
      remoteSpecialistPromise,
    ]);
    throwIfAborted(signal);
    onnxFdiBackend = onnxFdiRes.backend;

    // Kick off pathology ONNX after FDI finishes its initial load/inference so both don't starve single-threaded WASM
    if (shouldRunOnnx && dataUrl) {
      onnxPromise = runOnnxDentalDetection({ dataUrl }, { confThreshold: 0.35, timeoutMs: 15000 })
        .catch(() => ({ detections: [] as OnnxDentalDetection[], backend: 'none' as const, elapsedMs: 0 }))
        .finally(() => {
          onnxSettled = true;
        });
    }

    if (remoteSpecialist?.conditions && remoteSpecialist.conditions.length > 0) {
      specialistConditions.push(
        ...remoteSpecialist.conditions.map((c) => {
          const orig = remapBoxFromCrop(c.box2d, cropRect);
          return orig ? { ...c, box2d: orig } : c;
        })
      );
    }

    if (onnxFdiRes.teeth.length >= 6) {
      stage1Segments = onnxFdiRes.teeth.map((t) => ({
        box2d: t.box2d,
        toothNumber: t.toothNumber,
        confidence: t.confidence,
        label: `${t.arch} tooth ${t.toothNumber}`,
      }));
    } else if (remoteSpecialist?.segments && remoteSpecialist.segments.length >= 6) {
      stage1Segments = remoteSpecialist.segments.map((s) => ({
        box2d: s.box2d,
        mask: s.mask,
        label: s.label,
        toothNumber: normalizeToothNumber(s.toothNumber),
      }));
    } else {
      stage1Segments = await segmentTeethForExam({
        modality: guessedModality,
        segBase64: aiBase64,
        highResSegBase64: aiBase64,
        boxesBase64: aiBase64,
        mimeType: aiMimeType,
        croppedDataUrl,
        midlineX: 500,
        visibleTeeth: [],
        mode: 'fast_boxes',
        signal,
      }).catch((err) => {
        if (isAbortError(err) || signal?.aborted) throw err;
        console.warn('Stage 1 fast box detection skipped:', err);
        return [] as RawSegmentationMask[];
      });
    }

    throwIfAborted(signal);

    if (stage1Segments.length > 0) {
      const validMid = deduplicateSegments(stage1Segments, 'panoramica');
      if (guessedModality === 'panoramica' && validMid.length >= 6) {
        const anteriorMid = estimateAnteriorMidlineX(validMid, stage1MidX);
        if (anteriorMid >= 360 && anteriorMid <= 640) stage1MidX = anteriorMid;
        const uppers = validMid.filter((s) => s.label.toLowerCase().includes('upper'));
        const lowers = validMid.filter((s) => s.label.toLowerCase().includes('lower'));
        if (uppers.length >= 3 && lowers.length >= 3) {
          const uBot = uppers.reduce((acc, s) => acc + s.box2d[2], 0) / uppers.length;
          const lTop = lowers.reduce((acc, s) => acc + s.box2d[0], 0) / lowers.length;
          const infY = clampCoord((uBot + lTop) / 2);
          if (infY >= 280 && infY <= 720) stage1OccY = infY;
        }
      }

      const stage1Aligned = assignFdiWithMissingInfo(
        stage1Segments,
        { midlineX: stage1MidX, occlusalPlaneY: stage1OccY },
        isLikelyMixedContext ? 'mixed' : 'permanent',
        guessedModality,
        []
      );
      stage1Teeth = stage1Aligned.teeth;

      if (croppedDataUrl && stage1Teeth.length > 0) {
        radiopacityAnalysis = await analyzeRadiopacityFromDataUrl(
          croppedDataUrl,
          stage1Teeth,
          stage1OccY
        );
      }

      if (stage1Teeth.length >= 6 && croppedDataUrl) {
        somBase64 = await renderSetOfMarkImage(croppedDataUrl, stage1Teeth, 1536);
      }
    }
  } else if (shouldRunOnnx && dataUrl) {
    onnxPromise = runOnnxDentalDetection({ dataUrl }, { confThreshold: 0.35, timeoutMs: 15000 })
      .catch(() => ({ detections: [] as OnnxDentalDetection[], backend: 'none' as const, elapsedMs: 0 }))
      .finally(() => {
        onnxSettled = true;
      });
  }

  // Wait for cached/WebGPU pathology + specialist ONNX hints & map to anatomical teeth/quadrants
  // (never pass raw [ymin,xmin,ymax,xmax] coordinates so VLMs do not parrot box coordinates blindly)
  let onnxHintsText = '';
  const localCondsRes = await onnxConditionsPromise;
  if (localCondsRes.detections.length > 0) {
    specialistConditions.push(...localCondsRes.detections);
  }
  if (shouldRunOnnx) {
    if (!onnxSettled) {
      await Promise.race([
        onnxPromise,
        sleepWithAbort(onnxFdiBackend !== 'none' ? 2000 : 450, signal),
      ]);
    }
    const anatomicalHints: string[] = [];
    const seenHintKeys = new Set<string>();
    const mapBoxToHintLoc = (origBox: [number, number, number, number]): string | null => {
      const remapped = remapBoxToCropSpace(origBox, cropRect);
      if (!remapped) return null;
      let matchedTooth: DetectedTooth | undefined;
      let bestIou = 0;
      for (const dt of stage1Teeth) {
        const iou = Math.max(boxIoU(remapped, dt.box2d), computeBoxIoMin(remapped, dt.box2d) * 0.85);
        if (iou > bestIou) {
          bestIou = iou;
          matchedTooth = dt;
        }
      }
      const { cx, cy } = boxCenter(remapped);
      const q = getActualQuadrant(cx, cy, stage1MidX, stage1OccY);
      return matchedTooth && bestIou >= 0.28
        ? `Dente ${matchedTooth.toothNumber}`
        : `Quadrante Q${q}`;
    };

    if (onnxSettled) {
      const earlyOnnx = await onnxPromise;
      for (const d of earlyOnnx.detections) {
        const allow =
          (d.className === 'Periapical Lesion' && d.confidence >= 0.55) ||
          (d.className === 'Cavity' && d.confidence >= 0.6) ||
          (d.className === 'Impacted Tooth' && d.confidence >= 0.62);
        if (!allow) continue;
        const loc = mapBoxToHintLoc(d.box2d);
        if (!loc) continue;
        const key = `${d.className}:${loc}`;
        if (seenHintKeys.has(key)) continue;
        seenHintKeys.add(key);
        anatomicalHints.push(`${loc} (triagem: ${d.className} ${Math.round(d.confidence * 100)}%)`);
        if (anatomicalHints.length >= 12) break;
      }
    }

    for (const sc of specialistConditions) {
      const mappedSc = mapSpecialistConditionClass(sc.className);
      if (!mappedSc || sc.confidence < mappedSc.minInjectConf) continue;
      const loc =
        'toothNumber' in sc && typeof sc.toothNumber === 'number'
          ? `Dente ${sc.toothNumber}`
          : mapBoxToHintLoc(sc.box2d);
      if (!loc) continue;
      const key = `${mappedSc.type}:${loc}`;
      if (seenHintKeys.has(key)) continue;
      seenHintKeys.add(key);
      anatomicalHints.push(`${loc} (especialista: ${sc.className} ${Math.round(sc.confidence * 100)}%)`);
      if (anatomicalHints.length >= 16) break;
    }

    if (anatomicalHints.length > 0) {
      onnxHintsText = `\nSinais anatômicos de triagem local/especialista (confirme ou descarte estritamente pelos pixels da Imagem 1): ${anatomicalHints.join('; ')}\n`;
    }
  }

  let radiopacityHintsText = '';
  const stage1MedH =
    stage1Teeth.length > 0
      ? stage1Teeth
          .map((t) => t.box2d[2] - t.box2d[0])
          .sort((a, b) => a - b)[Math.floor(stage1Teeth.length / 2)]
      : 0;
  if (radiopacityAnalysis && stage1MedH >= 110) {
    const brightCrownTeeth = radiopacityAnalysis.toothSignals
      .filter((s) => s.hasBrightCrownRestoration)
      .map((s) => s.toothNumber);
    const thinCanalTeeth = radiopacityAnalysis.toothSignals
      .filter((s) => s.rootMaterialProfile === 'thin_canal')
      .map((s) => s.toothNumber);
    const wideMetallicTeeth = radiopacityAnalysis.toothSignals
      .filter((s) => s.rootMaterialProfile === 'wide_metallic')
      .map((s) => s.toothNumber);
    const otherRootTeeth = radiopacityAnalysis.toothSignals
      .filter((s) => s.hasRadiopaqueRootMaterial && s.rootMaterialProfile === 'none')
      .map((s) => s.toothNumber);
    const lines: string[] = [];
    // If >10 teeth trip brightCrown simultaneously, the radiograph itself is overexposed/high-contrast;
    // suppress the hint so Gemini does not hallucinate restorations on healthy enamel.
    if (brightCrownTeeth.length > 0 && brightCrownTeeth.length <= 10) {
      lines.push(
        `- Dentes com alta radiopacidade coronária física (verifique e reporte restaurações/coroas reais): ${brightCrownTeeth.join(', ')}`
      );
    }
    if (thinCanalTeeth.length > 0 && thinCanalTeeth.length <= 8) {
      lines.push(
        `- Dentes com material radiopaco fino e linear no conduto radicular (avalie tratamento endodôntico/pino em raiz natural): ${thinCanalTeeth.join(', ')}`
      );
    }
    if (wideMetallicTeeth.length > 0 && wideMetallicTeeth.length <= 8) {
      lines.push(
        `- Regiões com radiopacidade intensa e larga na área radicular (verifique visualmente se corresponde a pino/coroa extensa ou parafuso implantar sem raiz natural): ${wideMetallicTeeth.join(', ')}`
      );
    }
    if (otherRootTeeth.length > 0 && otherRootTeeth.length <= 6) {
      lines.push(
        `- Dentes com radiopacidade intrarradicular moderada (verifique canal/pino): ${otherRootTeeth.join(', ')}`
      );
    }
    if (lines.length > 0) {
      radiopacityHintsText = `\nMedições físicas de radiopacidade e morfologia na imagem:\n${lines.join('\n')}\n`;
    }
  }

  const somAnchorText =
    somBase64 && stage1Teeth.length > 0
      ? `\nIMAGENS ENVIADAS E ANCORAGEM VISUAL SET-OF-MARK:\n- Foram enviadas DUAS imagens: a Imagem 1 é a radiografia LIMPA com realce CLAHE (use-a para examinar detalhes reais de raízes, canais, ligamento periodontal, roscas de implante, cáries e osso sem obstrução); a Imagem 2 é a mesma radiografia com etiquetas FDI de referência ([${stage1Teeth.map((t) => t.toothNumber).join(', ')}]).\n- Use os números FDI da Imagem 2 como guia de localização, MAS corrija se alguma etiqueta estiver claramente deslocada em relação à linha média real (11/21 e 41/31) ou se um 2º molar tiver sido marcado como 3º molar sem siso distal.\n- Para terceiros molares inclusos/impactados (18, 28, 38, 48), só classifique como "impacted" se o dente estiver realmente retido/intraósseo ou angulado; molares erupcionados verticalizados no plano oclusal NÃO são inclusos.\n`
      : '';

  // Stage 2/2: Clinical Diagnosis grounded by Set-of-Mark + Radiopacity Physics
  onProgress?.({
    stage: 'analyzing',
    label: somBase64
      ? 'Diagnóstico clínico com Set-of-Mark e radiopacidade (Estágio 2/2)...'
      : 'Analisando achados clínicos e dentes FDI...',
    stepIndex: 2,
    totalSteps: 3,
  });

  const clinicalPrompt = `Você é um especialista sênior em Radiologia Odontológica, Estomatologia, Estética Orofacial e Odontologia Digital.
Analise o exame enviado (${isStl ? 'modelo 3D STL' : fileType === 'dcm' ? 'imagem DICOM' : 'imagem clínica ou radiográfica'}).
${patientContext ? `\nContexto clínico do paciente:\n${patientContext}\n` : ''}
${userQuestion ? `\nPergunta/solicitação do dentista: "${userQuestion}"\n` : ''}
${isStl && stlSummary ? `\nDados geométricos da malha 3D STL:\n${stlSummary}\n` : ''}${onnxHintsText}${radiopacityHintsText}${somAnchorText}

CLASSIFICAÇÃO DA MODALIDADE (OBRIGATÓRIO):
- "panoramica": radiografia panorâmica de toda a arcada em tomada única contínua.
- "periapical": radiografia periapical isolada ou interproximal/bitewing mostrando de 1 a 5 dentes próximos em detalhe.
- "radiodontica": levantamento periapical completo / série radiográfica / FMX (montagem/grade com vários quadros periapicais e bitewings na mesma imagem).
- Demais: "tomografia", "intraoral", "extraoral", "escaneamento", "teleradiografia".

CONVENÇÃO RADIOGRÁFICA OBRIGATÓRIA DE LATERALIDADE E ARCADAS (Notação FDI, coordenadas 0..1000):
- Verifique sempre a anatomia dos côndilos, seios maxilares e arcadas; ignore marcadores "R"/"L" invertidos na borda caso conflitem com a anatomia.
- Montagem labial padrão: LADO ESQUERDO da tela = LADO DIREITO do paciente (Q1 18..11 superior / Q4 48..41 inferior / decíduos 55..51, 85..81).
- LADO DIREITO da tela = LADO ESQUERDO do paciente (Q2 21..28 superior / Q3 31..38 inferior / decíduos 61..65, 71..75).
- Em DENTIÇÃO MISTA pediátrica: mapeie dentes decíduos (51..85) E dentes/germes permanentes (11..48). Use "tooth_germ" para germes dentários permanentes em formação dentro da cripta óssea — NUNCA classifique germes normais em desenvolvimento como "impacted".
- Distinção protética e endodôntica obrigatória:
  * "implant": parafuso/cilindro radiopaco de titânio com roscas inserido diretamente no osso alveolar, sem ligamento periodontal nem raiz natural.
  * "endodontic": material obturador radiopaco (guta-percha) ou pino intrarradicular DENTRO de raiz dentária natural com ligamento periodontal visível.
  * "pontic": coroa protética suspensa sobre rebordo edêntulo, sem raiz natural e sem implante abaixo.
  * "restoration": restauração coronária ou coroa sobre dente natural (não sobre implante e não suspensa).
- Para dentes ausentes ("missing"): coloque "box_2d" APENAS sobre o espaço edêntulo vazio (ou omita "box_2d"); NUNCA posicione caixa "missing" sobre dentes vizinhos presentes.
- Em PERIAPICAL ISOLADA: identifique corretamente grupo dental e arcada pela anatomia e preencha "visibleTeeth" com os FDI visíveis da esquerda para a direita.
- Em RADIODÔNTICA COMPLETA: associe o "toothNumber" FDI exato ao dente alterado de cada quadro e coloque "box_2d" sobre aquele dente.
- Só reporte restaurações, canais ou lesões onde forem claramente visíveis; não presuma simetria bilateral sem evidência visual.

INSTRUÇÕES (seja objetivo para resposta rápida):
1. Classifique "modality", "modalityLabel" e "dentitionType" ("permanent", "mixed" ou "deciduous"). Em "periapical", preencha "visibleTeeth".
2. Defina "archGeometry" com "midlineX" e "occlusalPlaneY" (0..1000).
3. Em "findings", liste achados relevantes em dentes individuais ou estruturas focais:
   - "type": "endodontic", "periapical", "impacted", "implant", "pontic", "tooth_germ", "caries", "restoration", "bone_loss", "missing", "anatomical".
   - "probability": inteiro 0..100.
   - "locationDesc": 1 frase curta e precisa.
   - "treatments": "value" inteiro em BRL (ou 0 se acompanhamento).
   - "box_2d": [ymin, xmin, ymax, xmax] justo ao dente envolvido; preencha "lesion_box_2d" quando houver lesão focal.
4. Em "summary", escreva parecer técnico direto em português do Brasil (3 a 4 frases objetivas). Em tomografia, inclua relação com canal mandibular em "proximityAlert".
5. Em "briefChatReply", escreva um resumo curto (2 a 3 frases em português do Brasil).`;

  const stage1ToothByNum = new Map<number, DetectedTooth>(
    stage1Teeth.map((dt) => [dt.toothNumber, dt])
  );

  const clinicalParts: any[] = [];
  if (!isStl && aiBase64) {
    clinicalParts.push({
      inlineData: {
        mimeType: aiMimeType,
        data: aiBase64,
      },
    });
    if (somBase64) {
      clinicalParts.push({
        inlineData: {
          mimeType: 'image/jpeg',
          data: somBase64,
        },
      });
    }
  }
  clinicalParts.push({ text: clinicalPrompt });

  let lastPartialEmitAt = 0;
  let lastPartialCount = 0;
  const streamTs = Date.now();
  const handlePartialStreamText = onPartialFindings
    ? (accText: string) => {
        const now = Date.now();
        if (now - lastPartialEmitAt < 140) return;
        const objStart = accText.indexOf('{');
        if (objStart === -1) return;
        try {
          const partial = parsePartialJson(accText.slice(objStart), Allow.ALL);
          if (!partial || !Array.isArray(partial.findings)) return;
          const readyItems = partial.findings.filter(
            (item: any) =>
              item &&
              typeof item === 'object' &&
              typeof item.type === 'string' &&
              typeof item.label === 'string' &&
              item.label.trim().length > 1
          );
          if (readyItems.length === 0 || readyItems.length === lastPartialCount) return;

          lastPartialEmitAt = now;
          lastPartialCount = readyItems.length;
          const partialModality = normalizeModality(partial.modality || guessedModality, fileType);
          const partialDentition: 'permanent' | 'mixed' | 'deciduous' =
            partial.dentitionType === 'mixed' || partial.dentitionType === 'deciduous'
              ? partial.dentitionType
              : 'permanent';
          const pMidX = clampCoord(Number(partial.archGeometry?.midlineX) || stage1MidX);
          const pOccY = clampCoord(Number(partial.archGeometry?.occlusalPlaneY) || stage1OccY);

          const emitted = readyItems.map((rawF: any, idx: number) =>
            normalizeRawFindingRecord({
              f: rawF,
              idx,
              nowTs: streamTs,
              segmentedTeethCropped: stage1Teeth,
              segmentedToothByNum: stage1ToothByNum,
              claimedToothNumbers: new Set(),
              modality: partialModality,
              dentitionType: partialDentition,
              midX: pMidX,
              occY: pOccY,
              cropRect,
              isStl,
              effectiveModel,
              idPrefix: 'ai-stream',
            }).finding
          );
          onPartialFindings(emitted);
        } catch {
          // Ignore incomplete token states until next chunk
        }
      }
    : undefined;

  const clinicalPromise = generateContent(
    effectiveModel,
    [{ role: 'user', parts: clinicalParts }],
    {
      temperature: 0.1,
      maxOutputTokens: clinicalMaxTokens,
      mediaResolution: clinicalMediaResolution,
      responseMimeType: 'application/json',
      responseSchema: CLINICAL_EXAM_RESPONSE_SCHEMA,
      thinkingConfig: { thinkingBudget },
    },
    signal,
    handlePartialStreamText
  );

  const nervePromise =
    !isStl && fileType === 'dcm' && aiBase64
      ? traceInferiorAlveolarNerve(aiBase64, aiMimeType, effectiveModel, signal)
      : Promise.resolve(
          [] as { side: 'right' | 'left'; confidence: number; note: string; points: { x: number; y: number }[] }[]
        );

  const [clinicalRes, dcmNerveTraces] = await Promise.all([clinicalPromise, nervePromise]);
  throwIfAborted(signal);

  const rawText = clinicalRes.text || '';
  const jsonMatch = rawText.match(/\{[\s\S]*\}/);
  let parsed: any = null;
  if (jsonMatch) {
    try {
      parsed = JSON.parse(jsonMatch[0]);
    } catch {
      parsed = null;
    }
  }
  if (!parsed && rawText.includes('{')) {
    try {
      parsed = parsePartialJson(rawText.slice(rawText.indexOf('{')), Allow.ALL);
    } catch {
      parsed = null;
    }
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('A IA retornou uma resposta fora do formato JSON esperado.');
  }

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

  let midX = clampCoord(Number(parsed.archGeometry?.midlineX) || stage1MidX);
  let occY = clampCoord(Number(parsed.archGeometry?.occlusalPlaneY) || stage1OccY);
  if (midX < 320 || midX > 680) midX = stage1MidX;
  if (occY < 260 || occY > 740) occY = stage1OccY;
  // When Stage 1 already anchored permanent panoramic teeth for the Set-of-Mark image,
  // lock midlineX and occlusalPlaneY to Stage 1 so buildReconciledExamData never
  // shifts FDI numbering away from the exact badges Gemini just read.
  if (stage1Teeth.length >= 6 && modality === 'panoramica' && dentitionType === 'permanent') {
    midX = stage1MidX;
    occY = stage1OccY;
  }

  const initialRawSegments: RawSegmentationMask[] = stage1Segments;

  // Wait briefly if ONNX is almost done so fusion applies cleanly
  let onnxDetections: OnnxDentalDetection[] = [];
  if (shouldRunOnnx && dentitionType !== 'mixed') {
    if (!onnxSettled) {
      await Promise.race([onnxPromise, sleepWithAbort(250, signal)]);
    }
    if (onnxSettled) {
      const onnxRes = await onnxPromise;
      onnxDetections = onnxRes.detections;
    }
  }
  throwIfAborted(signal);

  const summary = parsed.summary || 'Análise visual concluída.';
  const briefChatReply =
    parsed.briefChatReply || `Identifiquei este arquivo como **${modalityLabel}**. ${summary}`;
  const rawFindings = Array.isArray(parsed.findings) ? parsed.findings : [];

  const reconciled = buildReconciledExamData({
    rawFindings,
    rawToothSegments: initialRawSegments,
    nerveTraces: dcmNerveTraces,
    onnxDetections,
    specialistConditions,
    radiopacitySignals: radiopacityAnalysis?.toothSignals,
    modality,
    dentitionType,
    clinicalSummary: summary,
    visibleTeeth,
    midX,
    occY,
    cropRect,
    isStl,
    effectiveModel,
  });

  let finalFindings = reconciled.findings;
  let finalDetectedTeeth = reconciled.detectedTeeth;
  let finalWasRefined = reconciled.wasRefined;
  let finalSummary = summary;
  let inlineZoomDone = false;

  const provisionalImplantCandidates: RadiographicFinding[] = [];
  if (
    !isStl &&
    modality === 'panoramica' &&
    stage1MedH >= 110 &&
    radiopacityAnalysis?.toothSignals?.length
  ) {
    const wideCandidates = radiopacityAnalysis.toothSignals
      .filter(
        (s) =>
          s.toothNumber % 10 > 2 &&
          s.rootMaterialProfile === 'wide_metallic' &&
          s.rootBrightWidthRatio >= 0.55 &&
          s.rootBrightVerticalCoverage >= 0.40 &&
          s.rootBrightVerticalCoverage <= 0.92
      )
      .sort((a, b) => b.rootBrightWidthRatio - a.rootBrightWidthRatio)
      .slice(0, 2);

    for (const s of wideCandidates) {
      const alreadyHasRootFinding = finalFindings.some(
        (f) => f.toothNumber === s.toothNumber && (f.type === 'implant' || f.type === 'endodontic')
      );
      if (alreadyHasRootFinding) continue;
      const dt = finalDetectedTeeth.find((t) => t.toothNumber === s.toothNumber);
      if (!dt) continue;
      const style = getFindingVisualStyle('implant', 'low');
      const structureName = `Dente ${s.toothNumber}`;
      const label = 'Suspeita de implante dentário (radiopacidade metálica)';
      const locationDesc = 'Bloco metálico largo detectado na região radicular para verificação em zoom.';
      provisionalImplantCandidates.push({
        id: `rad-implant-${s.toothNumber}`,
        toothNumber: s.toothNumber,
        structureName,
        type: 'implant',
        label,
        probability: 65,
        confidenceLabel: 'Triagem Radiopacidade',
        severity: 'low',
        locationDesc,
        verificationStatus: 'pending',
        source: 'gemini',
        patientFriendlyExplanation: buildPatientFriendlyExplanation({
          type: 'implant',
          toothNumber: s.toothNumber,
          structureName,
          label,
          severity: 'low',
          locationDesc,
        }),
        box2d: dt.box2d,
        suggestedTreatments: [],
        overlay: {
          type: 'polygon',
          points: box2dToPolygon(dt.box2d),
          strokeColor: style.strokeColor,
          fillColor: style.fillColor,
          strokeWidth: 2.5,
        },
      });
    }
  }

  // Run inline adversarial Zoom Crop verification for panoramic/FMX exams before returning
  if (
    !isStl &&
    dataUrl &&
    (modality === 'panoramica' || modality === 'radiodontica') &&
    (shouldRunBackgroundZoom(modality, finalFindings) || provisionalImplantCandidates.length > 0) &&
    !signal?.aborted
  ) {
    try {
      onProgress?.({
        stage: 'analyzing',
        label: 'Validando achados em alta ampliação (Zoom IA)...',
        stepIndex: 3,
        totalSteps: 3,
      });
      const zoomRes = await verifyFindingsWithZoomCrops(
        dataUrl,
        [...finalFindings, ...provisionalImplantCandidates],
        signal,
        radiopacityAnalysis?.toothSignals || []
      );
      if (zoomRes.verified && !signal?.aborted) {
        const verifiedFindings = zoomRes.findings.filter(
          (f) => !f.id.startsWith('rad-implant-') || f.confidenceLabel === 'Set-of-Mark + Zoom Clínico'
        );
        finalFindings = reconcileBiologicalConflicts(
          verifiedFindings,
          finalDetectedTeeth,
          radiopacityAnalysis?.toothSignals || []
        );
        finalDetectedTeeth = syncDetectedTeethWithFindings(
          finalDetectedTeeth,
          finalFindings,
          modality
        );
        finalWasRefined = true;
        inlineZoomDone = true;
      }
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) throw err;
      console.warn('Inline zoom verification skipped:', err);
    }
  }

  finalSummary = buildGroundedClinicalSummary({
    findings: finalFindings,
    detectedTeeth: finalDetectedTeeth,
    modalityLabel,
    originalSummary: summary,
  });
  const finalBriefChatReply =
    finalSummary !== summary
      ? `Identifiquei este arquivo como **${modalityLabel}**. ${finalSummary}`
      : briefChatReply;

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
    clinicalSummary: finalSummary,
    qaHistory: [],
    archGeometry: reconciled.remappedArch,
    detectedTeeth: finalDetectedTeeth,
    dentitionType,
    modelUsed: effectiveModel,
    wasRefined: finalWasRefined,
    cropBounds,
    fileHash: fileHash || undefined,
    onnxDetectionsCount: onnxDetections.length,
  };

  if (cacheKey) {
    void setCachedExamAnalysis(cacheKey, { exam, briefChatReply: finalBriefChatReply });
  }

  onProgress?.({
    stage: 'done',
    label: 'Análise concluída',
    stepIndex: 3,
    totalSteps: 3,
  });

  // Non-blocking background refinement: fallback box pass only if Stage 1 yielded nothing, plus CBCT nerve or remaining zoom
  const needsLateBoxes =
    !isStl &&
    SEGMENTABLE_MODALITIES.has(modality) &&
    initialRawSegments.length === 0 &&
    Boolean(aiBase64);
  const needsLateNerve = !isStl && fileType !== 'dcm' && modality === 'tomografia' && Boolean(aiBase64);
  const needsZoom =
    !inlineZoomDone &&
    !isStl &&
    Boolean(dataUrl) &&
    shouldRunBackgroundZoom(modality, finalFindings);

  let backgroundRefinement: Promise<RadiographicExam | null> | undefined;
  if ((needsLateBoxes || needsLateNerve || needsZoom) && !signal?.aborted) {
    backgroundRefinement = (async () => {
      try {
        let changed = false;
        let workingExam = exam;

        if (needsLateBoxes || needsLateNerve) {
          const [lateSegments, lateNerves] = await Promise.all([
            needsLateBoxes
              ? segmentTeethForExam({
                  modality,
                  segBase64: aiBase64,
                  highResSegBase64: aiBase64,
                  boxesBase64: aiBase64,
                  mimeType: aiMimeType,
                  croppedDataUrl,
                  archBox2d: parsed.archGeometry?.archBox2d,
                  midlineX: midX,
                  visibleTeeth,
                  mode: 'fast_boxes',
                  signal,
                }).catch(() => [] as RawSegmentationMask[])
              : Promise.resolve([] as RawSegmentationMask[]),
            needsLateNerve
              ? traceInferiorAlveolarNerve(aiBase64, aiMimeType, effectiveModel, signal)
              : Promise.resolve(
                  [] as { side: 'right' | 'left'; confidence: number; note: string; points: { x: number; y: number }[] }[]
                ),
          ]);

          if (!signal?.aborted && (lateSegments.length > 0 || lateNerves.length > 0)) {
            const lateReconciled = buildReconciledExamData({
              rawFindings,
              rawToothSegments: lateSegments,
              nerveTraces: [...dcmNerveTraces, ...lateNerves],
              onnxDetections,
              radiopacitySignals: radiopacityAnalysis?.toothSignals,
              modality,
              dentitionType,
              clinicalSummary: summary,
              visibleTeeth,
              midX,
              occY,
              cropRect,
              isStl,
              effectiveModel,
            });
            workingExam = {
              ...workingExam,
              findings: lateReconciled.findings,
              findingsCount: lateReconciled.findings.length,
              criticalAlertsCount: lateReconciled.findings.filter((f) => f.severity === 'critical').length,
              detectedTeeth: lateReconciled.detectedTeeth,
              archGeometry: lateReconciled.remappedArch,
              wasRefined: lateReconciled.wasRefined || workingExam.wasRefined,
            };
            changed = true;
          }
        }

        if (!signal?.aborted && dataUrl && (needsLateBoxes || !inlineZoomDone) && shouldRunBackgroundZoom(modality, workingExam.findings)) {
          // Serialize/throttle background zoom to protect free-tier RPM limits
          await sleepWithAbort(350, signal);
          if (!signal?.aborted) {
            onProgress?.({
              stage: 'zoom_background',
              label: 'Refinando achados críticos em alta ampliação...',
              stepIndex: 3,
              totalSteps: 3,
            });
            const zoomRes = await verifyFindingsWithZoomCrops(
              dataUrl,
              workingExam.findings,
              signal,
              radiopacityAnalysis?.toothSignals || []
            );
            if (zoomRes.verified && !signal?.aborted) {
              const reconciledZoomFindings = reconcileBiologicalConflicts(
                zoomRes.findings,
                workingExam.detectedTeeth || [],
                radiopacityAnalysis?.toothSignals || []
              );
              const refinedTeeth = syncDetectedTeethWithFindings(
                workingExam.detectedTeeth || [],
                reconciledZoomFindings,
                workingExam.modality
              );
              const groundedSummary = buildGroundedClinicalSummary({
                findings: reconciledZoomFindings,
                detectedTeeth: refinedTeeth,
                modalityLabel: workingExam.modalityLabel,
                originalSummary: workingExam.clinicalSummary,
              });
              workingExam = {
                ...workingExam,
                findings: reconciledZoomFindings,
                findingsCount: reconciledZoomFindings.length,
                criticalAlertsCount: reconciledZoomFindings.filter((f) => f.severity === 'critical').length,
                detectedTeeth: refinedTeeth,
                clinicalSummary: groundedSummary,
                wasRefined: true,
              };
              changed = true;
            }
          }
        }

        if (!changed || signal?.aborted) return null;
        if (cacheKey) {
          void updateCachedExam(cacheKey, workingExam, finalBriefChatReply);
        }
        return workingExam;
      } catch (err) {
        if (!isAbortError(err)) {
          console.warn('Background refinement skipped:', err);
        }
        return null;
      }
    })();
  }

  return {
    exam,
    briefChatReply: finalBriefChatReply,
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
        'implant',
        'pontic',
        'tooth_germ',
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
}): Promise<{ exam: RadiographicExam; masksCount: number; refined: boolean }> {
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

  const cropped = await detectAndCropLetterbox(sourceDataUrl, exam.imageBase64 || '', 1536, 0.88);
  throwIfAborted(signal);

  const uncroppedMidX = exam.archGeometry?.midlineX ?? 500;
  const uncroppedOccY = exam.archGeometry?.occlusalPlaneY ?? 500;
  const midX = clampCoord(
    ((uncroppedMidX / 1000 - cropped.cropRect.x) / Math.max(0.05, cropped.cropRect.w)) * 1000
  );
  const occY = clampCoord(
    ((uncroppedOccY / 1000 - cropped.cropRect.y) / Math.max(0.05, cropped.cropRect.h)) * 1000
  );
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

  if (rawMasks.length === 0) {
    throw new Error('Não foi possível segmentar contornos anatômicos neste exame. Tente novamente em instantes.');
  }

  const aligned = assignFdiWithMissingInfo(
    rawMasks,
    {
      midlineX: midX,
      occlusalPlaneY: occY,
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

  return { exam: updatedExam, masksCount, refined: masksCount > 0 };
}

const QUADRANT_DEEP_SCAN_SCHEMA = {
  type: 'OBJECT',
  properties: {
    findings: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          toothNumber: {
            type: 'INTEGER',
            description:
              'Número FDI inteiro do dente envolvido (11..48 ou 51..85); use 0 apenas para estruturas anatômicas sem dente específico',
          },
          structureName: { type: 'STRING' },
          type: {
            type: 'STRING',
            enum: [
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
          box_2d: { type: 'ARRAY', items: { type: 'INTEGER' } },
          lesion_box_2d: { type: 'ARRAY', items: { type: 'INTEGER' } },
          treatments: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                title: { type: 'STRING' },
                description: { type: 'STRING' },
                value: { type: 'NUMBER' },
                urgency: { type: 'STRING', enum: ['preventivo', 'urgente', 'eletivo'] },
              },
              required: ['title', 'description', 'value', 'urgency'],
            },
          },
        },
        required: ['structureName', 'type', 'label', 'probability', 'severity', 'locationDesc'],
      },
    },
  },
  required: ['findings'],
};

function remapBoxFromAffine(
  box2d: [number, number, number, number],
  affine: QuadrantCropTile['affine']
): [number, number, number, number] {
  const y1 = clampCoord(affine.y0 + (box2d[0] / 1000) * affine.h);
  const x1 = clampCoord(affine.x0 + (box2d[1] / 1000) * affine.w);
  const y2 = clampCoord(affine.y0 + (box2d[2] / 1000) * affine.h);
  const x2 = clampCoord(affine.x0 + (box2d[3] / 1000) * affine.w);
  return [Math.min(y1, y2), Math.min(x1, x2), Math.max(y1, y2), Math.max(x1, x2)];
}

/**
 * "Lupa IA 4 Quadrantes": inspects Q1–Q4 at MEDIA_RESOLUTION_HIGH (concurrency 2),
 * remaps quadrant detections back to full-image 0..1000 space, and deduplicates via IoU.
 */
export async function runQuadrantDeepScanAI(
  exam: RadiographicExam,
  opts?: {
    model?: string;
    signal?: AbortSignal;
    onQuadrantProgress?: (doneCount: number, totalCount: number, quadrantId: QuadrantCropTile['id']) => void;
  }
): Promise<{ exam: RadiographicExam; addedFindings: RadiographicFinding[]; scannedQuadrants: number }> {
  const signal = opts?.signal;
  throwIfAborted(signal);

  const sourceDataUrl =
    exam.imageUrl?.startsWith('data:image/')
      ? exam.imageUrl
      : exam.imageBase64
        ? `data:image/jpeg;base64,${exam.imageBase64}`
        : '';

  if (exam.isStl || !sourceDataUrl) {
    throw new Error('Lupa IA 4 Quadrantes disponível apenas para exames de imagem 2D.');
  }

  const tiles = await generateQuadrantCrops(sourceDataUrl, exam.cropBounds);
  if (tiles.length === 0) {
    throw new Error('Não foi possível gerar os recortes de alta resolução dos quadrantes.');
  }

  const effectiveModel = resolveVisualModel(opts?.model || exam.modelUsed);
  const nowTs = Date.now();
  const rawCollected: { tile: QuadrantCropTile; item: any }[] = [];
  let completed = 0;

  const inspectTile = async (tile: QuadrantCropTile) => {
    throwIfAborted(signal);
    const dentHint =
      exam.dentitionType === 'mixed'
        ? 'Dentição mista pediátrica: distinga dentes decíduos (51–85) de germes permanentes ("tooth_germ").'
        : 'Distinga implantes de titânio ("implant"), pônticos ("pontic"), tratamentos endodônticos ("endodontic") e restaurações ("restoration").';
    const prompt = `Inspeção focal em ALTA RESOLUÇÃO do quadrante ${tile.label}.
Procure com rigor: cáries interproximais sutis em esmalte/dentina, lesões periapicais incipientes, perda óssea alveolar, falhas endodônticas, dentes inclusos, implantes e germes dentários.
${dentHint}
Regras:
- Ignore sobreposições anatômicas normais (burnout cervical, espaço aéreo).
- Retorne "box_2d" [ymin, xmin, ymax, xmax] (0..1000 neste recorte) justo ao dente/achado e "lesion_box_2d" para lesões focais.`;

    try {
      const res = await generateContent(
        effectiveModel,
        [
          {
            role: 'user',
            parts: [
              { inlineData: { mimeType: tile.mimeType, data: tile.base64 } },
              { text: prompt },
            ],
          },
        ],
        {
          temperature: 0.1,
          maxOutputTokens: 3072,
          mediaResolution: 'MEDIA_RESOLUTION_HIGH',
          responseMimeType: 'application/json',
          responseSchema: QUADRANT_DEEP_SCAN_SCHEMA,
          thinkingConfig: { thinkingBudget: 0 },
        },
        signal
      );

      const text = res.text || '';
      const match = text.match(/\{[\s\S]*\}/);
      let parsed: any = null;
      if (match) {
        try {
          parsed = JSON.parse(match[0]);
        } catch {
          parsed = null;
        }
      }
      if (!parsed && text.includes('{')) {
        try {
          parsed = parsePartialJson(text.slice(text.indexOf('{')), Allow.ALL);
        } catch {
          parsed = null;
        }
      }
      if (parsed && Array.isArray(parsed.findings)) {
        for (const item of parsed.findings) {
          rawCollected.push({ tile, item });
        }
      }
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) throw err;
      console.warn(`Quadrant deep scan failed on ${tile.id}:`, err);
    } finally {
      completed++;
      opts?.onQuadrantProgress?.(completed, tiles.length, tile.id);
    }
  };

  // Run in batches of concurrency 2
  for (let i = 0; i < tiles.length; i += 2) {
    throwIfAborted(signal);
    const batch = tiles.slice(i, i + 2);
    await Promise.all(batch.map((t) => inspectTile(t)));
    if (i + 2 < tiles.length) {
      await sleepWithAbort(150, signal);
    }
  }

  const mergedFindings = exam.findings.map((f) => ({ ...f }));
  const addedFindings: RadiographicFinding[] = [];

  for (let idx = 0; idx < rawCollected.length; idx++) {
    const { tile, item } = rawCollected[idx];
    const label = String(item?.label || '').trim();
    if (!label) continue;
    const locationDesc = String(item?.locationDesc || '').trim();
    const findingType = normalizeFindingType(item?.type, label, locationDesc);
    if (findingType === 'healthy') continue;

    const rawBox = parseBox2d(item?.box_2d);
    if (!rawBox) continue;
    const fullBox = remapBoxFromAffine(rawBox, tile.affine);
    const rawLesion = parseBox2d(item?.lesion_box_2d);
    const fullLesion = rawLesion ? remapBoxFromAffine(rawLesion, tile.affine) : undefined;

    let toothNumber = normalizeToothNumber(item?.toothNumber);
    if (!toothNumber && exam.detectedTeeth && exam.detectedTeeth.length > 0) {
      let bestDt: DetectedTooth | undefined;
      let bestIou = 0;
      for (const dt of exam.detectedTeeth) {
        const iou = boxIoU(fullBox, dt.box2d);
        if (iou > bestIou) {
          bestIou = iou;
          bestDt = dt;
        }
      }
      if (bestDt && bestIou >= 0.25) toothNumber = bestDt.toothNumber;
    }

    let prob = Number(item?.probability);
    if (!Number.isFinite(prob) || prob <= 0) prob = 84;
    else if (prob <= 1) prob *= 100;
    prob = Math.max(1, Math.min(100, Math.round(prob)));

    const severity: RadiographicFinding['severity'] =
      item?.severity === 'low' ||
      item?.severity === 'moderate' ||
      item?.severity === 'high' ||
      item?.severity === 'critical'
        ? item.severity
        : 'moderate';
    const style = getFindingVisualStyle(findingType, severity);

    const duplicate = mergedFindings.find((existing) => {
      if (existing.type !== findingType) return false;
      if (existing.box2d && boxIoU(existing.box2d, fullBox) >= 0.35) return true;
      if (toothNumber && existing.toothNumber === toothNumber) return true;
      return false;
    });

    if (duplicate) {
      if (prob > duplicate.probability) duplicate.probability = prob;
      if (!duplicate.lesionOverlay && fullLesion) {
        duplicate.lesionOverlay = {
          type: 'ellipse',
          box2d: fullLesion,
          strokeColor: style.strokeColor,
          fillColor: style.fillColor,
        };
      }
      continue;
    }

    const structureName =
      toothNumber && findingType !== 'anatomical'
        ? `Dente ${toothNumber}`
        : String(item?.structureName || (toothNumber ? `Dente ${toothNumber}` : `Achado ${tile.id}`));

    const newFinding: RadiographicFinding = {
      id: `ai-qscan-${nowTs}-${idx}`,
      toothNumber,
      structureName,
      type: findingType,
      label,
      probability: prob,
      confidenceLabel: 'Lupa IA 4 Quadrantes',
      severity,
      locationDesc: locationDesc || `Identificado em alta resolução (${tile.id}).`,
      anatomicalProximityAlert: item?.proximityAlert || undefined,
      verificationStatus: 'pending',
      source: 'quadrant_zoom',
      patientFriendlyExplanation: buildPatientFriendlyExplanation({
        type: findingType,
        toothNumber,
        structureName,
        label,
        severity,
        locationDesc,
      }),
      box2d: fullBox,
      suggestedTreatments: Array.isArray(item?.treatments)
        ? item.treatments.map((t: any, tidx: number) => ({
            id: `treat-q-${nowTs}-${idx}-${tidx}`,
            title: t?.title || 'Avaliação Clínica',
            description: t?.description || '',
            tooth: toothNumber,
            estimatedValue: Number(t?.value) || 0,
            urgency: t?.urgency || 'eletivo',
          }))
        : [],
      lesionOverlay: fullLesion
        ? {
            type: 'ellipse',
            box2d: fullLesion,
            strokeColor: style.strokeColor,
            fillColor: style.fillColor,
          }
        : undefined,
      overlay: {
        type: 'polygon',
        points: box2dToPolygon(fullBox),
        strokeColor: style.strokeColor,
        fillColor: style.fillColor,
        strokeWidth: 2.5,
      },
    };

    mergedFindings.push(newFinding);
    addedFindings.push(newFinding);
  }

  const updatedTeeth = syncDetectedTeethWithFindings(
    exam.detectedTeeth || [],
    mergedFindings,
    exam.modality
  );

  const updatedExam: RadiographicExam = {
    ...exam,
    findings: mergedFindings,
    findingsCount: mergedFindings.length,
    criticalAlertsCount: mergedFindings.filter((f) => f.severity === 'critical').length,
    detectedTeeth: updatedTeeth,
    quadrantScanDone: true,
    wasRefined: true,
  };

  return {
    exam: updatedExam,
    addedFindings,
    scannedQuadrants: tiles.length,
  };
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
