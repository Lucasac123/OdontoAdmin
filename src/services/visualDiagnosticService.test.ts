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
  getCachedExamAnalysis,
  MAX_ENTRIES,
  setCachedExamAnalysis,
  updateCachedExam,
} from '../utils/examAnalysisCache';
import {
  assignFdiWithMissingInfo,
  parseSegmentationResponse,
  resolveVisualModel,
  shouldRunBackgroundZoom,
} from './visualDiagnosticCore';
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

test('shouldRunBackgroundZoom triggers only for panoramic/FMX with critical/high or <85% confidence', () => {
  const highConfModerate = [makeFinding({ severity: 'moderate', probability: 92 })];
  assert.equal(shouldRunBackgroundZoom('panoramica', highConfModerate), false);

  const periapicalCritical = [makeFinding({ severity: 'critical', probability: 95 })];
  assert.equal(shouldRunBackgroundZoom('periapical', periapicalCritical), false);

  const panoCritical = [makeFinding({ severity: 'critical', probability: 95 })];
  assert.equal(shouldRunBackgroundZoom('panoramica', panoCritical), true);

  const fmxUncertain = [makeFinding({ severity: 'low', probability: 78 })];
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
