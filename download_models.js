import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const token = process.env.HF_TOKEN;
if (!token) {
  console.log("Info: HF_TOKEN environment variable not set. Downloading public files without authentication.");
}

const headers = token ? { "Authorization": `Bearer ${token}` } : {};
const destDir = "public/models";

if (!fs.existsSync(destDir)) {
  fs.mkdirSync(destDir, { recursive: true });
}

async function downloadFile(url, dest) {
  if (fs.existsSync(dest)) {
    console.log(`  ${path.basename(dest)} already exists. Skipping.`);
    return;
  }
  console.log(`  ${path.basename(dest)}`);
  
  const response = await fetch(url, { headers });
  if (!response.ok) {
    console.warn(`  Warning: Failed to download ${url}: ${response.statusText}. Skipping this file.`);
    return;
  }
  
  await pipeline(
    Readable.fromWeb(response.body),
    fs.createWriteStream(dest)
  );
}

async function main() {
  try {
    // ---------- Whisper tiny (ONNX) ----------
    const whisperBase = "https://huggingface.co/onnx-community/whisper-tiny/resolve/main";
    const whisperFiles = [
      "onnx/encoder_model.onnx",
      "onnx/decoder_model.onnx",
      "tokenizer.json",
      "config.json"
    ];
    
    console.log("Downloading Whisper tiny model...");
    for (const f of whisperFiles) {
      const url = `${whisperBase}/${f}`;
      const filename = path.basename(f);
      const out = path.join(destDir, filename);
      await downloadFile(url, out);
    }
    
    // ---------- BLIP Image Captioning (ONNX) ----------
    const blipBase = "https://huggingface.co/Xenova/blip-image-captioning-base-onnx/resolve/main";
    const blipFiles = [
      "onnx/model.onnx",
      "config.json",
      "preprocessor_config.json"
    ];
    
    console.log("Downloading BLIP image captioning model...");
    for (const f of blipFiles) {
      const url = `${blipBase}/${f}`;
      const filename = path.basename(f);
      const out = path.join(destDir, filename);
      await downloadFile(url, out);
    }
    
    console.log("All model files downloaded successfully.");
  } catch (err) {
    console.error("Error downloading models:", err);
    process.exit(1);
  }
}

main();
