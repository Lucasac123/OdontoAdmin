import test from 'node:test';
import assert from 'node:assert/strict';
import { buildYoloAnnotationsForExam, YOLO_PATHOLOGY_CLASSES } from './yoloDatasetExport';
import type { RadiographicExam, RadiographicFinding } from '../data/radiologyMockData';

function makeFinding(overrides: Partial<RadiographicFinding>): RadiographicFinding {
  return {
    id: 'f-1',
    toothNumber: 46,
    structureName: 'Dente 46',
    type: 'restoration',
    label: 'Restauração oclusal',
    probability: 94,
    severity: 'low',
    locationDesc: 'Face oclusal',
    verificationStatus: 'confirmed',
    box2d: [500, 200, 700, 300],
    suggestedTreatments: [],
    overlay: { type: 'polygon', strokeColor: '#3b82f6', fillColor: 'rgba(59,130,246,0.2)' },
    ...overrides,
  };
}

test('buildYoloAnnotationsForExam normalizes coordinates cleanly, drops rejected findings, and strips all PII', () => {
  const exam: RadiographicExam = {
    id: 'exam-pii-test',
    patientId: 'secret-patient-id-999',
    patientName: 'Maria Silva Confidential',
    date: '08/12/2026',
    title: 'Maria_Silva_Panoramica_CPF123',
    modality: 'panoramica',
    modalityLabel: 'Panorâmica Digital',
    imageUrl: '',
    isAiAnalyzed: true,
    findingsCount: 2,
    criticalAlertsCount: 0,
    dentitionType: 'permanent',
    detectedTeeth: [
      { toothNumber: 46, box2d: [500, 200, 700, 300], status: 'restoration' },
      { toothNumber: 36, box2d: [500, 700, 700, 800], status: 'caries' },
    ],
    findings: [
      makeFinding({ id: 'f-ok', toothNumber: 46, type: 'restoration', verificationStatus: 'confirmed' }),
      makeFinding({
        id: 'f-rej',
        toothNumber: 36,
        type: 'caries',
        verificationStatus: 'rejected',
        box2d: [500, 700, 700, 800],
      }),
    ],
    clinicalSummary: 'Resumo',
    qaHistory: [],
  };

  const out = buildYoloAnnotationsForExam(exam);

  // Only tooth 46 retained (tooth 36 had its sole finding rejected)
  assert.equal(out.teethCount, 1);
  // Tooth 46 -> index 29 in ONNX_FDI_TOOTH_CLASSES, box [500, 200, 700, 300] -> cx=0.250000 cy=0.600000 w=0.100000 h=0.200000
  assert.equal(out.teethYoloTxt, '29 0.250000 0.600000 0.100000 0.200000');

  // Rejected caries dropped; confirmed restoration retained (index 1 in YOLO_PATHOLOGY_CLASSES)
  assert.equal(out.findingsCount, 1);
  const restIdx = YOLO_PATHOLOGY_CLASSES.indexOf('restoration');
  assert.equal(out.findingsYoloTxt, `${restIdx} 0.250000 0.600000 0.100000 0.200000`);

  // Strictly LGPD-safe: no patient name, ID, or title in manifest
  assert.equal(out.anonymizedManifestJson.includes('Maria'), false);
  assert.equal(out.anonymizedManifestJson.includes('secret-patient-id'), false);
  assert.equal(out.anonymizedManifestJson.includes('CPF123'), false);
  const parsed = JSON.parse(out.anonymizedManifestJson);
  assert.equal(parsed.verifiedCount, 1);
});
