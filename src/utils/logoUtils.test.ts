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
    buildFirebaseAuthorizedDomainsUrl('grounded-chain-479502-s6'),
    'https://console.firebase.google.com/project/grounded-chain-479502-s6/authentication/settings'
  );
  assert.equal(
    buildFirebaseAuthorizedDomainsUrl(undefined),
    'https://console.firebase.google.com/'
  );
});
