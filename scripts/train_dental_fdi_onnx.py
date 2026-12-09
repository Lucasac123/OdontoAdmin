"""
Free GPU (Google Colab T4 or local NVIDIA GPU) training & ONNX export script for OdontoAdmin Diagnóstico Visual.
Trains and exports local browser-ready ONNX detectors compatible with `src/services/onnxDentalDetector.ts`:
  - `fdi` (32 adult permanent FDI teeth -> `public/models/dental-teeth-fdi.onnx`)
  - `conditions` (8 clinical classes -> `public/models/dental-conditions.onnx`)

Supports:
  - Public dataset: `tirandazdylan/dentex-panoramic` (`enumeration` for 32 FDI, `diagnosis` for 4 conditions)
  - Clinic active-learning manifests: `odontoadmin-yolo-*.json` exported from OdontoAdmin UI
    paired with anonymized panoramic images placed in `--clinic-images-dir`
  - Two architectures:
    * `yolo` (YOLO11n — ~10 MB ONNX, fastest in browser WebGPU; Ultralytics AGPL-3.0)
    * `rtdetr` (RT-DETR — Apache-2.0 for commercial clinical deployments)

Install dependencies (Colab T4 or local):
  pip install ultralytics huggingface_hub polars pyyaml onnx onnxslim onnxruntime pillow

Usage:
  python scripts/train_dental_fdi_onnx.py --task fdi --arch yolo --epochs 60 --copy-to-public
"""

from __future__ import annotations

import argparse
import io
import json
import os
import shutil
from pathlib import Path
from typing import Dict, List

from PIL import Image

FDI_CLASSES = [
    11, 12, 13, 14, 15, 16, 17, 18,
    21, 22, 23, 24, 25, 26, 27, 28,
    31, 32, 33, 34, 35, 36, 37, 38,
    41, 42, 43, 44, 45, 46, 47, 48,
]
FDI_TO_IDX = {fdi: idx for idx, fdi in enumerate(FDI_CLASSES)}

CONDITION_CLASSES = [
    "caries",
    "restoration",
    "endodontic",
    "periapical",
    "impacted",
    "implant",
    "bone_loss",
    "tooth_germ",
]

IMAGE_EXTS = (".jpg", ".jpeg", ".png", ".webp")


def _extract_pil_image(img_field) -> Image.Image:
    if isinstance(img_field, Image.Image):
        return img_field.convert("RGB")
    if isinstance(img_field, dict) and img_field.get("bytes"):
        return Image.open(io.BytesIO(img_field["bytes"])).convert("RGB")
    raise TypeError(f"Unsupported parquet image representation: {type(img_field)}")


def prepare_dentex_yolo_dataset(
    output_dir: str = "./datasets/dental_fdi",
    task: str = "fdi",
) -> Path:
    from huggingface_hub import hf_hub_download
    import polars as pl
    import yaml

    out = Path(output_dir)
    for split in ("train", "val"):
        (out / "images" / split).mkdir(parents=True, exist_ok=True)
        (out / "labels" / split).mkdir(parents=True, exist_ok=True)

    config_dir = "enumeration" if task == "fdi" else "diagnosis"
    names: Dict[int, str] = (
        {i: str(fdi) for i, fdi in enumerate(FDI_CLASSES)}
        if task == "fdi"
        else {i: cls_name for i, cls_name in enumerate(CONDITION_CLASSES)}
    )

    split_files = (
        ("train", f"{config_dir}/train-00000-of-00001.parquet"),
        ("val", f"{config_dir}/validation-00000-of-00001.parquet"),
    )

    for split_dst, parquet_rel in split_files:
        parquet_path = hf_hub_download(
            "tirandazdylan/dentex-panoramic",
            parquet_rel,
            repo_type="dataset",
        )
        df = pl.read_parquet(parquet_path)
        for idx, sample in enumerate(df.iter_rows(named=True)):
            img = _extract_pil_image(sample["image"])
            w, h = img.size
            stem = f"dentex_{split_dst}_{idx:05d}"
            img.save(out / "images" / split_dst / f"{stem}.jpg", quality=92)

            lines: List[str] = []
            anns = sample.get("objects") or sample.get("annotations") or {}
            boxes = anns.get("bbox") or []

            if task == "fdi":
                quads = anns.get("quadrant") or []
                teeth = anns.get("tooth") or []
                for box, q, t in zip(boxes, quads, teeth):
                    # DENTEX parquet stores 1-based quadrant (1..4) and tooth (1..8)
                    fdi = int(q) * 10 + int(t)
                    if fdi not in FDI_TO_IDX:
                        continue
                    x, y, bw, bh = box
                    cx = max(0.0, min(1.0, (x + bw / 2.0) / w))
                    cy = max(0.0, min(1.0, (y + bh / 2.0) / h))
                    nw = max(0.004, min(1.0, bw / w))
                    nh = max(0.004, min(1.0, bh / h))
                    lines.append(f"{FDI_TO_IDX[fdi]} {cx:.6f} {cy:.6f} {nw:.6f} {nh:.6f}")
            else:
                # DENTEX diagnosis: 0=Impacted, 1=Caries, 2=Periapical, 3=Deep Caries
                diags = anns.get("diagnosis") or []
                dentex_diag_map = {0: 4, 1: 0, 2: 3, 3: 0}
                for box, diag in zip(boxes, diags):
                    cls_idx = dentex_diag_map.get(int(diag))
                    if cls_idx is None:
                        continue
                    x, y, bw, bh = box
                    cx = max(0.0, min(1.0, (x + bw / 2.0) / w))
                    cy = max(0.0, min(1.0, (y + bh / 2.0) / h))
                    nw = max(0.004, min(1.0, bw / w))
                    nh = max(0.004, min(1.0, bh / h))
                    lines.append(f"{cls_idx} {cx:.6f} {cy:.6f} {nw:.6f} {nh:.6f}")

            (out / "labels" / split_dst / f"{stem}.txt").write_text("\n".join(lines), encoding="utf-8")

    data_yaml = {
        "path": str(out.resolve()),
        "train": "images/train",
        "val": "images/val",
        "names": names,
    }
    yaml_path = out / "data.yaml"
    yaml_path.write_text(yaml.safe_dump(data_yaml, sort_keys=False), encoding="utf-8")
    return yaml_path


def _find_matching_image(images_dir: Path, stem: str) -> Path | None:
    for ext in IMAGE_EXTS:
        candidate = images_dir / f"{stem}{ext}"
        if candidate.exists():
            return candidate
    if stem.startswith("odontoadmin-yolo-"):
        exam_id = stem.removeprefix("odontoadmin-yolo-")
        for ext in IMAGE_EXTS:
            candidate = images_dir / f"{exam_id}{ext}"
            if candidate.exists():
                return candidate
    return None


def merge_clinic_exports(
    exports_dir: str,
    dataset_dir: str = "./datasets/dental_fdi",
    clinic_images_dir: str | None = None,
    task: str = "fdi",
) -> int:
    """
    Ingests anonymized `odontoadmin-yolo-*.json` manifests exported from the UI,
    pairing each label file with its matching anonymized image in `clinic_images_dir`.
    Orphan manifests without an image file are skipped cleanly so YOLO training never crashes.
    """
    exp = Path(exports_dir)
    if not exp.exists():
        return 0

    img_src_dir = Path(clinic_images_dir) if clinic_images_dir else (exp / "images")
    if not img_src_dir.exists():
        print(f"Clinic images folder not found ({img_src_dir}); skipping clinic active-learning merge.")
        return 0

    dst_images = Path(dataset_dir) / "images" / "train"
    dst_labels = Path(dataset_dir) / "labels" / "train"
    dst_images.mkdir(parents=True, exist_ok=True)
    dst_labels.mkdir(parents=True, exist_ok=True)

    count = 0
    skipped = 0
    field_name = "teethYoloTxt" if task == "fdi" else "findingsYoloTxt"

    for manifest_file in sorted(exp.glob("odontoadmin-yolo-*.json")):
        payload = json.loads(manifest_file.read_text(encoding="utf-8"))
        txt = str(payload.get(field_name, "")).strip()
        if not txt:
            continue
        matched_img = _find_matching_image(img_src_dir, manifest_file.stem)
        if matched_img is None:
            skipped += 1
            continue

        sample_stem = manifest_file.stem
        shutil.copy2(matched_img, dst_images / f"{sample_stem}{matched_img.suffix.lower()}")
        (dst_labels / f"{sample_stem}.txt").write_text(txt, encoding="utf-8")
        count += 1

    if skipped > 0:
        print(f"Skipped {skipped} clinic manifest(s) missing matching anonymized image in {img_src_dir}.")
    return count


def train_and_export(
    data_yaml: Path,
    task: str = "fdi",
    arch: str = "yolo",
    epochs: int = 60,
    imgsz: int = 640,
    batch: int = 16,
    copy_to_public: bool = False,
    project_dir: str = "runs/dental",
) -> Path:
    import torch

    device = 0 if torch.cuda.is_available() and os.environ.get("CUDA_VISIBLE_DEVICES") != "-1" else "cpu"
    if arch == "rtdetr":
        from ultralytics import RTDETR

        model = RTDETR("rtdetr-l.pt")
        effective_batch = min(batch, 8)
    else:
        from ultralytics import YOLO

        model = YOLO("yolo11n.pt")
        effective_batch = batch

    run_name = f"{task}_{arch}"
    model.train(
        data=str(data_yaml),
        epochs=epochs,
        imgsz=imgsz,
        batch=effective_batch,
        device=device,
        project=project_dir,
        name=run_name,
        exist_ok=True,
    )
    exported = Path(str(model.export(format="onnx", imgsz=imgsz, simplify=True, opset=17)))
    target_name = "dental-teeth-fdi.onnx" if task == "fdi" else "dental-conditions.onnx"

    if copy_to_public:
        public_models = Path("public/models")
        public_models.mkdir(parents=True, exist_ok=True)
        dest = public_models / target_name
        shutil.copy2(exported, dest)
        print(f"Copied exported model -> {dest}")
    else:
        print(f"Exported ONNX ready to copy to public/models/{target_name} -> {exported}")
    return exported


def main() -> None:
    parser = argparse.ArgumentParser(description="Train & export local browser dental ONNX models.")
    parser.add_argument("--task", choices=("fdi", "conditions", "both"), default="fdi")
    parser.add_argument("--arch", choices=("yolo", "rtdetr"), default="yolo")
    parser.add_argument("--epochs", type=int, default=60)
    parser.add_argument("--imgsz", type=int, default=640)
    parser.add_argument("--batch", type=int, default=16)
    parser.add_argument("--dataset-root", default="./datasets")
    parser.add_argument("--project-dir", default="./runs/dental")
    parser.add_argument("--exports-dir", default="./clinic_exports")
    parser.add_argument("--clinic-images-dir", default=None)
    parser.add_argument("--copy-to-public", action="store_true")
    args = parser.parse_args()

    tasks = ("fdi", "conditions") if args.task == "both" else (args.task,)
    for task in tasks:
        ds_dir = str(Path(args.dataset_root) / f"dental_{task}")
        yaml_cfg = prepare_dentex_yolo_dataset(ds_dir, task=task)
        added = merge_clinic_exports(
            args.exports_dir,
            dataset_dir=ds_dir,
            clinic_images_dir=args.clinic_images_dir,
            task=task,
        )
        print(f"[{task}] Prepared DENTEX + {added} paired clinic active-learning samples.")
        train_and_export(
            yaml_cfg,
            task=task,
            arch=args.arch,
            epochs=args.epochs,
            imgsz=args.imgsz,
            batch=args.batch,
            copy_to_public=args.copy_to_public,
            project_dir=args.project_dir,
        )


if __name__ == "__main__":
    main()
