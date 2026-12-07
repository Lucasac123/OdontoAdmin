import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarPlus,
  Check,
  CheckCircle2,
  Copy,
  CopyPlus,
  Download,
  FileText,
  Film,
  Loader2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Scissors,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Subtitles,
  Trash2,
  Undo2,
  Upload,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { ClinicProfile } from '../../../hooks/useClinicProfile';
import {
  StudioBrandKit,
  StudioExportPlatform,
  StudioSubtitleCue,
  StudioVideoClip,
  StudioVideoEditProject,
  StudioVideoKeyframe,
} from '../../../types/marketingStudio';
import { createStudioId } from '../../../utils/marketingStudioUtils';
import {
  auditVideoEditCompliance,
  createInitialVideoEditProject,
  getClipEditedDuration,
  getClipStartOnEditedTimeline,
  getEditedVideoDuration,
  getVideoPlaybackPointAtTime,
  splitVideoClipAtTime,
  STUDIO_QUICK_EXPORT_PRESETS,
  STUDIO_SUBTITLE_STYLES,
  STUDIO_VIDEO_FILTERS,
  VIDEO_EDITOR_QUICK_PROMPTS,
} from '../../../utils/studioVideoEditorUtils';
import {
  downloadSrtFile,
  exportEditedVideoAsWebm,
  exportQuickPlatformVideo,
  getVideoAspectDimensions,
  QuickVideoExportResult,
  renderVideoEditFrame,
} from '../../../utils/studioVideoRenderer';
import {
  editShortVideoWithAI,
  inspectUploadedVideoFile,
} from '../../../services/studioVideoAiService';

interface StudioVideoEditorViewProps {
  clinicProfile: ClinicProfile;
  brandKit: StudioBrandKit;
  logoImage: HTMLImageElement | null;
  onFeedback: (banner: { type: 'success' | 'error' | 'info'; text: string }) => void;
  onSaveVideoAsDraft?: (project: StudioVideoEditProject) => Promise<void>;
}

const SPEED_OPTIONS = [0.75, 1, 1.15, 1.25, 1.5];

export const StudioVideoEditorView: React.FC<StudioVideoEditorViewProps> = ({
  clinicProfile,
  brandKit,
  logoImage,
  onFeedback,
  onSaveVideoAsDraft,
}) => {
  const [project, setProject] = useState<StudioVideoEditProject>(() =>
    createInitialVideoEditProject(
      12,
      'Dica Rápida de Saúde Bucal',
      clinicProfile.clinicName || 'Clínica Odontológica'
    )
  );
  const [undoStack, setUndoStack] = useState<StudioVideoEditProject[]>([]);

  // Source video state (null = built-in 12s clinic demo clip)
  const [videoMeta, setVideoMeta] = useState<{
    url: string;
    name: string;
    width: number;
    height: number;
    durationSec: number;
  } | null>(null);
  const [keyframes, setKeyframes] = useState<StudioVideoKeyframe[]>([]);
  const [isInspectingVideo, setIsInspectingVideo] = useState(false);

  // Playback & Canvas state
  const [currentTime, setCurrentTime] = useState(0.6);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [showSafeZones, setShowSafeZones] = useState(false);
  const [safeZonePlatform, setSafeZonePlatform] = useState<StudioExportPlatform>('reels');
  const [selectedClipIndex, setSelectedClipIndex] = useState(0);
  const [inspectorTab, setInspectorTab] = useState<'clips' | 'subtitles' | 'style'>('clips');

  // AI prompt & export state
  const [promptInput, setPromptInput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [exportProgress, setExportProgress] = useState<number | null>(null);
  const [exportTargetLabel, setExportTargetLabel] = useState<string | null>(null);
  const [lastExportResult, setLastExportResult] = useState<QuickVideoExportResult | null>(null);
  const [copiedCaption, setCopiedCaption] = useState(false);
  const [isSavingDraft, setIsSavingDraft] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;

  const totalDuration = useMemo(
    () => Math.max(0.5, getEditedVideoDuration(project.clips)),
    [project.clips]
  );

  const complianceIssues = useMemo(
    () => auditVideoEditCompliance(project),
    [project]
  );

  const activePoint = useMemo(
    () => getVideoPlaybackPointAtTime(project.clips, currentTime),
    [project.clips, currentTime]
  );

  const activeClip = project.clips[selectedClipIndex] || project.clips[0] || null;

  // Keep selectedClipIndex valid when clips shrink
  useEffect(() => {
    if (selectedClipIndex >= project.clips.length) {
      setSelectedClipIndex(Math.max(0, project.clips.length - 1));
    }
  }, [project.clips.length, selectedClipIndex]);

  // Clamp playhead when total duration shrinks
  useEffect(() => {
    if (currentTime > totalDuration) {
      setCurrentTime(Math.max(0, totalDuration - 0.05));
    }
  }, [totalDuration, currentTime]);

  // Revoke object URL on unmount or video replacement
  useEffect(() => {
    const currentUrl = videoMeta?.url;
    return () => {
      if (currentUrl && currentUrl.startsWith('blob:')) {
        URL.revokeObjectURL(currentUrl);
      }
    };
  }, [videoMeta?.url]);

  const pushUndo = useCallback((snapshot: StudioVideoEditProject) => {
    setUndoStack((prev) => [...prev.slice(-9), snapshot]);
  }, []);

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setProject(previous);
    onFeedback({ type: 'info', text: 'Última edição do vídeo desfeita.' });
  };

  // Sync hidden <video> element to active source timestamp when scrubbed or paused
  const syncVideoElementToEditedTime = useCallback(
    (editedSec: number, playing: boolean) => {
      const video = videoElRef.current;
      if (!video || !videoMeta) return;
      const point = getVideoPlaybackPointAtTime(project.clips, editedSec);
      if (!point) return;

      video.muted = isMuted || Boolean(point.clip.muted);
      try {
        video.playbackRate = Math.min(2, Math.max(0.5, point.clip.speed || 1));
      } catch {
        // Ignore playbackRate limits on some browsers
      }

      if (Math.abs(video.currentTime - point.sourceTimeSec) > (playing ? 0.25 : 0.05)) {
        try {
          video.currentTime = point.sourceTimeSec;
        } catch {
          // Ignore seek errors before metadata is loaded
        }
      }

      if (playing && video.paused) {
        video.play().catch(() => {});
      } else if (!playing && !video.paused) {
        video.pause();
      }
    },
    [isMuted, project.clips, videoMeta]
  );

  // Render Canvas 2D frame whenever state or playhead changes
  const drawFrameAt = useCallback(
    (editedSec: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dims = getVideoAspectDimensions(project.aspectRatio);
      if (canvas.width !== dims.width || canvas.height !== dims.height) {
        canvas.width = dims.width;
        canvas.height = dims.height;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      renderVideoEditFrame(
        ctx,
        project,
        editedSec,
        videoMeta ? videoElRef.current : null,
        clinicProfile,
        brandKit,
        logoImage,
        {
          showSafeZones,
          platformSafeZone: showSafeZones ? safeZonePlatform : undefined,
        }
      );
    },
    [project, videoMeta, clinicProfile, brandKit, logoImage, showSafeZones, safeZonePlatform]
  );

  useEffect(() => {
    if (!isPlaying) {
      syncVideoElementToEditedTime(currentTime, false);
      drawFrameAt(currentTime);
    }
  }, [currentTime, isPlaying, drawFrameAt, syncVideoElementToEditedTime]);

  // Playback animation loop
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;

      let nextTime = currentTimeRef.current + dt;
      if (nextTime >= totalDuration) {
        nextTime = 0;
      }
      currentTimeRef.current = nextTime;
      setCurrentTime(nextTime);
      syncVideoElementToEditedTime(nextTime, true);
      drawFrameAt(nextTime);

      rafId = requestAnimationFrame(tick);
    };

    syncVideoElementToEditedTime(currentTimeRef.current, true);
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      if (videoElRef.current && !videoElRef.current.paused) {
        videoElRef.current.pause();
      }
    };
  }, [isPlaying, totalDuration, drawFrameAt, syncVideoElementToEditedTime]);

  const handleVideoFileSelect = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setIsInspectingVideo(true);
    setAiError(null);
    setIsPlaying(false);

    try {
      const inspected = await inspectUploadedVideoFile(file, 6);
      setVideoMeta({
        url: inspected.url,
        name: inspected.name,
        width: inspected.width,
        height: inspected.height,
        durationSec: inspected.durationSec,
      });
      setKeyframes(inspected.keyframes);

      const cleanTitle = inspected.name
        .replace(/\.[^.]+$/, '')
        .replace(/[_-]+/g, ' ')
        .trim()
        .slice(0, 80);

      pushUndo(project);
      setProject(
        createInitialVideoEditProject(
          inspected.durationSec,
          cleanTitle || 'Vídeo Curto da Clínica',
          clinicProfile.clinicName || 'Clínica Odontológica'
        )
      );
      setCurrentTime(0);
      setSelectedClipIndex(0);
      onFeedback({
        type: 'success',
        text: `Vídeo "${inspected.name}" carregado (${inspected.durationSec.toFixed(1)}s). Agora descreva no prompt os cortes e legendas que deseja.`,
      });
    } catch (err: any) {
      onFeedback({
        type: 'error',
        text: err?.message || 'Não foi possível ler o arquivo de vídeo selecionado.',
      });
    } finally {
      setIsInspectingVideo(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleLoadDemoClip = () => {
    setIsPlaying(false);
    setVideoMeta(null);
    setKeyframes([]);
    pushUndo(project);
    setProject(
      createInitialVideoEditProject(
        12,
        'Dica Rápida de Saúde Bucal',
        clinicProfile.clinicName || 'Clínica Odontológica'
      )
    );
    setCurrentTime(0.6);
    setSelectedClipIndex(0);
    onFeedback({
      type: 'info',
      text: 'Vídeo demonstrativo (12s) carregado com 3 cortes e legendas sincronizadas.',
    });
  };

  const handleRunAiVideoEdit = async (customPrompt?: string) => {
    const text = (customPrompt ?? promptInput).trim();
    if (!text) return;

    setAiLoading(true);
    setAiError(null);
    setIsPlaying(false);

    try {
      const { project: updated, summary } = await editShortVideoWithAI({
        prompt: text,
        project,
        keyframes,
        clinicProfile,
        brandKit,
      });

      pushUndo(project);
      setProject(updated);
      setCurrentTime(0);
      setSelectedClipIndex(0);
      if (!customPrompt) {
        setPromptInput('');
      }
      onFeedback({ type: 'success', text: summary });
    } catch (err: any) {
      setAiError(
        err?.message ||
          'Não foi possível processar a edição com a IA. Verifique a conexão ou tente reformular o prompt.'
      );
    } finally {
      setAiLoading(false);
    }
  };

  const handleSplitAtPlayhead = () => {
    const nextClips = splitVideoClipAtTime(project.clips, currentTime);
    if (nextClips.length === project.clips.length) {
      onFeedback({
        type: 'info',
        text: 'Posicione o cursor a pelo menos 0,5s das bordas do corte para dividir.',
      });
      return;
    }
    pushUndo(project);
    setProject((prev) => ({
      ...prev,
      clips: nextClips,
      updatedAt: new Date().toISOString(),
    }));
    const point = getVideoPlaybackPointAtTime(nextClips, currentTime);
    if (point) setSelectedClipIndex(point.clipIndex);
    onFeedback({
      type: 'success',
      text: `Corte dividido em ${currentTime.toFixed(1)}s (${nextClips.length} cortes na linha do tempo).`,
    });
  };

  const updateClip = (index: number, patch: Partial<StudioVideoClip>) => {
    setProject((prev) => ({
      ...prev,
      clips: prev.clips.map((c, idx) => {
        if (idx !== index) return c;
        const merged = { ...c, ...patch };
        const maxDur = prev.sourceDurationSec;
        const start = Math.max(0, Math.min(maxDur - 0.5, Number(merged.sourceStartSec) || 0));
        const end = Math.max(start + 0.5, Math.min(maxDur, Number(merged.sourceEndSec) || start + 1));
        return {
          ...merged,
          sourceStartSec: Number(start.toFixed(2)),
          sourceEndSec: Number(end.toFixed(2)),
        };
      }),
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleDuplicateClip = (index: number) => {
    if (project.clips.length >= 12) return;
    const source = project.clips[index];
    if (!source) return;
    pushUndo(project);
    const clone: StudioVideoClip = {
      ...source,
      id: createStudioId('clip'),
      label: `${source.label} (cópia)`.slice(0, 48),
    };
    setProject((prev) => {
      const next = [...prev.clips];
      next.splice(index + 1, 0, clone);
      return { ...prev, clips: next, updatedAt: new Date().toISOString() };
    });
    setSelectedClipIndex(index + 1);
  };

  const handleDeleteClip = (index: number) => {
    if (project.clips.length <= 1) return;
    pushUndo(project);
    setProject((prev) => ({
      ...prev,
      clips: prev.clips.filter((_, idx) => idx !== index),
      updatedAt: new Date().toISOString(),
    }));
    setSelectedClipIndex((curr) => Math.max(0, Math.min(curr, project.clips.length - 2)));
  };

  const handleMoveClip = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= project.clips.length) return;
    pushUndo(project);
    setProject((prev) => {
      const next = [...prev.clips];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return { ...prev, clips: next, updatedAt: new Date().toISOString() };
    });
    setSelectedClipIndex(toIdx);
  };

  const handleAddSubtitleAtPlayhead = () => {
    const startSec = Number(Math.max(0, Math.min(totalDuration - 0.5, currentTime)).toFixed(1));
    const endSec = Number(Math.min(totalDuration, startSec + 2.2).toFixed(1));
    const newCue: StudioSubtitleCue = {
      id: createStudioId('sub'),
      startSec,
      endSec: Math.max(startSec + 0.5, endSec),
      text: 'Nova legenda sincronizada aqui',
      highlightWord: 'legenda',
    };
    pushUndo(project);
    setProject((prev) => ({
      ...prev,
      subtitles: [...prev.subtitles, newCue].sort((a, b) => a.startSec - b.startSec),
      updatedAt: new Date().toISOString(),
    }));
    setInspectorTab('subtitles');
  };

  const handleUpdateSubtitle = (id: string, patch: Partial<StudioSubtitleCue>) => {
    setProject((prev) => ({
      ...prev,
      subtitles: prev.subtitles
        .map((cue) => {
          if (cue.id !== id) return cue;
          const merged = { ...cue, ...patch };
          const start = Math.max(0, Math.min(totalDuration - 0.3, Number(merged.startSec) || 0));
          const end = Math.max(
            start + 0.4,
            Math.min(totalDuration, Number(merged.endSec) || start + 1.5)
          );
          return {
            ...merged,
            startSec: Number(start.toFixed(2)),
            endSec: Number(end.toFixed(2)),
          };
        })
        .sort((a, b) => a.startSec - b.startSec),
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleDeleteSubtitle = (id: string) => {
    pushUndo(project);
    setProject((prev) => ({
      ...prev,
      subtitles: prev.subtitles.filter((c) => c.id !== id),
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleQuickExportPlatform = async (platform: StudioExportPlatform) => {
    const preset = STUDIO_QUICK_EXPORT_PRESETS[platform];
    setIsPlaying(false);
    setExportTargetLabel(preset.label);
    setExportProgress(1);
    setLastExportResult(null);
    try {
      const result = await exportQuickPlatformVideo(
        project,
        platform,
        videoMeta ? videoElRef.current : null,
        clinicProfile,
        brandKit,
        logoImage,
        (pct) => setExportProgress(pct)
      );
      setLastExportResult(result);
      onFeedback({
        type: 'success',
        text: `Vídeo formatado para ${preset.label} (${result.resolutionLabel}) baixado como ${result.fileName}!`,
      });
    } catch (err: any) {
      onFeedback({
        type: 'error',
        text: err?.message || `Não foi possível exportar o vídeo para ${preset.label}.`,
      });
    } finally {
      setTimeout(() => {
        setExportProgress(null);
        setExportTargetLabel(null);
      }, 650);
    }
  };

  const handleExportWebm = async () => {
    setIsPlaying(false);
    setExportTargetLabel(`Formato atual (${project.aspectRatio})`);
    setExportProgress(1);
    setLastExportResult(null);
    try {
      const result = await exportEditedVideoAsWebm(
        project,
        videoMeta ? videoElRef.current : null,
        clinicProfile,
        brandKit,
        logoImage,
        (pct) => setExportProgress(pct)
      );
      setLastExportResult(result);
      onFeedback({
        type: 'success',
        text: `Vídeo exportado em ${result.formatLabel} (${result.fileName}) com sucesso!`,
      });
    } catch (err: any) {
      onFeedback({
        type: 'error',
        text: err?.message || 'Não foi possível exportar o vídeo no momento.',
      });
    } finally {
      setTimeout(() => {
        setExportProgress(null);
        setExportTargetLabel(null);
      }, 650);
    }
  };

  const handleDownloadSrt = () => {
    if (project.subtitles.length === 0) {
      onFeedback({
        type: 'info',
        text: 'Adicione pelo menos uma legenda antes de exportar o arquivo .SRT.',
      });
      return;
    }
    downloadSrtFile(project);
    onFeedback({
      type: 'success',
      text: `Arquivo de legendas (${project.subtitles.length} blocos) baixado em formato .SRT.`,
    });
  };

  const handleCopyInstagramCaption = async () => {
    const full = `${project.instagramCaption}\n\n${project.hashtags.join(' ')}`.trim();
    try {
      await navigator.clipboard.writeText(full);
      setCopiedCaption(true);
      setTimeout(() => setCopiedCaption(false), 1800);
    } catch {
      onFeedback({ type: 'error', text: 'Não foi possível copiar a legenda.' });
    }
  };

  const handleSaveAsDraftClick = async () => {
    if (!onSaveVideoAsDraft) return;
    setIsSavingDraft(true);
    try {
      await onSaveVideoAsDraft(project);
    } finally {
      setIsSavingDraft(false);
    }
  };

  const previewAspectClass =
    project.aspectRatio === '9:16'
      ? 'aspect-[9/16] max-w-[300px]'
      : project.aspectRatio === '4:5'
        ? 'aspect-[4/5] max-w-[340px]'
        : 'aspect-square max-w-[340px]';

  return (
    <div className="space-y-5">
      {/* Hidden source <video> for Canvas 2D compositing & WebM export */}
      {videoMeta && (
        <video
          ref={videoElRef}
          src={videoMeta.url}
          playsInline
          preload="auto"
          muted={isMuted}
          onLoadedData={() => drawFrameAt(currentTimeRef.current)}
          className="hidden"
        />
      )}

      {/* Main 3-Column Video Editor Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN: Video Upload + AI Prompt Director */}
        <div className="xl:col-span-4 space-y-4">
          {/* Source Video Upload Card */}
          <div className="bg-surface border border-border-subtle rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Film className="w-4 h-4 text-accent shrink-0" />
                <h3 className="text-sm font-bold text-text-primary truncate">
                  Vídeo Base
                </h3>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-text-muted whitespace-nowrap">
                {project.sourceDurationSec.toFixed(1)}s → {totalDuration.toFixed(1)}s
              </span>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="video/mp4,video/webm,video/quicktime,video/*"
              onChange={(e) => handleVideoFileSelect(e.target.files)}
              className="hidden"
            />

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isInspectingVideo}
                className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                {isInspectingVideo ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                {isInspectingVideo
                  ? 'Analisando vídeo...'
                  : videoMeta
                    ? 'Trocar vídeo curto'
                    : 'Enviar vídeo curto'}
              </button>

              {videoMeta && (
                <button
                  type="button"
                  onClick={handleLoadDemoClip}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-bg hover:bg-surface-raised border border-border-subtle text-xs font-semibold text-text-secondary transition-colors whitespace-nowrap cursor-pointer"
                >
                  Usar demo (12s)
                </button>
              )}
            </div>

            {/* Active source summary */}
            <div className="rounded-xl bg-bg border border-border-subtle px-3 py-2.5 flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <p className="font-semibold text-text-primary truncate">
                  {videoMeta ? videoMeta.name : 'Vídeo demonstrativo da clínica (12s)'}
                </p>
                <p className="text-[11px] text-text-secondary mt-0.5">
                  {videoMeta
                    ? `${videoMeta.width}×${videoMeta.height} · ${keyframes.length} quadros extraídos para a IA`
                    : 'Pronto para testar cortes, legendas e exportação ou envie seu MP4/MOV.'}
                </p>
              </div>
              <span className="px-2 py-0.5 rounded-md bg-accent/10 text-accent font-mono text-[11px] font-semibold shrink-0">
                {videoMeta ? 'Real' : 'Demo'}
              </span>
            </div>

            {/* Extracted Filmstrip Keyframes */}
            {keyframes.length > 0 && (
              <div className="grid grid-cols-6 gap-1.5 pt-1">
                {keyframes.map((frame, idx) => (
                  <div
                    key={`${frame.timeSec}-${idx}`}
                    className="relative rounded-lg overflow-hidden border border-border-subtle aspect-[9/14] bg-black/80"
                  >
                    <img
                      src={frame.dataUrl}
                      alt={`Quadro em ${frame.timeSec.toFixed(1)}s`}
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/70 text-[9px] font-mono text-white">
                      {frame.timeSec.toFixed(0)}s
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* AI Video Prompt Director Card */}
          <div className="bg-surface border border-border-subtle rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-accent shrink-0" />
                <h3 className="text-sm font-bold text-text-primary">
                  Editar Vídeo por Prompt (IA)
                </h3>
              </div>
              {undoStack.length > 0 && (
                <button
                  type="button"
                  onClick={handleUndo}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-[11px] font-semibold text-text-secondary whitespace-nowrap cursor-pointer"
                >
                  <Undo2 className="w-3 h-3" />
                  Desfazer
                </button>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleRunAiVideoEdit();
              }}
              className="space-y-2.5"
            >
              <label htmlFor="studio-video-prompt" className="sr-only">
                Descreva como a IA deve cortar, editar e legendar o vídeo
              </label>
              <textarea
                id="studio-video-prompt"
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                rows={3}
                placeholder="Ex: Corte em 3 trechos dinâmicos de 10s, acelere para 1.15x, adicione legendas estilo Reels explicando os cuidados pós-limpeza e crie um gancho inicial..."
                className="w-full rounded-xl bg-bg border border-border-subtle px-3 py-2.5 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-accent/30 focus:border-accent resize-none"
              />

              <button
                type="submit"
                disabled={aiLoading || !promptInput.trim()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-text-primary hover:bg-text-primary/90 text-surface text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                {aiLoading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Editando cortes e legendas com IA...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    Editar Vídeo com IA
                  </>
                )}
              </button>
            </form>

            {/* Quick 1-click Prompt Presets */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-text-secondary">
                Comandos rápidos de edição:
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {VIDEO_EDITOR_QUICK_PROMPTS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={aiLoading}
                    onClick={() => {
                      setPromptInput(preset.prompt);
                      handleRunAiVideoEdit(preset.prompt);
                    }}
                    className="text-left px-2.5 py-2 rounded-xl bg-bg hover:bg-surface-raised border border-border-subtle text-[11px] font-medium text-text-primary transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {aiError && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/25 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                {aiError}
              </div>
            )}

            {project.lastAiSummary && (
              <div className="rounded-xl bg-accent/10 border border-accent/20 px-3 py-2.5 text-xs text-text-primary">
                <p className="font-semibold text-[11px] text-accent mb-0.5">
                  Última edição aplicada pela IA
                </p>
                <p className="leading-relaxed text-text-secondary">
                  {project.lastAiSummary}
                </p>
              </div>
            )}
          </div>

          {/* Instagram Caption + Draft Scheduling Card */}
          <div className="bg-surface border border-border-subtle rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-text-primary">
                Legenda para o Instagram
              </h3>
              <button
                type="button"
                onClick={handleCopyInstagramCaption}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-[11px] font-semibold text-text-primary whitespace-nowrap cursor-pointer"
              >
                {copiedCaption ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-600" />
                    Copiada
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3 text-accent" />
                    Copiar
                  </>
                )}
              </button>
            </div>
            <textarea
              value={project.instagramCaption}
              onChange={(e) =>
                setProject((prev) => ({
                  ...prev,
                  instagramCaption: e.target.value,
                  updatedAt: new Date().toISOString(),
                }))
              }
              rows={3}
              aria-label="Legenda do Instagram para o vídeo"
              className="w-full rounded-xl bg-bg border border-border-subtle px-3 py-2 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/30 resize-none"
            />
            {project.hashtags.length > 0 && (
              <p className="text-[11px] text-accent font-medium break-words">
                {project.hashtags.join(' ')}
              </p>
            )}
            {onSaveVideoAsDraft && (
              <button
                type="button"
                onClick={handleSaveAsDraftClick}
                disabled={isSavingDraft}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-bg hover:bg-surface-raised border border-border-subtle text-xs font-semibold text-text-primary transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <CalendarPlus className="w-3.5 h-3.5 text-accent" />
                {isSavingDraft
                  ? 'Salvando nos rascunhos...'
                  : 'Salvar roteiro para agendar no Calendário'}
              </button>
            )}
          </div>
        </div>

        {/* CENTER COLUMN: Sticky Video Preview Stage + Controls + Export */}
        <div className="xl:col-span-4 xl:sticky xl:top-6 space-y-3">
          <div className="bg-surface border border-border-subtle rounded-2xl p-4 space-y-3.5">
            {/* Aspect Ratio & Stage Options */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div
                role="group"
                aria-label="Proporção do vídeo"
                className="inline-flex p-0.5 rounded-xl bg-bg border border-border-subtle"
              >
                {(['9:16', '4:5', '1:1'] as const).map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() =>
                      setProject((prev) => ({
                        ...prev,
                        aspectRatio: ratio,
                        updatedAt: new Date().toISOString(),
                      }))
                    }
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      project.aspectRatio === ratio
                        ? 'bg-surface text-text-primary shadow-xs'
                        : 'text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    {ratio}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                {videoMeta && (
                  <button
                    type="button"
                    onClick={() => setIsMuted((m) => !m)}
                    aria-label={isMuted ? 'Ativar áudio do vídeo' : 'Silenciar vídeo'}
                    className="p-1.5 rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-text-secondary hover:text-text-primary cursor-pointer"
                  >
                    {isMuted ? (
                      <VolumeX className="w-3.5 h-3.5" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowSafeZones((s) => !s)}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    showSafeZones
                      ? 'bg-accent/15 border-accent/40 text-accent'
                      : 'bg-bg border-border-subtle text-text-secondary hover:text-text-primary'
                  }`}
                >
                  Safe Zones
                </button>
              </div>
            </div>

            {/* Platform Safe Zone Switcher when Safe Zones active */}
            {showSafeZones && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-bg border border-border-subtle px-3 py-1.5 text-[11px]">
                <span className="text-text-secondary font-medium">Guia visual:</span>
                <div className="inline-flex gap-1">
                  {(['reels', 'tiktok'] as const).map((plat) => (
                    <button
                      key={plat}
                      type="button"
                      onClick={() => setSafeZonePlatform(plat)}
                      className={`px-2 py-0.5 rounded-md font-semibold transition-colors cursor-pointer ${
                        safeZonePlatform === plat
                          ? 'bg-accent text-white'
                          : 'text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {plat === 'reels' ? 'Reels' : 'TikTok'}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Canvas 2D Video Stage */}
            <div className="flex justify-center bg-bg rounded-2xl p-3 border border-border-subtle">
              <div
                className={`relative w-full ${previewAspectClass} rounded-xl overflow-hidden shadow-lg bg-slate-950`}
              >
                <canvas
                  ref={canvasRef}
                  aria-label="Prévia do vídeo editado com legendas"
                  className="w-full h-full block"
                />

                {exportProgress !== null && (
                  <div className="absolute inset-0 bg-slate-950/85 backdrop-blur-xs flex flex-col items-center justify-center p-5 text-center">
                    <Loader2 className="w-7 h-7 text-accent animate-spin mb-2" />
                    <p className="text-xs font-bold text-white">
                      {exportTargetLabel
                        ? `Formatando para ${exportTargetLabel}...`
                        : 'Renderizando vídeo com legendas...'}
                    </p>
                    <p className="text-[11px] text-white/70 mt-1">
                      9:16 Vertical · 30 FPS · Zona segura
                    </p>
                    <div className="w-40 h-1.5 rounded-full bg-white/15 overflow-hidden mt-3">
                      <div
                        className="h-full bg-accent transition-all duration-150"
                        style={{ width: `${exportProgress}%` }}
                      />
                    </div>
                    <p className="text-base font-mono font-bold text-accent mt-1.5">
                      {exportProgress}%
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Playback Controls + Scrubber */}
            <div className="space-y-2">
              <input
                type="range"
                min={0}
                max={Number(totalDuration.toFixed(2))}
                step={0.05}
                value={Number(Math.min(currentTime, totalDuration).toFixed(2))}
                onChange={(e) => {
                  setIsPlaying(false);
                  const next = Number(e.target.value);
                  setCurrentTime(next);
                  const pt = getVideoPlaybackPointAtTime(project.clips, next);
                  if (pt) setSelectedClipIndex(pt.clipIndex);
                }}
                aria-label="Linha do tempo do vídeo"
                className="w-full accent-accent cursor-pointer"
              />

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsPlaying((p) => !p)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        Pausar
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        Reproduzir
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsPlaying(false);
                      setCurrentTime(0);
                      setSelectedClipIndex(0);
                    }}
                    aria-label="Voltar ao início"
                    className="p-2 rounded-xl bg-bg hover:bg-surface-raised border border-border-subtle text-text-secondary hover:text-text-primary cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={handleSplitAtPlayhead}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-bg hover:bg-surface-raised border border-border-subtle text-xs font-semibold text-text-primary whitespace-nowrap cursor-pointer"
                    title="Dividir o corte atual na posição do cursor"
                  >
                    <Scissors className="w-3.5 h-3.5 text-accent" />
                    Cortar aqui
                  </button>
                </div>

                <span className="text-xs font-mono tabular-nums text-text-secondary whitespace-nowrap">
                  {currentTime.toFixed(1)}s / {totalDuration.toFixed(1)}s
                </span>
              </div>
            </div>

            {/* Quick Export for Reels & TikTok */}
            <div className="pt-2.5 border-t border-border-subtle space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-text-primary">
                  <Zap className="w-3.5 h-3.5 text-accent" />
                  Exportação Rápida
                </span>
                <span className="text-[10px] font-mono text-text-muted">
                  9:16 HD · 30 FPS
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleQuickExportPlatform('reels')}
                  disabled={exportProgress !== null}
                  title={STUDIO_QUICK_EXPORT_PRESETS.reels.safeZoneNote}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  Baixar p/ Reels
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickExportPlatform('tiktok')}
                  disabled={exportProgress !== null}
                  title={STUDIO_QUICK_EXPORT_PRESETS.tiktok.safeZoneNote}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-text-primary hover:bg-text-primary/90 text-surface text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  Baixar p/ TikTok
                </button>
              </div>

              <p className="text-[11px] text-text-secondary leading-snug">
                Formata automaticamente em 9:16 vertical, 30 FPS e zona segura para legendas e botões de cada rede.
              </p>

              {/* Secondary custom format & SRT buttons */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleExportWebm}
                  disabled={exportProgress !== null}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-bg hover:bg-surface-raised border border-border-subtle text-[11px] font-semibold text-text-secondary hover:text-text-primary transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3 h-3 text-accent" />
                  Exportar ({project.aspectRatio})
                </button>
                <button
                  type="button"
                  onClick={handleDownloadSrt}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-bg hover:bg-surface-raised border border-border-subtle text-[11px] font-semibold text-text-secondary hover:text-text-primary transition-colors whitespace-nowrap cursor-pointer"
                >
                  <FileText className="w-3 h-3 text-accent" />
                  Baixar .SRT
                </button>
              </div>

              {/* Post-export automatic formatting summary */}
              {lastExportResult && (
                <div
                  role="status"
                  className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-3 space-y-1.5 text-[11px]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span className="font-bold text-text-primary truncate">
                        Pronto p/ postar · {lastExportResult.presetLabel}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLastExportResult(null)}
                      aria-label="Fechar resumo da exportação"
                      className="text-text-muted hover:text-text-primary cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p className="font-mono text-[10px] text-text-secondary truncate">
                    {lastExportResult.fileName} · {lastExportResult.resolutionLabel} · {lastExportResult.formatLabel}
                  </p>
                  <ul className="space-y-0.5 text-text-secondary">
                    {lastExportResult.adjustments.map((adj, idx) => (
                      <li key={idx} className="leading-snug">
                        • {adj}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Tabbed Inspector (Cortes | Legendas | Estilo & CFO) */}
        <div className="xl:col-span-4 bg-surface border border-border-subtle rounded-2xl p-4 space-y-4">
          <div
            role="tablist"
            aria-label="Inspetor de edição de vídeo"
            className="grid grid-cols-3 p-1 rounded-xl bg-bg border border-border-subtle gap-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={inspectorTab === 'clips'}
              onClick={() => setInspectorTab('clips')}
              className={`px-2 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer ${
                inspectorTab === 'clips'
                  ? 'bg-surface text-text-primary shadow-xs'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <Scissors className="w-3.5 h-3.5 text-accent" />
              Cortes ({project.clips.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={inspectorTab === 'subtitles'}
              onClick={() => setInspectorTab('subtitles')}
              className={`px-2 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer ${
                inspectorTab === 'subtitles'
                  ? 'bg-surface text-text-primary shadow-xs'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <Subtitles className="w-3.5 h-3.5 text-accent" />
              Legendas ({project.subtitles.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={inspectorTab === 'style'}
              onClick={() => setInspectorTab('style')}
              className={`px-2 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer ${
                inspectorTab === 'style'
                  ? 'bg-surface text-text-primary shadow-xs'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-accent" />
              Estilo
            </button>
          </div>

          {/* INSPECTOR TAB 1: CLIPS */}
          {inspectorTab === 'clips' && activeClip && (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-text-primary">
                  Corte {selectedClipIndex + 1} de {project.clips.length}
                </p>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleMoveClip(selectedClipIndex, selectedClipIndex - 1)}
                    disabled={selectedClipIndex === 0}
                    aria-label="Mover corte para esquerda"
                    className="p-1.5 rounded-lg bg-bg border border-border-subtle text-text-secondary hover:text-text-primary disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMoveClip(selectedClipIndex, selectedClipIndex + 1)}
                    disabled={selectedClipIndex === project.clips.length - 1}
                    aria-label="Mover corte para direita"
                    className="p-1.5 rounded-lg bg-bg border border-border-subtle text-text-secondary hover:text-text-primary disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDuplicateClip(selectedClipIndex)}
                    aria-label="Duplicar corte"
                    className="p-1.5 rounded-lg bg-bg border border-border-subtle text-text-secondary hover:text-text-primary cursor-pointer"
                  >
                    <CopyPlus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteClip(selectedClipIndex)}
                    disabled={project.clips.length <= 1}
                    aria-label="Excluir corte"
                    className="p-1.5 rounded-lg bg-bg border border-border-subtle text-red-600 hover:bg-red-500/10 disabled:opacity-40 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-text-secondary">
                  Rótulo do corte
                </label>
                <input
                  type="text"
                  value={activeClip.label}
                  onChange={(e) => updateClip(selectedClipIndex, { label: e.target.value })}
                  className="w-full rounded-xl bg-bg border border-border-subtle px-3 py-2 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/30"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-text-secondary">
                    Início original (s)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={Math.max(0, project.sourceDurationSec - 0.5)}
                    step={0.1}
                    value={activeClip.sourceStartSec}
                    onChange={(e) =>
                      updateClip(selectedClipIndex, {
                        sourceStartSec: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl bg-bg border border-border-subtle px-3 py-2 text-xs font-mono text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/30"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-text-secondary">
                    Fim original (s)
                  </label>
                  <input
                    type="number"
                    min={0.5}
                    max={project.sourceDurationSec}
                    step={0.1}
                    value={activeClip.sourceEndSec}
                    onChange={(e) =>
                      updateClip(selectedClipIndex, {
                        sourceEndSec: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl bg-bg border border-border-subtle px-3 py-2 text-xs font-mono text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/30"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-text-secondary">Velocidade</span>
                  <span className="font-mono text-text-primary font-semibold">
                    {activeClip.speed.toFixed(2)}x ({getClipEditedDuration(activeClip).toFixed(1)}s)
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {SPEED_OPTIONS.map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      onClick={() => updateClip(selectedClipIndex, { speed: sp })}
                      className={`py-1.5 rounded-lg border text-[11px] font-mono font-semibold transition-colors cursor-pointer ${
                        Math.abs(activeClip.speed - sp) < 0.03
                          ? 'bg-accent text-white border-accent'
                          : 'bg-bg border-border-subtle text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {sp}x
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-text-secondary">
                    Enquadramento / Zoom
                  </span>
                  <span className="font-mono text-text-primary font-semibold">
                    {Math.round(activeClip.zoom * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={1.25}
                  step={0.01}
                  value={activeClip.zoom}
                  onChange={(e) =>
                    updateClip(selectedClipIndex, { zoom: Number(e.target.value) })
                  }
                  className="w-full accent-accent cursor-pointer"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-text-secondary">
                  Transição de entrada
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'cut', label: 'Corte seco' },
                      { id: 'fade', label: 'Fade suave' },
                      { id: 'zoom', label: 'Zoom' },
                    ] as const
                  ).map((tr) => (
                    <button
                      key={tr.id}
                      type="button"
                      onClick={() => updateClip(selectedClipIndex, { transition: tr.id })}
                      className={`py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                        activeClip.transition === tr.id
                          ? 'bg-accent/15 border-accent/40 text-accent'
                          : 'bg-bg border-border-subtle text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {tr.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* INSPECTOR TAB 2: SUBTITLES */}
          {inspectorTab === 'subtitles' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-text-primary">
                  Legendas Sincronizadas
                </p>
                <button
                  type="button"
                  onClick={handleAddSubtitleAtPlayhead}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Legenda no cursor
                </button>
              </div>

              {project.subtitles.length === 0 ? (
                <div className="rounded-xl bg-bg border border-border-subtle p-4 text-center text-xs text-text-secondary">
                  Nenhuma legenda adicionada. Clique em <strong>+ Legenda no cursor</strong> ou peça à IA para legendar automaticamente.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                  {project.subtitles.map((cue, idx) => {
                    const isCueActive =
                      currentTime >= cue.startSec && currentTime <= cue.endSec;
                    return (
                      <div
                        key={cue.id}
                        className={`rounded-xl border p-3 space-y-2 transition-colors ${
                          isCueActive
                            ? 'bg-accent/5 border-accent/40'
                            : 'bg-bg border-border-subtle'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setIsPlaying(false);
                              setCurrentTime(cue.startSec + 0.05);
                            }}
                            className="text-[11px] font-mono font-semibold text-accent hover:underline cursor-pointer"
                          >
                            #{idx + 1} · {cue.startSec.toFixed(1)}s – {cue.endSec.toFixed(1)}s
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSubtitle(cue.id)}
                            aria-label={`Remover legenda ${idx + 1}`}
                            className="p-1 rounded-md text-text-muted hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <textarea
                          rows={2}
                          value={cue.text}
                          onChange={(e) =>
                            handleUpdateSubtitle(cue.id, { text: e.target.value })
                          }
                          aria-label={`Texto da legenda ${idx + 1}`}
                          className="w-full rounded-lg bg-surface border border-border-subtle px-2.5 py-1.5 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/30 resize-none"
                        />

                        <div className="grid grid-cols-3 gap-1.5">
                          <div>
                            <label className="text-[10px] text-text-muted block mb-0.5">
                              Início (s)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={totalDuration}
                              step={0.1}
                              value={cue.startSec}
                              onChange={(e) =>
                                handleUpdateSubtitle(cue.id, {
                                  startSec: Number(e.target.value),
                                })
                              }
                              className="w-full rounded-lg bg-surface border border-border-subtle px-2 py-1 text-[11px] font-mono text-text-primary"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] text-text-muted block mb-0.5">
                              Fim (s)
                            </label>
                            <input
                              type="number"
                              min={0.4}
                              max={totalDuration}
                              step={0.1}
                              value={cue.endSec}
                              onChange={(e) =>
                                handleUpdateSubtitle(cue.id, {
                                  endSec: Number(e.target.value),
                                })
                              }
                              className="w-full rounded-lg bg-surface border border-border-subtle px-2 py-1 text-[11px] font-mono text-text-primary"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] text-text-muted block mb-0.5">
                              Destaque
                            </label>
                            <input
                              type="text"
                              value={cue.highlightWord || ''}
                              onChange={(e) =>
                                handleUpdateSubtitle(cue.id, {
                                  highlightWord: e.target.value,
                                })
                              }
                              placeholder="palavra"
                              className="w-full rounded-lg bg-surface border border-border-subtle px-2 py-1 text-[11px] text-text-primary"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* INSPECTOR TAB 3: STYLE, FILTER & CFO AUDIT */}
          {inspectorTab === 'style' && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-text-secondary">
                  Estilo da legenda em tela
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {STUDIO_SUBTITLE_STYLES.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() =>
                        setProject((prev) => ({
                          ...prev,
                          captionStyle: st.id,
                          updatedAt: new Date().toISOString(),
                        }))
                      }
                      className={`text-left p-2.5 rounded-xl border transition-colors cursor-pointer ${
                        project.captionStyle === st.id
                          ? 'bg-accent/10 border-accent/40 text-text-primary'
                          : 'bg-bg border-border-subtle text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      <p className="text-xs font-bold">{st.label}</p>
                      <p className="text-[10px] text-text-muted mt-0.5 leading-snug">
                        {st.description}
                      </p>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-text-secondary">
                  Posição da legenda
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'bottom', label: 'Inferior' },
                      { id: 'center', label: 'Centro' },
                      { id: 'top', label: 'Superior' },
                    ] as const
                  ).map((pos) => (
                    <button
                      key={pos.id}
                      type="button"
                      onClick={() =>
                        setProject((prev) => ({
                          ...prev,
                          captionPosition: pos.id,
                          updatedAt: new Date().toISOString(),
                        }))
                      }
                      className={`py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                        project.captionPosition === pos.id
                          ? 'bg-accent/15 border-accent/40 text-accent'
                          : 'bg-bg border-border-subtle text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {pos.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-text-secondary">
                  Tratamento visual / Filtro
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {STUDIO_VIDEO_FILTERS.map((flt) => (
                    <button
                      key={flt.id}
                      type="button"
                      onClick={() =>
                        setProject((prev) => ({
                          ...prev,
                          filter: flt.id,
                          updatedAt: new Date().toISOString(),
                        }))
                      }
                      className={`px-2.5 py-2 rounded-xl border text-xs font-semibold text-left transition-colors cursor-pointer ${
                        project.filter === flt.id
                          ? 'bg-accent/15 border-accent/40 text-accent'
                          : 'bg-bg border-border-subtle text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {flt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-text-secondary">
                  Título de gancho inicial (2,6s iniciais)
                </label>
                <input
                  type="text"
                  value={project.overlayTitle}
                  onChange={(e) =>
                    setProject((prev) => ({
                      ...prev,
                      overlayTitle: e.target.value,
                      updatedAt: new Date().toISOString(),
                    }))
                  }
                  placeholder="Ex: Dica de Saúde Bucal"
                  className="w-full rounded-xl bg-bg border border-border-subtle px-3 py-2 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/30"
                />
              </div>

              <label className="flex items-center justify-between gap-2 rounded-xl bg-bg border border-border-subtle px-3 py-2.5 cursor-pointer">
                <span className="text-xs font-semibold text-text-primary">
                  Exibir rodapé com logo e CRO da clínica
                </span>
                <input
                  type="checkbox"
                  checked={project.showBrandFooter}
                  onChange={(e) =>
                    setProject((prev) => ({
                      ...prev,
                      showBrandFooter: e.target.checked,
                      updatedAt: new Date().toISOString(),
                    }))
                  }
                  className="w-4 h-4 accent-accent cursor-pointer"
                />
              </label>

              {/* Live CFO-118/2012 Compliance Box */}
              <div
                className={`rounded-xl border p-3 space-y-2 ${
                  complianceIssues.length === 0
                    ? 'bg-emerald-500/10 border-emerald-500/25'
                    : 'bg-amber-500/10 border-amber-500/30'
                }`}
              >
                <div className="flex items-center gap-2">
                  {complianceIssues.length === 0 ? (
                    <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  )}
                  <p className="text-xs font-bold text-text-primary">
                    {complianceIssues.length === 0
                      ? 'Legendas em conformidade ética (CFO 118/2012)'
                      : `${complianceIssues.length} alerta(s) ético(s) CFO detectado(s)`}
                  </p>
                </div>

                {complianceIssues.length > 0 && (
                  <ul className="space-y-1.5 text-[11px] text-text-secondary">
                    {complianceIssues.slice(0, 3).map((issue, idx) => (
                      <li key={`${issue.source}-${idx}`} className="leading-snug">
                        <strong className="text-text-primary">{issue.source}:</strong>{' '}
                        termo "{issue.matched}" — {issue.suggestion}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* BOTTOM FULL-WIDTH NON-LINEAR TIMELINE BAR */}
      <div className="bg-surface border border-border-subtle rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Scissors className="w-4 h-4 text-accent" />
            <h3 className="text-xs font-bold text-text-primary">
              Linha do Tempo · Cortes e Legendas
            </h3>
            <span className="text-[11px] font-mono tabular-nums text-text-muted">
              {project.clips.length} corte(s) · {project.subtitles.length} legenda(s) ·{' '}
              {totalDuration.toFixed(1)}s
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSplitAtPlayhead}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-bg hover:bg-surface-raised border border-border-subtle text-xs font-semibold text-text-primary whitespace-nowrap cursor-pointer"
            >
              <Scissors className="w-3.5 h-3.5 text-accent" />
              Cortar no cursor
            </button>
            <button
              type="button"
              onClick={handleAddSubtitleAtPlayhead}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-bg hover:bg-surface-raised border border-border-subtle text-xs font-semibold text-text-primary whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-accent" />
              Legenda
            </button>
          </div>
        </div>

        {/* Visual Track Container */}
        <div className="relative rounded-xl bg-bg border border-border-subtle p-3 space-y-2.5 overflow-x-auto">
          <div className="relative min-w-[520px] space-y-2">
            {/* Playhead indicator line */}
            <div
              aria-hidden="true"
              style={{
                left: `${Math.min(100, Math.max(0, (currentTime / totalDuration) * 100))}%`,
              }}
              className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-accent z-10"
            />

            {/* Video Clips Track */}
            <div className="flex items-stretch gap-1">
              {project.clips.map((clip, idx) => {
                const dur = getClipEditedDuration(clip);
                const pct = Math.max(8, (dur / totalDuration) * 100);
                const isSelected = idx === selectedClipIndex;
                const isCurrent = activePoint?.clipIndex === idx;
                return (
                  <button
                    key={clip.id}
                    type="button"
                    style={{ width: `${pct}%` }}
                    onClick={() => {
                      setIsPlaying(false);
                      setSelectedClipIndex(idx);
                      setInspectorTab('clips');
                      const startOnTimeline = getClipStartOnEditedTimeline(project.clips, idx);
                      setCurrentTime(Number((startOnTimeline + 0.05).toFixed(2)));
                    }}
                    className={`group text-left rounded-xl px-2.5 py-2 border transition-colors min-w-0 cursor-pointer ${
                      isSelected
                        ? 'bg-accent/15 border-accent text-text-primary'
                        : isCurrent
                          ? 'bg-surface border-accent/40 text-text-primary'
                          : 'bg-surface border-border-subtle text-text-secondary hover:border-text-muted'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] font-bold truncate">
                        {idx + 1}. {clip.label}
                      </span>
                      <span className="text-[10px] font-mono tabular-nums text-text-muted shrink-0">
                        {dur.toFixed(1)}s
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-1 mt-1 text-[10px] font-mono text-text-muted">
                      <span className="truncate">
                        {clip.sourceStartSec.toFixed(1)}–{clip.sourceEndSec.toFixed(1)}s
                      </span>
                      {clip.speed !== 1 && (
                        <span className="text-accent font-semibold shrink-0">
                          {clip.speed}x
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Subtitles Track */}
            <div className="relative h-8 rounded-lg bg-surface/70 border border-border-subtle/70">
              {project.subtitles.map((cue) => {
                const leftPct = Math.max(0, (cue.startSec / totalDuration) * 100);
                const widthPct = Math.max(
                  4,
                  ((cue.endSec - cue.startSec) / totalDuration) * 100
                );
                const isCueActive =
                  currentTime >= cue.startSec && currentTime <= cue.endSec;
                return (
                  <button
                    key={cue.id}
                    type="button"
                    style={{
                      left: `${leftPct}%`,
                      width: `${Math.min(100 - leftPct, widthPct)}%`,
                    }}
                    onClick={() => {
                      setIsPlaying(false);
                      setCurrentTime(cue.startSec + 0.05);
                      setInspectorTab('subtitles');
                    }}
                    title={`${cue.startSec.toFixed(1)}s – ${cue.endSec.toFixed(1)}s: ${cue.text}`}
                    className={`absolute top-1 bottom-1 rounded-md px-1.5 text-[10px] font-medium truncate border transition-colors cursor-pointer ${
                      isCueActive
                        ? 'bg-accent text-white border-accent'
                        : 'bg-bg border-border-subtle text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    {cue.text}
                  </button>
                );
              })}
              {project.subtitles.length === 0 && (
                <span className="absolute inset-0 flex items-center justify-center text-[10px] text-text-muted">
                  Faixa de legendas vazia
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
