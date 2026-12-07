import {
  StudioComplianceIssue,
  StudioExportPlatform,
  StudioPlatformExportPreset,
  StudioSubtitleCue,
  StudioSubtitleStyle,
  StudioVideoClip,
  StudioVideoEditProject,
  StudioVideoFilter,
} from '../types/marketingStudio';
import { checkCfoCompliance } from '../data/marketingTemplates';
import { clampNumber, createStudioId } from './marketingStudioUtils';

export const STUDIO_SUBTITLE_STYLES: {
  id: StudioSubtitleStyle;
  label: string;
  description: string;
}[] = [
  {
    id: 'reels-highlight',
    label: 'Destaque Reels',
    description: 'Palavra-chave destacada na cor da clínica',
  },
  {
    id: 'classic-bar',
    label: 'Tarja Clássica',
    description: 'Fundo escuro translúcido de alta leitura',
  },
  {
    id: 'minimal-editorial',
    label: 'Editorial Limpo',
    description: 'Tipografia elegante com sombra suave',
  },
  {
    id: 'bold-outline',
    label: 'Contorno Forte',
    description: 'Caixa alta com contorno espesso estilo Shorts',
  },
];

export const STUDIO_VIDEO_FILTERS: {
  id: StudioVideoFilter;
  label: string;
  canvasFilter: string;
}[] = [
  { id: 'none', label: 'Original', canvasFilter: 'none' },
  {
    id: 'warm-clinic',
    label: 'Clínica Acolhedora',
    canvasFilter: 'brightness(1.04) contrast(1.04) saturate(1.08) sepia(0.08)',
  },
  {
    id: 'crisp-bright',
    label: 'Claro & Nítido',
    canvasFilter: 'brightness(1.08) contrast(1.07) saturate(1.04)',
  },
  {
    id: 'editorial-contrast',
    label: 'Contraste Editorial',
    canvasFilter: 'contrast(1.14) saturate(0.95) brightness(0.98)',
  },
];

export const VIDEO_EDITOR_QUICK_PROMPTS: { label: string; prompt: string }[] = [
  {
    label: 'Cortar para Reels dinâmico (12s)',
    prompt:
      'Corte os melhores trechos deixando o vídeo em cerca de 12 segundos com 3 a 4 cortes ágeis para Reels, adicione um gancho inicial e gere legendas curtas com palavra-chave em destaque.',
  },
  {
    label: 'Remover pausas + ritmo 1.15x',
    prompt:
      'Deixe o ritmo mais envolvente com velocidade 1.15x, faça cortes limpos eliminando pausas e adicione legendas sincronizadas fáceis de ler no celular.',
  },
  {
    label: 'Tom acolhedor educativo (CFO)',
    prompt:
      'Edite em 3 blocos educativos com transições suaves, filtro acolhedor e legendas claras convidando para avaliação clínica dentro das normas do CFO.',
  },
  {
    label: 'Legendas chamativas + legenda IG',
    prompt:
      'Mantenha os cortes principais, capriche nas legendas em tela estilo Reels destacando os termos mais importantes e escreva a legenda completa para o Instagram.',
  },
];

const VALID_SUBTITLE_STYLES = new Set<StudioSubtitleStyle>([
  'reels-highlight',
  'classic-bar',
  'minimal-editorial',
  'bold-outline',
]);

const VALID_FILTERS = new Set<StudioVideoFilter>([
  'none',
  'warm-clinic',
  'crisp-bright',
  'editorial-contrast',
]);

const VALID_TRANSITIONS = new Set<'cut' | 'fade' | 'zoom'>(['cut', 'fade', 'zoom']);
const VALID_POSITIONS = new Set<'bottom' | 'center' | 'top'>(['bottom', 'center', 'top']);
const VALID_RATIOS = new Set<'9:16' | '4:5' | '1:1'>(['9:16', '4:5', '1:1']);

export function getClipEditedDuration(clip: StudioVideoClip): number {
  const rawSpan = Math.max(0.4, clip.sourceEndSec - clip.sourceStartSec);
  const speed = clampNumber(clip.speed, 0.5, 2.0, 1);
  return rawSpan / speed;
}

export function getEditedVideoDuration(clips: StudioVideoClip[]): number {
  if (!Array.isArray(clips) || clips.length === 0) return 0;
  return clips.reduce((sum, clip) => sum + getClipEditedDuration(clip), 0);
}

export interface VideoPlaybackPoint {
  clip: StudioVideoClip;
  clipIndex: number;
  localEditedTimeSec: number;
  clipEditedDurationSec: number;
  clipProgress: number;
  sourceTimeSec: number;
}

export function getVideoPlaybackPointAtTime(
  clips: StudioVideoClip[],
  editedTimeSec: number
): VideoPlaybackPoint | null {
  if (!Array.isArray(clips) || clips.length === 0) return null;

  const total = getEditedVideoDuration(clips);
  const safeTime = Math.max(0, Math.min(editedTimeSec, Math.max(0, total - 0.0001)));

  let cursor = 0;
  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i];
    const clipDur = getClipEditedDuration(clip);
    const end = cursor + clipDur;
    if (safeTime < end || i === clips.length - 1) {
      const localEditedTimeSec = Math.max(0, Math.min(clipDur, safeTime - cursor));
      const speed = clampNumber(clip.speed, 0.5, 2.0, 1);
      const sourceTimeSec = Math.min(
        clip.sourceEndSec,
        Math.max(clip.sourceStartSec, clip.sourceStartSec + localEditedTimeSec * speed)
      );
      return {
        clip,
        clipIndex: i,
        localEditedTimeSec,
        clipEditedDurationSec: clipDur,
        clipProgress: clipDur > 0 ? Math.min(1, Math.max(0, localEditedTimeSec / clipDur)) : 0,
        sourceTimeSec,
      };
    }
    cursor = end;
  }

  return null;
}

export function getClipStartOnEditedTimeline(
  clips: StudioVideoClip[],
  clipIndex: number
): number {
  let acc = 0;
  for (let i = 0; i < clipIndex && i < clips.length; i++) {
    acc += getClipEditedDuration(clips[i]);
  }
  return acc;
}

export function getActiveSubtitleCueAtTime(
  subtitles: StudioSubtitleCue[],
  editedTimeSec: number
): StudioSubtitleCue | null {
  if (!Array.isArray(subtitles) || subtitles.length === 0) return null;
  for (const cue of subtitles) {
    if (editedTimeSec >= cue.startSec && editedTimeSec <= cue.endSec) {
      return cue;
    }
  }
  return null;
}

/**
 * Splits whichever clip contains `editedTimeSec` into two contiguous clips right at the playhead.
 */
export function splitVideoClipAtTime(
  clips: StudioVideoClip[],
  editedTimeSec: number
): StudioVideoClip[] {
  if (clips.length === 0 || clips.length >= 12) return clips;

  const point = getVideoPlaybackPointAtTime(clips, editedTimeSec);
  if (!point) return clips;

  const { clip, clipIndex, sourceTimeSec } = point;
  const minSegmentSource = 0.5;
  if (
    sourceTimeSec - clip.sourceStartSec < minSegmentSource ||
    clip.sourceEndSec - sourceTimeSec < minSegmentSource
  ) {
    return clips;
  }

  const splitPoint = Number(sourceTimeSec.toFixed(2));
  const firstHalf: StudioVideoClip = {
    ...clip,
    sourceEndSec: splitPoint,
    label: clip.label.endsWith('A') ? clip.label : `${clip.label} A`,
  };
  const secondHalf: StudioVideoClip = {
    ...clip,
    id: createStudioId('clip'),
    sourceStartSec: splitPoint,
    label: `Corte ${String(clips.length + 1).padStart(2, '0')}`,
  };

  const next = [...clips];
  next.splice(clipIndex, 1, firstHalf, secondHalf);
  return next;
}

export function createInitialVideoEditProject(
  sourceDurationSec: number,
  videoTitle = 'Vídeo Curto da Clínica',
  clinicName = 'Clínica Odontológica'
): StudioVideoEditProject {
  const safeDur = Number(clampNumber(sourceDurationSec, 2, 180, 12).toFixed(1));
  const segCount = safeDur >= 9 ? 3 : safeDur >= 5 ? 2 : 1;
  const segLen = Number((safeDur / segCount).toFixed(1));

  const defaultLabels = ['Abertura / Gancho', 'Explicação Clínica', 'Convite / Avaliação'];
  const clips: StudioVideoClip[] = Array.from({ length: segCount }, (_, idx) => {
    const start = Number((idx * segLen).toFixed(1));
    const end = idx === segCount - 1 ? safeDur : Number(((idx + 1) * segLen).toFixed(1));
    return {
      id: createStudioId('clip'),
      label: defaultLabels[idx] || `Corte 0${idx + 1}`,
      sourceStartSec: start,
      sourceEndSec: Math.max(start + 0.5, end),
      speed: 1,
      zoom: idx === 0 ? 1.04 : 1,
      transition: idx === 0 ? 'cut' : 'fade',
      muted: false,
    };
  });

  const totalEdited = getEditedVideoDuration(clips);
  const cueStep = Number((totalEdited / 3).toFixed(1));
  const subtitles: StudioSubtitleCue[] = [
    {
      id: createStudioId('sub'),
      startSec: 0,
      endSec: Math.min(totalEdited, cueStep),
      text: 'Pequenos cuidados diários protegem seu sorriso',
      highlightWord: 'protegem',
    },
    {
      id: createStudioId('sub'),
      startSec: Math.min(totalEdited, cueStep),
      endSec: Math.min(totalEdited, Number((cueStep * 2).toFixed(1))),
      text: 'A avaliação preventiva evita tratamentos complexos',
      highlightWord: 'preventiva',
    },
    {
      id: createStudioId('sub'),
      startSec: Math.min(totalEdited, Number((cueStep * 2).toFixed(1))),
      endSec: Number(totalEdited.toFixed(1)),
      text: `Agende sua consulta na ${clinicName}`,
      highlightWord: 'consulta',
    },
  ].filter((c) => c.endSec - c.startSec >= 0.4);

  return {
    id: createStudioId('vedit'),
    title: videoTitle.slice(0, 90),
    aspectRatio: '9:16',
    sourceDurationSec: safeDur,
    clips,
    subtitles,
    captionStyle: 'reels-highlight',
    captionPosition: 'bottom',
    filter: 'warm-clinic',
    overlayTitle: 'Cuidado Preventivo',
    showBrandFooter: true,
    instagramCaption:
      'Manter o acompanhamento odontológico preventivo é a forma mais segura de preservar a saúde dos dentes e da gengiva. Agende sua avaliação clínica com nossa equipe.',
    hashtags: ['#odontologia', '#saudebucal', '#prevencao', '#reelsodontologia'],
    updatedAt: new Date().toISOString(),
  };
}

function extractJsonString(rawText: string): string {
  const stripped = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (stripped.startsWith('{') && stripped.endsWith('}')) {
    return stripped;
  }

  const firstBrace = stripped.indexOf('{');
  const lastBrace = stripped.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return stripped.slice(firstBrace, lastBrace + 1);
  }
  return stripped;
}

export function parseVideoEditPlanFromAI(
  rawText: string,
  baseProject: StudioVideoEditProject
): { project: StudioVideoEditProject; summary: string } {
  const jsonCandidate = extractJsonString(rawText);
  let parsed: any;
  try {
    parsed = JSON.parse(jsonCandidate);
  } catch {
    throw new Error(
      'A IA retornou um plano de edição fora do formato esperado. Tente descrever o corte ou legenda novamente.'
    );
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Plano de edição de vídeo inválido retornado pela IA.');
  }

  const sourceMax = Math.max(1.5, baseProject.sourceDurationSec || 12);

  const rawClips = Array.isArray(parsed.clips) ? parsed.clips : [];
  const sanitizedClips: StudioVideoClip[] = rawClips
    .slice(0, 10)
    .map((item: any, idx: number) => {
      const start = Number(
        clampNumber(item?.sourceStartSec, 0, Math.max(0, sourceMax - 0.5), 0).toFixed(2)
      );
      const end = Number(
        clampNumber(
          item?.sourceEndSec,
          start + 0.5,
          sourceMax,
          Math.min(sourceMax, start + 3.5)
        ).toFixed(2)
      );
      return {
        id:
          typeof item?.id === 'string' && item.id.trim()
            ? item.id.trim().slice(0, 40)
            : createStudioId('clip'),
        label:
          typeof item?.label === 'string' && item.label.trim()
            ? item.label.trim().slice(0, 48)
            : `Corte ${String(idx + 1).padStart(2, '0')}`,
        sourceStartSec: start,
        sourceEndSec: Math.max(start + 0.5, end),
        speed: Number(clampNumber(item?.speed, 0.75, 1.6, 1).toFixed(2)),
        zoom: Number(clampNumber(item?.zoom, 1, 1.25, 1).toFixed(2)),
        transition: VALID_TRANSITIONS.has(item?.transition) ? item.transition : 'cut',
        muted: Boolean(item?.muted),
      };
    })
    .filter((c: StudioVideoClip) => c.sourceEndSec - c.sourceStartSec >= 0.45);

  const finalClips = sanitizedClips.length > 0 ? sanitizedClips : baseProject.clips;
  const totalEditedDuration = Math.max(1, getEditedVideoDuration(finalClips));

  const rawSubtitles = Array.isArray(parsed.subtitles) ? parsed.subtitles : [];
  const sanitizedSubtitles: StudioSubtitleCue[] = rawSubtitles
    .slice(0, 24)
    .map((item: any) => {
      const startSec = Number(
        clampNumber(item?.startSec, 0, Math.max(0, totalEditedDuration - 0.3), 0).toFixed(2)
      );
      const endSec = Number(
        clampNumber(
          item?.endSec,
          startSec + 0.4,
          totalEditedDuration,
          Math.min(totalEditedDuration, startSec + 2.5)
        ).toFixed(2)
      );
      const text = String(item?.text || '').trim().slice(0, 95);
      const highlightWord =
        typeof item?.highlightWord === 'string' && item.highlightWord.trim()
          ? item.highlightWord.trim().slice(0, 28)
          : undefined;
      return {
        id: createStudioId('sub'),
        startSec,
        endSec,
        text,
        highlightWord,
      };
    })
    .filter((cue: StudioSubtitleCue) => cue.text.length > 0 && cue.endSec > cue.startSec)
    .sort((a: StudioSubtitleCue, b: StudioSubtitleCue) => a.startSec - b.startSec);

  const hashtags: string[] = Array.isArray(parsed.hashtags)
    ? parsed.hashtags
        .filter((h: unknown): h is string => typeof h === 'string' && h.trim().length > 1)
        .map((h: string) => {
          const clean = h.trim().replace(/\s+/g, '');
          return clean.startsWith('#') ? clean : `#${clean}`;
        })
        .slice(0, 10)
    : baseProject.hashtags;

  const summary =
    typeof parsed.summary === 'string' && parsed.summary.trim()
      ? parsed.summary.trim().slice(0, 220)
      : `Vídeo editado com ${finalClips.length} cortes (${totalEditedDuration.toFixed(1)}s) e ${sanitizedSubtitles.length} legendas sincronizadas.`;

  const nextProject: StudioVideoEditProject = {
    ...baseProject,
    title:
      typeof parsed.title === 'string' && parsed.title.trim()
        ? parsed.title.trim().slice(0, 90)
        : baseProject.title,
    aspectRatio: VALID_RATIOS.has(parsed.aspectRatio)
      ? parsed.aspectRatio
      : baseProject.aspectRatio,
    clips: finalClips,
    subtitles: sanitizedSubtitles.length > 0 ? sanitizedSubtitles : baseProject.subtitles,
    captionStyle: VALID_SUBTITLE_STYLES.has(parsed.captionStyle)
      ? parsed.captionStyle
      : baseProject.captionStyle,
    captionPosition: VALID_POSITIONS.has(parsed.captionPosition)
      ? parsed.captionPosition
      : baseProject.captionPosition,
    filter: VALID_FILTERS.has(parsed.filter) ? parsed.filter : baseProject.filter,
    overlayTitle:
      typeof parsed.overlayTitle === 'string'
        ? parsed.overlayTitle.trim().slice(0, 60)
        : baseProject.overlayTitle,
    instagramCaption:
      typeof parsed.instagramCaption === 'string' && parsed.instagramCaption.trim()
        ? parsed.instagramCaption.trim().slice(0, 1800)
        : baseProject.instagramCaption,
    hashtags,
    lastAiSummary: summary,
    updatedAt: new Date().toISOString(),
  };

  return { project: nextProject, summary };
}

function formatSrtTimestamp(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalMs = Math.round(safe * 1000);
  const hrs = Math.floor(totalMs / 3_600_000);
  const mins = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function exportSubtitlesToSrt(subtitles: StudioSubtitleCue[]): string {
  const sorted = [...subtitles].sort((a, b) => a.startSec - b.startSec);
  return sorted
    .map(
      (cue, idx) =>
        `${idx + 1}\n${formatSrtTimestamp(cue.startSec)} --> ${formatSrtTimestamp(cue.endSec)}\n${cue.text.trim()}\n`
    )
    .join('\n');
}

export function auditVideoEditCompliance(
  project: StudioVideoEditProject
): StudioComplianceIssue[] {
  const issues: StudioComplianceIssue[] = [];
  const seen = new Set<string>();

  const inspect = (source: string, text: string) => {
    for (const w of checkCfoCompliance(text)) {
      const key = `${source}:${w.rule}:${w.matched.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      issues.push({
        source,
        rule: w.rule,
        matched: w.matched,
        suggestion: w.suggestion,
        severity: 'warning',
      });
    }
  };

  if (project.overlayTitle) {
    inspect('Título de Gancho', project.overlayTitle);
  }
  project.subtitles.forEach((cue, idx) => {
    inspect(`Legenda ${idx + 1}`, cue.text);
  });
  if (project.instagramCaption) {
    inspect('Legenda Instagram', project.instagramCaption);
  }
  return issues;
}

export const STUDIO_QUICK_EXPORT_PRESETS: Record<
  StudioExportPlatform,
  StudioPlatformExportPreset
> = {
  reels: {
    id: 'reels',
    label: 'Instagram Reels',
    shortLabel: 'Reels',
    aspectRatio: '9:16',
    targetWidth: 720,
    targetHeight: 1280,
    fps: 30,
    videoBitsPerSecond: 4_500_000,
    maxDurationSec: 90,
    filenameSuffix: 'reels',
    safeZoneNote: '9:16 Vertical · 30 FPS · Margens livres para legenda e botões do Reels',
  },
  tiktok: {
    id: 'tiktok',
    label: 'TikTok',
    shortLabel: 'TikTok',
    aspectRatio: '9:16',
    targetWidth: 720,
    targetHeight: 1280,
    fps: 30,
    videoBitsPerSecond: 4_500_000,
    maxDurationSec: 60,
    filenameSuffix: 'tiktok',
    safeZoneNote: '9:16 Vertical · 30 FPS · Zona segura elevada para ícones e legenda do TikTok',
  },
};

/**
 * Automatically formats a video editing project to meet Instagram Reels or TikTok
 * ideal specifications (9:16 vertical framing, safe duration limit, synced subtitles)
 * without mutating the dentist's original project state.
 */
export function formatVideoProjectForPlatform(
  project: StudioVideoEditProject,
  platform: StudioExportPlatform
): {
  formattedProject: StudioVideoEditProject;
  preset: StudioPlatformExportPreset;
  adjustments: string[];
} {
  const preset = STUDIO_QUICK_EXPORT_PRESETS[platform];
  const adjustments: string[] = [];

  if (project.aspectRatio !== preset.aspectRatio) {
    adjustments.push(`Proporção convertida de ${project.aspectRatio} para 9:16 vertical`);
  } else {
    adjustments.push('Formato vertical 9:16 mantido');
  }

  // Trim clips cleanly if total duration exceeds the platform's optimal short-form cap
  const trimmedClips: StudioVideoClip[] = [];
  let accumulatedSec = 0;
  let wasTrimmedForLimit = false;

  for (const clip of project.clips) {
    const clipDur = getClipEditedDuration(clip);
    const remaining = preset.maxDurationSec - accumulatedSec;
    if (remaining <= 0.45) {
      wasTrimmedForLimit = true;
      break;
    }
    if (clipDur <= remaining + 0.001) {
      trimmedClips.push({ ...clip });
      accumulatedSec += clipDur;
    } else {
      const speed = clampNumber(clip.speed, 0.5, 2.0, 1);
      const maxSourceEnd = Number(
        Math.min(clip.sourceEndSec, clip.sourceStartSec + remaining * speed).toFixed(2)
      );
      if (maxSourceEnd - clip.sourceStartSec >= 0.45) {
        trimmedClips.push({
          ...clip,
          sourceEndSec: maxSourceEnd,
        });
        accumulatedSec += (maxSourceEnd - clip.sourceStartSec) / speed;
      }
      wasTrimmedForLimit = true;
      break;
    }
  }

  const finalClips = trimmedClips.length > 0 ? trimmedClips : project.clips.slice(0, 1);
  const finalDuration = Math.max(0.5, getEditedVideoDuration(finalClips));

  if (wasTrimmedForLimit) {
    adjustments.push(
      `Duração ajustada automaticamente para o limite ideal de ${preset.maxDurationSec}s (${preset.shortLabel})`
    );
  }

  // Clamp and prune subtitles to match final duration cleanly
  const clampedSubtitles: StudioSubtitleCue[] = project.subtitles
    .filter((cue) => cue.startSec < finalDuration - 0.2 && cue.text.trim().length > 0)
    .map((cue) => ({
      ...cue,
      startSec: Number(Math.max(0, cue.startSec).toFixed(2)),
      endSec: Number(Math.min(finalDuration, Math.max(cue.startSec + 0.4, cue.endSec)).toFixed(2)),
    }))
    .filter((cue) => cue.endSec > cue.startSec);

  adjustments.push(`Zona segura ${preset.label} aplicada às legendas e ao rodapé`);

  const formattedProject: StudioVideoEditProject = {
    ...project,
    aspectRatio: preset.aspectRatio,
    clips: finalClips,
    subtitles: clampedSubtitles,
    captionPosition: project.captionPosition === 'top' ? 'bottom' : project.captionPosition,
  };

  if (project.captionPosition === 'top') {
    adjustments.push(
      `Legenda reposicionada para a área inferior segura do ${preset.shortLabel}`
    );
  }

  return { formattedProject, preset, adjustments };
}

export interface VideoExportMimeOption {
  mimeType: string;
  extension: 'mp4' | 'webm';
  formatLabel: string;
}

const VIDEO_EXPORT_MIME_CANDIDATES: VideoExportMimeOption[] = [
  { mimeType: 'video/mp4;codecs=avc1.42E01E', extension: 'mp4', formatLabel: 'MP4 (H.264)' },
  { mimeType: 'video/mp4;codecs=avc1', extension: 'mp4', formatLabel: 'MP4 (H.264)' },
  { mimeType: 'video/mp4', extension: 'mp4', formatLabel: 'MP4' },
  { mimeType: 'video/webm;codecs=vp9', extension: 'webm', formatLabel: 'WebM (VP9)' },
  { mimeType: 'video/webm;codecs=vp8', extension: 'webm', formatLabel: 'WebM (VP8)' },
  { mimeType: 'video/webm', extension: 'webm', formatLabel: 'WebM' },
];

export function getOrderedVideoExportMimeCandidates(
  isTypeSupported: (mime: string) => boolean
): VideoExportMimeOption[] {
  const supported: VideoExportMimeOption[] = [];
  for (const candidate of VIDEO_EXPORT_MIME_CANDIDATES) {
    try {
      if (isTypeSupported(candidate.mimeType)) {
        supported.push(candidate);
      }
    } catch {
      // Continue trying fallback codecs
    }
  }
  if (supported.length === 0) {
    supported.push({ mimeType: 'video/webm', extension: 'webm', formatLabel: 'WebM' });
  }
  return supported;
}

export function selectPreferredVideoExportMimeType(
  isTypeSupported: (mime: string) => boolean
): VideoExportMimeOption {
  return getOrderedVideoExportMimeCandidates(isTypeSupported)[0];
}

export function buildExportVideoFilename(
  title: string,
  platform: StudioExportPlatform | 'custom',
  extension: 'mp4' | 'webm'
): string {
  const safeSlug = (title || 'video-studio')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);

  const base = safeSlug || 'video-studio';
  const suffix = platform === 'custom' ? '' : `-${STUDIO_QUICK_EXPORT_PRESETS[platform].filenameSuffix}`;
  return `${base}${suffix}.${extension}`;
}

