import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectCutTimesFromSignatures,
  motionScoreFromSignatures,
  selectSceneSampleTimes,
} from './studioReferenceFrames';

const sig = (v: number) => [v, v, v, v];

test('detectCutTimesFromSignatures flags only large consecutive changes', () => {
  const signatures = [sig(0.1), sig(0.12), sig(0.9), sig(0.88)];
  const { cutTimesSec, cutIndices } = detectCutTimesFromSignatures(signatures, [0, 1, 2, 3]);
  assert.deepEqual(cutIndices, [2]);
  assert.deepEqual(cutTimesSec, [2]);
});

test('motionScoreFromSignatures averages movement excluding cuts', () => {
  assert.equal(motionScoreFromSignatures([sig(0.4), sig(0.4), sig(0.4)]), 0);
  const score = motionScoreFromSignatures([sig(0), sig(0.1), sig(0.9), sig(1)], [2]);
  assert.ok(Math.abs(score - 0.1) < 0.001);
});

test('selectSceneSampleTimes picks scene middles when cuts are detected', () => {
  assert.deepEqual(selectSceneSampleTimes(30, [10, 20], 12), [5, 15, 25]);
  // Cortes fora da janela válida são ignorados
  assert.deepEqual(selectSceneSampleTimes(30, [0.1, 29.9], 3), [5, 15, 25]);
});

test('selectSceneSampleTimes spreads evenly for single-shot videos', () => {
  const picks = selectSceneSampleTimes(24, [], 12);
  assert.equal(picks.length, 12);
  assert.equal(picks[0], 1);
  assert.equal(picks[picks.length - 1], 23);
});

test('selectSceneSampleTimes caps picks at maxFrames with many scenes', () => {
  const cuts = Array.from({ length: 20 }, (_, i) => (i + 1) * 5);
  const picks = selectSceneSampleTimes(105, cuts, 12);
  assert.equal(picks.length, 12);
  const sorted = [...picks].sort((a, b) => a - b);
  assert.deepEqual(picks, sorted);
  assert.equal(new Set(picks).size, picks.length);
  assert.ok(picks.every((t) => t > 0 && t < 105));
});
