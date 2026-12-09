---
title: OdontoAdmin Dental Specialist AI
emoji: 🦷
colorFrom: blue
colorTo: teal
sdk: docker
app_port: 7860
pinned: false
---

# OdontoAdmin Dental Specialist Microservice (100% Gratuito)

Microsserviço FastAPI compatível com `VITE_DENTAL_SEG_ENDPOINT` para executar gratuitamente no Hugging Face Spaces (CPU Basic 16 GB RAM gratuito ou GPU):

- **Backend padrão (`SPECIALIST_BACKEND=gegesay89`)**: `gegesay89/dental-findings-yolo-detector` (YOLOv8x-seg 31 classes: `Implant`, `Root Canal Treatment`, `Crown`, `Filling`, `Caries`, `Periapical lesion`, `Bone Loss`, `impacted tooth`, `Retained root`, `Missing teeth`, `Cyst`, `Root resorption`, `post - core`).
- **Backend alternativo Apache-2.0 (`SPECIALIST_BACKEND=argos`)**: `Mobe1/argos-dentsight-stage2-conditions-v4` (**Apache-2.0**) + `Mobe1/argos-dentsight-stage1-fdi-v5` (nota: `argos` possui confiança comprimida em D-FINE `0.005..0.05` vs `gegesay89` `0.45..0.93`).
- **Stage-1 FDI opcional (`FDI_ONNX_PATH`)**: se apontado para um modelo 32-FDI treinado com `scripts/train_dental_fdi_onnx.py` no DENTEX, retorna também os 32 dentes FDI ancorados sem precisar do Estágio 1 no Gemini.

## Deploy gratuito no Hugging Face Spaces (5 minutos)

1. Crie um Space gratuito em https://huggingface.co/new-space escolhendo **Docker** (`CPU Basic`).
2. Envie os arquivos de `services/argos-dentsight-space/` (`Dockerfile`, `requirements.txt`, `app.py`, `README.md`).
3. (Opcional) Defina `DENTAL_SEG_API_KEY` em **Settings > Variables and secrets**.
4. Configure na Vercel / `.env`:
   - `VITE_DENTAL_SEG_ENDPOINT=https://<seu-usuario>-<seu-space>.hf.space/predict`
   - `VITE_DENTAL_SEG_API_KEY=<sua-chave-opcional>`

> **Aviso de licença**: `gegesay89/dental-findings-yolo-detector` tem licença de demonstração educacional (`other`); para uso comercial irrestrito em clínica, treine seu próprio modelo `rtdetr` (Apache-2.0) usando `scripts/train_dental_fdi_onnx.py`.
