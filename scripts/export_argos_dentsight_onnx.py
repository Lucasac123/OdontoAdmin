"""
Exports open-source Argos-DentSight D-FINE panoramic radiology models from Hugging Face
to browser-ready ONNX (`onnxruntime-web` WebGPU / WASM compatible):

  - Stage 1 (32 FDI teeth): `Mobe1/argos-dentsight-stage1-fdi-v5` -> `dental-teeth-fdi.onnx`
    (license: CC-BY-NC-SA-4.0; self-train via `scripts/train_dental_fdi_onnx.py` for commercial)
  - Stage 2 (13 dental conditions): `Mobe1/argos-dentsight-stage2-conditions-v4` -> `dental-conditions.onnx`
    (license: Apache-2.0 — permissive for clinical/commercial production use)

Usage:
  python scripts/export_argos_dentsight_onnx.py --out-dir public/models --quantize matmul-int8 ^
    --verify-image path/to/panoramic.jpg
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
import onnx
import onnxruntime as ort
import torch
import torch.nn as nn
from PIL import Image
from transformers import AutoImageProcessor, AutoModelForObjectDetection


MODEL_SPECS = {
    "fdi": {
        "repo_id": "Mobe1/argos-dentsight-stage1-fdi-v5",
        "filename": "dental-teeth-fdi.onnx",
        "default_threshold": 0.05,
    },
    "conditions": {
        "repo_id": "Mobe1/argos-dentsight-stage2-conditions-v4",
        "filename": "dental-conditions.onnx",
        "default_threshold": 0.05,
    },
}


class DfineOnnxWrapper(nn.Module):
    """Wraps HuggingFace DFineForObjectDetection to emit plain `(logits, pred_boxes)` tensors."""

    def __init__(self, model: nn.Module) -> None:
        super().__init__()
        self.model = model

    def forward(self, pixel_values: torch.Tensor) -> Tuple[torch.Tensor, torch.Tensor]:
        out = self.model(pixel_values=pixel_values)
        return out.logits, out.pred_boxes


def preprocess_rtdetr(image_path: Path, size: int = 640) -> np.ndarray:
    """Matches `RTDetrImageProcessor` (`do_resize: 640x640`, `do_rescale: 1/255`, `do_normalize: false`)."""
    img = Image.open(image_path).convert("RGB").resize((size, size), Image.Resampling.BILINEAR)
    arr = np.asarray(img, dtype=np.float32) / 255.0
    chw = np.transpose(arr, (2, 0, 1))
    return np.expand_dims(chw, axis=0).astype(np.float32)


def sigmoid(x: np.ndarray) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(-np.clip(x, -40.0, 40.0)))


def inspect_predictions(
    logits: np.ndarray,
    boxes: np.ndarray,
    id2label: Dict[int, str],
    top_k: int = 15,
) -> List[Tuple[str, float, List[int]]]:
    """Prints raw sigmoid score quantiles and returns top-k predicted boxes in `0..1000` [ymin,xmin,ymax,xmax]."""
    probs = sigmoid(logits[0])  # [Q, C]
    flat_max = probs.max(axis=1)
    best_cls = probs.argmax(axis=1)

    q_vals = np.quantile(flat_max, [0.5, 0.75, 0.9, 0.95, 0.99, 1.0])
    print(
        "  Raw query max-sigmoid quantiles [p50,p75,p90,p95,p99,max]: "
        + ", ".join(f"{v:.4f}" for v in q_vals)
    )

    order = np.argsort(-flat_max)[:top_k]
    results: List[Tuple[str, float, List[int]]] = []
    for idx in order:
        score = float(flat_max[idx])
        cid = int(best_cls[idx])
        label = id2label.get(cid, id2label.get(str(cid), str(cid)))
        cx, cy, w, h = [float(v) for v in boxes[0, idx]]
        ymin = max(0, min(1000, round((cy - h / 2.0) * 1000.0)))
        xmin = max(0, min(1000, round((cx - w / 2.0) * 1000.0)))
        ymax = max(0, min(1000, round((cy + h / 2.0) * 1000.0)))
        xmax = max(0, min(1000, round((cx + w / 2.0) * 1000.0)))
        results.append((label, score, [ymin, xmin, ymax, xmax]))
    return results


def export_single_model(
    key: str,
    out_dir: Path,
    quantize_mode: str,
    verify_images: List[Path],
) -> None:
    spec = MODEL_SPECS[key]
    repo_id = spec["repo_id"]
    out_path = out_dir / spec["filename"]
    fp32_tmp_path = out_dir / f".tmp_{spec['filename']}"

    print(f"\n=== Exporting {key} ({repo_id}) ===")
    processor = AutoImageProcessor.from_pretrained(repo_id)
    hf_model = AutoModelForObjectDetection.from_pretrained(repo_id)
    hf_model.eval()
    print(
        f"  Loaded: arch={hf_model.config.architectures}, classes={len(hf_model.config.id2label)}, "
        f"do_normalize={getattr(processor, 'do_normalize', None)}"
    )

    wrapper = DfineOnnxWrapper(hf_model).eval()
    dummy = torch.rand(1, 3, 640, 640, dtype=torch.float32)

    exported_ok = False
    for use_dynamo, opset in ((False, 17), (False, 18), (True, 18)):
        try:
            print(f"  Trying torch.onnx.export (opset={opset}, dynamo={use_dynamo})...")
            kwargs = {
                "export_params": True,
                "opset_version": opset,
                "do_constant_folding": True,
                "input_names": ["pixel_values"],
                "output_names": ["logits", "pred_boxes"],
                "dynamo": use_dynamo,
            }
            if not use_dynamo:
                kwargs["dynamic_axes"] = None
            torch.onnx.export(wrapper, (dummy,), str(fp32_tmp_path), **kwargs)
            exported_ok = True
            print(f"  ONNX export succeeded (opset={opset}, dynamo={use_dynamo}).")
            break
        except TypeError:
            # Older PyTorch without `dynamo=` kwarg
            torch.onnx.export(
                wrapper,
                (dummy,),
                str(fp32_tmp_path),
                export_params=True,
                opset_version=opset,
                do_constant_folding=True,
                input_names=["pixel_values"],
                output_names=["logits", "pred_boxes"],
            )
            exported_ok = True
            break
        except Exception as exc:
            print(f"  Export attempt failed (opset={opset}, dynamo={use_dynamo}): {exc}")

    if not exported_ok or not fp32_tmp_path.exists():
        raise RuntimeError(f"Failed to export {repo_id} to ONNX.")

    # Inline any external data into a single standalone .onnx file
    model_proto = onnx.load(str(fp32_tmp_path), load_external_data=True)
    onnx.save_model(model_proto, str(out_path), save_as_external_data=False)
    for leftover in out_dir.glob(f".tmp_{spec['filename']}*"):
        leftover.unlink(missing_ok=True)

    fp32_mb = out_path.stat().st_size / (1024 * 1024)
    print(f"  Saved FP32 ONNX: {out_path} ({fp32_mb:.2f} MB)")

    if quantize_mode == "matmul-int8":
        from onnxruntime.quantization import QuantType, quantize_dynamic

        quant_tmp = out_dir / f".quant_{spec['filename']}"
        print("  Quantizing MatMul/Gemm weights to QUInt8 (preserving Conv float32 for WebGPU/WASM)...")
        quantize_dynamic(
            model_input=str(out_path),
            model_output=str(quant_tmp),
            op_types_to_quantize=["MatMul", "Gemm"],
            weight_type=QuantType.QUInt8,
        )
        quant_mb = quant_tmp.stat().st_size / (1024 * 1024)
        print(f"  Quantized ONNX size: {quant_mb:.2f} MB (from {fp32_mb:.2f} MB)")
        # Verify numerical parity on dummy input before replacing
        sess_fp32 = ort.InferenceSession(str(out_path), providers=["CPUExecutionProvider"])
        sess_q = ort.InferenceSession(str(quant_tmp), providers=["CPUExecutionProvider"])
        np_dummy = dummy.numpy()
        out_fp32 = sess_fp32.run(None, {"pixel_values": np_dummy})
        out_q = sess_q.run(None, {"pixel_values": np_dummy})
        box_diff = float(np.max(np.abs(out_fp32[1] - out_q[1])))
        print(f"  Quantized vs FP32 box diff (dummy): {box_diff:.5f}")
        quant_tmp.replace(out_path)

    # Verify ONNX vs PyTorch on dummy + real images
    sess = ort.InferenceSession(str(out_path), providers=["CPUExecutionProvider"])
    with torch.no_grad():
        pt_logits, pt_boxes = wrapper(dummy)
    ort_logits, ort_boxes = sess.run(None, {"pixel_values": dummy.numpy()})
    print(
        f"  Final ONNX vs PyTorch diff (dummy): logits={float(np.max(np.abs(pt_logits.numpy() - ort_logits))):.5f}, "
        f"boxes={float(np.max(np.abs(pt_boxes.numpy() - ort_boxes))):.5f}"
    )

    id2label = hf_model.config.id2label
    for img_path in verify_images:
        if not img_path.exists():
            continue
        print(f"\n  [Verify Image] {img_path.name}")
        pv = preprocess_rtdetr(img_path, 640)
        with torch.no_grad():
            pt_l, pt_b = wrapper(torch.from_numpy(pv))
        o_l, o_b = sess.run(None, {"pixel_values": pv})
        print(
            f"  Image diff vs PyTorch: logits={float(np.max(np.abs(pt_l.numpy() - o_l))):.5f}, "
            f"boxes={float(np.max(np.abs(pt_b.numpy() - o_b))):.5f}"
        )
        top_preds = inspect_predictions(o_l, o_b, id2label, top_k=20)
        for lbl, sc, b2d in top_preds[:12]:
            print(f"    - {lbl:24s} score={sc:.4f} box={b2d}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Export Argos-DentSight D-FINE models to ONNX.")
    parser.add_argument("--out-dir", default="public/models", help="Output directory for .onnx files")
    parser.add_argument(
        "--models",
        default="fdi,conditions",
        help="Comma-separated models to export: fdi,conditions",
    )
    parser.add_argument(
        "--quantize",
        choices=("none", "matmul-int8"),
        default="matmul-int8",
        help="Quantization mode (matmul-int8 shrinks weights while keeping Conv layers WebGPU/WASM safe)",
    )
    parser.add_argument(
        "--verify-image",
        action="append",
        default=[],
        help="Optional panoramic image path(s) to verify ONNX outputs and print raw sigmoid quantiles",
    )
    args = parser.parse_args()

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    selected = [m.strip().lower() for m in args.models.split(",") if m.strip()]
    verify_paths = [Path(p) for p in args.verify_image]

    meta = {}
    for key in selected:
        if key not in MODEL_SPECS:
            raise ValueError(f"Unknown model key '{key}'. Expected one of: {list(MODEL_SPECS)}")
        export_single_model(key, out_dir, args.quantize, verify_paths)
        meta[key] = {
            "repo_id": MODEL_SPECS[key]["repo_id"],
            "file": MODEL_SPECS[key]["filename"],
            "size_mb": round((out_dir / MODEL_SPECS[key]["filename"]).stat().st_size / (1024 * 1024), 2),
        }

    print("\nExport complete:")
    print(json.dumps(meta, indent=2))


if __name__ == "__main__":
    main()
