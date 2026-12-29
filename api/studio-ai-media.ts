import { GoogleGenAI } from '@google/genai';
import { put } from '@vercel/blob';
import { getPrimaryServerGeminiKey, sanitizeEnvValue } from './_lib/envKeys.js';
import { isFirestoreAdminConfigured } from './_lib/firestoreRest.js';
import {
  resolveFishAudioCredentials,
  resolveGeminiVoiceProfile,
  saveClinicIntegrations,
} from './_lib/marketingSecrets.js';
import { isBlockedIpAddress } from './_lib/urlSafety.js';
import { verifyFirebaseIdToken } from './_lib/verifyFirebaseAuth.js';

export const maxDuration = 300;

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

async function saveBufferToStudioBlob(
  uid: string,
  folder: 'images' | 'videos' | 'audio',
  ext: string,
  buffer: Buffer,
  contentType: string
): Promise<{ url: string; storage: 'blob' | 'data_url' }> {
  const blobToken = sanitizeEnvValue(process.env.BLOB_READ_WRITE_TOKEN);
  if (blobToken) {
    const pathname = `studio/${uid}/${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const uploaded = await put(pathname, buffer, {
      access: 'public',
      contentType,
      token: blobToken,
    });
    return { url: uploaded.url, storage: 'blob' };
  }
  return {
    url: `data:${contentType};base64,${buffer.toString('base64')}`,
    storage: 'data_url',
  };
}

function isSafeMediaFetchUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      isBlockedIpAddress(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function fetchMediaAsBuffer(
  source: string,
  fallbackMime: string
): Promise<{ buffer: Buffer; mimeType: string }> {
  const dataMatch = source.match(/^data:([^;]+);base64,(.+)$/);
  if (dataMatch) {
    return {
      mimeType: dataMatch[1],
      buffer: Buffer.from(dataMatch[2], 'base64'),
    };
  }
  if (!isSafeMediaFetchUrl(source)) {
    throw new Error('URL de mídia inválida ou não permitida (use HTTPS público).');
  }
  const res = await fetch(source);
  if (!res.ok) {
    throw new Error(`Não foi possível baixar mídia de entrada (HTTP ${res.status}).`);
  }
  const arrayBuffer = await res.arrayBuffer();
  const contentType = (res.headers.get('content-type') || fallbackMime)
    .split(';')[0]
    .trim();
  return {
    buffer: Buffer.from(arrayBuffer),
    mimeType: contentType || fallbackMime,
  };
}

async function uploadBufferToGeminiFiles(
  ai: GoogleGenAI,
  buffer: Buffer,
  mimeType: string,
  displayName: string
): Promise<{ uri: string; mimeType: string }> {
  const blob = new Blob([new Uint8Array(buffer)], { type: mimeType });
  let uploaded = await ai.files.upload({
    file: blob,
    config: { mimeType, displayName },
  });

  const startedAt = Date.now();
  while (uploaded.state === 'PROCESSING' && Date.now() - startedAt < 60_000) {
    await new Promise((r) => setTimeout(r, 1500));
    if (uploaded.name) {
      uploaded = await ai.files.get({ name: uploaded.name });
    }
  }
  if (uploaded.state === 'FAILED' || !uploaded.uri) {
    throw new Error('Falha ao processar arquivo na Gemini Files API.');
  }
  return { uri: uploaded.uri, mimeType: uploaded.mimeType || mimeType };
}

function mapAspectRatioForImage(ratio?: string): '3:4' | '1:1' | '9:16' | '16:9' {
  if (ratio === '1:1' || ratio === '9:16' || ratio === '16:9' || ratio === '3:4') {
    return ratio;
  }
  if (ratio === '4:5') return '3:4';
  return '3:4';
}

function buildCfoSafeImagePrompt(
  prompt: string,
  clinicProfile?: Record<string, any>,
  brandContext?: string
): string {
  const clinicLine = clinicProfile?.clinicName
    ? `Clínica: ${clinicProfile.clinicName} (${clinicProfile.specialty || 'Odontologia'}).`
    : 'Clínica odontológica brasileira moderna.';
  return [
    prompt.trim(),
    clinicLine,
    brandContext ? `Identidade visual e paleta: ${brandContext}.` : '',
    'Direção de arte editorial de saúde contemporânea: fotografia de estúdio ou ilustração minimalista sofisticada, iluminação natural suave, composição limpa com espaço negativo harmonioso para tipografia sobreposta.',
    'CRÍTICO: NÃO gere nenhum texto, letras, palavras, números, selos escritos, logos ou marcas d’água dentro da imagem.',
    'REGRAS ÉTICAS (CFO-118/2012 e CFO-196/2019): nunca gere montagens artificiais de "antes e depois" clínico, preços, descontos ou promessas sensacionalistas.',
  ]
    .filter(Boolean)
    .join(' ');
}

export async function POST(request: Request) {
  try {
    const authCheck = await verifyFirebaseIdToken(
      request.headers.get('authorization')
    );
    if (!authCheck.ok) {
      return jsonResponse({ error: authCheck.message }, authCheck.status);
    }

    const customKey = sanitizeEnvValue(request.headers.get('x-gemini-api-key'));
    const apiKey = customKey || getPrimaryServerGeminiKey();
    if (!apiKey) {
      return jsonResponse(
        {
          error:
            'Chave da API Gemini não configurada. Adicione sua chave Gemini nas Configurações de IA do app ou configure GEMINI_API_KEY no servidor.',
        },
        503
      );
    }

    const uid = authCheck.uid;
    const body = (await request.json().catch(() => null)) as Record<
      string,
      any
    > | null;
    if (!body || typeof body !== 'object') {
      return jsonResponse({ error: 'Corpo JSON inválido.' }, 400);
    }

    const action = String(body.action || '').trim();
    const ai = new GoogleGenAI({ apiKey });
    const aiBeta = new GoogleGenAI({ apiKey, apiVersion: 'v1beta' });

    // 1. IMAGE GENERATION & EDITING (gemini-nano-banana-3 with transparent fallback to gemini-nano-banana-2.1)
    if (action === 'generate_image' || action === 'edit_image') {
      const prompt = String(body.prompt || '').trim();
      if (!prompt) {
        return jsonResponse(
          { error: 'Informe um prompt para gerar ou editar a imagem.' },
          400
        );
      }

      const aspectRatio = mapAspectRatioForImage(body.aspectRatio);
      const requestedImageSize =
        body.imageSize === '1K' || body.imageSize === '4K' ? body.imageSize : '2K';
      const safePrompt = buildCfoSafeImagePrompt(
        prompt,
        body.clinicProfile,
        body.brandContext
      );
      const refUrls = Array.isArray(body.referenceImageUrls)
        ? body.referenceImageUrls
            .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
            .slice(0, 14)
        : [];

      const contentBlocks: any[] = [{ type: 'text', text: safePrompt }];
      const generateContentParts: any[] = [{ text: safePrompt }];

      for (const refUrl of refUrls) {
        try {
          const { buffer, mimeType } = await fetchMediaAsBuffer(refUrl, 'image/jpeg');
          const base64 = buffer.toString('base64');
          contentBlocks.push({
            type: 'image',
            data: base64,
            mime_type: mimeType,
          });
          generateContentParts.push({
            inlineData: { data: base64, mimeType },
          });
        } catch {
          // Skip invalid reference image without failing the whole generation
        }
      }

      let imageBase64 = '';
      let imageMime = 'image/png';
      let usedModel = 'gemini-nano-banana-3';

      const extractImageFromInteraction = (interaction: any): { data: string; mime: string } | null => {
        if (interaction?.output_image?.data) {
          return {
            data: interaction.output_image.data,
            mime: interaction.output_image.mime_type || 'image/png',
          };
        }
        const outputs = Array.isArray(interaction?.outputs) ? interaction.outputs : [];
        for (const out of outputs) {
          if (out?.type === 'image' && out?.data) {
            return {
              data: out.data,
              mime: out.mime_type || 'image/png',
            };
          }
        }
        return null;
      };

      // Attempt 1: Nano Banana 3 (v1beta Interactions API, 2K, medium thinking)
      try {
        const nb3Interaction = await (aiBeta.interactions as any).create({
          model: 'gemini-nano-banana-3',
          input:
            contentBlocks.length === 1
              ? safePrompt
              : contentBlocks,
          response_modalities: ['image'],
          generation_config: {
            thinking_level: 'medium',
            image_config: {
              aspect_ratio: aspectRatio,
              image_size: requestedImageSize,
            },
          },
        });
        const extracted = extractImageFromInteraction(nb3Interaction);
        if (extracted?.data) {
          imageBase64 = extracted.data;
          imageMime = extracted.mime;
          usedModel = 'gemini-nano-banana-3';
        }
      } catch (nb3Err) {
        console.warn('[studio-ai-media] Nano Banana 3 interactions fallback:', nb3Err);
      }

      // Attempt 2: Nano Banana 3 via v1beta generateContent
      if (!imageBase64) {
        try {
          const nb3GcRes = await aiBeta.models.generateContent({
            model: 'gemini-nano-banana-3',
            contents: [{ role: 'user', parts: generateContentParts }],
            config: {
              responseModalities: ['IMAGE'],
              imageConfig: { aspectRatio },
            },
          });
          const parts = nb3GcRes.candidates?.[0]?.content?.parts || [];
          const imgPart = parts.find((p: any) => p?.inlineData?.data);
          if (imgPart?.inlineData?.data) {
            imageBase64 = imgPart.inlineData.data;
            imageMime = imgPart.inlineData.mimeType || 'image/png';
            usedModel = 'gemini-nano-banana-3';
          }
        } catch (nb3GcErr) {
          console.warn('[studio-ai-media] Nano Banana 3 generateContent fallback:', nb3GcErr);
        }
      }

      // Attempt 3: Nano Banana 2.1 Interactions API (GA fallback)
      if (!imageBase64) {
        try {
          const interaction = await (ai.interactions as any).create({
            model: 'gemini-nano-banana-2.1',
            input:
              contentBlocks.length === 1
                ? safePrompt
                : [{ type: 'user_input', content: contentBlocks.slice(0, 7) }],
            response_modalities: ['image'],
            response_format: {
              type: 'image',
              aspect_ratio: aspectRatio,
              mime_type: 'image/png',
            },
          });

          const extracted = extractImageFromInteraction(interaction);
          if (extracted?.data) {
            imageBase64 = extracted.data;
            imageMime = extracted.mime;
            usedModel = 'gemini-nano-banana-2.1';
          }
        } catch (interErr) {
          console.warn('[studio-ai-media] Nano Banana 2.1 interactions fallback:', interErr);
        }
      }

      // Attempt 4: Nano Banana 2.1 generateContent (final fallback)
      if (!imageBase64) {
        const gcRes = await ai.models.generateContent({
          model: 'gemini-nano-banana-2.1',
          contents: [{ role: 'user', parts: generateContentParts.slice(0, 7) }],
          config: {
            responseModalities: ['IMAGE'],
            imageConfig: { aspectRatio },
          },
        });
        const parts = gcRes.candidates?.[0]?.content?.parts || [];
        const imgPart = parts.find((p: any) => p?.inlineData?.data);
        if (imgPart?.inlineData?.data) {
          imageBase64 = imgPart.inlineData.data;
          imageMime = imgPart.inlineData.mimeType || 'image/png';
          usedModel = 'gemini-nano-banana-2.1';
        }
      }

      if (!imageBase64) {
        return jsonResponse(
          { error: 'A IA não retornou uma imagem gerada. Tente refinar o prompt.' },
          502
        );
      }

      const ext = imageMime.includes('jpeg') ? 'jpg' : imageMime.includes('webp') ? 'webp' : 'png';
      const saved = await saveBufferToStudioBlob(
        uid,
        'images',
        ext,
        Buffer.from(imageBase64, 'base64'),
        imageMime
      );

      return jsonResponse({
        ok: true,
        url: saved.url,
        storage: saved.storage,
        mimeType: imageMime,
        model: usedModel,
      });
    }

    // 2. VIDEO GENERATION & EDITING (gemini-omni-1.2-flash, async background)
    if (action === 'start_video') {
      const prompt = String(body.prompt || '').trim();
      if (!prompt) {
        return jsonResponse(
          { error: 'Informe um prompt para gerar ou editar o vídeo.' },
          400
        );
      }

      const task = String(body.task || 'text_to_video') as
        | 'text_to_video'
        | 'image_to_video'
        | 'edit'
        | 'extend';
      const aspectRatio = body.aspectRatio === '16:9' ? '16:9' : '9:16';
      const resolution = body.resolution === '1080p' ? '1080p' : '720p';
      const hasFirstAndLast = Boolean(body.firstFrameUrl && body.lastFrameUrl);
      const maxDur = task === 'extend' || hasFirstAndLast ? 10 : 15;
      const durationSec = Math.min(maxDur, Math.max(3, Math.round(Number(body.duration) || 8)));

      const inputContent: any[] = [];
      const promptNotes: string[] = [
        prompt,
        'Conteúdo educativo odontológico ético conforme CFO-118/2012 (sem preços, descontos ou promessas sensacionalistas).',
      ];

      if (typeof body.sourceVideoUrl === 'string' && body.sourceVideoUrl.trim()) {
        const { buffer, mimeType } = await fetchMediaAsBuffer(
          body.sourceVideoUrl.trim(),
          'video/mp4'
        );
        const uploaded = await uploadBufferToGeminiFiles(
          ai,
          buffer,
          mimeType,
          'source-video.mp4'
        );
        inputContent.push({
          type: 'video',
          uri: uploaded.uri,
          mime_type: uploaded.mimeType,
        });
      }

      if (typeof body.firstFrameUrl === 'string' && body.firstFrameUrl.trim()) {
        const { buffer, mimeType } = await fetchMediaAsBuffer(
          body.firstFrameUrl.trim(),
          'image/jpeg'
        );
        const uploaded = await uploadBufferToGeminiFiles(
          ai,
          buffer,
          mimeType,
          'first-frame.jpg'
        );
        inputContent.push({
          type: 'image',
          uri: uploaded.uri,
          mime_type: uploaded.mimeType,
        });
        promptNotes.push('Use the first provided image as the starting frame.');
      }

      if (typeof body.lastFrameUrl === 'string' && body.lastFrameUrl.trim()) {
        const { buffer, mimeType } = await fetchMediaAsBuffer(
          body.lastFrameUrl.trim(),
          'image/jpeg'
        );
        const uploaded = await uploadBufferToGeminiFiles(
          ai,
          buffer,
          mimeType,
          'last-frame.jpg'
        );
        inputContent.push({
          type: 'image',
          uri: uploaded.uri,
          mime_type: uploaded.mimeType,
        });
        promptNotes.push('Use the second provided image as the ending frame.');
      }

      const refImages = Array.isArray(body.referenceImageUrls)
        ? body.referenceImageUrls
            .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
            .slice(0, 6)
        : [];
      for (let i = 0; i < refImages.length; i++) {
        try {
          const { buffer, mimeType } = await fetchMediaAsBuffer(
            refImages[i],
            'image/jpeg'
          );
          const uploaded = await uploadBufferToGeminiFiles(
            ai,
            buffer,
            mimeType,
            `ref-${i + 1}.jpg`
          );
          inputContent.push({
            type: 'image',
            uri: uploaded.uri,
            mime_type: uploaded.mimeType,
          });
        } catch {
          // skip failed ref
        }
      }

      inputContent.unshift({ type: 'text', text: promptNotes.join(' ') });

      const interaction = await ai.interactions.create({
        model: 'gemini-omni-1.2-flash',
        input: [{ type: 'user_input', content: inputContent }],
        background: true,
        ...(typeof body.previousInteractionId === 'string' &&
        body.previousInteractionId.trim()
          ? { previous_interaction_id: body.previousInteractionId.trim() }
          : {}),
        response_format: {
          type: 'video',
          aspect_ratio: aspectRatio,
          resolution,
          duration: `${durationSec}s`,
        },
        generation_config: {
          video_config: { task },
        },
      });

      return jsonResponse({
        ok: true,
        interactionId: interaction.id,
        status: interaction.status || 'in_progress',
      });
    }

    if (action === 'poll_video') {
      const interactionId = String(body.interactionId || '').trim();
      if (!interactionId) {
        return jsonResponse({ error: 'interactionId obrigatório.' }, 400);
      }

      const interaction = await ai.interactions.get(interactionId);
      if (interaction.status === 'failed' || interaction.status === 'cancelled') {
        const errMsg =
          interaction.errors?.[0]?.message ||
          `Geração de vídeo interrompida (${interaction.status}).`;
        return jsonResponse({
          ok: false,
          status: interaction.status,
          error: errMsg,
        });
      }

      if (interaction.status !== 'completed') {
        return jsonResponse({
          ok: true,
          status: interaction.status || 'in_progress',
          interactionId,
        });
      }

      let videoBuffer: Buffer | null = null;
      const vid = interaction.output_video;
      if (vid?.data) {
        videoBuffer = Buffer.from(vid.data, 'base64');
      } else if (vid?.uri) {
        const dlRes = await fetch(vid.uri, {
          headers: { 'x-goog-api-key': apiKey },
        });
        if (!dlRes.ok) {
          throw new Error(`Falha ao baixar vídeo gerado (HTTP ${dlRes.status}).`);
        }
        videoBuffer = Buffer.from(await dlRes.arrayBuffer());
      }

      if (!videoBuffer || videoBuffer.byteLength === 0) {
        return jsonResponse({
          ok: false,
          status: 'failed',
          error:
            'O modelo concluiu sem retornar conteúdo de vídeo (verifique disponibilidade regional ou reformule o prompt).',
        });
      }

      const saved = await saveBufferToStudioBlob(
        uid,
        'videos',
        'mp4',
        videoBuffer,
        vid?.mime_type || 'video/mp4'
      );

      return jsonResponse({
        ok: true,
        status: 'completed',
        url: saved.url,
        storage: saved.storage,
        interactionId,
        model: 'gemini-omni-1.2-flash',
      });
    }

    // 3. REAL SPEECH TRANSCRIPTION FOR VIDEO SUBTITLES (gemini-3.5-transcribe)
    if (action === 'transcribe_audio') {
      const mediaUrl = String(body.mediaUrl || '').trim();
      const audioBase64 = String(body.audioBase64 || '').trim();
      const mimeType = String(body.mimeType || 'audio/wav').trim();
      const durationSec = Math.max(1, Number(body.durationSec) || 15);

      if (!mediaUrl && !audioBase64) {
        return jsonResponse(
          { error: 'Envie audioBase64 ou mediaUrl para transcrever a fala.' },
          400
        );
      }

      let audioFileUri = '';
      let audioFileMime = mimeType;
      if (mediaUrl) {
        const { buffer, mimeType: fetchedMime } = await fetchMediaAsBuffer(
          mediaUrl,
          mimeType
        );
        const uploaded = await uploadBufferToGeminiFiles(
          ai,
          buffer,
          fetchedMime,
          'speech-source'
        );
        audioFileUri = uploaded.uri;
        audioFileMime = uploaded.mimeType;
      }

      const transcribeInstruction = `Transcreva exatamente o que é falado no áudio em Português do Brasil (PT-BR) e segmente em legendas curtas e sincronizadas estilo Instagram Reels.
RETORNE ESTRITAMENTE UM JSON VÁLIDO no formato:
{
  "fullTranscript": "Texto completo falado",
  "subtitles": [
    {
      "startSec": 0.0,
      "endSec": 2.3,
      "text": "Frase curta da legenda (máx 8 palavras)",
      "highlightWord": "palavra"
    }
  ]
}
Regras:
- Os tempos startSec e endSec devem ficar entre 0 e ${durationSec.toFixed(1)}.
- Se não houver fala audível, retorne subtitles: [] e fullTranscript: "".`;

      let rawJson = '';
      try {
        const mediaPart = audioFileUri
          ? { fileData: { fileUri: audioFileUri, mimeType: audioFileMime } }
          : { inlineData: { data: audioBase64, mimeType: audioFileMime } };

        const res = await ai.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: [
            {
              role: 'user',
              parts: [{ text: transcribeInstruction }, mediaPart],
            },
          ],
          config: { responseMimeType: 'application/json' },
        });
        rawJson = res.text || '';
      } catch {
        // Fallback to gemini-4-hydrogen multimodal audio understanding if needed
        const mediaPart = audioFileUri
          ? { fileData: { fileUri: audioFileUri, mimeType: audioFileMime } }
          : { inlineData: { data: audioBase64, mimeType: audioFileMime } };
        const res = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: [
            {
              role: 'user',
              parts: [{ text: transcribeInstruction }, mediaPart],
            },
          ],
          config: { responseMimeType: 'application/json' },
        });
        rawJson = res.text || '';
      }

      let parsed: any = {};
      try {
        parsed = JSON.parse(rawJson);
      } catch {
        const match = rawJson.match(/\{[\s\S]*\}/);
        if (match) parsed = JSON.parse(match[0]);
      }

      const subtitles = Array.isArray(parsed?.subtitles)
        ? parsed.subtitles
            .filter((s: any) => s && typeof s.text === 'string' && s.text.trim())
            .map((s: any, idx: number) => ({
              id: `sub_tr_${Date.now()}_${idx}`,
              startSec: Math.max(0, Number(s.startSec) || 0),
              endSec: Math.max(0.4, Number(s.endSec) || (Number(s.startSec) || 0) + 2),
              text: String(s.text).trim().slice(0, 90),
              highlightWord:
                typeof s.highlightWord === 'string'
                  ? s.highlightWord.trim()
                  : undefined,
            }))
        : [];

      return jsonResponse({
        ok: true,
        fullTranscript:
          typeof parsed?.fullTranscript === 'string' ? parsed.fullTranscript : '',
        subtitles,
      });
    }

    // 4. GEMINI VOICE REPLICATION (/v1beta/voices)
    if (action === 'clone_voice') {
      const displayName = String(body.displayName || 'Minha Voz Clínica')
        .trim()
        .slice(0, 60);
      const sourceAudioBase64 = String(body.sourceAudioBase64 || '').trim();
      const consentAudioBase64 = String(body.consentAudioBase64 || '').trim();

      if (!sourceAudioBase64 || !consentAudioBase64) {
        return jsonResponse(
          {
            error:
              'Grave os dois áudios em WAV (amostra de voz + frase oficial de consentimento em português).',
          },
          400
        );
      }

      const replicated = await aiBeta.voices.create({
        store: true,
        voice: {
          model: 'gemini-3.8-flash-tts',
          type: 'replicated',
          display_name: displayName,
          replicated: {
            source_audio: {
              mime_type: 'audio/wav',
              data: sourceAudioBase64,
            },
            consent_audio: {
              mime_type: 'audio/wav',
              data: consentAudioBase64,
            },
          },
        },
      });

      const voiceId = String((replicated as any).id || (replicated as any).key || '').trim();
      if (!voiceId) {
        return jsonResponse(
          { error: 'O Google não retornou um ID de voz replicada válido.' },
          502
        );
      }

      const createdAt = new Date().toISOString();
      if (isFirestoreAdminConfigured()) {
        await saveClinicIntegrations(uid, {
          geminiVoice: {
            voiceId,
            displayName,
            createdAt,
          },
        }).catch(() => {});
      }

      return jsonResponse({
        ok: true,
        voiceId,
        displayName,
        createdAt,
        provider: 'gemini',
      });
    }

    // 5. VOICEOVER / NARRATION GENERATION (Gemini Cloned / Preset OR Fish Audio)
    if (action === 'generate_voiceover') {
      const text = String(body.text || '').trim();
      if (!text) {
        return jsonResponse(
          { error: 'Informe o texto do roteiro para gerar a narração.' },
          400
        );
      }

      const engine = String(body.engine || 'gemini_preset') as
        | 'gemini_cloned'
        | 'gemini_preset'
        | 'fish_audio';
      const style = String(body.style || 'acolhedor');

      if (engine === 'fish_audio') {
        const fishCreds = await resolveFishAudioCredentials(uid);
        if (!fishCreds.apiKey) {
          return jsonResponse(
            {
              error:
                'Fish Audio API Key não configurada. Adicione em Marketing → Conexões → Fish Audio.',
            },
            400
          );
        }
        const refVoiceId =
          String(body.voiceId || '').trim() || fishCreds.voiceId;

        const fishRes = await fetch('https://api.fish.audio/v1/tts', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${fishCreds.apiKey}`,
            'Content-Type': 'application/json',
            model: 's2.1-pro',
          },
          body: JSON.stringify({
            text,
            ...(refVoiceId ? { reference_id: refVoiceId } : {}),
            format: 'mp3',
            mp3_bitrate: 128,
          }),
        });

        if (!fishRes.ok) {
          const errTxt = await fishRes.text().catch(() => '');
          return jsonResponse(
            {
              error: `Fish Audio HTTP ${fishRes.status}: ${errTxt.slice(0, 200)}`,
            },
            502
          );
        }

        const mp3Buf = Buffer.from(await fishRes.arrayBuffer());
        const saved = await saveBufferToStudioBlob(
          uid,
          'audio',
          'mp3',
          mp3Buf,
          'audio/mpeg'
        );
        return jsonResponse({
          ok: true,
          url: saved.url,
          storage: saved.storage,
          mimeType: 'audio/mpeg',
          engine: 'fish_audio',
        });
      }

      // Gemini 3.8 Flash TTS (cloned voice or preset voice)
      let selectedVoice = String(body.voiceId || '').trim();
      if (engine === 'gemini_cloned' && !selectedVoice) {
        const storedProfile = await resolveGeminiVoiceProfile(uid);
        selectedVoice = storedProfile?.voiceId || '';
        if (!selectedVoice) {
          return jsonResponse(
            {
              error:
                'Nenhuma voz Gemini clonada encontrada. Grave sua amostra em Marca & Mídia → Minha Voz IA.',
            },
            400
          );
        }
      }
      if (!selectedVoice) {
        selectedVoice = String(body.presetVoice || 'Aoede').trim();
      }

      const styleInstruction =
        style === 'dinamico'
          ? 'energetic, engaging Brazilian Portuguese Instagram Reels voiceover'
          : style === 'profissional'
            ? 'calm, trustworthy, articulate Brazilian Portuguese healthcare specialist'
            : 'warm, friendly, natural Brazilian Portuguese dental care narrator';

      const interaction = await aiBeta.interactions.create({
        model: 'gemini-3.8-flash-tts',
        input: [
          {
            type: 'user_input',
            content: [
              {
                type: 'text',
                text,
                annotations: [
                  {
                    type: 'speech_metadata',
                    style: styleInstruction,
                  } as any,
                ],
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ voice: selectedVoice }],
        },
      });

      const audioData = interaction.output_audio?.data;
      if (!audioData) {
        return jsonResponse(
          { error: 'O modelo TTS não retornou áudio. Tente novamente.' },
          502
        );
      }

      const wavBuf = Buffer.from(audioData, 'base64');
      const saved = await saveBufferToStudioBlob(
        uid,
        'audio',
        'wav',
        wavBuf,
        interaction.output_audio?.mime_type || 'audio/wav'
      );

      return jsonResponse({
        ok: true,
        url: saved.url,
        storage: saved.storage,
        mimeType: interaction.output_audio?.mime_type || 'audio/wav',
        engine,
      });
    }

    return jsonResponse({ error: `Ação inválida: ${action}` }, 400);
  } catch (err: any) {
    console.error('[api/studio-ai-media] error:', err);
    return jsonResponse(
      { error: err?.message || 'Erro interno no motor de mídia IA do Estúdio.' },
      500
    );
  }
}
