import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Film,
  Grid,
  Image as ImageIcon,
  Loader2,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import { ClinicProfile } from '../../../hooks/useClinicProfile';
import { StudioProject } from '../../../types/marketingStudio';
import {
  formatTimecode,
  getFormatConfig,
  getSceneAtTime,
  getSceneStartTime,
  getTotalDurationSeconds,
} from '../../../utils/marketingStudioUtils';
import {
  exportProjectAsVideo,
  exportSceneAsPng,
  LoadedStudioMedia,
  renderStudioFrame,
} from '../../../utils/marketingStudioRenderer';

interface StudioStagePlayerProps {
  project: StudioProject;
  selectedSceneIndex: number;
  onSelectSceneIndex: (index: number) => void;
  clinicProfile: Pick<ClinicProfile, 'clinicName' | 'dentistName' | 'cro' | 'phone'>;
  mediaMap: Map<string, LoadedStudioMedia>;
  mediaVersion: number;
  logoImage: HTMLImageElement | null;
  onExportFeedback: (feedback: { type: 'success' | 'error' | 'info'; text: string }) => void;
}

export const StudioStagePlayer: React.FC<StudioStagePlayerProps> = ({
  project,
  selectedSceneIndex,
  onSelectSceneIndex,
  clinicProfile,
  mediaMap,
  mediaVersion,
  logoImage,
  onExportFeedback,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [showSafeZones, setShowSafeZones] = useState(false);
  const [isExportingPng, setIsExportingPng] = useState(false);
  const [isExportingVideo, setIsExportingVideo] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);

  const formatCfg = getFormatConfig(project.format);
  const totalDuration = getTotalDurationSeconds(project.scenes);
  const isVertical = formatCfg.height > formatCfg.width * 1.4;
  const isVideoMode = formatCfg.isVideo;

  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;

  // Keep selected scene synced when scrubbing or switching format
  useEffect(() => {
    setIsPlaying(false);
    const start = getSceneStartTime(project.scenes, selectedSceneIndex);
    setCurrentTime(start);
  }, [project.id, project.format]);

  // Jump playhead when user clicks another scene while paused
  useEffect(() => {
    if (!isPlaying) {
      const active = getSceneAtTime(project.scenes, currentTimeRef.current);
      if (!active || active.sceneIndex !== selectedSceneIndex) {
        const start = getSceneStartTime(project.scenes, selectedSceneIndex);
        setCurrentTime(start + 0.6);
      }
    }
  }, [selectedSceneIndex, project.scenes.length]);

  // Sync video elements during playback or scrub
  const syncActiveVideo = (timeSec: number, playing: boolean) => {
    const active = getSceneAtTime(project.scenes, timeSec);
    if (!active) return;

    mediaMap.forEach((media, assetId) => {
      if (media.kind !== 'video') return;
      const videoEl = media.element as HTMLVideoElement;
      if (active.scene.assetId === assetId) {
        const trimStart = active.scene.mediaTrimStartSec || 0;
        const trimEnd = active.scene.mediaTrimEndSec || videoEl.duration || 15;
        const clipLen = Math.max(0.5, trimEnd - trimStart);
        const targetTime = trimStart + (active.localTimeSec % clipLen);
        if (Math.abs(videoEl.currentTime - targetTime) > 0.25) {
          try {
            videoEl.currentTime = Math.min(targetTime, Math.max(0, (videoEl.duration || 10) - 0.05));
          } catch {
            // Ignore seek errors on unready video
          }
        }
        if (playing && videoEl.paused) {
          videoEl.muted = true;
          videoEl.play().catch(() => {});
        } else if (!playing && !videoEl.paused) {
          videoEl.pause();
        }
      } else if (!videoEl.paused) {
        videoEl.pause();
      }
    });
  };

  // Single-frame render whenever state changes while paused
  useEffect(() => {
    if (isPlaying) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    syncActiveVideo(currentTime, false);
    renderStudioFrame(ctx, project, currentTime, clinicProfile, mediaMap, {
      showSafeZones,
      staticSlideIndex: isVideoMode ? null : selectedSceneIndex,
      logoImage,
      settleAnimations: currentTime < 0.05,
    });
  }, [
    project,
    currentTime,
    selectedSceneIndex,
    showSafeZones,
    clinicProfile,
    mediaMap,
    mediaVersion,
    logoImage,
    isPlaying,
    isVideoMode,
  ]);

  // Playback loop for Reels / Story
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

      const active = getSceneAtTime(project.scenes, nextTime);
      if (active && active.sceneIndex !== selectedSceneIndex) {
        onSelectSceneIndex(active.sceneIndex);
      }

      syncActiveVideo(nextTime, true);

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (ctx) {
        renderStudioFrame(ctx, project, nextTime, clinicProfile, mediaMap, {
          showSafeZones,
          staticSlideIndex: null,
          logoImage,
        });
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      mediaMap.forEach((m) => {
        if (m.kind === 'video') {
          (m.element as HTMLVideoElement).pause();
        }
      });
    };
  }, [
    isPlaying,
    project,
    totalDuration,
    clinicProfile,
    mediaMap,
    showSafeZones,
    logoImage,
    selectedSceneIndex,
    onSelectSceneIndex,
  ]);

  const handleTogglePlay = () => {
    if (!isVideoMode) {
      setIsPlaying((prev) => !prev);
      return;
    }
    setIsPlaying((prev) => !prev);
  };

  const handleRestart = () => {
    setCurrentTime(0);
    onSelectSceneIndex(0);
  };

  const handleScrub = (nextSec: number) => {
    setIsPlaying(false);
    setCurrentTime(nextSec);
    const active = getSceneAtTime(project.scenes, nextSec);
    if (active) {
      onSelectSceneIndex(active.sceneIndex);
    }
  };

  const handleExportPng = async () => {
    setIsExportingPng(true);
    try {
      const idx = isVideoMode
        ? getSceneAtTime(project.scenes, currentTime)?.sceneIndex ?? selectedSceneIndex
        : selectedSceneIndex;
      await exportSceneAsPng(project, idx, clinicProfile, mediaMap, logoImage);
      onExportFeedback({
        type: 'success',
        text: `Imagem PNG (${formatCfg.width}×${formatCfg.height}) exportada com sucesso.`,
      });
    } catch (err: any) {
      onExportFeedback({
        type: 'error',
        text: err?.message || 'Não foi possível exportar a imagem.',
      });
    } finally {
      setIsExportingPng(false);
    }
  };

  const handleExportAllSlides = async () => {
    setIsExportingPng(true);
    try {
      for (let i = 0; i < project.scenes.length; i++) {
        await exportSceneAsPng(project, i, clinicProfile, mediaMap, logoImage);
        await new Promise((r) => setTimeout(r, 220));
      }
      onExportFeedback({
        type: 'success',
        text: `${project.scenes.length} slides PNG exportados em alta resolução.`,
      });
    } catch (err: any) {
      onExportFeedback({
        type: 'error',
        text: err?.message || 'Erro ao exportar os slides do carrossel.',
      });
    } finally {
      setIsExportingPng(false);
    }
  };

  const handleExportVideo = async () => {
    setIsPlaying(false);
    setIsExportingVideo(true);
    setExportProgress(0);
    try {
      await exportProjectAsVideo(
        project,
        clinicProfile,
        mediaMap,
        logoImage,
        (pct) => setExportProgress(pct)
      );
      onExportFeedback({
        type: 'success',
        text: `Vídeo ${formatCfg.ratioLabel} exportado em 30fps com sucesso.`,
      });
    } catch (err: any) {
      onExportFeedback({
        type: 'error',
        text: err?.message || 'Não foi possível renderizar o vídeo.',
      });
    } finally {
      setIsExportingVideo(false);
      setExportProgress(0);
    }
  };

  const canPrevSlide = selectedSceneIndex > 0;
  const canNextSlide = selectedSceneIndex < project.scenes.length - 1;

  return (
    <section
      aria-label="Preview da composição"
      className="bg-surface border border-border-subtle rounded-2xl p-4 flex flex-col gap-4"
    >
      {/* Stage Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border-subtle">
        <div className="flex items-center gap-2 text-xs text-text-secondary">
          <span className="font-semibold text-text-primary">{formatCfg.label}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            {formatCfg.width}×{formatCfg.height}
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            {project.scenes.length}{' '}
            {project.scenes.length === 1 ? 'cena' : 'cenas'}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setShowSafeZones((prev) => !prev)}
          aria-pressed={showSafeZones}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            showSafeZones
              ? 'bg-accent/10 border-accent text-accent'
              : 'bg-bg border-border-subtle text-text-secondary hover:text-text-primary'
          }`}
        >
          <Grid className="w-3.5 h-3.5" />
          Safe Zones
        </button>
      </div>

      {/* Centered Preview Canvas */}
      <div className="relative flex items-center justify-center rounded-xl bg-zinc-950/95 dark:bg-black/60 p-4 min-h-[470px] overflow-hidden">
        <div
          className={`relative rounded-xl overflow-hidden shadow-2xl ring-1 ring-white/10 ${
            isVertical ? 'w-full max-w-[276px] aspect-[9/16]' : 'w-full max-w-[336px] aspect-[4/5]'
          }`}
        >
          <canvas
            ref={canvasRef}
            width={formatCfg.width}
            height={formatCfg.height}
            data-testid="studio-preview-canvas"
            className="w-full h-full block"
          />

          {isExportingVideo && (
            <div className="absolute inset-0 bg-black/75 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center text-white gap-3">
              <Loader2 className="w-7 h-7 animate-spin text-accent-300" />
              <div>
                <p className="text-sm font-semibold">Renderizando vídeo...</p>
                <p className="text-xs text-white/75 mt-1 font-mono tabular-nums">
                  {exportProgress}% concluído
                </p>
              </div>
              <div className="w-full max-w-[180px] h-1.5 rounded-full bg-white/15 overflow-hidden">
                <div
                  className="h-full bg-accent transition-all duration-150"
                  style={{ width: `${exportProgress}%` }}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Transport / Slide Controls */}
      {isVideoMode ? (
        <div className="space-y-2.5">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleTogglePlay}
              aria-label={isPlaying ? 'Pausar preview' : 'Reproduzir preview'}
              className="w-9 h-9 rounded-lg bg-accent hover:bg-accent-hover text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>
            <button
              type="button"
              onClick={handleRestart}
              aria-label="Voltar ao início"
              className="w-9 h-9 rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-text-secondary hover:text-text-primary flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>

            <input
              type="range"
              aria-label="Linha do tempo do vídeo"
              min={0}
              max={Math.max(0.1, totalDuration)}
              step={0.1}
              value={Math.min(currentTime, totalDuration)}
              onChange={(e) => handleScrub(Number(e.target.value))}
              className="flex-1 accent-accent cursor-pointer h-1.5"
            />

            <span className="text-xs font-mono tabular-nums text-text-secondary whitespace-nowrap shrink-0">
              {formatTimecode(currentTime)} / {formatTimecode(totalDuration)}
            </span>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={!canPrevSlide}
            onClick={() => onSelectSceneIndex(Math.max(0, selectedSceneIndex - 1))}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border-subtle bg-bg text-xs font-medium text-text-primary hover:bg-surface-raised disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Anterior
          </button>
          <span className="text-xs font-mono tabular-nums text-text-secondary">
            Slide {selectedSceneIndex + 1} de {project.scenes.length}
          </span>
          <button
            type="button"
            disabled={!canNextSlide}
            onClick={() =>
              onSelectSceneIndex(Math.min(project.scenes.length - 1, selectedSceneIndex + 1))
            }
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border-subtle bg-bg text-xs font-medium text-text-primary hover:bg-surface-raised disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            Próximo
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Export Action Bar */}
      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border-subtle">
        <button
          type="button"
          onClick={handleExportPng}
          disabled={isExportingPng || isExportingVideo}
          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-border-subtle bg-bg hover:bg-surface-raised text-text-primary text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
        >
          {isExportingPng ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <ImageIcon className="w-3.5 h-3.5 text-accent" />
          )}
          Exportar PNG
        </button>

        {isVideoMode ? (
          <button
            type="button"
            onClick={handleExportVideo}
            disabled={isExportingVideo || isExportingPng}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            {isExportingVideo ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Film className="w-3.5 h-3.5" />
            )}
            Exportar Vídeo
          </button>
        ) : project.scenes.length > 1 ? (
          <button
            type="button"
            onClick={handleExportAllSlides}
            disabled={isExportingPng}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            {isExportingPng ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            Exportar Todos ({project.scenes.length})
          </button>
        ) : null}
      </div>
    </section>
  );
};
