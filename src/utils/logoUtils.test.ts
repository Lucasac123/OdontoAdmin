import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hexToRgb,
  rgbToHex,
  computeContrastRatio,
  computeDuotonePixel,
  computeDarkModeLightenedPixel,
  extractPaletteFromRgba,
  removeSolidBackgroundFromRgba,
  computeOpaqueBoundingBox,
  estimateDataUrlBytes,
  pickSmallestValidDataUrl,
  detectLogoMimeType,
  buildManifestPayload,
  buildPwaManifestUrl,
  buildPwaIconUrl,
  formatPwaShortName,
  pushLogoHistoryEntry,
  buildFirebaseAuthorizedDomainsUrl,
  validateLogoFile,
  resolveLogoBackgroundColor,
  computeIntersectedDrawMapping,
  computeContainCropRect,
} from './logoUtils';

test('hexToRgb and rgbToHex round-trip cleanly and fall back safely', () => {
  assert.deepEqual(hexToRgb('#9a4a17'), { r: 154, g: 74, b: 23 });
  assert.deepEqual(hexToRgb('2563eb'), { r: 37, g: 99, b: 235 });
  assert.deepEqual(hexToRgb('invalid'), { r: 0, g: 0, b: 0 });
  assert.equal(rgbToHex(154, 74, 23), '#9a4a17');
});

test('computeContrastRatio matches WCAG contrast thresholds', () => {
  assert.equal(computeContrastRatio('#000000', '#ffffff'), 21);
  assert.equal(computeContrastRatio('#ffffff', '#ffffff'), 1);
  assert.ok(computeContrastRatio('#0f766e', '#ffffff') >= 4.5);
});

test('computeDuotonePixel maps black to accent color and white to white', () => {
  const accent = { r: 154, g: 74, b: 23 };
  assert.deepEqual(computeDuotonePixel(0, 0, 0, accent), accent);
  assert.deepEqual(computeDuotonePixel(255, 255, 255, accent), { r: 255, g: 255, b: 255 });
});

test('computeDarkModeLightenedPixel lifts dark charcoal ink for dark mode while keeping colorful hues bright', () => {
  const liftedBlack = computeDarkModeLightenedPixel(20, 20, 20);
  assert.ok(liftedBlack.r >= 200 && liftedBlack.g >= 200 && liftedBlack.b >= 200);

  const liftedNavy = computeDarkModeLightenedPixel(15, 45, 110);
  assert.ok(liftedNavy.b > liftedNavy.r);
  assert.ok(liftedNavy.b > 130);
});

test('extractPaletteFromRgba extracts dominant brand colors and ignores transparent/white background', () => {
  const w = 20;
  const h = 20;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (x < 4) {
        // Transparent margin
        rgba[i + 3] = 0;
      } else if (x < 10) {
        // White background
        rgba[i] = 255;
        rgba[i + 1] = 255;
        rgba[i + 2] = 255;
        rgba[i + 3] = 255;
      } else if (x < 16) {
        // Clinic teal #0f766e
        rgba[i] = 15;
        rgba[i + 1] = 118;
        rgba[i + 2] = 110;
        rgba[i + 3] = 255;
      } else {
        // Warm terracotta #9a4a17
        rgba[i] = 154;
        rgba[i + 1] = 74;
        rgba[i + 2] = 23;
        rgba[i + 3] = 255;
      }
    }
  }

  const palette = extractPaletteFromRgba(rgba, w, h, 5);
  assert.ok(palette.length >= 2);
  assert.ok(palette.some((c) => c.isRecommended));
  assert.ok(palette.every((c) => c.hex !== '#ffffff'));
});

test('removeSolidBackgroundFromRgba removes outer white backdrop while preserving enclosed white interior (teeth)', () => {
  const w = 9;
  const h = 9;
  const rgba = new Uint8ClampedArray(w * h * 4);

  // Fill entire 9x9 canvas with solid white
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = 255;
    rgba[i + 1] = 255;
    rgba[i + 2] = 255;
    rgba[i + 3] = 255;
  }

  // Draw a closed dark ring from (2,2) to (6,6) enclosing white center (3..5, 3..5)
  for (let y = 2; y <= 6; y++) {
    for (let x = 2; x <= 6; x++) {
      const isBorderOfRing = x === 2 || x === 6 || y === 2 || y === 6;
      if (isBorderOfRing) {
        const i = (y * w + x) * 4;
        rgba[i] = 15;
        rgba[i + 1] = 118;
        rgba[i + 2] = 110;
        rgba[i + 3] = 255;
      }
    }
  }

  const cleaned = removeSolidBackgroundFromRgba(rgba, w, h, { tolerance: 25, edgeSoftness: 0 });
  // Outer corner must be transparent
  assert.equal(cleaned[3], 0);
  // Ring pixel must stay opaque
  assert.equal(cleaned[(2 * w + 2) * 4 + 3], 255);
  // Enclosed white interior pixel (4,4) MUST stay opaque!
  assert.equal(cleaned[(4 * w + 4) * 4 + 3], 255);

  const bbox = computeOpaqueBoundingBox(cleaned, w, h);
  assert.deepEqual(bbox, { x: 2, y: 2, width: 5, height: 5 });
});

test('estimateDataUrlBytes computes base64 payload size accurately', () => {
  assert.equal(estimateDataUrlBytes('data:image/png;base64,SGVsbG8='), 5);
  assert.equal(estimateDataUrlBytes(''), 0);
});

test('pickSmallestValidDataUrl picks the smallest valid image data URL', () => {
  const largePng = 'data:image/png;base64,' + 'A'.repeat(200);
  const smallWebp = 'data:image/webp;base64,' + 'B'.repeat(40);
  const invalid = 'not-a-data-url';
  assert.equal(pickSmallestValidDataUrl([largePng, invalid, smallWebp]), smallWebp);
  assert.equal(pickSmallestValidDataUrl([invalid]), '');
});

test('buildManifestPayload and HTTPS URL builders produce compliant manifest without data URIs', () => {
  const custom = buildManifestPayload('data:image/webp;base64,UklGRg==', '#0f766e', 'https://clinic.app', {
    brandId: 'uid_clinic_1',
    version: '123',
    appName: 'Clínica Sorriso Prime',
  });
  assert.equal(custom.id, '/');
  assert.equal(custom.scope, 'https://clinic.app/');
  assert.equal(custom.short_name, 'Sorriso');
  assert.equal(custom.icons.length, 3);
  assert.equal(custom.icons[0].src, 'https://clinic.app/api/pwa-icon?b=uid_clinic_1&size=192&v=123');
  assert.equal(custom.icons[0].purpose, 'any');
  assert.equal(custom.icons[2].purpose, 'maskable');
  assert.ok(custom.icons.every((icon) => !icon.src.startsWith('data:')));

  assert.equal(buildPwaManifestUrl('uid_1', '99'), '/api/pwa-manifest?b=uid_1&v=99');
  assert.equal(buildPwaManifestUrl(null), '/api/pwa-manifest');
  assert.equal(buildPwaIconUrl('uid_1', 'apple', '99'), '/api/pwa-icon?b=uid_1&size=apple&v=99');
  assert.equal(formatPwaShortName('OdontoVida'), 'OdontoVida');
  assert.equal(detectLogoMimeType(null), 'image/png');
});

test('pushLogoHistoryEntry deduplicates and enforces max entries cap', () => {
  const base = [1, 2, 3, 4, 5].map((n) => ({
    id: `h${n}`,
    label: `Logo ${n}`,
    logoUrl: `data:image/png;base64,img${n}`,
    savedAt: `2026-01-0${n}T00:00:00.000Z`,
  }));

  const next = pushLogoHistoryEntry(
    base,
    {
      id: 'h6',
      label: 'Logo 6',
      logoUrl: 'data:image/png;base64,img6',
      savedAt: '2026-01-06T00:00:00.000Z',
    },
    5
  );
  assert.equal(next.length, 5);
  assert.equal(next[0].id, 'h6');
  assert.equal(next[4].id, 'h4');

  // Re-adding existing logo moves it to top without duplicating
  const deduped = pushLogoHistoryEntry(
    next,
    {
      id: 'h7',
      label: 'Logo 2 again',
      logoUrl: 'data:image/png;base64,img2',
      savedAt: '2026-01-07T00:00:00.000Z',
    },
    5
  );
  assert.equal(deduped.length, 5);
  assert.equal(deduped[0].logoUrl, 'data:image/png;base64,img2');
});

test('buildFirebaseAuthorizedDomainsUrl formats project console settings link', () => {
  assert.equal(
    buildFirebaseAuthorizedDomainsUrl('gen-lang-client-0836656699'),
    'https://console.firebase.google.com/project/gen-lang-client-0836656699/authentication/settings'
  );
  assert.equal(
    buildFirebaseAuthorizedDomainsUrl(undefined),
    'https://console.firebase.google.com/'
  );
});

test('validateLogoFile validates image mime types, extensions, and size limits', () => {
  assert.equal(validateLogoFile({ type: 'image/png', size: 1024, name: 'logo.png' }).valid, true);
  assert.equal(validateLogoFile({ type: '', size: 2048, name: 'clinic-logo.webp' }).valid, true);
  assert.equal(validateLogoFile({ type: 'application/pdf', size: 1024, name: 'doc.pdf' }).valid, false);
  assert.equal(validateLogoFile({ type: 'image/heic', size: 1024, name: 'photo.heic' }).valid, false);
  assert.equal(validateLogoFile({ type: 'image/png', size: 0, name: 'empty.png' }).valid, false);
  assert.equal(validateLogoFile({ type: 'image/png', size: 16 * 1024 * 1024, name: 'huge.png' }).valid, false);
});

test('resolveLogoBackgroundColor maps background modes safely', () => {
  assert.equal(resolveLogoBackgroundColor('transparent', '#9a4a17'), null);
  assert.equal(resolveLogoBackgroundColor('white', '#9a4a17'), '#ffffff');
  assert.equal(resolveLogoBackgroundColor('dark', '#9a4a17'), '#18181b');
  assert.equal(resolveLogoBackgroundColor('accent', '#2563eb'), '#2563eb');
  assert.equal(resolveLogoBackgroundColor('accent', 'bad-hex'), '#9a4a17');
});

test('computeIntersectedDrawMapping clamps zoomed-out crops without out-of-bounds source coords', () => {
  const mapping = computeIntersectedDrawMapping(
    { x: -50, y: 0, width: 300, height: 300 },
    200,
    100,
    512
  );
  assert.ok(mapping);
  assert.equal(mapping.sx, 0);
  assert.equal(mapping.sy, 0);
  assert.equal(mapping.sw, 200);
  assert.equal(mapping.sh, 100);
  assert.ok(mapping.dx > 0);
  assert.equal(mapping.dy, 0);

  assert.equal(
    computeIntersectedDrawMapping({ x: 0, y: 0, width: 0, height: 100 }, 200, 100, 512),
    null
  );
});

test('computeContainCropRect centers wide logos inside square or 3:1 horizontal crop boxes', () => {
  const square = computeContainCropRect(400, 200, 0, 1);
  assert.equal(square.width, 400);
  assert.equal(square.height, 400);
  assert.equal(square.x, 0);
  assert.equal(square.y, -100);

  const wide = computeContainCropRect(600, 200, 0, 3);
  assert.equal(wide.width, 600);
  assert.equal(wide.height, 200);
  assert.equal(wide.x, 0);
  assert.equal(wide.y, 0);
});
