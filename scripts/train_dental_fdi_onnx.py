"""
Free Google Colab T4 GPU training & ONNX export script for OdontoAdmin Diagnóstico Visual.
Trains a 32-class adult permanent FDI tooth detector compatible with `runOnnxFdiToothDetection`
in `src/services/onnxDentalDetector.ts` (`/models/dental-teeth-fdi.onnx`).

Canonical 32 FDI class order expected by the app:
  0..7:   11..18 (Q1 Upper Right)
  8..15:  21..28 (Q2 Upper Left)
  16..23: 31..38 (Q3 Lower Left)
  24..31: 41..48 (Q4 Lower Right)

Install dependencies in Colab:
  pip install ultralytics huggingface_hub datasets pyyaml onnx onnxslim

Note on licensing:
- For commercial closed-source deployment, prefer RT-DETRv2 / YOLOX (Apache-2.0) or train
  from scratch without AGPL runtime dependencies; Ultralytics YOLO weights carry AGPL-3.0.
- Public datasets supported here:
  * Hugging Face: `tirandazdylan/dentex-panoramic` (quadrant + enumeration -> 32 FDI classes)
  * Clinic custom annotations exported via the OdontoAdmin "Exportar dataset YOLO" button.
"""

import json
import os
from pathlib import Path

FDI_CLASSES = [
    11, 12, 13, 14, 15, 16, 17, 18,
    21, 22, 23, 24, 25, 26, 27, 28,
    31, 32, 33, 34, 35, 36, 37, 38,
    41, 42, 43, 44, 45, 46, 47, 48,
]
FDI_TO_IDX = {fdi: idx for idx, fdi in enumerate(FDI_CLASSES)}


def prepare_dentex_yolo_dataset(output_dir: str = "./datasets/dental_fdi") -> Path:
    from datasets import load_dataset
    import yaml

    out = Path(output_dir)
    for split in ("train", "val"):
        (out / "images" / split).mkdir(parents=True, exist_ok=True)
        (out / "labels" / split).mkdir(parents=True, exist_ok=True)

    ds = load_dataset("tirandazdylan/dentex-panoramic")
    for split_src, split_dst in (("train", "train"), ("validation", "val")):
        if split_src not in ds:
            continue
        for idx, sample in enumerate(ds[split_src]):
            img = sample["image"].convert("RGB")
            w, h = img.size
            stem = f"dentex_{split_dst}_{idx:05d}"
            img.save(out / "images" / split_dst / f"{stem}.jpg", quality=92)

            lines = []
            anns = sample.get("annotations") or sample.get("objects") or {}
            boxes = anns.get("bbox", [])
            quads = anns.get("category_id_1", [])
            enums = anns.get("category_id_2", [])
            for box, q, e in zip(boxes, quads, enums):
                fdi = (int(q) + 1) * 10 + (int(e) + 1)
                if fdi not in FDI_TO_IDX:
                    continue
                x, y, bw, bh = box
                cx = max(0.0, min(1.0, (x + bw / 2.0) / w))
                cy = max(0.0, min(1.0, (y + bh / 2.0) / h))
                nw = max(0.004, min(1.0, bw / w))
                nh = max(0.004, min(1.0, bh / h))
                lines.append(f"{FDI_TO_IDX[fdi]} {cx:.6f} {cy:.6f} {nw:.6f} {nh:.6f}")

            (out / "labels" / split_dst / f"{stem}.txt").write_text("\n".join(lines))

    data_yaml = {
        "path": str(out.resolve()),
        "train": "images/train",
        "val": "images/val",
        "names": {i: str(fdi) for i, fdi in enumerate(FDI_CLASSES)},
    }
    yaml_path = out / "data.yaml"
    yaml_path.write_text(yaml.safe_dump(data_yaml, sort_keys=False))
    return yaml_path


def merge_clinic_exports(exports_dir: str, dataset_dir: str = "./datasets/dental_fdi") -> int:
    """Ingests anonymized `odontoadmin-yolo-*.json` manifests exported from the UI."""
    exp = Path(exports_dir)
    if not exp.exists():
        return 0
    count = 0
    labels_dir = Path(dataset_dir) / "labels" / "train"
    labels_dir.mkdir(parents=True, exist_ok=True)
    for manifest_file in exp.glob("odontoadmin-yolo-*.json"):
        payload = json.loads(manifest_file.read_text(encoding="utf-8"))
        teeth_txt = payload.get("teethYoloTxt", "").strip()
        if teeth_txt:
            (labels_dir / f"{manifest_file.stem}.txt").write_text(teeth_txt)
            count += 1
    return count


def train_and_export(data_yaml: Path, base_weights: str = "yolo11n.pt", epochs: int = 80) -> Path:
    from ultralytics import YOLO

    model = YOLO(base_weights)
    model.train(
        data=str(data_yaml),
        epochs=epochs,
        imgsz=640,
        batch=16,
        device=0 if os.environ.get("CUDA_VISIBLE_DEVICES") != "-1" else "cpu",
        project="runs/dental_fdi",
        name="fdi32",
    )
    exported = model.export(format="onnx", imgsz=640, simplify=True, opset=17)
    print(f"Exported ONNX ready to copy to public/models/dental-teeth-fdi.onnx -> {exported}")
    return Path(exported)


if __name__ == "__main__":
    yaml_cfg = prepare_dentex_yolo_dataset()
    added = merge_clinic_exports("./clinic_exports")
    print(f"Prepared DENTEX + {added} clinic YOLO manifests.")
    train_and_export(yaml_cfg)
