# Local Client-Side ONNX Models (`Diagnóstico Visual`)

`onnxruntime-web` WASM binaries live in `public/models/ort/` for zero-latency same-origin loading in production (lazy-loaded strictly when running **Diagnóstico IA**).

## 1. Local Pathology Detector (`/models/dental-pathology.onnx`) — BUNDLED
`dental-pathology.onnx` (10.6 MB, YOLO11n `[1,7,8400]`) now ships in `public/models/`, so detection is 100% free/offline-first with no Hugging Face download at runtime. Source: `liodon-ai/dental-panoramic-detector` `best.onnx` (`CC-BY-NC-4.0`, trained on 9,928 DENTEX + OralXrays-9 images: `caries`, `periapical_lesion`, `impacted_tooth`). Verified 2026-12-09 against real panoramic radiographs: FDI/pathology boxes land on the correct teeth with 0.80–0.94 confidence. `onnxDentalDetector.ts` still falls back to caching the HF copy in the browser `Cache API` (`odontoadmin-onnx-v3`) if the bundled file is ever removed.

## 2. Argos-DentSight Specialist Models (`/models/dental-teeth-fdi.onnx` + `/models/dental-conditions.onnx`)
You can generate both browser-ready D-FINE ONNX models 100% for free from Hugging Face using:
```bash
python scripts/export_argos_dentsight_onnx.py --out-dir public/models --quantize matmul-int8
```
- `/models/dental-teeth-fdi.onnx` (`Mobe1/argos-dentsight-stage1-fdi-v5`, 32 FDI teeth, `CC-BY-NC-SA-4.0`): replaces slow Stage-1 VLM calls with local sub-second 32-FDI anchoring in WebGPU/WASM.
- `/models/dental-conditions.onnx` (`Mobe1/argos-dentsight-stage2-conditions-v4`, **Apache-2.0**, 13 classes: `RC-treated`, `implant`, `crown`, `bridge`, `impacted`, `root-stump`, `restoration`, `caries`, `periapical-radiolucency`, etc.): explicitly separates endodontic root canals (`RC-treated`) from titanium implants (`implant`).

## 3. Free Cloud Hugging Face Space Option (`VITE_DENTAL_SEG_ENDPOINT`)
Instead of hosting large `.onnx` files in `public/models/`, deploy `services/argos-dentsight-space/` to a free Hugging Face Docker Space and set `VITE_DENTAL_SEG_ENDPOINT` in `.env` / Vercel.

## 4. Clinic Active-Learning Training (Colab T4 Free Tier)
Export clinician-reviewed anonymized manifests via **Exportar dataset YOLO** in the viewer and train/export your own clinic-calibrated model (or Apache-2.0 RT-DETR for full commercial use):
```bash
python scripts/train_dental_fdi_onnx.py --task fdi --arch rtdetr --copy-to-public
```

## 5. Candidato FDI-seg em TESTE (`/test-models/waheed-fdi-seg-fp16.onnx`) — NÃO embarcar no produto
- Fonte: `Waheed007/dental-teeth-yolo26s-seg` (`yolo26s-seg-teeth-fp16w.onnx`, 21.060.140 bytes), YOLO26s-seg de segmentação + numeração FDI 11–48 em panorâmica, entrada `[1,3,512,1024]`. Licença **AGPL-3.0** (também registrada nos metadados do próprio arquivo ONNX).
- Baixar só localmente para teste: `node scripts/download-fdi-candidate.mjs` (grava em `public/test-models/`, ignorado pelo Git). Ativar a comparação com `?fdiCandidateTest=1` na URL; desligado por padrão. O modelo FDI atual continua sendo o padrão.
- **O que a AGPL-3.0 exige se o modelo entrar no produto:** licenciar o trabalho derivado/combinado sob a AGPL-3.0, disponibilizar o código-fonte completo correspondente aos usuários que interagem pela rede (cláusula de rede da AGPL), manter avisos de copyright/licença e não impor restrições adicionais. Na prática, embutir pesos AGPL num app fechado tende a exigir abrir o código do app sob AGPL-3.0 ou obter licença comercial do detentor — decidir antes, com o autor/contador se for o caso. Uso privado local de teste não dispara essas obrigações; distribuir/publicar o app com o modelo, sim.
- O complemento EuricoGVP YOLO26 (9 classes, AGPL-3.0, sem versão de navegador) **não** foi embutido.
