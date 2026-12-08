import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyClaheToRgba,
  applyWallisBandNormalization,
  convertToLuminanceGrayscale,
  detectLetterboxBounds,
} from './imageProcessingCore';

function makeBuffer(w: number, h: number, r = 110, g = 110, b = 110): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    buf[i * 4] = r;
    buf[i * 4 + 1] = g;
    buf[i * 4 + 2] = b;
    buf[i * 4 + 3] = 255;
  }
  return buf;
}

test('detectLetterboxBounds crops thick side bars with <=2px margin and catches thin 2% R/L marker borders', () => {
  // Img 5 style: 800x400 with 34px black bars on left and right
  const w5 = 800;
  const h5 = 400;
  const p5 = makeBuffer(w5, h5, 105, 105, 105);
  for (let y = 0; y < h5; y++) {
    for (let x = 0; x < w5; x++) {
      if (x < 34 || x >= w5 - 34) {
        const idx = (y * w5 + x) * 4;
        p5[idx] = 4;
        p5[idx + 1] = 4;
        p5[idx + 2] = 4;
      }
    }
  }
  const b5 = detectLetterboxBounds(p5, w5, h5);
  assert.equal(b5.wasCropped, true);
  assert.ok(b5.left >= 32 && b5.left <= 34, `left=${b5.left} should leave <=2px black frame`);
  assert.ok(b5.right >= w5 - 35 && b5.right <= w5 - 32, `right=${b5.right} should leave <=2px black frame`);

  // Img 3 style: 1000x500 with thin 2% black border + bright R/L corner marker pixels
  const w3 = 1000;
  const h3 = 500;
  const p3 = makeBuffer(w3, h3, 115, 115, 115);
  for (let y = 0; y < h3; y++) {
    for (let x = 0; x < w3; x++) {
      if (x < 20 || x >= w3 - 15 || y < 5 || y >= h3 - 5) {
        const idx = (y * w3 + x) * 4;
        const isCornerMarker = x >= 6 && x <= 14 && y >= h3 - 35 && y <= h3 - 15;
        const val = isCornerMarker ? 245 : 6;
        p3[idx] = val;
        p3[idx + 1] = val;
        p3[idx + 2] = val;
      }
    }
  }
  const b3 = detectLetterboxBounds(p3, w3, h3);
  assert.equal(b3.wasCropped, true, 'should crop <6% border with corner markers (no 0.94 bypass)');
  assert.ok(b3.left >= 18 && b3.left <= 21);
  assert.ok(b3.right <= w3 - 13);
});

test('detectLetterboxBounds crops vertical metadata/text strip + bright separator (<12%) without entering central ROI', () => {
  // Img 4 style: 840x430 with x=0..16 dark/text strip + x=19..56 bright gray separator, central ROI x>=57
  const w = 840;
  const h = 430;
  const pixels = makeBuffer(w, h, 96, 96, 96);

  for (let y = 0; y < h; y++) {
    // Dark/text metadata strip x=0..16
    for (let x = 0; x <= 16; x++) {
      const idx = (y * w + x) * 4;
      const isTextGlyph = y % 7 === 0 || (x >= 5 && x <= 11 && y % 5 === 0);
      const v = isTextGlyph ? 240 : 20;
      pixels[idx] = v;
      pixels[idx + 1] = v;
      pixels[idx + 2] = v;
    }
    // 2px seam x=17..18
    for (let x = 17; x <= 18; x++) {
      const idx = (y * w + x) * 4;
      pixels[idx] = 120;
      pixels[idx + 1] = 120;
      pixels[idx + 2] = 120;
    }
    // Bright washed-out separator band x=19..56 (lum ~202)
    for (let x = 19; x <= 56; x++) {
      const idx = (y * w + x) * 4;
      pixels[idx] = 202;
      pixels[idx + 1] = 202;
      pixels[idx + 2] = 202;
    }
  }

  const bounds = detectLetterboxBounds(pixels, w, h);
  assert.equal(bounds.wasCropped, true);
  assert.ok(bounds.left >= 50 && bounds.left <= 58, `Expected left near 57, got ${bounds.left}`);
  assert.ok(bounds.left < Math.floor(w * 0.12) + 2, 'Never crops past 12% metadata guard');
});

test('convertToLuminanceGrayscale removes cyan tint and applyWallisBandNormalization lifts dark horizontal band', () => {
  const w = 120;
  const h = 100;
  // Cyan-tinted buffer (+22G, +24B over R) with severe -52% dark horizontal band at y=75..84
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const isBand = y >= 75 && y <= 84;
    const base = isBand ? 52 : 118;
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      data[idx] = base - 16;
      data[idx + 1] = base + 6;
      data[idx + 2] = base + 8;
      data[idx + 3] = 255;
    }
  }

  convertToLuminanceGrayscale(data, w, h);
  for (let i = 0; i < w * h; i++) {
    assert.equal(data[i * 4], data[i * 4 + 1]);
    assert.equal(data[i * 4], data[i * 4 + 2]);
  }

  const bandBefore = data[(80 * w + 60) * 4];
  applyWallisBandNormalization(data, w, h);
  const bandAfter = data[(80 * w + 60) * 4];
  const midAfter = data[(40 * w + 60) * 4];

  assert.ok(bandAfter > bandBefore + 18, `Expected band lift from ${bandBefore} to >${bandBefore + 18}, got ${bandAfter}`);
  assert.ok(Math.abs(midAfter - 118) < 12, `Uniform mid region should remain stable (${midAfter})`);
});

test('applyClaheToRgba supports forceGrayscale=true and forceGrayscale=false', () => {
  const w = 32;
  const h = 32;
  const grayBuf = makeBuffer(w, h, 80, 140, 160);
  for (let i = 0; i < w * h; i++) {
    const delta = i % 30;
    grayBuf[i * 4] += delta;
    grayBuf[i * 4 + 1] += delta;
    grayBuf[i * 4 + 2] += delta;
  }

  const colorBuf = new Uint8ClampedArray(grayBuf);
  applyClaheToRgba(grayBuf, w, h, 4, 1.8, 0.68, true);
  assert.equal(grayBuf[0], grayBuf[1]);
  assert.equal(grayBuf[0], grayBuf[2]);

  applyClaheToRgba(colorBuf, w, h, 4, 1.8, 0.68, false);
  assert.ok(colorBuf[2] > colorBuf[0], 'forceGrayscale=false preserves blue>red tint ratio');
});
