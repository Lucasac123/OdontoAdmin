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
