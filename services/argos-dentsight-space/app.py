from __future__ import annotations

import base64
import io
import os
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image
from pydantic import BaseModel

# Backends supported:
# - "gegesay89" (default, highest real-world OPG recall across 31 classes: Implant, Root Canal Treatment, Crown, Filling, Caries, Periapical lesion, Bone Loss, impacted tooth)
# - "argos" (Apache-2.0 Stage-2 conditions Mobe1/argos-dentsight-stage2-conditions-v4 + Stage-1 v5)
SPECIALIST_BACKEND = os.environ.get("SPECIALIST_BACKEND", "gegesay89").strip().lower()
GEGESAY_REPO = os.environ.get("GEGESAY_REPO", "gegesay89/dental-findings-yolo-detector")
GEGESAY_FILE = os.environ.get("GEGESAY_FILE", "dental_disease_panoramic_yolov8seg/best.pt")
GEGESAY_CONF = float(os.environ.get("GEGESAY_CONF", "0.25"))

ARGOS_STAGE1_REPO = os.environ.get("ARGOS_STAGE1_REPO", "Mobe1/argos-dentsight-stage1-fdi-v5")
ARGOS_STAGE2_REPO = os.environ.get("ARGOS_STAGE2_REPO", "Mobe1/argos-dentsight-stage2-conditions-v4")
ARGOS_STAGE1_THR = float(os.environ.get("ARGOS_STAGE1_THR", "0.025"))
ARGOS_STAGE2_THR = float(os.environ.get("ARGOS_STAGE2_THR", "0.01"))

FDI_ONNX_PATH = os.environ.get("FDI_ONNX_PATH", "").strip()
API_KEY = os.environ.get("DENTAL_SEG_API_KEY", "").strip()
HF_TOKEN = os.environ.get("HF_TOKEN", "").strip() or None

ADULT_OPG_FDI_THRESHOLD = 20
IOMIN_THRESHOLD = 0.45

app = FastAPI(title="OdontoAdmin Dental Specialist AI Service", version="2.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)

# Classes from `gegesay89` mapped cleanly to clinical relevance (ignoring noisy background anatomy)
GEGESAY_ALLOWED_CLASSES = {
    "Caries",
    "Crown",
    "Filling",
    "Implant",
    "Periapical lesion",
    "Retained root",
    "Root Canal Treatment",
    "Root Piece",
    "impacted tooth",
    "Bone Loss",
    "Fracture teeth",
    "Missing teeth",
    "Cyst",
    "Root resorption",
    "post - core",
}

_RUNTIME: Dict[str, Any] = {}


def _load_models() -> None:
    if _RUNTIME.get("loaded"):
        return

    from huggingface_hub import hf_hub_download

    if SPECIALIST_BACKEND == "gegesay89":
        from ultralytics import YOLO

        pt_path = hf_hub_download(GEGESAY_REPO, GEGESAY_FILE, token=HF_TOKEN)
        _RUNTIME["yolo_cond"] = YOLO(pt_path)
        _RUNTIME["model_info"] = f"{GEGESAY_REPO} ({GEGESAY_FILE})"
    else:
        import torch
        from transformers import AutoImageProcessor, AutoModelForObjectDetection

        device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        _RUNTIME["device"] = device
        _RUNTIME["proc_s1"] = AutoImageProcessor.from_pretrained(ARGOS_STAGE1_REPO, token=HF_TOKEN)
        _RUNTIME["model_s1"] = AutoModelForObjectDetection.from_pretrained(ARGOS_STAGE1_REPO, token=HF_TOKEN).to(device).eval()
        _RUNTIME["proc_s2"] = AutoImageProcessor.from_pretrained(ARGOS_STAGE2_REPO, token=HF_TOKEN)
        _RUNTIME["model_s2"] = AutoModelForObjectDetection.from_pretrained(ARGOS_STAGE2_REPO, token=HF_TOKEN).to(device).eval()
        _RUNTIME["model_info"] = f"{ARGOS_STAGE1_REPO}+{ARGOS_STAGE2_REPO}"

    if FDI_ONNX_PATH and os.path.exists(FDI_ONNX_PATH):
        from ultralytics import YOLO

        _RUNTIME["yolo_fdi"] = YOLO(FDI_ONNX_PATH, task="detect")
        _RUNTIME["model_info"] += f"+{os.path.basename(FDI_ONNX_PATH)}"

    _RUNTIME["loaded"] = True


_load_models()


class PredictRequest(BaseModel):
    imageBase64: str
    modality: str = "panoramica"
    confThreshold: Optional[float] = None


def _decode_image(raw_b64: str) -> Image.Image:
    payload = raw_b64.split(",", 1)[1] if "," in raw_b64 else raw_b64
    raw_bytes = base64.b64decode(payload)
    return Image.open(io.BytesIO(raw_bytes)).convert("RGB")


def _to_1000(box_xyxy: List[float], width: int, height: int) -> List[int]:
    x1, y1, x2, y2 = box_xyxy
    ymin = max(0, min(1000, round((min(y1, y2) / max(1, height)) * 1000)))
    xmin = max(0, min(1000, round((min(x1, x2) / max(1, width)) * 1000)))
    ymax = max(0, min(1000, round((max(y1, y2) / max(1, height)) * 1000)))
    xmax = max(0, min(1000, round((max(x1, x2) / max(1, width)) * 1000)))
    return [ymin, xmin, ymax, xmax]


def _box_area(b: List[int]) -> int:
    return max(0, b[2] - b[0]) * max(0, b[3] - b[1])


def _compute_iomin(a: List[int], b: List[int]) -> float:
    iy1 = max(a[0], b[0])
    ix1 = max(a[1], b[1])
    iy2 = min(a[2], b[2])
    ix2 = min(a[3], b[3])
    inter = max(0, iy2 - iy1) * max(0, ix2 - ix1)
    denom = min(_box_area(a), _box_area(b))
    return float(inter / denom) if denom > 0 else 0.0


@app.get("/health")
def health() -> Dict[str, Any]:
    return {
        "ok": True,
        "backend": SPECIALIST_BACKEND,
        "modelInfo": _RUNTIME.get("model_info", ""),
    }


@app.post("/predict")
def predict(req: PredictRequest, authorization: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    if API_KEY and authorization != f"Bearer {API_KEY}":
        raise HTTPException(status_code=401, detail="Invalid bearer token")

    pil = _decode_image(req.imageBase64)
    w, h = pil.size

    segments: List[Dict[str, Any]] = []
    conditions: List[Dict[str, Any]] = []

    if "yolo_fdi" in _RUNTIME:
        fdi_res = _RUNTIME["yolo_fdi"].predict(pil, conf=0.35, verbose=False)[0]
        fdi_names = fdi_res.names
        best_by_fdi: Dict[int, Dict[str, Any]] = {}
        for box in fdi_res.boxes:
            cls_idx = int(box.cls[0])
            conf = float(box.conf[0])
            fdi_str = str(fdi_names[cls_idx])
            if not fdi_str.isdigit():
                continue
            fdi = int(fdi_str)
            cur = best_by_fdi.get(fdi)
            if cur is None or conf > cur["score"]:
                arch = "upper" if fdi // 10 in (1, 2, 5, 6) else "lower"
                best_by_fdi[fdi] = {
                    "toothNumber": fdi,
                    "label": f"{arch} tooth {fdi}",
                    "score": conf,
                    "box2d": _to_1000(box.xyxy[0].tolist(), w, h),
                }
        segments = [
            {"toothNumber": s["toothNumber"], "label": s["label"], "box2d": s["box2d"]}
            for s in sorted(best_by_fdi.values(), key=lambda x: x["toothNumber"])
        ]

    if SPECIALIST_BACKEND == "gegesay89":
        model = _RUNTIME["yolo_cond"]
        conf_thr = float(req.confThreshold) if req.confThreshold is not None else GEGESAY_CONF
        res = model.predict(pil, conf=conf_thr, iou=0.45, verbose=False)[0]
        names = res.names
        for box in res.boxes:
            cls_idx = int(box.cls[0])
            conf = float(box.conf[0])
            cname = str(names[cls_idx])
            if cname not in GEGESAY_ALLOWED_CLASSES:
                continue
            if cname == "Implant" and conf < 0.45:
                continue
            box2d = _to_1000(box.xyxy[0].tolist(), w, h)
            assigned_tooth: Optional[int] = None
            if segments and cname != "Missing teeth":
                best_iomin = 0.0
                for seg in segments:
                    iomin = _compute_iomin(box2d, seg["box2d"])
                    if iomin >= IOMIN_THRESHOLD and iomin > best_iomin:
                        best_iomin = iomin
                        assigned_tooth = seg["toothNumber"]
            conditions.append(
                {
                    "className": cname,
                    "confidence": round(conf, 4),
                    "box2d": box2d,
                    **({"toothNumber": assigned_tooth} if assigned_tooth is not None else {}),
                }
            )
    else:
        import torch

        device = _RUNTIME["device"]
        target_sizes = torch.tensor([[h, w]], device=device)
        in1 = _RUNTIME["proc_s1"](images=pil, return_tensors="pt").to(device)
        in2 = _RUNTIME["proc_s2"](images=pil, return_tensors="pt").to(device)
        with torch.no_grad():
            out1 = _RUNTIME["model_s1"](**in1)
            out2 = _RUNTIME["model_s2"](**in2)
        res1 = _RUNTIME["proc_s1"].post_process_object_detection(out1, threshold=ARGOS_STAGE1_THR, target_sizes=target_sizes)[0]
        res2 = _RUNTIME["proc_s2"].post_process_object_detection(out2, threshold=ARGOS_STAGE2_THR, target_sizes=target_sizes)[0]

        if not segments:
            best_by_fdi = {}
            id2l1 = _RUNTIME["model_s1"].config.id2label
            for box, score, lid in zip(res1["boxes"].cpu().tolist(), res1["scores"].cpu().tolist(), res1["labels"].cpu().tolist()):
                fdi_str = str(id2l1.get(int(lid), ""))
                if not fdi_str.isdigit():
                    continue
                fdi = int(fdi_str)
                cur = best_by_fdi.get(fdi)
                if cur is None or float(score) > cur["score"]:
                    arch = "upper" if fdi // 10 in (1, 2, 5, 6) else "lower"
                    best_by_fdi[fdi] = {
                        "toothNumber": fdi,
                        "label": f"{arch} tooth {fdi}",
                        "score": float(score),
                        "box2d": _to_1000(box, w, h),
                    }
            segments = [
                {"toothNumber": s["toothNumber"], "label": s["label"], "box2d": s["box2d"]}
                for s in sorted(best_by_fdi.values(), key=lambda x: x["toothNumber"])
            ]

        id2l2 = _RUNTIME["model_s2"].config.id2label
        is_adult_opg = len(segments) >= ADULT_OPG_FDI_THRESHOLD
        raw_conds = sorted(
            zip(res2["boxes"].cpu().tolist(), res2["scores"].cpu().tolist(), res2["labels"].cpu().tolist()),
            key=lambda item: -float(item[1]),
        )[:30]
        for box, score, lid in raw_conds:
            cname = str(id2l2.get(int(lid), lid))
            if is_adult_opg and cname == "tooth-bud":
                continue
            box2d = _to_1000(box, w, h)
            assigned_tooth = None
            if cname != "implant" and segments:
                best_iomin = 0.0
                for seg in segments:
                    iomin = _compute_iomin(box2d, seg["box2d"])
                    if iomin >= IOMIN_THRESHOLD and iomin > best_iomin:
                        best_iomin = iomin
                        assigned_tooth = seg["toothNumber"]
            conditions.append(
                {
                    "className": cname,
                    "confidence": round(float(score), 4),
                    "box2d": box2d,
                    **({"toothNumber": assigned_tooth} if assigned_tooth is not None else {}),
                }
            )

    return {
        "segments": segments,
        "conditions": conditions,
        "modelInfo": _RUNTIME.get("model_info", ""),
    }
