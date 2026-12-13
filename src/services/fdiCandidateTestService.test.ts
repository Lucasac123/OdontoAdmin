import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CANDIDATE_FDI_CLASSES,
  isFdiCandidateTestEnabled,
  parseCandidateSegOutput,
} from './fdiCandidateTestService';

const meta = { origW: 2048, origH: 1024, inputW: 1024, inputH: 512, scale: 0.5, padX: 0, padY: 0 };

test('candidate class map is the model embedded FDI order (18..11, 21..28, 38..31, 41..48)', () => {
  assert.deepEqual(CANDIDATE_FDI_CLASSES.slice(0, 8), [18, 17, 16, 15, 14, 13, 12, 11]);
  assert.equal(CANDIDATE_FDI_CLASSES.length, 32);
  assert.ok(CANDIDATE_FDI_CLASSES.includes(48));
});

test('parser reads [1, C, N] seg output, maps class to FDI and un-letterboxes', () => {
  const C = 68; // 4 + 32 classes + 32 mask coefficients
  const N = 2;
  const data = new Float32Array(C * N);
  // Detection 0: center (512,256) size 100x200 in 1024x512 input, class idx 7 => FDI 11, conf 0.9
  data[0 * N + 0] = 512; data[1 * N + 0] = 256; data[2 * N + 0] = 100; data[3 * N + 0] = 200;
  data[(4 + 7) * N + 0] = 0.9;
  // Detection 1: low confidence, must be filtered
  data[0 * N + 1] = 100; data[1 * N + 1] = 100; data[2 * N + 1] = 50; data[3 * N + 1] = 50;
  data[(4 + 0) * N + 1] = 0.1;
  const teeth = parseCandidateSegOutput(data, [1, C, N], meta);
  assert.equal(teeth.length, 1);
  assert.equal(teeth[0].toothNumber, 11);
  // x: (462..562)/0.5 /2048*1000 = 451..549 ; y: (156..356)/0.5/1024*1000 = 305..695
  assert.deepEqual(teeth[0].box2d, [305, 451, 695, 549]);
});

test('parser also reads transposed [1, N, C] layout and suppresses duplicates (NMS)', () => {
  const C = 36;
  const N = 2;
  const data = new Float32Array(N * C);
  for (let i = 0; i < N; i++) {
    data[i * C + 0] = 512; data[i * C + 1] = 256; data[i * C + 2] = 80; data[i * C + 3] = 120;
    data[i * C + 4] = i === 0 ? 0.9 : 0.8;
  }
  const teeth = parseCandidateSegOutput(data, [1, N, C], meta);
  assert.equal(teeth.length, 1);
  assert.equal(teeth[0].confidence, 0.9);
});

test('test mode is off by default outside the browser flag', () => {
  assert.equal(isFdiCandidateTestEnabled(), false);
});

