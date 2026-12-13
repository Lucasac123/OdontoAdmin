/**
 * Downloads the TEST-ONLY candidate FDI model into public/test-models/.
 * Source: Waheed007/dental-teeth-yolo26s-seg (yolo26s-seg-teeth-fp16w.onnx)
 * License: AGPL-3.0 — private local test only. Do NOT commit the .onnx file
 * (it is gitignored) and do NOT ship it in the product without complying
 * with AGPL-3.0 (source disclosure for network users, same-license terms).
 * Usage: node scripts/download-fdi-candidate.mjs
 */
import { createHash } from 'node:crypto';
import { mkdir, writeFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const URL =
  'https://huggingface.co/Waheed007/dental-teeth-yolo26s-seg/resolve/main/yolo26s-seg-teeth-fp16w.onnx';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'public', 'test-models');
const outFile = join(outDir, 'waheed-fdi-seg-fp16.onnx');

await mkdir(outDir, { recursive: true });
console.log(`Baixando ${URL} ...`);
const res = await fetch(URL);
if (!res.ok) throw new Error(`Falha no download: HTTP ${res.status}`);
const buffer = Buffer.from(await res.arrayBuffer());
await writeFile(outFile, buffer);
const info = await stat(outFile);
const sha256 = createHash('sha256').update(buffer).digest('hex');
console.log(`Salvo em public/test-models/waheed-fdi-seg-fp16.onnx`);
console.log(`Tamanho: ${info.size} bytes`);
console.log(`SHA-256: ${sha256}`);
console.log('Licença AGPL-3.0: uso local em teste. Não distribuir sem cumprir a AGPL-3.0.');
