import * as THREE from 'three';
import { STLLoader } from 'three-stdlib';
import daikon from 'daikon';

export interface CompressedImageResult {
  dataUrl: string;
  base64: string;
  mimeType: 'image/jpeg';
  sizeBytes: number;
  width: number;
  height: number;
}

export interface StlAnalysisResult {
  geometry: THREE.BufferGeometry;
  base64: string;
  metadataSummary: string;
  triangleCount: number;
  dimensionsMm: { x: number; y: number; z: number };
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Não foi possível decodificar a imagem selecionada.'));
    img.src = src;
  });
}

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Falha ao ler arquivo local.'));
    reader.readAsDataURL(file);
  });
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return window.btoa(binary);
}

/**
 * Compresses and scales an image file so it fits comfortably under Vercel's 4.5 MB payload limit
 * while keeping crisp diagnostic detail for dental radiographs and clinical photos.
 */
export async function compressImageForAI(
  file: File | Blob,
  maxDim = 1600,
  quality = 0.84
): Promise<CompressedImageResult> {
  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImageElement(rawDataUrl);

  let targetW = img.naturalWidth || img.width;
  let targetH = img.naturalHeight || img.height;

  if (targetW > maxDim || targetH > maxDim) {
    const scale = maxDim / Math.max(targetW, targetH);
    targetW = Math.max(1, Math.round(targetW * scale));
    targetH = Math.max(1, Math.round(targetH * scale));
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Contexto 2D indisponível para otimizar a imagem.');
  }

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  let currentQuality = quality;
  let dataUrl = canvas.toDataURL('image/jpeg', currentQuality);

  // Ensure compressed base64 stays well below 2.5 MB
  while (dataUrl.length > 3_200_000 && currentQuality > 0.45) {
    currentQuality -= 0.1;
    dataUrl = canvas.toDataURL('image/jpeg', currentQuality);
  }

  const base64 = dataUrl.split(',')[1] || '';
  const sizeBytes = Math.ceil((base64.length * 3) / 4);

  return {
    dataUrl,
    base64,
    mimeType: 'image/jpeg',
    sizeBytes,
    width: targetW,
    height: targetH,
  };
}

/**
 * Generates a lightweight thumbnail (~10-20 KB) safe for Firestore / localStorage session history.
 */
export async function createThumbnailDataUrl(
  dataUrl: string,
  maxDim = 220,
  quality = 0.65
): Promise<string | null> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
  try {
    const img = await loadImageElement(dataUrl);
    let targetW = img.naturalWidth || img.width;
    let targetH = img.naturalHeight || img.height;
    if (targetW > maxDim || targetH > maxDim) {
      const scale = maxDim / Math.max(targetW, targetH);
      targetW = Math.max(1, Math.round(targetW * scale));
      targetH = Math.max(1, Math.round(targetH * scale));
    }
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, targetW, targetH);
    return canvas.toDataURL('image/jpeg', quality);
  } catch {
    return null;
  }
}

/**
 * Converts a single-frame DICOM (.dcm) buffer to a normalized JPEG image suitable for Gemini Vision.
 */
export async function parseDicomToJpeg(
  arrayBuffer: ArrayBuffer
): Promise<CompressedImageResult> {
  const dataView = new DataView(arrayBuffer);
  // @ts-ignore - daikon types may be partial
  const dcmImage = daikon.Series.parseImage(dataView);
  if (!dcmImage) {
    throw new Error('Não foi possível extrair os pixels deste arquivo DICOM.');
  }

  const cols = dcmImage.getCols();
  const rows = dcmImage.getRows();
  const rawPixels = dcmImage.getInterpretedData();

  if (!cols || !rows || !rawPixels || rawPixels.length === 0) {
    throw new Error('Arquivo DICOM sem matriz de imagem válida.');
  }

  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < rawPixels.length; i++) {
    const v = rawPixels[i];
    if (v < min) min = v;
    if (v > max) max = v;
  }

  const range = max - min || 1;
  const canvas = document.createElement('canvas');
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Contexto 2D indisponível para renderizar DICOM.');
  }

  const canvasImg = ctx.createImageData(cols, rows);
  for (let i = 0; i < rawPixels.length; i++) {
    const val = Math.max(0, Math.min(255, Math.round(((rawPixels[i] - min) / range) * 255)));
    const idx = i * 4;
    canvasImg.data[idx] = val;
    canvasImg.data[idx + 1] = val;
    canvasImg.data[idx + 2] = val;
    canvasImg.data[idx + 3] = 255;
  }
  ctx.putImageData(canvasImg, 0, 0);

  const blob: Blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Falha ao converter DICOM para JPEG.'))),
      'image/jpeg',
      0.88
    );
  });

  return compressImageForAI(blob, 1600, 0.86);
}

/**
 * Parses an STL 3D mesh and extracts geometric dimensions so Gemini can analyze it
 * without sending unsupported binary application/sla inlineData.
 */
export function analyzeStlBuffer(arrayBuffer: ArrayBuffer, fileName = 'modelo.stl'): StlAnalysisResult {
  const loader = new STLLoader();
  const geom = loader.parse(arrayBuffer);
  geom.computeVertexNormals();
  geom.computeBoundingBox();

  const box = geom.boundingBox;
  const size = new THREE.Vector3();
  if (box) {
    box.getSize(size);
  }
  geom.center();

  const posAttr = geom.getAttribute('position');
  const vertexCount = posAttr ? posAttr.count : 0;
  const triangleCount = geom.index ? Math.floor(geom.index.count / 3) : Math.floor(vertexCount / 3);

  const dimensionsMm = {
    x: Number(size.x.toFixed(2)),
    y: Number(size.y.toFixed(2)),
    z: Number(size.z.toFixed(2)),
  };

  const metadataSummary =
    `Arquivo 3D STL "${fileName}": ` +
    `${triangleCount.toLocaleString('pt-BR')} triângulos, ` +
    `${vertexCount.toLocaleString('pt-BR')} vértices, ` +
    `dimensões do bounding box = ${dimensionsMm.x} x ${dimensionsMm.y} x ${dimensionsMm.z} mm.`;

  return {
    geometry: geom,
    base64: arrayBufferToBase64(arrayBuffer),
    metadataSummary,
    triangleCount,
    dimensionsMm,
  };
}
