import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARGOS_CONDITION_CLASSES,
  cropRgbaTile,
  letterboxRgbForYolo,
  mergeTiledOnnxDetections,
  ONNX_DENTAL_CLASSES,
  ONNX_DENTEX_CLASSES,
  ONNX_FDI_TOOTH_CLASSES,
  parseDfineConditionsOutput,
  parseDfineFdiTeethOutput,
  parseYoloFdiTeethOutput,
  parseYoloMultiConditionsOutput,
  parseYoloOnnxOutput,
  remapBoxToCropSpace,
  resizeRgbForRtdetr,
  runOnnxDentalDetection,
  runOnnxFdiToothDetection,
  runOnnxSpecialistConditionsDetection,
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

test('parseYoloFdiTeethOutput decodes [1, N, 6] and [1, 4+32, N] layouts with class-agnostic NMS', () => {
  const meta = {
    scale: 0.64,
    padX: 0,
    padY: 160,
    inputSize: 640,
    origW: 1000,
    origH: 500,
  };

  // Class 0 = tooth 11 (upper), Class 23 = tooth 38 (lower), overlapping duplicate on class 1
  const e2e = new Float32Array([
    280, 224, 320, 310, 0.92, 0,
    281, 225, 319, 309, 0.65, 1,
    560, 320, 610, 416, 0.85, 23,
  ]);
  const e2eTeeth = parseYoloFdiTeethOutput(e2e, [1, 3, 6], 1000, 500, meta, 0.3);
  assert.equal(e2eTeeth.length, 2);
  assert.equal(e2eTeeth[0].toothNumber, ONNX_FDI_TOOTH_CLASSES[0]);
  assert.equal(e2eTeeth[0].arch, 'upper');
  assert.equal(e2eTeeth[1].toothNumber, ONNX_FDI_TOOTH_CLASSES[23]);
  assert.equal(e2eTeeth[1].arch, 'lower');

  const N = 2;
  const C = 32;
  const transposed = new Float32Array((4 + C) * N);
  const setVal = (row: number, col: number, v: number) => {
    transposed[row * N + col] = v;
  };
  setVal(0, 0, 300); setVal(1, 0, 260); setVal(2, 0, 40); setVal(3, 0, 90);
  setVal(0, 1, 520); setVal(1, 1, 360); setVal(2, 1, 50); setVal(3, 1, 90);
  setVal(4 + 5, 0, 0.89); // tooth 16
  setVal(4 + 29, 1, 0.84); // tooth 46
  const planarTeeth = parseYoloFdiTeethOutput(transposed, [1, 36, N], 1000, 500, meta, 0.3);
  assert.equal(planarTeeth.length, 2);
  assert.equal(planarTeeth[0].toothNumber, 16);
  assert.equal(planarTeeth[1].toothNumber, 46);
});

test('remapBoxToCropSpace converts full-image 0..1000 boxes into cropped 0..1000 coordinates', async () => {
  const crop = { x: 0.1, y: 0.2, w: 0.8, h: 0.5 };
  // Full image [300, 260, 550, 340] -> cropped y: (0.3-0.2)/0.5 = 200, (0.55-0.2)/0.5 = 700
  const remapped = remapBoxToCropSpace([300, 260, 550, 340], crop);
  assert.deepEqual(remapped, [200, 200, 700, 300]);

  const outside = remapBoxToCropSpace([10, 10, 50, 50], crop);
  assert.equal(outside, null);

  const rgba = new Uint8ClampedArray(64 * 64 * 4);
  const fdiRes = await runOnnxFdiToothDetection({ rgba, width: 64, height: 64 });
  assert.deepEqual(fdiRes.teeth, []);
  assert.equal(fdiRes.backend, 'none');
});

test('parseYoloOnnxOutput auto-decodes 3-class DENTEX/OralXrays-9 [1, 7, N] layout', () => {
  const meta = {
    scale: 0.64,
    padX: 0,
    padY: 160,
    inputSize: 640,
    origW: 1000,
    origH: 500,
  };
  const N = 3;
  const data = new Float32Array(7 * N);
  const setVal = (row: number, col: number, v: number) => {
    data[row * N + col] = v;
  };
  // Anchor 0: Periapical Lesion (class 1)
  setVal(0, 0, 200); setVal(1, 0, 260); setVal(2, 0, 40); setVal(3, 0, 50);
  setVal(4 + 1, 0, 0.77);
  // Anchor 1: Impacted Tooth (class 2)
  setVal(0, 1, 520); setVal(1, 1, 360); setVal(2, 1, 70); setVal(3, 1, 80);
  setVal(4 + 2, 1, 0.85);
  // Anchor 2: Cavity below default 0.42 threshold (0.35) -> filtered out
  setVal(0, 2, 340); setVal(1, 2, 270); setVal(2, 2, 30); setVal(3, 2, 30);
  setVal(4 + 0, 2, 0.35);

  const dets = parseYoloOnnxOutput(data, [1, 7, N], 1000, 500, meta);
  assert.equal(dets.length, 2);
  // Sorted descending by confidence: 0.85 Impacted Tooth first, 0.77 Periapical Lesion second
  assert.equal(dets[0].className, ONNX_DENTEX_CLASSES[2]); // Impacted Tooth
  assert.equal(dets[1].className, ONNX_DENTEX_CLASSES[1]); // Periapical Lesion
});

test('cropRgbaTile and mergeTiledOnnxDetections remap SAHI tiles and deduplicate overlaps', () => {
  const w = 1000;
  const h = 500;
  const rgba = new Uint8ClampedArray(w * h * 4);
  const tile = cropRgbaTile(rgba, w, h, { x: 0.44, y: 0.08, w: 0.56, h: 0.84 });
  assert.equal(tile.width, 560);
  assert.equal(tile.height, 420);

  const merged = mergeTiledOnnxDetections(
    [
      {
        detections: [
          { classIndex: 2, className: 'Impacted Tooth', confidence: 0.72, box2d: [500, 800, 750, 920] },
        ],
        cropRect: { x: 0, y: 0, w: 1, h: 1 },
      },
      {
        detections: [
          // Same tooth inside right tile with higher confidence (0.86) -> wins NMS
          { classIndex: 2, className: 'Impacted Tooth', confidence: 0.86, box2d: [500, 643, 798, 857] },
        ],
        cropRect: { x: 0.44, y: 0.08, w: 0.56, h: 0.84 },
      },
    ],
    0.35
  );
  assert.equal(merged.length, 1);
  assert.equal(merged[0].confidence, 0.86);
});

test('resizeRgbForRtdetr and D-FINE decoders parse 32-FDI and 13-condition outputs', () => {
  const rgba = new Uint8ClampedArray(100 * 50 * 4);
  rgba.fill(255);
  const rtdetrTensor = resizeRgbForRtdetr(rgba, 100, 50, 640);
  assert.equal(rtdetrTensor.length, 3 * 640 * 640);
  assert.ok(Math.abs(rtdetrTensor[0] - 1) < 1e-5);

  // 2 queries x 32 classes (query 0: FDI 11 logit=+2.0; query 1: FDI 36 logit=+1.5)
  const logitsFdi = new Float32Array(2 * 32).fill(-6);
  logitsFdi[0 * 32 + 0] = 2.0; // class 0 => 11
  logitsFdi[1 * 32 + 21] = 1.5; // class 21 => 36
  const boxesFdi = new Float32Array([
    0.47, 0.35, 0.04, 0.22,
    0.72, 0.65, 0.07, 0.24,
  ]);
  const teeth = parseDfineFdiTeethOutput(logitsFdi, [1, 2, 32], boxesFdi, [1, 2, 4], 0.25);
  assert.equal(teeth.length, 2);
  assert.equal(teeth[0].toothNumber, 11);
  assert.equal(teeth[0].arch, 'upper');
  assert.equal(teeth[1].toothNumber, 36);
  assert.equal(teeth[1].arch, 'lower');

  // 2 queries x 13 conditions (query 0: implant idx 6 logit=+1.8, query 1: RC-treated idx 0 logit=+1.4)
  const logitsCond = new Float32Array(2 * 13).fill(-6);
  logitsCond[0 * 13 + 6] = 1.8;
  logitsCond[1 * 13 + 0] = 1.4;
  const conds = parseDfineConditionsOutput(logitsCond, [1, 2, 13], boxesFdi, [1, 2, 4], 0.25);
  assert.equal(conds.length, 2);
  assert.equal(conds[0].className, ARGOS_CONDITION_CLASSES[6]);
  assert.equal(conds[1].className, ARGOS_CONDITION_CLASSES[0]);
});

test('parseYoloMultiConditionsOutput decodes [1, 67, N] YOLOv8-seg 31-class detections cleanly', async () => {
  const meta = {
    scale: 0.64,
    padX: 0,
    padY: 160,
    inputSize: 640,
    origW: 1000,
    origH: 500,
  };
  const N = 3;
  const data = new Float32Array(67 * N);
  const setVal = (row: number, col: number, v: number) => {
    data[row * N + col] = v;
  };
  // Anchor 0: Implant (class 3) 0.91
  setVal(0, 0, 450); setVal(1, 0, 260); setVal(2, 0, 35); setVal(3, 0, 80);
  setVal(4 + 3, 0, 0.91);
  // Anchor 1: Mandibular Canal (class 5, non-clinical background anatomy) 0.88 -> filtered out
  setVal(0, 1, 200); setVal(1, 1, 380); setVal(2, 1, 120); setVal(3, 1, 40);
  setVal(4 + 5, 1, 0.88);
  // Anchor 2: Root Canal Treatment (class 9) 0.73
  setVal(0, 2, 240); setVal(1, 2, 260); setVal(2, 2, 35); setVal(3, 2, 80);
  setVal(4 + 9, 2, 0.73);

  const conds = parseYoloMultiConditionsOutput(data, [1, 67, N], 1000, 500, meta, 0.25);
  assert.equal(conds.length, 2);
  assert.equal(conds[0].className, 'Implant');
  assert.equal(conds[1].className, 'Root Canal Treatment');

  const rgba = new Uint8ClampedArray(64 * 64 * 4);
  const specRes = await runOnnxSpecialistConditionsDetection({ rgba, width: 64, height: 64 });
  assert.deepEqual(specRes.detections, []);
  assert.equal(specRes.backend, 'none');
});

test('parseYoloFdiTeethOutput keeps impacted teeth at conf>=0.22 and suppresses nested same-arch duplicates', () => {
  const meta = {
    scale: 0.64,
    padX: 0,
    padY: 160,
    inputSize: 640,
    origW: 1000,
    origH: 500,
  };
  const N = 3;
  const data = new Float32Array(36 * N);
  const setVal = (row: number, col: number, v: number) => {
    data[row * N + col] = v;
  };
  // Anchor 0: FDI 38 (class 23) at conf=0.24 (recovered by 0.22 default threshold)
  setVal(0, 0, 520); setVal(1, 0, 350); setVal(2, 0, 50); setVal(3, 0, 55);
  setVal(4 + 23, 0, 0.24);
  // Anchor 1: FDI 16 (class 5) at conf=0.88
  setVal(0, 1, 200); setVal(1, 1, 260); setVal(2, 1, 44); setVal(3, 1, 90);
  setVal(4 + 5, 1, 0.88);
  // Anchor 2: Nested smaller duplicate inside FDI 16 (class 4, FDI 15) at conf=0.41 -> IoMin > 0.72 -> suppressed
  setVal(0, 2, 200); setVal(1, 2, 265); setVal(2, 2, 28); setVal(3, 2, 60);
  setVal(4 + 4, 2, 0.41);

  const teeth = parseYoloFdiTeethOutput(data, [1, 36, N], 1000, 500, meta);
  assert.equal(teeth.length, 2);
  assert.deepEqual(
    teeth.map((t) => t.toothNumber).sort((a, b) => a - b),
    [16, 38]
  );
});

