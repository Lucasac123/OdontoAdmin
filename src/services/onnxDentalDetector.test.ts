import test from 'node:test';
import assert from 'node:assert/strict';
import {
  letterboxRgbForYolo,
  ONNX_DENTAL_CLASSES,
  parseYoloOnnxOutput,
  runOnnxDentalDetection,
} from './onnxDentalDetector';

test('letterboxRgbForYolo preserves aspect ratio with 114/255 gray padding in NCHW layout', () => {
  const w = 1000;
  const h = 500;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = 255;
    rgba[i * 4 + 1] = 128;
    rgba[i * 4 + 2] = 0;
    rgba[i * 4 + 3] = 255;
  }

  const { tensorData, meta } = letterboxRgbForYolo(rgba, w, h, 640);
  assert.equal(tensorData.length, 3 * 640 * 640);
  assert.equal(meta.scale, 0.64);
  assert.equal(meta.padX, 0);
  assert.equal(meta.padY, 160);

  // Top padded row must be gray 114/255
  assert.ok(Math.abs(tensorData[0] - 114 / 255) < 1e-5);
  // Center pixel (y=320, x=320) must contain R=1.0, G~0.502, B=0
  const plane = 640 * 640;
  const centerIdx = 320 * 640 + 320;
  assert.ok(Math.abs(tensorData[centerIdx] - 1.0) < 1e-4);
  assert.ok(Math.abs(tensorData[plane + centerIdx] - 128 / 255) < 1e-4);
  assert.ok(Math.abs(tensorData[2 * plane + centerIdx] - 0) < 1e-4);
});

test('parseYoloOnnxOutput decodes [1, N, 6] end-to-end YOLO26 detections to 0..1000', () => {
  const meta = {
    scale: 0.64,
    padX: 0,
    padY: 160,
    inputSize: 640,
    origW: 1000,
    origH: 500,
  };

  // Row 0: Implant at full-image x=400..500, y=100..250 -> input x=256..320, y=224..320
  // Row 1: Low-confidence noise below threshold
  // Row 2: Impacted Tooth at x=100..200, y=250..400 -> input x=64..128, y=320..416
  const data = new Float32Array([
    256, 224, 320, 320, 0.91, 3,
    100, 200, 140, 260, 0.15, 0,
    64, 320, 128, 416, 0.78, 2,
  ]);

  const dets = parseYoloOnnxOutput(data, [1, 3, 6], 1000, 500, meta, 0.28);
  assert.equal(dets.length, 2);
  assert.equal(dets[0].className, ONNX_DENTAL_CLASSES[3]); // Implant
  assert.deepEqual(dets[0].box2d, [200, 400, 500, 500]);
  assert.equal(dets[1].className, ONNX_DENTAL_CLASSES[2]); // Impacted Tooth
  assert.deepEqual(dets[1].box2d, [500, 100, 800, 200]);
});

test('parseYoloOnnxOutput decodes [1, 4+C, N] with greedy NMS deduplication', () => {
  const meta = {
    scale: 0.64,
    padX: 0,
    padY: 160,
    inputSize: 640,
    origW: 1000,
    origH: 500,
  };
  const N = 3;
  const C = 4;
  const data = new Float32Array((4 + C) * N);

  // Anchor 0 & 1: overlapping Cavity detections (0.88 vs 0.62) -> NMS keeps 0.88
  // Anchor 2: Fillings detection (0.75)
  const setVal = (row: number, col: number, v: number) => {
    data[row * N + col] = v;
  };
  // cx, cy, bw, bh
  setVal(0, 0, 320); setVal(1, 0, 256); setVal(2, 0, 64); setVal(3, 0, 64);
  setVal(0, 1, 322); setVal(1, 1, 258); setVal(2, 1, 64); setVal(3, 1, 64);
  setVal(0, 2, 500); setVal(1, 2, 288); setVal(2, 2, 48); setVal(3, 2, 48);

  // Class scores (row 4=Cavity, 5=Fillings, 6=Impacted, 7=Implant)
  setVal(4, 0, 0.88);
  setVal(4, 1, 0.62);
  setVal(5, 2, 0.75);

  const dets = parseYoloOnnxOutput(data, [1, 8, N], 1000, 500, meta, 0.28);
  assert.equal(dets.length, 2);
  assert.equal(dets[0].className, 'Cavity');
  assert.equal(dets[1].className, 'Fillings');
});

test('runOnnxDentalDetection degrades gracefully when window/browser runtime is absent', async () => {
  const rgba = new Uint8ClampedArray(64 * 64 * 4);
  const res = await runOnnxDentalDetection({ rgba, width: 64, height: 64 });
  assert.deepEqual(res.detections, []);
  assert.equal(res.backend, 'none');
  assert.ok(res.elapsedMs >= 0);
});
