import { upload } from '@vercel/blob/client';
import { auth } from '../firebase';
import { getCustomApiKey } from './gemini';
import { ClinicProfile } from '../hooks/useClinicProfile';
import {
  StudioFormat,
  StudioSubtitleCue,
  StudioVoiceoverEngine,
} from '../types/marketingStudio';

export const GEMINI_CONSENT_PHRASE_PT_BR =
  'Eu sou o proprietário desta voz e autorizo o Google a usá-la para criar um modelo de voz sintética.';

async function getAuthHeaders(): Promise<Record<string, string>> {
  await auth.authStateReady().catch(() => {});
  const idToken = await auth.currentUser?.getIdToken().catch(() => null);
  const customKey = getCustomApiKey();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (idToken) {
    headers['Authorization'] = `Bearer ${idToken}`;
  }
  if (customKey) {
    headers['x-gemini-api-key'] = customKey;
  }
  return headers;
}

/**
 * Uploads an image, video, or audio Blob/File directly from the browser to Vercel Blob
 * (avoiding the 4.5MB Vercel serverless body limit), falling back to a local object/data URL
 * when BLOB_READ_WRITE_TOKEN is not active in development.
 */
export async function uploadFileToStudioBlob(
  file: Blob,
  fileName: string,
  folder: 'images' | 'videos' | 'audio' | 'exports' | 'html' | 'fonts' = 'videos',
  onProgress?: (pct: number) => void
): Promise<{ url: string; storage: 'blob' | 'local' }> {
  await auth.authStateReady().catch(() => {});
  const uid = auth.currentUser?.uid || 'local';
  const idToken = await auth.currentUser?.getIdToken().catch(() => null);

  if (idToken) {
    try {
      const statusRes = await fetch('/api/studio-blob', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const statusData = await statusRes.json().catch(() => ({}));
      if (statusRes.ok && statusData?.configured) {
        const cleanName = fileName.replace(/[^a-zA-Z0-9._-]+/g, '-');
        const pathname = `studio/${uid}/${folder}/${Date.now()}-${cleanName}`;
        const blobResult = await upload(pathname, file, {
          access: 'public',
          handleUploadUrl: '/api/studio-blob',
          clientPayload: JSON.stringify({ idToken }),
          onUploadProgress: (evt) => {
            if (onProgress && typeof evt.percentage === 'number') {
              onProgress(Math.round(evt.percentage));
            }
          },
        });
        return { url: blobResult.url, storage: 'blob' };
      }
    } catch (err) {
      console.warn('[studioAiMediaService] Blob upload fallback to local:', err);
    }
  }

  return {
    url: URL.createObjectURL(file),
    storage: 'local',
  };
}

export async function deleteStudioBlobUrl(url: string): Promise<void> {
  if (!url || !url.startsWith('https://')) return;
  const headers = await getAuthHeaders();
  await fetch('/api/studio-blob', {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'delete', url }),
  }).catch(() => {});
}

export async function generateStudioImageWithAI({
  prompt,
  aspectRatio,
  referenceImageUrls,
  brandContext,
  clinicProfile,
}: {
  prompt: string;
  aspectRatio: '3:4' | '1:1' | '9:16' | '4:5' | '16:9';
  referenceImageUrls?: string[];
  brandContext?: string;
  clinicProfile?: Partial<ClinicProfile>;
}): Promise<{ url: string; mimeType: string; storage: string; model: string }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/studio-ai-media', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      action: 'generate_image',
      prompt,
      aspectRatio,
      referenceImageUrls,
      brandContext,
      clinicProfile,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || 'Não foi possível gerar a imagem com IA.');
  }
  return data;
}

export async function enhanceClinicPhotoWithAI({
  sourceImageUrl,
  preset = 'lighting_warm',
  customInstruction,
  aspectRatio = '4:5',
  brandContext,
  clinicProfile,
}: {
  sourceImageUrl: string;
  preset?: 'lighting_warm' | 'clean_studio' | 'portrait_depth';
  customInstruction?: string;
  aspectRatio?: '3:4' | '1:1' | '9:16' | '4:5';
  brandContext?: string;
  clinicProfile?: Partial<ClinicProfile>;
}): Promise<{ url: string; mimeType: string; storage: string; model: string }> {
  const presetDirections: Record<string, string> = {
    lighting_warm:
      'Enhance lighting with soft natural window light and warm editorial color balance, keep the exact real clinical environment, people and facial identity completely faithful without distorting anatomy.',
    clean_studio:
      'Clean up background clutter slightly, balance white balance for crisp bright architectural clinical tones, natural photography without plastic skin or exaggerated HDR.',
    portrait_depth:
      'Create subtle natural shallow depth-of-field background separation and balanced skin tones while keeping 100% real identity and dental setting.',
  };

  const prompt = [
    presetDirections[preset] || presetDirections.lighting_warm,
    customInstruction?.trim() ? `Extra refinement: ${customInstruction.trim()}` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const headers = await getAuthHeaders();
  const res = await fetch('/api/studio-ai-media', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      action: 'edit_image',
      prompt,
      aspectRatio,
      referenceImageUrls: [sourceImageUrl],
      brandContext,
      clinicProfile,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || 'Não foi possível tratar a foto com IA.');
  }
  return data;
}

export async function startStudioVideoWithAI({
  task,
  prompt,
  aspectRatio = '9:16',
  resolution = '720p',
  duration = 8,
  firstFrameUrl,
  lastFrameUrl,
  sourceVideoUrl,
  referenceImageUrls,
  previousInteractionId,
}: {
  task: 'text_to_video' | 'image_to_video' | 'edit' | 'extend';
  prompt: string;
  aspectRatio?: '9:16' | '16:9';
  resolution?: '720p' | '1080p';
  duration?: number;
  firstFrameUrl?: string;
  lastFrameUrl?: string;
  sourceVideoUrl?: string;
  referenceImageUrls?: string[];
  previousInteractionId?: string;
}): Promise<{ interactionId: string; status: string }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/studio-ai-media', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      action: 'start_video',
      task,
      prompt,
      aspectRatio,
      resolution,
      duration,
      firstFrameUrl,
      lastFrameUrl,
      sourceVideoUrl,
      referenceImageUrls,
      previousInteractionId,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok || !data?.interactionId) {
    throw new Error(
      data?.error || 'Não foi possível iniciar a geração de vídeo com IA.'
    );
  }
  return { interactionId: data.interactionId, status: data.status };
}

export async function pollStudioVideoUntilDone(
  interactionId: string,
  onTick?: (status: string, elapsedSec: number) => void,
  signal?: AbortSignal
): Promise<{ url: string; interactionId: string }> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < 240_000) {
    if (signal?.aborted) {
      throw new Error('Geração de vídeo cancelada.');
    }
    const headers = await getAuthHeaders();
    const res = await fetch('/api/studio-ai-media', {
      method: 'POST',
      headers,
      signal,
      body: JSON.stringify({ action: 'poll_video', interactionId }),
    });
    const data = await res.json().catch(() => ({}));
    if (data?.status === 'completed' && data?.url) {
      return { url: data.url, interactionId };
    }
    if (data?.status === 'failed' || data?.status === 'cancelled' || !res.ok) {
      throw new Error(
        data?.error || 'Falha durante a geração do vídeo no Gemini Omni.'
      );
    }
    onTick?.(
      String(data?.status || 'in_progress'),
      Math.round((Date.now() - startedAt) / 1000)
    );
    await new Promise((r) => setTimeout(r, 4000));
  }
  throw new Error('Tempo limite excedido ao aguardar geração do vídeo.');
}

/**
 * Encodes an AudioBuffer into a 24kHz (or custom sampleRate) mono 16-bit PCM WAV Base64 string.
 */
export function encodeAudioBufferToWavBase64(
  audioBuffer: AudioBuffer,
  targetSampleRate = 24000,
  maxDurationSec = 45
): string {
  const channelData = audioBuffer.getChannelData(0);
  const srcRate = audioBuffer.sampleRate;
  const maxSrcSamples = Math.min(
    channelData.length,
    Math.floor(srcRate * maxDurationSec)
  );
  const ratio = srcRate / targetSampleRate;
  const outLength = Math.max(1, Math.floor(maxSrcSamples / ratio));

  const wavBuffer = new ArrayBuffer(44 + outLength * 2);
  const view = new DataView(wavBuffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + outLength * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, targetSampleRate, true);
  view.setUint32(28, targetSampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, outLength * 2, true);

  let offset = 44;
  for (let i = 0; i < outLength; i++) {
    const srcIdx = Math.min(maxSrcSamples - 1, Math.floor(i * ratio));
    const sample = Math.max(-1, Math.min(1, channelData[srcIdx] || 0));
    view.setInt16(
      offset,
      sample < 0 ? sample * 0x8000 : sample * 0x7fff,
      true
    );
    offset += 2;
  }

  const bytes = new Uint8Array(wavBuffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function blobToWavBase64(
  blob: Blob,
  targetSampleRate = 24000,
  maxDurationSec = 45
): Promise<string> {
  const AudioCtx =
    window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuffer);
    return encodeAudioBufferToWavBase64(decoded, targetSampleRate, maxDurationSec);
  } finally {
    await ctx.close().catch(() => {});
  }
}

export async function transcribeVideoAudioWithAI({
  file,
  mediaUrl,
  durationSec,
}: {
  file?: File | null;
  mediaUrl?: string;
  durationSec: number;
}): Promise<{ fullTranscript: string; subtitles: StudioSubtitleCue[] }> {
  const headers = await getAuthHeaders();
  let audioBase64: string | undefined;
  let mimeType = 'audio/wav';

  if (file) {
    try {
      audioBase64 = await blobToWavBase64(file, 16000, 90);
      mimeType = 'audio/wav';
    } catch {
      // Fallback to mediaUrl if decodeAudioData fails on container
    }
  }

  if (!audioBase64 && (!mediaUrl || !mediaUrl.startsWith('https://'))) {
    throw new Error(
      'Não foi possível extrair o áudio do vídeo para transcrição.'
    );
  }

  const res = await fetch('/api/studio-ai-media', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      action: 'transcribe_audio',
      ...(audioBase64
        ? { audioBase64, mimeType }
        : { mediaUrl, mimeType: 'video/mp4' }),
      durationSec,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || 'Falha ao transcrever o áudio do vídeo.');
  }
  return {
    fullTranscript: data.fullTranscript || '',
    subtitles: Array.isArray(data.subtitles) ? data.subtitles : [],
  };
}

export async function cloneVoiceWithGemini({
  displayName,
  sourceAudioBlob,
  consentAudioBlob,
}: {
  displayName: string;
  sourceAudioBlob: Blob;
  consentAudioBlob: Blob;
}): Promise<{ voiceId: string; displayName: string; createdAt: string }> {
  const [sourceAudioBase64, consentAudioBase64] = await Promise.all([
    blobToWavBase64(sourceAudioBlob, 24000, 35),
    blobToWavBase64(consentAudioBlob, 24000, 20),
  ]);

  const headers = await getAuthHeaders();
  const res = await fetch('/api/studio-ai-media', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      action: 'clone_voice',
      displayName,
      sourceAudioBase64,
      consentAudioBase64,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || 'Não foi possível clonar a voz no Gemini.');
  }
  return {
    voiceId: data.voiceId,
    displayName: data.displayName,
    createdAt: data.createdAt,
  };
}

export async function generateStudioVoiceoverWithAI({
  text,
  engine,
  voiceId,
  presetVoice,
  style = 'acolhedor',
}: {
  text: string;
  engine: StudioVoiceoverEngine;
  voiceId?: string;
  presetVoice?: string;
  style?: 'acolhedor' | 'profissional' | 'dinamico';
}): Promise<{ url: string; mimeType: string; engine: StudioVoiceoverEngine }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/studio-ai-media', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      action: 'generate_voiceover',
      text,
      engine,
      voiceId,
      presetVoice,
      style,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok || !data?.url) {
    throw new Error(data?.error || 'Não foi possível gerar a narração por voz.');
  }
  return {
    url: data.url,
    mimeType: data.mimeType || 'audio/wav',
    engine: data.engine || engine,
  };
}

export async function publishStudioProjectToInstagram({
  projectId,
  format,
  mediaUrls,
  caption,
}: {
  projectId?: string;
  format: StudioFormat;
  mediaUrls: string[];
  caption: string;
}): Promise<{ instagramMediaId: string; publishedAt: string; username?: string }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/social-publish', {
    method: 'POST',
    headers,
    body: JSON.stringify({ projectId, format, mediaUrls, caption }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || 'Erro ao publicar no Instagram.');
  }
  return {
    instagramMediaId: data.instagramMediaId,
    publishedAt: data.publishedAt,
    username: data.username,
  };
}
