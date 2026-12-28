import test from 'node:test';
import assert from 'node:assert/strict';
import type { LetterboxCropResult } from '../utils/aiFileUtils';
import {
  applyClaheToRgba,
  detectLetterboxBounds,
} from '../utils/imageProcessingCore';
import {
  clearExamAnalysisCache,
  computeExamCacheKey,
  computeFileSha256,
  getCachedExamAnalysis,
  MAX_ENTRIES,
  setCachedExamAnalysis,
  updateCachedExam,
} from '../utils/examAnalysisCache';
import { alignQuadrantFdiDP } from '../utils/fdiAlignment';
import { analyzeDentalArchRadiopacity } from '../utils/radiopacityAnalyzer';
import {
  assignFdiWithMissingInfo,
  buildGroundedClinicalSummary,
  buildPatientFriendlyExplanation,
  computeBoxIoMin,
  deduplicateSegments,
  enforceFindingAnatomicalGeometry,
  estimateAnteriorMidlineX,
  filterAnatomicalOutliers,
  fuseSpecialistConditionsWithFindings,
  getFindingVisualStyle,
  normalizeFindingType,
  parseSegmentationResponse,
  reconcileBiologicalConflicts,
  resolveVisualModel,
  shouldRunBackgroundZoom,
} from './visualDiagnosticCore';
import { parseSpecialistAnalysisPayload } from './specialistDentalSegmentation';
import type { RadiographicExam, RadiographicFinding } from '../data/radiologyMockData';

function makeFinding(overrides: Partial<RadiographicFinding>): RadiographicFinding {
  return {
    id: 'f-1',
    toothNumber: 36,
    structureName: 'Dente 36',
    type: 'caries',
    label: 'Cárie oclusal',
    probability: 92,
    severity: 'moderate',
    locationDesc: 'Face oclusal',
    box2d: [400, 400, 600, 500],
    suggestedTreatments: [],
    overlay: {
      type: 'polygon',
      strokeColor: '#ec4899',
      fillColor: 'rgba(236, 72, 153, 0.24)',
    },
    ...overrides,
  };
}

function makeExam(id = 'exam-1'): RadiographicExam {
  return {
    id,
    patientId: 'pat-1',
    patientName: 'Paciente Teste',
    date: '08/12/2026',
    title: 'Panorâmica Teste',
    modality: 'panoramica',
    modalityLabel: 'Panorâmica Digital',
    imageUrl: 'data:image/jpeg;base64,AAAA',
    imageBase64: 'AAAA',
    isAiAnalyzed: true,
    findingsCount: 1,
    criticalAlertsCount: 0,
    findings: [makeFinding({})],
    clinicalSummary: 'Resumo teste',
    qaHistory: [],
  };
}

test('detectLetterboxBounds crops uniform dark borders and preserves full frame when no border exists', () => {
  const w = 120;
  const h = 100;
  const pixels = new Uint8ClampedArray(w * h * 4);

  // Fill entire frame with mid-gray dental content (lum ~ 130)
  for (let i = 0; i < w * h; i++) {
    pixels[i * 4] = 130;
    pixels[i * 4 + 1] = 130;
    pixels[i * 4 + 2] = 130;
    pixels[i * 4 + 3] = 255;
  }

  const noCrop = detectLetterboxBounds(pixels, w, h);
  assert.equal(noCrop.wasCropped, false);
  assert.equal(noCrop.left, 0);
  assert.equal(noCrop.right, w - 1);

  // Add thick black letterbox bars (top 20px, bottom 20px, left 15px, right 15px)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (y < 20 || y >= h - 20 || x < 15 || x >= w - 15) {
        const idx = (y * w + x) * 4;
        pixels[idx] = 5;
        pixels[idx + 1] = 5;
        pixels[idx + 2] = 5;
      }
    }
  }

  const cropped = detectLetterboxBounds(pixels, w, h);
  assert.equal(cropped.wasCropped, true);
  assert.ok(cropped.top >= 18 && cropped.top <= 21);
  assert.ok(cropped.bottom <= h - 19);
  assert.ok(cropped.left >= 13 && cropped.left <= 16);
  assert.ok(cropped.right <= w - 14);
});

test('applyClaheToRgba enhances contrast safely within 0..255 with no NaNs', () => {
  const w = 32;
  const h = 32;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const v = 90 + ((x + y) % 40);
      data[idx] = v;
      data[idx + 1] = v;
      data[idx + 2] = v;
      data[idx + 3] = 255;
    }
  }

  applyClaheToRgba(data, w, h, 4, 2.0, 0.7);

  let minVal = 255;
  let maxVal = 0;
  for (let i = 0; i < w * h; i++) {
    const r = data[i * 4];
    assert.ok(Number.isFinite(r) && r >= 0 && r <= 255);
    if (r < minVal) minVal = r;
    if (r > maxVal) maxVal = r;
  }
  assert.ok(maxVal - minVal > 40, 'CLAHE should expand local dynamic range');
});

test('examAnalysisCache computes deterministic keys, strips heavy image fields, updates, and evicts LRU', async () => {
  await clearExamAnalysisCache();

  const k1 = await computeExamCacheKey({
    imageSignature: 'IMG_BYTES_ABC',
    model: 'tier:balanced',
    userQuestion: '  Avaliar 36 ',
    fileType: 'image',
  });
  const k2 = await computeExamCacheKey({
    imageSignature: 'IMG_BYTES_ABC',
    model: 'tier:balanced',
    userQuestion: 'avaliar 36',
    fileType: 'image',
  });
  const k3 = await computeExamCacheKey({
    imageSignature: 'IMG_BYTES_XYZ',
    model: 'tier:balanced',
    userQuestion: 'avaliar 36',
    fileType: 'image',
  });

  assert.equal(k1, k2);
  assert.notEqual(k1, k3);

  const exam = makeExam('exam-cache-1');
  await setCachedExamAnalysis(k1, { exam, briefChatReply: 'Resumo chat' });

  const hit = await getCachedExamAnalysis(k1);
  assert.ok(hit);
  assert.equal(hit.briefChatReply, 'Resumo chat');
  assert.equal((hit.exam as any).imageUrl, undefined);
  assert.equal((hit.exam as any).imageBase64, undefined);
  assert.equal(hit.exam.findings.length, 1);

  const updatedExam: RadiographicExam = {
    ...exam,
    findings: [makeFinding({}), makeFinding({ id: 'f-2', toothNumber: 46 })],
    findingsCount: 2,
    wasRefined: true,
  };
  await updateCachedExam(k1, updatedExam);
  const hitAfterUpdate = await getCachedExamAnalysis(k1);
  assert.equal(hitAfterUpdate?.exam.findingsCount, 2);
  assert.equal(hitAfterUpdate?.exam.wasRefined, true);

  // Fill beyond MAX_ENTRIES and verify LRU eviction
  for (let i = 0; i < MAX_ENTRIES + 5; i++) {
    const key = await computeExamCacheKey({
      imageSignature: `IMG_${i}`,
      model: 'tier:balanced',
      fileType: 'image',
    });
    await setCachedExamAnalysis(key, {
      exam: makeExam(`exam-${i}`),
      briefChatReply: `Reply ${i}`,
    });
  }

  const evictedFirst = await getCachedExamAnalysis(k1);
  assert.equal(evictedFirst, null);

  await clearExamAnalysisCache();
});

test('shouldRunBackgroundZoom triggers on high-impact or <85% findings on panoramic/FMX, skipping low-risk high-conf restorations', () => {
  const highConfRestoration = [
    makeFinding({ type: 'restoration', severity: 'low', probability: 94 }),
  ];
  assert.equal(shouldRunBackgroundZoom('panoramica', highConfRestoration), false);

  const highConfImplant = [
    makeFinding({ type: 'implant', severity: 'moderate', probability: 92 }),
  ];
  assert.equal(shouldRunBackgroundZoom('panoramica', highConfImplant), true);

  const highConfEndo = [
    makeFinding({ type: 'endodontic', severity: 'low', probability: 95 }),
  ];
  assert.equal(shouldRunBackgroundZoom('panoramica', highConfEndo), true);

  const periapicalCritical = [makeFinding({ severity: 'critical', probability: 95 })];
  assert.equal(shouldRunBackgroundZoom('periapical', periapicalCritical), false);

  const panoCritical = [makeFinding({ severity: 'critical', probability: 95 })];
  assert.equal(shouldRunBackgroundZoom('panoramica', panoCritical), true);

  const fmxUncertain = [makeFinding({ type: 'restoration', severity: 'low', probability: 78 })];
  assert.equal(shouldRunBackgroundZoom('radiodontica', fmxUncertain), true);

  const anatomicalOnly = [
    makeFinding({ type: 'anatomical', severity: 'critical', probability: 60 }),
  ];
  assert.equal(shouldRunBackgroundZoom('panoramica', anatomicalOnly), false);
});

test('parseSegmentationResponse, resolveVisualModel, and assignFdiWithMissingInfo work as expected', () => {
  const parsed = parseSegmentationResponse(
    '```json\n[{"box_2d":[100,200,300,260],"label":"upper tooth 11","toothNumber":11}]\n```'
  );
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].toothNumber, 11);
  assert.deepEqual(parsed[0].box2d, [100, 200, 300, 260]);

  assert.equal(resolveVisualModel('auto', 'diagnóstico diferencial de lesão cística'), 'tier:pro');
  assert.equal(resolveVisualModel('auto', 'verifique este exame'), 'tier:balanced');

  const aligned = assignFdiWithMissingInfo(
    [
      { box2d: [200, 440, 420, 490], label: 'upper tooth 11', toothNumber: 11 },
      { box2d: [200, 510, 420, 560], label: 'upper tooth 21', toothNumber: 21 },
    ],
    { midlineX: 500, occlusalPlaneY: 500 },
    'permanent',
    'panoramica'
  );
  assert.equal(aligned.teeth.length, 2);
  assert.deepEqual(
    aligned.teeth.map((t) => t.toothNumber),
    [11, 21]
  );

  // Compile-time check that LetterboxCropResult includes width & height for aspect ratio detection
  const sampleCrop: LetterboxCropResult = {
    base64: 'AA==',
    segBase64: 'AA==',
    highResSegBase64: 'AA==',
    triageBase64: 'AA==',
    boxesBase64: 'AA==',
    mimeType: 'image/webp',
    dataUrl: 'data:image/webp;base64,AA==',
    cropRect: { x: 0, y: 0, w: 1, h: 1 },
    wasCropped: false,
    width: 1024,
    height: 587,
  };
  assert.ok(sampleCrop.width / sampleCrop.height >= 1.45);
});

test('implant, pontic, and tooth_germ types normalize cleanly with distinct styles and patient explanations', () => {
  assert.equal(normalizeFindingType('implant', 'Implante osseointegrado'), 'implant');
  assert.equal(normalizeFindingType('restoration', 'Implante de titânio região 42'), 'implant');
  assert.equal(normalizeFindingType('restoration', 'Pôntico fixo 46'), 'pontic');
  assert.equal(normalizeFindingType('impacted', 'Germe dentário permanente 35'), 'tooth_germ');
  assert.equal(normalizeFindingType('endodontic', 'Pino intrarradicular e canal obturado'), 'endodontic');

  assert.equal(getFindingVisualStyle('implant').shortTag, 'IMPL');
  assert.equal(getFindingVisualStyle('pontic').shortTag, 'PONT');
  assert.equal(getFindingVisualStyle('tooth_germ').shortTag, 'GERM');

  const exp = buildPatientFriendlyExplanation({
    type: 'tooth_germ',
    toothNumber: 35,
    structureName: 'Dente 35',
    label: 'Germe dentário',
    severity: 'low',
    locationDesc: 'Intraósseo em formação',
  });
  assert.match(exp, /formação/i);
});

test('alignQuadrantFdiDP runs full 8-tooth quadrant DP and clamps negative edge gaps', () => {
  const candidates = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({
    box2d: [200, 490 - i * 52, 420, 520 - i * 52] as [number, number, number, number],
    aiToothNumber: 11 + i,
  }));
  // Make slot 8 overlap slot 7 heavily (negative gap)
  candidates[7].box2d = [220, 145, 430, 195];

  const aligned = alignQuadrantFdiDP(candidates, 1, 500, 400, 40);
  assert.equal(aligned.assignments.length, 8);
  assert.deepEqual(
    aligned.assignments.map((a) => a.toothNumber),
    [11, 12, 13, 14, 15, 16, 17, 18]
  );
});

test('assignFdiWithMissingInfo supports >8 mixed-dentition teeth per quadrant (deciduous 51-85 + germs)', () => {
  // 10 boxes in Q1: 5 deciduous (51..55) + 5 permanent/germs (11..16)
  const segments = [
    { box2d: [310, 460, 430, 495] as [number, number, number, number], label: 'upper deciduous 51', toothNumber: 51 },
    { box2d: [310, 420, 430, 455] as [number, number, number, number], label: 'upper deciduous 52', toothNumber: 52 },
    { box2d: [310, 380, 430, 415] as [number, number, number, number], label: 'upper deciduous 53', toothNumber: 53 },
    { box2d: [310, 330, 430, 375] as [number, number, number, number], label: 'upper deciduous 54', toothNumber: 54 },
    { box2d: [310, 280, 430, 325] as [number, number, number, number], label: 'upper deciduous 55', toothNumber: 55 },
    { box2d: [180, 455, 295, 495] as [number, number, number, number], label: 'upper tooth germ 11' },
    { box2d: [180, 415, 295, 450] as [number, number, number, number], label: 'upper tooth germ 12' },
    { box2d: [160, 375, 285, 410] as [number, number, number, number], label: 'upper tooth germ 13' },
    { box2d: [180, 325, 295, 370] as [number, number, number, number], label: 'upper tooth germ 14' },
    { box2d: [290, 220, 430, 275] as [number, number, number, number], label: 'upper tooth 16', toothNumber: 16 },
  ];

  const mixed = assignFdiWithMissingInfo(
    segments,
    { midlineX: 500, occlusalPlaneY: 460 },
    'mixed',
    'panoramica'
  );
  assert.equal(mixed.teeth.length, 10, 'All 10 mixed-dentition teeth in Q1 must be retained');
  assert.ok(mixed.teeth.some((t) => t.toothNumber === 55));
  assert.ok(mixed.teeth.some((t) => t.toothNumber === 16));
});

test('computeExamCacheKey separates different patientContext values and computeFileSha256 is deterministic', async () => {
  const kA = await computeExamCacheKey({
    imageSignature: 'SAME_IMG',
    model: 'tier:balanced',
    patientContext: 'Paciente pediátrico 6 anos',
    fileType: 'image',
  });
  const kB = await computeExamCacheKey({
    imageSignature: 'SAME_IMG',
    model: 'tier:balanced',
    patientContext: 'Adulto 45 anos implantes',
    fileType: 'image',
  });
  assert.notEqual(kA, kB);

  const h1 = await computeFileSha256('data:image/jpeg;base64,QUJDREVGRw==');
  const h2 = await computeFileSha256('QUJDREVGRw==');
  assert.equal(h1, h2);
  assert.equal(h1.length, 64);
});

test('assignFdiWithMissingInfo couples shifted upper midline to anchored lower arch midline', () => {
  // Construct symmetric lower arch centered at x=500 (41 at 475, 31 at 525)
  const lower = [
    ...[41, 42, 43, 44, 45, 46, 47, 48].map((num, idx) => ({
      box2d: [530, 460 - idx * 45, 760, 490 - idx * 45] as [number, number, number, number],
      label: `lower tooth ${num}`,
      toothNumber: num,
    })),
    ...[31, 32, 33, 34, 35, 36, 37, 38].map((num, idx) => ({
      box2d: [530, 510 + idx * 45, 760, 540 + idx * 45] as [number, number, number, number],
      label: `lower tooth ${num}`,
      toothNumber: num,
    })),
  ];

  // Upper arch with mislabeled central incisors shifted left (11/21 midpoint at 420 -> >65 off 500)
  const upper = [
    ...[11, 12, 13, 14, 15, 16, 17, 18].map((num, idx) => ({
      box2d: [220, 460 - idx * 45, 450, 490 - idx * 45] as [number, number, number, number],
      label: `upper tooth`,
      toothNumber: num === 11 ? 12 : num === 12 ? 13 : num,
    })),
    ...[21, 22, 23, 24, 25, 26, 27, 28].map((num, idx) => ({
      box2d: [220, 510 + idx * 45, 450, 540 + idx * 45] as [number, number, number, number],
      label: `upper tooth`,
      toothNumber: num === 21 ? 11 : num === 22 ? 21 : num,
    })),
  ];

  // Simulate upper midpoint pulled left by mislabeled raw 11 & 21 (~450 -> rejected by <=65 or coupled to lower 500)
  upper[8].box2d = [220, 415, 450, 445]; // mislabeled 11 far left
  const res = assignFdiWithMissingInfo(
    [...upper, ...lower],
    { midlineX: 500, occlusalPlaneY: 490 },
    'permanent',
    'panoramica'
  );

  // Tooth physically centered at x=475 must remain Q1 (11), never pushed into Q2
  const tooth11 = res.teeth.find((t) => t.toothNumber === 11);
  assert.ok(tooth11, 'Expected tooth 11 to be assigned');
  assert.ok((tooth11.box2d[1] + tooth11.box2d[3]) / 2 <= 505);
});

test('filterAnatomicalOutliers strips orbital boxes while preserving dental arch teeth', () => {
  const segments = [
    { box2d: [130, 160, 220, 230] as [number, number, number, number], label: 'upper tooth 18', toothNumber: 18 },
    { box2d: [120, 770, 210, 840] as [number, number, number, number], label: 'upper tooth 28', toothNumber: 28 },
    { box2d: [280, 320, 440, 370] as [number, number, number, number], label: 'upper tooth 15', toothNumber: 15 },
    { box2d: [280, 380, 440, 430] as [number, number, number, number], label: 'upper tooth 14', toothNumber: 14 },
    { box2d: [280, 570, 440, 620] as [number, number, number, number], label: 'upper tooth 24', toothNumber: 24 },
    { box2d: [530, 320, 740, 380] as [number, number, number, number], label: 'lower tooth 46', toothNumber: 46 },
  ];

  const clean = filterAnatomicalOutliers(segments, 'panoramica', 490);
  assert.equal(clean.length, 4);
  assert.equal(clean.some((s) => s.toothNumber === 18 || s.toothNumber === 28), false);
});

test('enforceFindingAnatomicalGeometry re-anchors orbit-drifted 18 and snaps mesial 48 onto distal 48 anchor', () => {
  const detectedTeeth = [
    { toothNumber: 18, box2d: [290, 120, 430, 175] as [number, number, number, number], status: 'impacted' as const },
    { toothNumber: 16, box2d: [280, 220, 440, 280] as [number, number, number, number], status: 'healthy' as const },
    { toothNumber: 26, box2d: [280, 720, 440, 780] as [number, number, number, number], status: 'healthy' as const },
    { toothNumber: 46, box2d: [540, 240, 760, 310] as [number, number, number, number], status: 'healthy' as const },
    { toothNumber: 48, box2d: [560, 100, 740, 175] as [number, number, number, number], status: 'impacted' as const },
  ];

  const findings = [
    makeFinding({
      id: 'f-18',
      toothNumber: 18,
      type: 'impacted',
      box2d: [110, 140, 200, 210], // drifted inside right eye orbit
    }),
    makeFinding({
      id: 'f-48',
      toothNumber: 48,
      type: 'impacted',
      box2d: [545, 242, 755, 308], // mistakenly placed on tooth 46 while real 48 sits distally at x=100..175
    }),
  ];

  const corrected = enforceFindingAnatomicalGeometry({
    findings,
    detectedTeeth,
    modality: 'panoramica',
    dentitionType: 'permanent',
    midX: 500,
    occY: 490,
  });

  assert.deepEqual(corrected[0].box2d, [290, 120, 430, 175]);
  assert.deepEqual(corrected[1].box2d, [560, 100, 740, 175]);
});

test('deduplicateSegments rejects flat pancake strips and stacked horizontal slices in panoramic mode', () => {
  const deduped = deduplicateSegments(
    [
      // Flat pancake strip (w=180, h=22 -> ratio > 8)
      { box2d: [600, 760, 622, 940], label: 'lower tooth 31', toothNumber: 31 },
      // Stacked overlapping slices on same X interval
      { box2d: [520, 760, 610, 825], label: 'lower tooth 36', toothNumber: 36 },
      { box2d: [545, 762, 635, 824], label: 'lower tooth 37', toothNumber: 37 },
      // Distinct adjacent premolar
      { box2d: [520, 680, 740, 735], label: 'lower tooth 35', toothNumber: 35 },
    ],
    'panoramica'
  );
  assert.equal(deduped.length, 2);
});

test('analyzeDentalArchRadiopacity distinguishes thin_canal from wide_metallic and detects erupted vertical molars', () => {
  const w = 200;
  const h = 100;
  const rgba = new Uint8ClampedArray(w * h * 4);
  // Fill bone background at lum 90
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = 90;
    rgba[i * 4 + 1] = 90;
    rgba[i * 4 + 2] = 90;
    rgba[i * 4 + 3] = 255;
  }
  const paintRect = (x1: number, y1: number, x2: number, y2: number, lum: number) => {
    for (let y = y1; y <= y2; y++) {
      for (let x = x1; x <= x2; x++) {
        const idx = (y * w + x) * 4;
        rgba[idx] = lum;
        rgba[idx + 1] = lum;
        rgba[idx + 2] = lum;
      }
    }
  };
  // Tooth 24 (x=120..140, y=20..48): thin bright canal (~20% width) in upper root band (y=20..33)
  paintRect(128, 21, 131, 35, 240);
  // Tooth 25 (x=150..170, y=20..48): wide solid titanium implant (~70% width) across root band
  paintRect(153, 21, 166, 42, 245);

  const analysis = analyzeDentalArchRadiopacity(
    rgba,
    w,
    h,
    [
      { toothNumber: 24, box2d: [200, 600, 480, 700] },
      { toothNumber: 25, box2d: [200, 750, 480, 850] },
      { toothNumber: 47, box2d: [510, 120, 760, 200] },
    ],
    500
  );
  const sig24 = analysis.toothSignals.find((s) => s.toothNumber === 24)!;
  const sig25 = analysis.toothSignals.find((s) => s.toothNumber === 25)!;
  const sig47 = analysis.toothSignals.find((s) => s.toothNumber === 47)!;
  assert.equal(sig24.rootMaterialProfile, 'thin_canal');
  assert.equal(sig25.rootMaterialProfile, 'wide_metallic');
  assert.equal(sig47.isEruptedVerticalMolar, true);
});

test('alignQuadrantFdiDP avoids shifting 7th tooth into slot 8 when no wisdom tooth exists', () => {
  const candidates = [0, 1, 2, 3, 4, 5, 6].map((i) => ({
    box2d: [530, 460 - i * 48, 760, 495 - i * 48] as [number, number, number, number],
  }));
  const aligned = alignQuadrantFdiDP(candidates, 4, 500, 420, 40);
  assert.deepEqual(
    aligned.assignments.map((a) => a.toothNumber),
    [41, 42, 43, 44, 45, 46, 47]
  );
});

test('estimateAnteriorMidlineX resists asymmetric missing posterior molars', () => {
  const segments = [
    // Full Q1 (11..18) + only anterior Q2 (21..23) -> bounding-box center would shift far left!
    ...[11, 12, 13, 14, 15, 16, 17, 18].map((n, i) => ({
      box2d: [220, 455 - i * 45, 440, 490 - i * 45] as [number, number, number, number],
      label: `upper tooth ${n}`,
      toothNumber: n,
    })),
    ...[21, 22, 23].map((n, i) => ({
      box2d: [220, 510 + i * 45, 440, 545 + i * 45] as [number, number, number, number],
      label: `upper tooth ${n}`,
      toothNumber: n,
    })),
  ];
  const mid = estimateAnteriorMidlineX(segments, 500);
  assert.ok(mid >= 490 && mid <= 510, `Expected midline ~500, got ${mid}`);
});

test('reconcileBiologicalConflicts and buildGroundedClinicalSummary resolve contradictions cleanly', () => {
  const findings = [
    makeFinding({ id: 'f-imp', toothNumber: 24, type: 'implant', label: 'Implante 24', probability: 90, box2d: [250, 610, 430, 660] }),
    makeFinding({ id: 'f-endo', toothNumber: 24, type: 'endodontic', label: 'Canal 24', probability: 88, box2d: [250, 610, 430, 660] }),
    makeFinding({ id: 'f-miss', toothNumber: 16, type: 'missing', label: 'Ausente 16', probability: 80, box2d: undefined }),
    makeFinding({ id: 'f-rest', toothNumber: 16, type: 'restoration', label: 'Restauração 16', probability: 92, box2d: [250, 220, 430, 280] }),
  ];
  const radSignals = [
    {
      toothNumber: 24,
      box2d: [250, 610, 430, 660] as [number, number, number, number],
      crownPeakLum: 220,
      crownHighRadiopacityPct: 0.1,
      rootCanalRadiopacityPct: 0.15,
      apicalDarknessRatio: 1.0,
      hasBrightCrownRestoration: true,
      hasRadiopaqueRootMaterial: true,
      hasApicalDarkness: false,
      rootBrightWidthRatio: 0.22,
      rootBrightVerticalCoverage: 0.65,
      rootMaterialProfile: 'thin_canal' as const,
      isEruptedVerticalMolar: false,
    },
  ];
  const reconciled = reconcileBiologicalConflicts(findings, [], radSignals);
  assert.equal(reconciled.some((f) => f.type === 'implant'), false);
  assert.equal(reconciled.some((f) => f.type === 'endodontic' && f.toothNumber === 24), true);
  assert.equal(reconciled.some((f) => f.type === 'missing' && f.toothNumber === 16), false);

  const summary = buildGroundedClinicalSummary({
    findings: reconciled,
    detectedTeeth: [],
    modalityLabel: 'Panorâmica Digital',
    originalSummary: 'Exame evidenciando implante osseointegrado no dente 24 e dente 48 incluso.',
  });
  assert.doesNotMatch(summary, /implante/i);
  assert.doesNotMatch(summary, /incluso/i);
  assert.match(summary, /tratamento endodôntico/i);
});

test('fuseSpecialistConditionsWithFindings assigns IoMin, drops adult tooth-bud, and injects missed implants', () => {
  const detectedTeeth = Array.from({ length: 22 }, (_, i) => {
    const q = i < 8 ? 1 : i < 16 ? 2 : 3;
    const pos = (i % 8) + 1;
    const x1 = q === 1 ? 450 - pos * 45 : 510 + (pos - 1) * 45;
    return {
      id: `t-${q}${pos}`,
      toothNumber: q * 10 + pos,
      box2d: [220, x1, 440, x1 + 38] as [number, number, number, number],
      polygon: [],
      status: 'healthy' as const,
    };
  });

  // Condition 0: Implant overlapping tooth 26 (`[220, 735, 440, 773]`)
  // Condition 1: Pediatric tooth-bud noise on adult OPG -> suppressed
  // Condition 2: Low-confidence caries (0.31) -> NOT injected blindly
  // Condition 3: Root Canal Treatment on tooth 14 (`[220, 270, 440, 308]`)
  const parsed = parseSpecialistAnalysisPayload({
    segments: [],
    conditions: [
      { className: 'Implant', confidence: 0.91, box2d: [230, 740, 410, 768] },
      { className: 'tooth-bud', confidence: 0.6, box2d: [250, 275, 400, 305] },
      { className: 'caries', confidence: 0.31, box2d: [240, 365, 310, 390] },
      { className: 'Root Canal Treatment', confidence: 0.68, box2d: [230, 276, 420, 300] },
    ],
    modelInfo: 'test',
  });
  assert.ok(parsed && parsed.conditions.length === 4);
  assert.ok(computeBoxIoMin([230, 740, 410, 768], [220, 735, 440, 773]) > 0.95);

  const fused = fuseSpecialistConditionsWithFindings({
    findings: [],
    detectedTeeth,
    conditions: parsed!.conditions,
    modality: 'panoramica',
    dentitionType: 'permanent',
    nowTs: 1000,
  });

  assert.equal(fused.length, 2);
  const imp = fused.find((f) => f.type === 'implant');
  const endo = fused.find((f) => f.type === 'endodontic');
  assert.equal(imp?.toothNumber, 26);
  assert.equal(endo?.toothNumber, 14);
});

test('assignFdiWithMissingInfo un-mirrors fliplr YOLO quadrants and duplicated central incisors cleanly', () => {
  const segments: Array<{
    box2d: [number, number, number, number];
    label: string;
    toothNumber: number;
    confidence: number;
  }> = [];

  // Full 32-tooth panoramic shifted slightly right (true midline = 515),
  // where YOLO mirrored Q1<->Q2 and duplicated 41 on both lower central incisors.
  const mid = 515;
  for (let slot = 1; slot <= 8; slot++) {
    const q1x1 = mid - slot * 42;
    segments.push({
      box2d: [220, q1x1, 440, q1x1 + 36],
      label: `upper tooth ${20 + slot}`, // mirrored Q2 label on Q1 side
      toothNumber: 20 + slot,
      confidence: 0.78,
    });
    const q2x1 = mid + (slot - 1) * 42 + 6;
    segments.push({
      box2d: [220, q2x1, 440, q2x1 + 36],
      label: `upper tooth ${10 + slot}`, // mirrored Q1 label on Q2 side
      toothNumber: 10 + slot,
      confidence: 0.76,
    });
    const q4x1 = mid - slot * 42;
    segments.push({
      box2d: [530, q4x1, 760, q4x1 + 36],
      label: `lower tooth ${slot === 1 ? 41 : 30 + slot}`,
      toothNumber: slot === 1 ? 41 : 30 + slot,
      confidence: 0.8,
    });
    const q3x1 = mid + (slot - 1) * 42 + 6;
    segments.push({
      box2d: [530, q3x1, 760, q3x1 + 36],
      label: `lower tooth ${40 + slot}`, // duplicated 41 + mirrored Q4 on Q3 side
      toothNumber: 40 + slot,
      confidence: 0.75,
    });
  }

  const estMid = estimateAnteriorMidlineX(segments, 500);
  assert.ok(Math.abs(estMid - mid) <= 8, `expected midline near ${mid}, got ${estMid}`);

  const aligned = assignFdiWithMissingInfo(
    segments,
    { midlineX: estMid, occlusalPlaneY: 490 },
    'permanent',
    'panoramica',
    []
  );
  assert.equal(aligned.teeth.length, 32);
  assert.deepEqual(aligned.inferredMissingTeeth, []);
  const nums = aligned.teeth.map((t) => t.toothNumber).sort((a, b) => a - b);
  assert.equal(nums[0], 11);
  assert.equal(nums[31], 48);
  // Verify Q1 is strictly on left of midline and Q2 on right
  const t11 = aligned.teeth.find((t) => t.toothNumber === 11)!;
  const t21 = aligned.teeth.find((t) => t.toothNumber === 21)!;
  const t41 = aligned.teeth.find((t) => t.toothNumber === 41)!;
  const t31 = aligned.teeth.find((t) => t.toothNumber === 31)!;
  assert.ok((t11.box2d[1] + t11.box2d[3]) / 2 < estMid);
  assert.ok((t21.box2d[1] + t21.box2d[3]) / 2 > estMid);
  assert.ok((t41.box2d[1] + t41.box2d[3]) / 2 < estMid);
  assert.ok((t31.box2d[1] + t31.box2d[3]) / 2 > estMid);
});

test('alignQuadrantFdiDP skips only 1 slot across a single missing premolar gap', () => {
  // Q2 with 21, 22, 23, 24, [missing 25 gap ~1.15 tooth widths], 26, 27
  const candidates = [
    { box2d: [220, 505, 440, 543] as [number, number, number, number], aiToothNumber: 21, aiConfidence: 0.85 },
    { box2d: [220, 548, 440, 586] as [number, number, number, number], aiToothNumber: 22, aiConfidence: 0.82 },
    { box2d: [220, 591, 440, 629] as [number, number, number, number], aiToothNumber: 23, aiConfidence: 0.84 },
    { box2d: [220, 634, 440, 672] as [number, number, number, number], aiToothNumber: 24, aiConfidence: 0.78 },
    // 1-tooth gap of ~48px (medianW=38 -> gap/medianW = 1.26 < 1.85), no wisdom tooth
    { box2d: [220, 720, 440, 766] as [number, number, number, number], aiToothNumber: 26, aiConfidence: 0.72 },
    { box2d: [220, 770, 440, 814] as [number, number, number, number], aiToothNumber: 27, aiConfidence: 0.74 },
  ];
  const aligned = alignQuadrantFdiDP(candidates, 2, 500, 340, 38);
  assert.deepEqual(
    aligned.assignments.map((a) => a.toothNumber),
    [21, 22, 23, 24, 26, 27]
  );
  assert.deepEqual(aligned.inferredMissing, [25]);
});

