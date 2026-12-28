import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeDentalArchRadiopacity } from './radiopacityAnalyzer';

function fillRectLum(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  lum: number
) {
  for (let y = Math.max(0, y1); y <= Math.min(h - 1, y2); y++) {
    for (let x = Math.max(0, x1); x <= Math.min(w - 1, x2); x++) {
      const idx = (y * w + x) * 4;
      rgba[idx] = lum;
      rgba[idx + 1] = lum;
      rgba[idx + 2] = lum;
      rgba[idx + 3] = 255;
    }
  }
}

test('analyzeDentalArchRadiopacity detects bright coronal restorations, root canal obturation, apical lesions, and avoids false positives on sound teeth', () => {
  const w = 200;
  const h = 100;
  const rgba = new Uint8ClampedArray(w * h * 4);
  // Uniform mid-gray alveolar bone background (lum = 95)
  fillRectLum(rgba, w, h, 0, 0, w - 1, h - 1, 95);

  // Tooth 46 (lower right molar): x=20..40 (100..200 in 0..1000), y=52..82 (520..820)
  // Crown sits in top half (y=52..68) -> add bright metallic restoration (lum=242)
  fillRectLum(rgba, w, h, 24, 54, 36, 62, 242);

  // Tooth 36 (lower left molar): x=140..160 (700..800), y=52..82 (520..820)
  // Vertical bright root canal gutta-percha in lower half central width (x=147..153, y=66..80) + dark apical lesion (y=77..82)
  fillRectLum(rgba, w, h, 147, 66, 153, 76, 235);
  fillRectLum(rgba, w, h, 145, 76, 155, 82, 32);

  // Tooth 14 (upper sound premolar): x=50..64 (250..320), y=26..46 (260..460) -> sound dentin/enamel (lum=115)
  fillRectLum(rgba, w, h, 50, 26, 64, 46, 115);

  const teeth = [
    { toothNumber: 46, box2d: [520, 100, 820, 200] as [number, number, number, number] },
    { toothNumber: 36, box2d: [520, 700, 820, 800] as [number, number, number, number] },
    { toothNumber: 14, box2d: [260, 250, 460, 320] as [number, number, number, number] },
  ];

  const result = analyzeDentalArchRadiopacity(rgba, w, h, teeth, 500);
  assert.ok(result.archP50 >= 90 && result.archP50 <= 120);
  assert.equal(result.toothSignals.length, 3);

  const sig46 = result.toothSignals.find((s) => s.toothNumber === 46)!;
  assert.equal(sig46.hasBrightCrownRestoration, true);
  assert.equal(sig46.hasRadiopaqueRootMaterial, false);

  const sig36 = result.toothSignals.find((s) => s.toothNumber === 36)!;
  assert.equal(sig36.hasRadiopaqueRootMaterial, true);
  assert.equal(sig36.hasApicalDarkness, true);

  const sig14 = result.toothSignals.find((s) => s.toothNumber === 14)!;
  assert.equal(sig14.hasBrightCrownRestoration, false);
  assert.equal(sig14.hasRadiopaqueRootMaterial, false);
  assert.equal(sig14.hasApicalDarkness, false);

  assert.ok(result.globalBrightBlobs.length >= 1);
});

test('analyzeDentalArchRadiopacity produces zero false positives on healthy panoramic enamel and anterior nasal-septum shadow', () => {
  const w = 240;
  const h = 120;
  const rgba = new Uint8ClampedArray(w * h * 4);
  // Healthy panoramic bone background (lum=85)
  fillRectLum(rgba, w, h, 0, 0, w - 1, h - 1, 85);

  const teeth: Array<{ toothNumber: number; box2d: [number, number, number, number] }> = [];
  // 8 healthy upper teeth with natural enamel crowns (lum=178) and dentin roots (lum=135)
  [14, 13, 12, 11, 21, 22, 23, 24].forEach((fdi, idx) => {
    const px1 = 30 + idx * 22;
    const px2 = px1 + 18;
    // Root region (y=24..46) dentin lum=135
    fillRectLum(rgba, w, h, px1, 24, px2, 46, 135);
    // Crown region (y=46..60) healthy enamel lum=180
    fillRectLum(rgba, w, h, px1, 46, px2, 60, 180);
    teeth.push({
      toothNumber: fdi,
      box2d: [
        Math.round((24 / h) * 1000),
        Math.round((px1 / w) * 1000),
        Math.round((60 / h) * 1000),
        Math.round((px2 / w) * 1000),
      ],
    });
  });

  // Add bright cortical nasal septum / cervical spine streak overlapping tooth 11 root (lum=210, not metal)
  fillRectLum(rgba, w, h, 102, 24, 106, 44, 210);

  const res = analyzeDentalArchRadiopacity(rgba, w, h, teeth, 520);
  const falseCrowns = res.toothSignals.filter((s) => s.hasBrightCrownRestoration);
  const falseRoots = res.toothSignals.filter((s) => s.hasRadiopaqueRootMaterial);
  const falseImplants = res.toothSignals.filter((s) => s.rootMaterialProfile === 'wide_metallic');
  assert.deepEqual(falseCrowns.map((s) => s.toothNumber), []);
  assert.deepEqual(falseRoots.map((s) => s.toothNumber), []);
  assert.deepEqual(falseImplants.map((s) => s.toothNumber), []);
});

