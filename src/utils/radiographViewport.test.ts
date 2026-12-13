import test from 'node:test';
import assert from 'node:assert/strict';
import { computeRadiographStageSize } from './radiographViewport';

test('fits panoramic radiograph cleanly inside narrow mobile portrait viewport', () => {
  const size = computeRadiographStageSize(390, 440, 1600, 800, 12);
  assert.ok(size);
  // Available width = 366, aspect = 2 => 366 x 183
  assert.equal(size.width, 366);
  assert.equal(size.height, 183);
  assert.ok(size.width <= 390);
  assert.ok(size.height <= 440);
});

test('fits portrait periapical radiograph by height when height-constrained', () => {
  const size = computeRadiographStageSize(390, 320, 600, 900, 12);
  assert.ok(size);
  // Available height = 296, aspect = 2/3 => ~197 x 296
  assert.equal(size.height, 296);
  assert.equal(size.width, 197);
});

test('fits landscape radiograph cleanly inside desktop stage', () => {
  const size = computeRadiographStageSize(960, 620, 2000, 1000, 20);
  assert.ok(size);
  // Available 920 x 580, aspect 2 => 920 x 460
  assert.equal(size.width, 920);
  assert.equal(size.height, 460);
});

test('returns null for unmeasured or zero containers', () => {
  assert.equal(computeRadiographStageSize(0, 400, 1000, 500), null);
  assert.equal(computeRadiographStageSize(390, 0, 1000, 500), null);
  assert.equal(computeRadiographStageSize(-50, 300, 1000, 500), null);
});

test('falls back safely when image dimensions are invalid', () => {
  const size = computeRadiographStageSize(390, 440, 0, 0, 12);
  assert.ok(size);
  assert.equal(size.width, 366);
  assert.equal(size.height, 183);
});
