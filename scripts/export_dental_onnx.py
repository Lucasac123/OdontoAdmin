#!/usr/bin/env python3
"""
Standalone helper script to export an Ultralytics YOLOv8-seg / YOLO11-seg
dental radiograph checkpoint (e.g., custom Tufts/DENTEX weights or open-source
models like nsitnov/8024-yolov8-model) to ONNX (opset=12) for browser
inference via onnxruntime-web or serverless GPU/CPU microservices.

Usage:
    pip install ultralytics onnx onnxsim
    python scripts/export_dental_onnx.py --weights best.pt --imgsz 1024
"""

import argparse
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Export a YOLO dental segmentation model to ONNX (opset 12)."
    )
    parser.add_argument(
        "--weights",
        required=True,
        help="Path to Ultralytics .pt checkpoint (e.g. best.pt or 8024.pt).",
    )
    parser.add_argument(
        "--imgsz",
        type=int,
        default=1024,
        choices=[640, 1024, 1280],
        help="Input square resolution (1024 or 1280 recommended for panoramic root apex precision).",
    )
    parser.add_argument(
        "--opset",
        type=int,
        default=12,
        help="ONNX opset version (12 recommended for WebGPU/WASM compatibility).",
    )
    args = parser.parse_args()

    weights_path = Path(args.weights)
    if not weights_path.exists():
        raise FileNotFoundError(f"Checkpoint not found: {weights_path}")

    from ultralytics import YOLO  # type: ignore

    model = YOLO(str(weights_path))
    exported = model.export(
        format="onnx",
        imgsz=args.imgsz,
        opset=args.opset,
        simplify=True,
        dynamic=False,
    )
    print(f"Exported ONNX model to: {exported}")


if __name__ == "__main__":
    main()
