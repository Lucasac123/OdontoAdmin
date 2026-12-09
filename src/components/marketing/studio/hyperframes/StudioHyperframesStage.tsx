import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Code2,
  Download,
  Film,
  Grid,
  Image as ImageIcon,
  Instagram,
  Loader2,
  Maximize2,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Share2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { ClinicProfile } from '../../../../hooks/useClinicProfile';
import {
  StudioBrandKit,
  StudioExportPlatform,
  StudioMediaAsset,
  StudioProject,
  StudioScene,
} from '../../../../types/marketingStudio';
import {
  formatTimecode,
  getFormatConfig,
  getSceneAtTime,
  getSceneStartTime,
} from '../../../../utils/marketingStudioUtils';
import {
  exportProjectAsVideo,
  exportSceneAsPng,
  LoadedStudioMedia,
} from '../../../../utils/marketingStudioRenderer';
import { exportQuickPlatformVideo } from '../../../../utils/studioVideoRenderer';
import {
  exportCustomHyperframesAsWebm,
  exportCustomHyperframesSlideAsPng,
} from '../../../../utils/hyperframesCaptureExporter';
import {
  publishStudioProjectToInstagram,
  uploadFileToStudioBlob,
} from '../../../../services/studioAiMediaService';
import { buildHyperframesDocument, lintHyperframesHtml } from './hyperframesBuilder';

interface StudioHyperframesStageProps {
  project: StudioProject;
  selectedSceneIndex: number;
  onSelectSceneIndex: (index: number) => void;
  clinicProfile: Pick<ClinicProfile, 'clinicName' | 'dentistName' | 'cro' | 'phone'>;
  brandKit?: StudioBrandKit;
  assets: StudioMediaAsset[];
  mediaMap: Map<string, LoadedStudioMedia>;
  mediaVersion: number;
  logoImage: HTMLImageElement | null;
  logoUrl?: string | null;
  sourceVideoUrl?: string | null;
  sourceVideoEl?: HTMLVideoElement | null;
  instagramConnected?: boolean;
  onUpdateProjectMeta?: (patch: Partial<StudioProject>) => void;
  onUpdateScene?: (index: number, patch: Partial<StudioScene>) => void;
  onExportFeedback: (feedback: {
    type: 'success' | 'error' | 'info';
    text: string;
  }) => void;
}

export const StudioHyperframesStage: React.FC<StudioHyperframesStageProps> = ({
  project,
  selectedSceneIndex,
  onSelectSceneIndex,
  clinicProfile,
  brandKit,
  assets,
  mediaMap,
  mediaVersion: _mediaVersion,
  logoImage,
  logoUrl,
  sourceVideoUrl,
  sourceVideoEl,
  instagramConnected,
  onUpdateProjectMeta,
  onUpdateScene,
  onExportFeedback,
}) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const stageWrapperRef = useRef<HTMLDivElement | null>(null);
  const [stageWidthPx, setStageWidthPx] = useState(320);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [showSafeZones, setShowSafeZones] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [inlineEditing, setInlineEditing] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const fullscreenIframeRef = useRef<HTMLIFrameElement | null>(null);
  const [fullscreenDims, setFullscreenDims] = useState({ width: 960, height: 540 });

  const [isExportingPng, setIsExportingPng] = useState(false);
  const [isExportingVideo, setIsExportingVideo] = useState(false);
  const [isPublishingIg, setIsPublishingIg] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportPlatform] = useState<StudioExportPlatform>('reels');

  const isVideoEditMode = project.mode === 'video_edit' && Boolean(project.videoEdit);
  const isCustomCodeMode =
    project.mode === 'hyperframes_code' && Boolean(project.customHyperframes?.html);
  const isCustomSlidesMode =
    isCustomCodeMode && project.customHyperframes?.engine === 'html-slides';
  const customChapters =
    isCustomCodeMode && !isCustomSlidesMode
      ? project.customHyperframes?.chapters || []
      : [];
  const customSlideCount = isCustomSlidesMode
    ? Math.max(1, project.customHyperframes?.slideCount || 1)
    : 0;
  const formatCfg = getFormatConfig(project.format);

  const compiled = useMemo(
    () =>
      buildHyperframesDocument({
        project,
        clinicProfile,
        brandKit,
        assets,
        logoUrl,
        showSafeZones,
        pinnedSceneIndex:
          !isVideoEditMode && !formatCfg.isVideo ? selectedSceneIndex : null,
        sourceVideoUrl,
        voiceoverUrl: project.voiceoverUrl,
      }),
    [
      project,
      clinicProfile,
      brandKit,
      assets,
      logoUrl,
      showSafeZones,
      isVideoEditMode,
      formatCfg.isVideo,
      selectedSceneIndex,
      sourceVideoUrl,
    ]
  );

  const totalDuration = compiled.durationSec;
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;

  // Measure wrapper width to scale 1080px HyperFrames composition crisply
  useEffect(() => {
    const el = stageWrapperRef.current;
    if (!el) return;
    const update = () => {
      const capW =
        compiled.width > compiled.height
          ? 680
          : compiled.height > compiled.width
            ? 340
            : 400;
      const maxW = Math.min(el.clientWidth || 320, capW);
      setStageWidthPx(Math.max(240, maxW));
    };
    update();
    if (typeof ResizeObserver !== 'undefined') {
      const obs = new ResizeObserver(update);
      obs.observe(el);
      return () => obs.disconnect();
    }
  }, [compiled.height, compiled.width]);

  const scaleFactor = stageWidthPx / compiled.width;
  const stageHeightPx = Math.round(compiled.height * scaleFactor);

  // Compute fullscreen viewport scaling when modal is open
  useEffect(() => {
    if (!isFullscreen) return;
    const updateFs = () => {
      const maxW = Math.max(320, window.innerWidth - 96);
      const maxH = Math.max(240, window.innerHeight - 170);
      const scale = Math.min(maxW / compiled.width, maxH / compiled.height, 1);
      setFullscreenDims({
        width: Math.round(compiled.width * scale),
        height: Math.round(compiled.height * scale),
      });
    };
    updateFs();
    window.addEventListener('resize', updateFs);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', updateFs);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen, compiled.width, compiled.height]);

  // PostMessage helpers to HyperFrames iframe(s)
  const postSeek = (t: number) => {
    iframeRef.current?.contentWindow?.postMessage(
      { type: 'hf:seek', timeSec: t },
      '*'
    );
    fullscreenIframeRef.current?.contentWindow?.postMessage(
      { type: 'hf:seek', timeSec: t },
      '*'
    );
  };

  const postPlayState = (playing: boolean, t: number) => {
    iframeRef.current?.contentWindow?.postMessage(
      { type: 'hf:play', playing, timeSec: t },
      '*'
    );
    fullscreenIframeRef.current?.contentWindow?.postMessage(
      { type: 'hf:play', playing, timeSec: t },
      '*'
    );
  };

  useEffect(() => {
    setIsPlaying(false);
    const start =
      isVideoEditMode || isCustomCodeMode
        ? 0
        : getSceneStartTime(project.scenes, selectedSceneIndex);
    setCurrentTime(start);
  }, [project.id, project.format, project.mode, isVideoEditMode, isCustomCodeMode]);

  useEffect(() => {
    if (!isPlaying) {
      postSeek(currentTime);
    }
  }, [currentTime, isPlaying, compiled.html, isFullscreen]);

  useEffect(() => {
    const orig = isMuted
      ? 0
      : typeof project.originalAudioVolume === 'number'
        ? project.originalAudioVolume
        : 1;
    const vo = isMuted
      ? 0
      : typeof project.voiceoverVolume === 'number'
        ? project.voiceoverVolume
        : 1;
    iframeRef.current?.contentWindow?.postMessage(
      { type: 'hf:volume', original: orig, voiceover: vo },
      '*'
    );
    fullscreenIframeRef.current?.contentWindow?.postMessage(
      { type: 'hf:volume', original: orig, voiceover: vo },
      '*'
    );
  }, [isMuted, project.originalAudioVolume, project.voiceoverVolume, compiled.html, isFullscreen]);

  // Playback animation loop
  useEffect(() => {
    if (!isPlaying) {
      postPlayState(false, currentTimeRef.current);
      return;
    }

    postPlayState(true, currentTimeRef.current);
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      let nextTime = currentTimeRef.current + dt;
      if (nextTime >= totalDuration) {
        nextTime = 0;
        postPlayState(true, 0);
      }
      currentTimeRef.current = nextTime;
      setCurrentTime(nextTime);
      postSeek(nextTime);

      if (!isVideoEditMode && !isCustomCodeMode) {
        const active = getSceneAtTime(project.scenes, nextTime);
        if (active && active.sceneIndex !== selectedSceneIndex) {
          onSelectSceneIndex(active.sceneIndex);
        }
      } else if (customChapters.length > 1) {
        let activeChapIdx = 0;
        for (let i = 0; i < customChapters.length; i++) {
          if (nextTime >= customChapters[i].startSec) activeChapIdx = i;
        }
        if (activeChapIdx !== selectedSceneIndex) {
          onSelectSceneIndex(activeChapIdx);
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      postPlayState(false, currentTimeRef.current);
    };
  }, [isPlaying, totalDuration, isVideoEditMode, project.scenes, selectedSceneIndex, onSelectSceneIndex]);

  const activeScene = project.scenes[selectedSceneIndex];
  const directOmniVideoUrl =
    !isVideoEditMode &&
    activeScene?.videoUrl &&
    activeScene.videoUrl.startsWith('https://') &&
    !project.voiceoverUrl
      ? activeScene.videoUrl
      : null;

  const renderPublishableFiles = async (skipDownload: boolean) => {
    if (isVideoEditMode && project.videoEdit) {
      const res = await exportQuickPlatformVideo(
        project.videoEdit,
        exportPlatform,
        sourceVideoEl || null,
        clinicProfile,
        brandKit,
        logoImage,
        (pct) => setExportProgress(pct),
        {
          skipDownload,
          voiceoverUrl: project.voiceoverUrl,
          originalAudioVolume: project.originalAudioVolume,
          voiceoverVolume: project.voiceoverVolume,
        }
      );
      return [{ blob: res.blob, fileName: res.fileName, isVideo: true }];
    }

    if (isCustomCodeMode) {
      if (isCustomSlidesMode) {
        const count = project.format === 'carousel' ? customSlideCount : 1;
        const files: { blob: Blob; fileName: string; isVideo: boolean }[] = [];
        for (let i = 0; i < count; i++) {
          const idx = project.format === 'carousel' ? i : selectedSceneIndex;
          const res = await exportCustomHyperframesSlideAsPng({
            html: compiled.html,
            width: compiled.width,
            height: compiled.height,
            slideIndex: idx,
            title: project.title,
            skipDownload,
          });
          files.push({ blob: res.blob, fileName: res.fileName, isVideo: false });
        }
        return files;
      }
      const res = await exportCustomHyperframesAsWebm({
        html: compiled.html,
        width: compiled.width,
        height: compiled.height,
        durationSec: compiled.durationSec,
        title: project.title,
        voiceoverUrl: project.voiceoverUrl,
        voiceoverVolume: project.voiceoverVolume,
        skipDownload,
        fps: 60,
        onProgress: (pct) => setExportProgress(pct),
      });
      return [{ blob: res.blob, fileName: res.fileName, isVideo: true }];
    }

    if (formatCfg.isVideo) {
      if (directOmniVideoUrl && skipDownload) {
        return [{ externalUrl: directOmniVideoUrl, fileName: 'reels.mp4', isVideo: true }];
      }
      const res = await exportProjectAsVideo(
        project,
        clinicProfile,
        mediaMap,
        logoImage,
        (pct) => setExportProgress(pct),
        { skipDownload, voiceoverUrl: project.voiceoverUrl, fps: 60 }
      );
      return [{ blob: res.blob, fileName: res.fileName, isVideo: true }];
    }

    // Post or Carousel PNG(s)
    const count = project.format === 'carousel' ? project.scenes.length : 1;
    const files: { blob: Blob; fileName: string; isVideo: boolean }[] = [];
    for (let i = 0; i < count; i++) {
      const idx = project.format === 'carousel' ? i : selectedSceneIndex;
      const res = await exportSceneAsPng(
        project,
        idx,
        clinicProfile,
        mediaMap,
        logoImage,
        { skipDownload }
      );
      files.push({ blob: res.blob, fileName: res.fileName, isVideo: false });
    }
    return files;
  };

  const handleExportPng = async () => {
    setIsExportingPng(true);
    try {
      if (isCustomSlidesMode) {
        await exportCustomHyperframesSlideAsPng({
          html: compiled.html,
          width: compiled.width,
          height: compiled.height,
          slideIndex: selectedSceneIndex,
          title: project.title,
        });
        onExportFeedback({
          type: 'success',
          text: `Slide ${selectedSceneIndex + 1} PNG (${compiled.width}×${compiled.height}) exportado.`,
        });
        return;
      }
      const idx = formatCfg.isVideo
        ? getSceneAtTime(project.scenes, currentTime)?.sceneIndex ?? selectedSceneIndex
        : selectedSceneIndex;
      await exportSceneAsPng(project, idx, clinicProfile, mediaMap, logoImage);
      onExportFeedback({
        type: 'success',
        text: `Imagem PNG (${compiled.width}×${compiled.height}) exportada.`,
      });
    } catch (err: any) {
      onExportFeedback({
        type: 'error',
        text: err?.message || 'Erro ao exportar imagem PNG.',
      });
    } finally {
      setIsExportingPng(false);
    }
  };

  const handleExportAllSlides = async () => {
    setIsExportingPng(true);
    try {
      if (isCustomSlidesMode) {
        for (let i = 0; i < customSlideCount; i++) {
          await exportCustomHyperframesSlideAsPng({
            html: compiled.html,
            width: compiled.width,
            height: compiled.height,
            slideIndex: i,
            title: project.title,
          });
          await new Promise((r) => setTimeout(r, 200));
        }
        onExportFeedback({
          type: 'success',
          text: `${customSlideCount} slides PNG exportados em alta definição.`,
        });
        return;
      }
      for (let i = 0; i < project.scenes.length; i++) {
        await exportSceneAsPng(project, i, clinicProfile, mediaMap, logoImage);
        await new Promise((r) => setTimeout(r, 200));
      }
      onExportFeedback({
        type: 'success',
        text: `${project.scenes.length} slides PNG exportados em alta definição.`,
      });
    } catch (err: any) {
      onExportFeedback({
        type: 'error',
        text: err?.message || 'Erro ao exportar slides.',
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
      if (isCustomCodeMode && !isCustomSlidesMode) {
        const lintIssues = lintHyperframesHtml(compiled.html);
        const lintError = lintIssues.find((i) => i.level === 'error');
        if (lintError) {
          throw new Error(`Validação da composição falhou: ${lintError.message}`);
        }
        const res = await exportCustomHyperframesAsWebm({
          html: compiled.html,
          width: compiled.width,
          height: compiled.height,
          durationSec: compiled.durationSec,
          title: project.title,
          voiceoverUrl: project.voiceoverUrl,
          voiceoverVolume: project.voiceoverVolume,
          fps: 60,
          format: 'mp4',
          onProgress: (pct) => setExportProgress(pct),
        });
        onExportFeedback({
          type: 'success',
          text: `Vídeo "${res.fileName}" exportado (${compiled.width}×${compiled.height}) com áudio sincronizado!`,
        });
      } else if (isVideoEditMode && project.videoEdit) {
        const res = await exportQuickPlatformVideo(
          project.videoEdit,
          exportPlatform,
          sourceVideoEl || null,
          clinicProfile,
          brandKit,
          logoImage,
          (pct) => setExportProgress(pct),
          {
            voiceoverUrl: project.voiceoverUrl,
            originalAudioVolume: project.originalAudioVolume,
            voiceoverVolume: project.voiceoverVolume,
          }
        );
        onExportFeedback({
          type: 'success',
          text: `Vídeo "${res.fileName}" exportado (${res.formatLabel}) com áudio sincronizado!`,
        });
      } else {
        const res = await exportProjectAsVideo(
          project,
          clinicProfile,
          mediaMap,
          logoImage,
          (pct) => setExportProgress(pct),
          { voiceoverUrl: project.voiceoverUrl, fps: 60 }
        );
        onExportFeedback({
          type: 'success',
          text: `Vídeo "${res.fileName}" exportado em ${formatCfg.ratioLabel} com áudio!`,
        });
      }
    } catch (err: any) {
      onExportFeedback({
        type: 'error',
        text: err?.message || 'Não foi possível exportar o vídeo.',
      });
    } finally {
      setIsExportingVideo(false);
      setExportProgress(0);
    }
  };

  const handleDownloadHyperframesHtml = () => {
    const cleanHtml = buildHyperframesDocument({
      project,
      clinicProfile,
      brandKit,
      assets,
      logoUrl,
      showSafeZones: false,
      sourceVideoUrl,
      voiceoverUrl: project.voiceoverUrl,
    }).html;
    const blob = new Blob([cleanHtml], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const slug = (project.title || 'hyperframes-post')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    a.href = url;
    a.download = `${slug || 'composicao'}-hyperframes.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    const lintIssues = lintHyperframesHtml(cleanHtml);
    const lintErrors = lintIssues.filter((i) => i.level === 'error').length;
    const lintWarnings = lintIssues.length - lintErrors;
    onExportFeedback({
      type: lintErrors > 0 ? 'error' : 'info',
      text:
        lintErrors > 0
          ? `Pacote baixado, mas a validação achou ${lintErrors} erro(s): ${lintIssues.find((i) => i.level === 'error')?.message}`
          : `Pacote HyperFrames HTML baixado (pronto para npx hyperframes render).${lintWarnings ? ` Validação: ${lintWarnings} aviso(s).` : ' Validação OK.'}`,
    });
  };

  const handleWebShare = async () => {
    try {
      setIsExportingVideo(true);
      const rendered = await renderPublishableFiles(true);
      const shareFiles: File[] = [];
      for (const item of rendered) {
        if ('blob' in item && item.blob) {
          shareFiles.push(
            new File([item.blob], item.fileName, { type: item.blob.type })
          );
        }
      }
      const caption = [
        project.instagramCaption.trim(),
        project.hashtags.length > 0 ? `\n\n${project.hashtags.join(' ')}` : '',
      ]
        .filter(Boolean)
        .join('');

      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        shareFiles.length > 0 &&
        (!navigator.canShare || navigator.canShare({ files: shareFiles }))
      ) {
        await navigator.share({
          title: project.title,
          text: caption,
          files: shareFiles,
        });
        onExportFeedback({
          type: 'success',
          text: 'Compartilhado com sucesso!',
        });
      } else {
        await navigator.clipboard.writeText(caption).catch(() => {});
        for (const f of shareFiles) {
          const u = URL.createObjectURL(f);
          const a = document.createElement('a');
          a.href = u;
          a.download = f.name;
          a.click();
          setTimeout(() => URL.revokeObjectURL(u), 2000);
        }
        onExportFeedback({
          type: 'info',
          text: 'Arquivo baixado e legenda copiada — cole diretamente no Instagram ou WhatsApp!',
        });
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        onExportFeedback({
          type: 'error',
          text: err?.message || 'Não foi possível compartilhar agora.',
        });
      }
    } finally {
      setIsExportingVideo(false);
      setExportProgress(0);
    }
  };

  const handlePublishInstagram = async () => {
    setIsPublishingIg(true);
    setExportProgress(0);
    try {
      const rendered = await renderPublishableFiles(true);
      const mediaUrls: string[] = [];

      for (const item of rendered) {
        if ('externalUrl' in item && item.externalUrl) {
          mediaUrls.push(item.externalUrl);
        } else if ('blob' in item && item.blob) {
          const uploaded = await uploadFileToStudioBlob(
            item.blob,
            item.fileName,
            'exports'
          );
          if (!uploaded.url.startsWith('https://')) {
            throw new Error(
              'O upload em nuvem (Vercel Blob) não está disponível neste ambiente local para gerar URL pública.'
            );
          }
          mediaUrls.push(uploaded.url);
        }
      }

      const caption = [
        project.instagramCaption.trim(),
        project.hashtags.length > 0 ? `\n\n${project.hashtags.join(' ')}` : '',
      ]
        .filter(Boolean)
        .join('');

      const result = await publishStudioProjectToInstagram({
        projectId: project.id,
        format: project.format,
        mediaUrls,
        caption,
      });

      onUpdateProjectMeta?.({
        publishStatus: 'published',
        publishedMediaUrls: mediaUrls,
        instagramMediaId: result.instagramMediaId,
        publishError: '',
      });

      onExportFeedback({
        type: 'success',
        text: `Publicado no Instagram${
          result.username ? ` (@${result.username})` : ''
        } com sucesso!`,
      });
    } catch (err: any) {
      onExportFeedback({
        type: 'error',
        text: err?.message || 'Erro ao publicar no Instagram.',
      });
    } finally {
      setIsPublishingIg(false);
      setExportProgress(0);
    }
  };

  const navCount = isCustomSlidesMode
    ? customSlideCount
    : isCustomCodeMode
      ? customChapters.length
      : project.scenes.length;
  const canPrevSlide = selectedSceneIndex > 0;
  const canNextSlide = selectedSceneIndex < navCount - 1;

  const handleJumpToNavIndex = (nextIdx: number) => {
    if (nextIdx < 0 || nextIdx >= navCount) return;
    setIsPlaying(false);
    onSelectSceneIndex(nextIdx);
    if (isCustomSlidesMode) {
      iframeRef.current?.contentWindow?.postMessage(
        { type: 'hf:slide', slideIndex: nextIdx },
        '*'
      );
      fullscreenIframeRef.current?.contentWindow?.postMessage(
        { type: 'hf:slide', slideIndex: nextIdx },
        '*'
      );
      return;
    }
    if (isCustomCodeMode && customChapters[nextIdx]) {
      const targetTime = customChapters[nextIdx].startSec;
      setCurrentTime(targetTime);
      postSeek(targetTime);
      return;
    }
    if (formatCfg.isVideo) {
      const targetTime = getSceneStartTime(project.scenes, nextIdx);
      setCurrentTime(targetTime);
      postSeek(targetTime);
    }
  };

  return (
    <section
      aria-label="Palco de visualização"
      className="bg-surface border border-border-subtle rounded-xl p-4 flex flex-col gap-3"
    >
      {/* Top Stage Header */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-xs font-medium text-text-primary truncate tabular-nums">
            {isVideoEditMode
              ? project.videoEdit?.title || project.title
              : `${formatCfg.label} · ${compiled.width}×${compiled.height}`}
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!isVideoEditMode && !isCustomCodeMode && onUpdateScene && (
            <button
              type="button"
              onClick={() => setInlineEditing((v) => !v)}
              title="Editar textos da cena atual direto na prévia"
              className={`h-8 sm:h-7 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                inlineEditing
                  ? 'border-accent/40 bg-accent/10 text-accent'
                  : 'border-border-subtle bg-bg text-text-secondary hover:text-text-primary'
              }`}
            >
              <Pencil className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
              <span>Editar na tela</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsMuted((m) => !m)}
            title={isMuted ? 'Ativar áudio' : 'Silenciar prévia'}
            className="h-8 w-8 sm:h-7 sm:w-7 inline-flex items-center justify-center rounded-md border border-border-subtle bg-bg text-text-secondary hover:text-text-primary shrink-0 transition-colors cursor-pointer"
          >
            {isMuted ? (
              <VolumeX className="w-3.5 h-3.5" strokeWidth={1.5} />
            ) : (
              <Volume2 className="w-3.5 h-3.5 text-accent" strokeWidth={1.5} />
            )}
          </button>
          <button
            type="button"
            onClick={() => setShowSafeZones((s) => !s)}
            title="Mostrar área segura (Reels/Stories)"
            className={`h-8 sm:h-7 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              showSafeZones
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                : 'border-border-subtle bg-bg text-text-secondary hover:text-text-primary'
            }`}
          >
            <Grid className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
            <span>Safe zone</span>
          </button>
          <button
            type="button"
            onClick={() => setIsFullscreen(true)}
            title="Assistir em tela cheia"
            className="h-8 sm:h-7 px-2.5 rounded-md border border-border-subtle bg-bg text-text-secondary hover:text-text-primary text-[11px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
            <span>Tela cheia</span>
          </button>
        </div>
      </div>

      {/* Scaled HyperFrames Iframe Viewport */}
      <div
        ref={stageWrapperRef}
        className="w-full flex items-center justify-center bg-bg rounded-xl border border-border-subtle p-3 overflow-hidden"
      >
        <div
          style={{
            width: `${stageWidthPx}px`,
            height: `${stageHeightPx}px`,
          }}
          className="relative rounded-lg overflow-hidden border border-black/15 bg-black shrink-0"
        >
          <iframe
            ref={iframeRef}
            title="Preview HyperFrames"
            srcDoc={compiled.html}
            sandbox="allow-scripts allow-same-origin"
            style={{
              width: `${compiled.width}px`,
              height: `${compiled.height}px`,
              transform: `scale(${scaleFactor})`,
              transformOrigin: 'top left',
              border: 0,
              display: 'block',
            }}
          />
        </div>
      </div>

      {/* Quick Inline Stage Editor */}
      {inlineEditing && !isVideoEditMode && !isCustomCodeMode && onUpdateScene && project.scenes[selectedSceneIndex] && (
        <div className="p-3 rounded-lg bg-bg border border-border-subtle space-y-2">
          <div className="flex items-center justify-between text-[11px] text-text-secondary">
            <span>Edição direta · Cena {selectedSceneIndex + 1}</span>
            <button
              type="button"
              onClick={() => setInlineEditing(false)}
              className="text-accent hover:underline cursor-pointer"
            >
              Concluir
            </button>
          </div>
          <input
            type="text"
            maxLength={36}
            value={project.scenes[selectedSceneIndex].badgeText || ''}
            onChange={(e) =>
              onUpdateScene(selectedSceneIndex, { badgeText: e.target.value })
            }
            placeholder="Rótulo / Kicker"
            className="w-full rounded-md border border-border-subtle bg-surface px-2.5 py-1.5 text-xs text-text-primary focus:border-accent focus:outline-none"
          />
          <input
            type="text"
            maxLength={110}
            value={project.scenes[selectedSceneIndex].title}
            onChange={(e) =>
              onUpdateScene(selectedSceneIndex, { title: e.target.value })
            }
            placeholder="Título principal na tela"
            className="w-full rounded-md border border-border-subtle bg-surface px-2.5 py-1.5 text-xs font-medium text-text-primary focus:border-accent focus:outline-none"
          />
          <textarea
            rows={2}
            maxLength={220}
            value={project.scenes[selectedSceneIndex].subtitle}
            onChange={(e) =>
              onUpdateScene(selectedSceneIndex, { subtitle: e.target.value })
            }
            placeholder="Subtítulo de apoio"
            className="w-full rounded-md border border-border-subtle bg-surface px-2.5 py-1.5 text-xs text-text-primary resize-none focus:border-accent focus:outline-none"
          />
        </div>
      )}

      {/* Layout Overlap / Readability Warnings */}
      {compiled.layoutWarnings.length > 0 && (
        <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-700 dark:text-amber-300 space-y-1">
          {compiled.layoutWarnings.map((warn, i) => (
            <p key={i} className="flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{warn}</span>
            </p>
          ))}
        </div>
      )}

      {/* Playback / Slide Controls */}
      {(isVideoEditMode || formatCfg.isVideo || navCount > 1) && (
        <div className="space-y-2">
          {(isVideoEditMode || (formatCfg.isVideo && !isCustomSlidesMode)) && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsPlaying((p) => !p)}
                className="p-2 rounded-xl bg-accent hover:bg-accent-hover text-white cursor-pointer shrink-0"
                aria-label={isPlaying ? 'Pausar' : 'Reproduzir'}
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4" />
                ) : (
                  <Play className="w-4 h-4" />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  setCurrentTime(0);
                  postSeek(0);
                }}
                className="p-2 rounded-xl bg-bg border border-border-subtle text-text-secondary hover:text-text-primary cursor-pointer shrink-0"
                aria-label="Voltar ao início"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <input
                type="range"
                min={0}
                max={totalDuration}
                step={0.05}
                value={Math.min(currentTime, totalDuration)}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setIsPlaying(false);
                  setCurrentTime(next);
                  postSeek(next);
                }}
                className="flex-1 accent-accent cursor-pointer"
              />
              <span className="text-[11px] font-mono tabular-nums text-text-secondary shrink-0">
                {formatTimecode(currentTime)} / {formatTimecode(totalDuration)}
              </span>
            </div>
          )}

          {!isVideoEditMode && navCount > 1 && (
            <div className="flex items-center justify-between gap-2 text-xs">
              <button
                type="button"
                disabled={!canPrevSlide}
                onClick={() => handleJumpToNavIndex(selectedSceneIndex - 1)}
                className="px-2.5 py-1.5 rounded-lg border border-border-subtle bg-bg text-text-primary disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Anterior
              </button>
              <span className="font-mono text-[11px] text-text-secondary truncate max-w-[200px]">
                {isCustomCodeMode && !isCustomSlidesMode && customChapters[selectedSceneIndex]
                  ? `${selectedSceneIndex + 1}/${navCount} · ${customChapters[selectedSceneIndex].label}`
                  : `${project.format === 'carousel' ? 'Slide' : 'Cena'} ${selectedSceneIndex + 1} de ${navCount}`}
              </span>
              <button
                type="button"
                disabled={!canNextSlide}
                onClick={() => handleJumpToNavIndex(selectedSceneIndex + 1)}
                className="px-2.5 py-1.5 rounded-lg border border-border-subtle bg-bg text-text-primary disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
              >
                Próximo
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Audio Mix Controls when voiceover or pre-recorded video is active */}
      {(project.voiceoverUrl || isVideoEditMode) && onUpdateProjectMeta && (
        <div className="p-2.5 rounded-lg bg-bg border border-border-subtle space-y-2">
          <p className="text-[11px] font-medium text-text-secondary">
            Mixer de áudio
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
            {isVideoEditMode && (
              <label className="flex items-center gap-2">
                <span className="text-text-secondary w-20 shrink-0">
                  Áudio vídeo
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={project.originalAudioVolume ?? 1}
                  onChange={(e) =>
                    onUpdateProjectMeta({
                      originalAudioVolume: Number(e.target.value),
                    })
                  }
                  className="flex-1 accent-accent"
                />
              </label>
            )}
            {project.voiceoverUrl && (
              <label className="flex items-center gap-2">
                <span className="text-text-secondary w-20 shrink-0">
                  Voz IA
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={project.voiceoverVolume ?? 1}
                  onChange={(e) =>
                    onUpdateProjectMeta({
                      voiceoverVolume: Number(e.target.value),
                    })
                  }
                  className="flex-1 accent-accent"
                />
              </label>
            )}
          </div>
        </div>
      )}

      {/* 1-Click Export, Share & Publish Bar */}
      <div className="pt-2 border-t border-border-subtle space-y-2">
        <div className="grid grid-cols-2 gap-2">
          {(isVideoEditMode || formatCfg.isVideo) ? (
            <button
              type="button"
              disabled={isExportingVideo || isPublishingIg}
              onClick={() => void handleExportVideo()}
              className="col-span-2 h-9 px-4 rounded-lg text-xs font-medium bg-accent hover:bg-accent-hover text-white disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {isExportingVideo ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                  Renderizando com áudio ({exportProgress}%)...
                </>
              ) : (
                <>
                  <Film className="w-4 h-4" strokeWidth={1.5} />
                  Exportar vídeo (MP4/WebM)
                </>
              )}
            </button>
          ) : project.format === 'carousel' ? (
            <>
              <button
                type="button"
                disabled={isExportingPng}
                onClick={() => void handleExportAllSlides()}
                className="h-9 px-3 rounded-lg text-xs font-medium bg-accent hover:bg-accent-hover text-white disabled:opacity-50 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {isExportingPng ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                ) : (
                  <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                )}
                Baixar {isCustomSlidesMode ? customSlideCount : project.scenes.length} PNGs
              </button>
              <button
                type="button"
                disabled={isExportingPng}
                onClick={() => void handleExportPng()}
                className="h-9 px-3 rounded-lg text-xs font-medium bg-bg hover:bg-surface-raised border border-border-subtle text-text-primary inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ImageIcon className="w-3.5 h-3.5 text-text-muted" strokeWidth={1.5} />
                Slide atual
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={isExportingPng}
              onClick={() => void handleExportPng()}
              className="col-span-2 h-9 px-4 rounded-lg text-xs font-medium bg-accent hover:bg-accent-hover text-white disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {isExportingPng ? (
                <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
              ) : (
                <Download className="w-4 h-4" strokeWidth={1.5} />
              )}
              Baixar PNG ({compiled.width}×{compiled.height})
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
          {directOmniVideoUrl ? (
            <a
              href={directOmniVideoUrl}
              download={`${project.title || 'omni-video'}.mp4`}
              className="h-8 px-2.5 rounded-lg text-[11px] font-medium bg-bg hover:bg-surface-raised border border-border-subtle text-text-primary inline-flex items-center justify-center gap-1 text-center whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-text-muted shrink-0" strokeWidth={1.5} />
              MP4 IA
            </a>
          ) : (
            <button
              type="button"
              onClick={handleDownloadHyperframesHtml}
              title="Baixar composição HTML"
              className="h-8 px-2.5 rounded-lg text-[11px] font-medium bg-bg hover:bg-surface-raised border border-border-subtle text-text-primary inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Code2 className="w-3.5 h-3.5 text-text-muted shrink-0" strokeWidth={1.5} />
              HTML
            </button>
          )}

          <button
            type="button"
            disabled={isExportingVideo || isExportingPng}
            onClick={() => void handleWebShare()}
            className="h-8 px-2.5 rounded-lg text-[11px] font-medium bg-bg hover:bg-surface-raised border border-border-subtle text-text-primary inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5 text-text-muted shrink-0" strokeWidth={1.5} />
            Compartilhar
          </button>

          <button
            type="button"
            disabled={isPublishingIg || isExportingVideo || isExportingPng}
            onClick={() => void handlePublishInstagram()}
            title={
              instagramConnected
                ? 'Publicar agora no Instagram Business'
                : 'Conecte o Instagram Business em Estúdio → Marca e mídia → Conexões'
            }
            className="col-span-2 sm:col-span-1 h-8 px-2.5 rounded-lg text-[11px] font-medium bg-bg hover:bg-surface-raised border border-border-subtle text-text-primary inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            {isPublishingIg ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" strokeWidth={1.5} />
            ) : (
              <Instagram className="w-3.5 h-3.5 text-text-muted shrink-0" strokeWidth={1.5} />
            )}
            {isPublishingIg ? 'Postando...' : 'Instagram'}
          </button>
        </div>
      </div>

      {/* Fullscreen HyperFrames Viewer */}
      {isFullscreen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Visualização em tela cheia"
          className="fixed inset-0 z-50 bg-black/92 backdrop-blur-sm flex flex-col items-center justify-center p-4 gap-3"
        >
          <div className="w-full max-w-5xl flex items-center justify-between text-white text-xs">
            <span className="font-medium truncate">
              {project.title} · {compiled.width}×{compiled.height}
            </span>
            <button
              type="button"
              onClick={() => {
                setIsPlaying(false);
                setIsFullscreen(false);
              }}
              aria-label="Fechar tela cheia"
              className="h-8 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <X className="w-4 h-4" />
              Fechar
            </button>
          </div>

          <div
            style={{
              width: `${fullscreenDims.width}px`,
              height: `${fullscreenDims.height}px`,
            }}
            className="relative rounded-xl overflow-hidden border border-white/15 bg-black shadow-2xl shrink-0"
          >
            <iframe
              ref={fullscreenIframeRef}
              title="Preview HyperFrames Tela Cheia"
              srcDoc={compiled.html}
              sandbox="allow-scripts allow-same-origin"
              style={{
                width: `${compiled.width}px`,
                height: `${compiled.height}px`,
                transform: `scale(${fullscreenDims.width / compiled.width})`,
                transformOrigin: 'top left',
                border: 0,
                display: 'block',
              }}
            />
          </div>

          {(isVideoEditMode || (formatCfg.isVideo && !isCustomSlidesMode)) && (
            <div className="w-full max-w-2xl flex items-center gap-2.5 bg-white/10 px-3.5 py-2 rounded-xl text-white">
              <button
                type="button"
                onClick={() => setIsPlaying((p) => !p)}
                className="p-2 rounded-lg bg-accent hover:bg-accent-hover text-white cursor-pointer shrink-0"
                aria-label={isPlaying ? 'Pausar' : 'Reproduzir'}
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  setCurrentTime(0);
                  postSeek(0);
                }}
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer shrink-0"
                aria-label="Voltar ao início"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <input
                type="range"
                min={0}
                max={totalDuration}
                step={0.05}
                value={Math.min(currentTime, totalDuration)}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setIsPlaying(false);
                  setCurrentTime(next);
                  postSeek(next);
                }}
                className="flex-1 accent-accent cursor-pointer"
              />
              <span className="text-[11px] font-mono tabular-nums shrink-0">
                {formatTimecode(currentTime)} / {formatTimecode(totalDuration)}
              </span>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
