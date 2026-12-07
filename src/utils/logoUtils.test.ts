import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hexToRgb,
  computeDuotonePixel,
  estimateDataUrlBytes,
  pickSmallestValidDataUrl,
  detectLogoMimeType,
  buildManifestPayload,
  buildFirebaseAuthorizedDomainsUrl,
  validateLogoFile,
  resolveLogoBackgroundColor,
  computeIntersectedDrawMapping,
  computeContainCropRect,
} from './logoUtils';

test('hexToRgb parses valid hex colors and falls back safely', () => {
  assert.deepEqual(hexToRgb('#9a4a17'), { r: 154, g: 74, b: 23 });
  assert.deepEqual(hexToRgb('2563eb'), { r: 37, g: 99, b: 235 });
  assert.deepEqual(hexToRgb('invalid'), { r: 0, g: 0, b: 0 });
});

test('computeDuotonePixel maps black to accent color and white to white', () => {
  const accent = { r: 154, g: 74, b: 23 };
  assert.deepEqual(computeDuotonePixel(0, 0, 0, accent), accent);
  assert.deepEqual(computeDuotonePixel(255, 255, 255, accent), { r: 255, g: 255, b: 255 });
});

test('estimateDataUrlBytes computes base64 payload size accurately', () => {
  // "Hello" in base64 is "SGVsbG8=" -> 5 bytes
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

test('buildManifestPayload avoids triplicating inline data URIs and preserves mime type', () => {
  const dataUri = 'data:image/webp;base64,UklGRg==';
  const manifest = buildManifestPayload(dataUri, '#9a4a17');
  assert.equal(manifest.icons.length, 1);
  assert.equal(manifest.icons[0].src, dataUri);
  assert.equal(manifest.icons[0].type, 'image/webp');
  assert.equal(manifest.theme_color, '#9a4a17');

  const defaultManifest = buildManifestPayload(null, '#2563eb');
  assert.equal(defaultManifest.icons.length, 3);
  assert.equal(defaultManifest.icons[0].src, '/icon-192.png');
  assert.equal(detectLogoMimeType(null), 'image/png');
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
    256
  );
  assert.ok(mapping);
  assert.equal(mapping.sx, 0);
  assert.equal(mapping.sy, 0);
  assert.equal(mapping.sw, 200);
  assert.equal(mapping.sh, 100);
  assert.ok(mapping.dx > 0);
  assert.equal(mapping.dy, 0);

  assert.equal(
    computeIntersectedDrawMapping({ x: 0, y: 0, width: 0, height: 100 }, 200, 100, 256),
    null
  );
});

test('computeContainCropRect centers wide and tall logos inside a square crop box', () => {
  const rect = computeContainCropRect(400, 200, 0);
  assert.equal(rect.width, 400);
  assert.equal(rect.height, 400);
  assert.equal(rect.x, 0);
  assert.equal(rect.y, -100);
});
