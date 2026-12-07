import { ClinicProfile } from '../hooks/useClinicProfile';
import {
  StudioBrandKit,
  StudioVideoEditProject,
  StudioVideoKeyframe,
} from '../types/marketingStudio';
import { generateContentRouterStream } from './aiRouter';
import { buildInventoryAiRouterConfig } from './inventoryAiService';
import {
  parseVideoEditPlanFromAI,
  STUDIO_SUBTITLE_STYLES,
  STUDIO_VIDEO_FILTERS,
} from '../utils/studioVideoEditorUtils';

export interface InspectedVideoFile {
  url: string;
  name: string;
  durationSec: number;
  width: number;
  height: number;
  keyframes: StudioVideoKeyframe[];
}

function seekVideoToTime(video: HTMLVideoElement, targetSec: number): Promise<void> {
  return new Promise((resolve) => {
    const safeTarget = Math.max(0, Math.min(targetSec, Math.max(0, (video.duration || 1) - 0.05)));
    if (Math.abs(video.currentTime - safeTarget) < 0.04 && video.readyState >= 2) {
      resolve();
      return;
    }
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      video.onseeked = null;
      resolve();
    };
    const timer = setTimeout(done, 1200);
    video.onseeked = () => {
      clearTimeout(timer);
      done();
    };
    try {
      video.currentTime = safeTarget;
    } catch {
      clearTimeout(timer);
      done();
    }
  });
}

/**
 * Inspects an uploaded short video (MP4/WebM/MOV), reads duration/dimensions,
 * and captures evenly spaced JPEG keyframes (<= 360px) for filmstrip preview
 * and multimodal Gemini AI scene-aware cutting & subtitling.
 */
export async function inspectUploadedVideoFile(
  file: File,
  keyframeCount = 6
): Promise<InspectedVideoFile> {
  if (!file.type.startsWith('video/')) {
    throw new Error('Envie um arquivo de vídeo curto (MP4, WebM ou MOV).');
  }

  const url = URL.createObjectURL(file);

  return new Promise<InspectedVideoFile>((resolve) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';

    let finished = false;
    const finish = (result: InspectedVideoFile) => {
      if (finished) return;
      finished = true;
      video.pause();
      video.removeAttribute('src');
      video.load();
      resolve(result);
    };

    const hardTimeout = setTimeout(() => {
      finish({
        url,
        name: file.name,
        durationSec:
          Number.isFinite(video.duration) && video.duration > 0
            ? Number(video.duration.toFixed(1))
            : 12,
        width: video.videoWidth || 1080,
        height: video.videoHeight || 1920,
        keyframes: [],
      });
    }, 9000);

    video.onloadeddata = async () => {
      const durationSec =
        Number.isFinite(video.duration) && video.duration > 0.5
          ? Number(Math.min(180, video.duration).toFixed(1))
          : 12;
      const vw = video.videoWidth || 1080;
      const vh = video.videoHeight || 1920;

      const count = Math.max(2, Math.min(8, keyframeCount));
      const maxW = 360;
      const scale = vw > maxW ? maxW / vw : 1;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(vw * scale));
      canvas.height = Math.max(1, Math.round(vh * scale));
      const ctx = canvas.getContext('2d');

      const keyframes: StudioVideoKeyframe[] = [];
      for (let i = 0; i < count; i++) {
        const frac = count === 1 ? 0.5 : (i + 0.5) / count;
        const ts = Number((durationSec * frac).toFixed(2));
        await seekVideoToTime(video, ts);
        if (ctx) {
          try {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
            keyframes.push({ timeSec: ts, dataUrl });
          } catch {
            // Skip frame capture if browser restricts canvas draw
          }
        }
      }

      clearTimeout(hardTimeout);
      finish({
        url,
        name: file.name,
        durationSec,
        width: vw,
        height: vh,
        keyframes,
      });
    };

    video.onerror = () => {
      clearTimeout(hardTimeout);
      finish({
        url,
        name: file.name,
        durationSec: 12,
        width: 1080,
        height: 1920,
        keyframes: [],
      });
    };

    video.src = url;
    video.load();
  });
}

function buildVideoEditorSystemInstruction(): string {
  const subtitleStyles = STUDIO_SUBTITLE_STYLES.map((s) => `${s.id} (${s.label})`).join(', ');
  const filters = STUDIO_VIDEO_FILTERS.map((f) => `${f.id} (${f.label})`).join(', ');

  return `Você é um editor sênior de vídeos curtos (Reels, Shorts e TikTok) especializado em odontologia brasileira no OdontoAdmin.
Sua missão é transformar um prompt simples do dentista em um plano de edição não-linear completo com cortes precisos, ritmo dinâmico, tratamento visual e legendas sincronizadas em tela.

REGRAS ÉTICAS OBRIGATÓRIAS (CFO Resolução 118/2012):
- NUNCA use promessas de resultado garantido, "antes e depois", "sem dor", "indolor", "promoção", "desconto", preços/valores ou termos sensacionalistas nas legendas em tela, no título de gancho ou na legenda do Instagram.
- Mantenha tom educativo, ético, humano e acolhedor, convidando para avaliação clínica quando apropriado.

REGRAS TÉCNICAS DE EDIÇÃO DE VÍDEO:
- Cada corte em "clips" refere-se a um intervalo real do vídeo original: "sourceStartSec" e "sourceEndSec" devem respeitar rigorosamente [0, sourceDurationSec], com duração mínima de 0.6s por corte.
- "speed" varia entre 0.75 e 1.5 (ex: 1.0 normal, 1.15 ritmo dinâmico para Reels).
- "zoom" varia entre 1.0 e 1.2 (use zoom sutil ex: 1.06 ou 1.1 em cortes de ênfase).
- "transition" deve ser: "cut", "fade" ou "zoom".
- As legendas em "subtitles" usam o tempo na LINHA DO TEMPO EDITADA (0 até a duração total editada = soma de (sourceEndSec - sourceStartSec) / speed de cada corte).
- Escreva legendas curtas e escaneáveis para celular (máximo 7 a 9 palavras por bloco, 1.5s a 3.5s cada), cobrindo o vídeo de forma fluida e sem sobreposição.
- Preencha "highlightWord" com 1 palavra-chave presente exatamente no texto da legenda para destaque visual estilo Reels.
- Estilos de legenda válidos: ${subtitleStyles}.
- Posições válidas: "bottom", "center", "top".
- Filtros de cor válidos: ${filters}.
- Proporções válidas: "9:16", "4:5", "1:1".

FORMATO DE SAÍDA:
Responda EXCLUSIVAMENTE com um objeto JSON válido (sem markdown nem texto fora do JSON) seguindo exatamente este esquema:
{
  "summary": "Resumo objetivo em 1 frase do que foi cortado, ajustado e legendado.",
  "title": "Título curto do vídeo",
  "aspectRatio": "9:16",
  "captionStyle": "reels-highlight",
  "captionPosition": "bottom",
  "filter": "warm-clinic",
  "overlayTitle": "Gancho curto inicial (até 5 palavras, ou vazio)",
  "instagramCaption": "Legenda pronta para Instagram (2 a 3 parágrafos curtos, ética CFO).",
  "hashtags": ["#odontologia", "#saudebucal", "#reelsodontologia"],
  "clips": [
    {
      "label": "Abertura / Gancho",
      "sourceStartSec": 0,
      "sourceEndSec": 3.5,
      "speed": 1.1,
      "zoom": 1.06,
      "transition": "cut",
      "muted": false
    }
  ],
  "subtitles": [
    {
      "startSec": 0,
      "endSec": 2.4,
      "text": "Você sabe como proteger o esmalte?",
      "highlightWord": "esmalte"
    }
  ]
}`;
}

export async function editShortVideoWithAI({
  prompt,
  project,
  keyframes,
  clinicProfile,
  brandKit,
  signal,
}: {
  prompt: string;
  project: StudioVideoEditProject;
  keyframes: StudioVideoKeyframe[];
  clinicProfile: Pick<
    ClinicProfile,
    'clinicName' | 'dentistName' | 'cro' | 'specialty' | 'city'
  >;
  brandKit?: StudioBrandKit | null;
  signal?: AbortSignal;
}): Promise<{ project: StudioVideoEditProject; summary: string }> {
  const { providersPriority, apiKeys } = buildInventoryAiRouterConfig(false);

  const keyframeNotes =
    keyframes.length > 0
      ? `QUADROS EXTRAÍDOS DO VÍDEO ORIGINAL (${project.sourceDurationSec.toFixed(1)}s totais): ${keyframes
          .map((k, idx) => `Frame ${idx + 1} em ${k.timeSec.toFixed(1)}s`)
          .join(' | ')}`
      : `VÍDEO DE DURAÇÃO TOTAL ${project.sourceDurationSec.toFixed(1)}s (sem quadros anexados; planeje cortes rítmicos dentro de 0s a ${project.sourceDurationSec.toFixed(1)}s).`;

  const brandNotes = brandKit?.enabled
    ? `IDENTIDADE VISUAL DA CLÍNICA: cor principal ${brandKit.palette.primary}, fonte ${brandKit.headingFont}${
        brandKit.brandVoiceNotes ? `, diretrizes: ${brandKit.brandVoiceNotes}` : ''
      }.`
    : '';

  const userContext = `PERFIL DA CLÍNICA:
- Clínica: ${clinicProfile.clinicName || 'Clínica Odontológica'}
- Profissional: ${clinicProfile.dentistName || 'Cirurgião-Dentista'} (${clinicProfile.cro || 'CRO'})
- Especialidade: ${clinicProfile.specialty || 'Odontologia'}
- Cidade: ${clinicProfile.city || 'Brasil'}
${brandNotes}

${keyframeNotes}

ESTADO ATUAL DA EDIÇÃO (JSON):
${JSON.stringify(
  {
    title: project.title,
    aspectRatio: project.aspectRatio,
    sourceDurationSec: project.sourceDurationSec,
    captionStyle: project.captionStyle,
    captionPosition: project.captionPosition,
    filter: project.filter,
    overlayTitle: project.overlayTitle,
    clips: project.clips,
    subtitles: project.subtitles,
  },
  null,
  2
)}

PEDIDO DO DENTISTA PARA EDITAR O VÍDEO:
"${prompt.trim()}"

Retorne o novo plano completo de cortes, ritmo, estilo visual e legendas sincronizadas em JSON válido.`;

  const parts: Array<{
    text?: string;
    inlineData?: { mimeType: string; data: string };
  }> = [{ text: userContext }];

  // Attach up to 4 evenly distributed keyframes for multimodal scene awareness
  const selectedFrames =
    keyframes.length <= 4
      ? keyframes
      : [
          keyframes[0],
          keyframes[Math.floor(keyframes.length / 3)],
          keyframes[Math.floor((keyframes.length * 2) / 3)],
          keyframes[keyframes.length - 1],
        ];

  for (const frame of selectedFrames) {
    const match = frame.dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (match) {
      parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
    }
  }

  let fullText = '';
  const stream = generateContentRouterStream(
    providersPriority,
    apiKeys,
    [{ role: 'user', parts }],
    buildVideoEditorSystemInstruction(),
    signal,
    {
      responseMimeType: 'application/json',
      temperature: 0.55,
    }
  );

  for await (const chunk of stream) {
    if (chunk.text) {
      fullText += chunk.text;
    }
  }

  if (!fullText.trim()) {
    throw new Error(
      'A IA não retornou resposta para a edição do vídeo. Verifique a conexão e tente novamente.'
    );
  }

  return parseVideoEditPlanFromAI(fullText, project);
}
