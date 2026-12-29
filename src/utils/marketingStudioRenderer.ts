import { ClinicProfile } from '../hooks/useClinicProfile';
import {
  StudioMediaAsset,
  StudioProject,
  StudioThemePalette,
} from '../types/marketingStudio';
import {
  getFormatConfig,
  getSceneAtTime,
  getTotalDurationSeconds,
  resolveEffectivePalette,
  STUDIO_BODY_FONT_OPTIONS,
  STUDIO_FPS,
} from './marketingStudioUtils';
import {
  drawCoverMediaBox,
  drawEditorialBackdrop,
  drawElevatedCard,
  drawRoundedRectPath,
  hexToRgba,
  renderBeforeAfterLayout,
  renderModernEditorialSceneContent,
  resolveEditorialStyleVariant,
} from './studioEditorialLayouts';

export interface LoadedStudioMedia {
  kind: 'image' | 'video';
  element: HTMLImageElement | HTMLVideoElement;
  width: number;
  height: number;
}

export interface RenderFrameOptions {
  showSafeZones?: boolean;
  staticSlideIndex?: number | null;
  logoImage?: HTMLImageElement | null;
  settleAnimations?: boolean;
}

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

function easeOutBack(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawSafeZoneGuides(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  isVertical: boolean
) {
  ctx.save();
  ctx.strokeStyle = 'rgba(234, 88, 12, 0.72)';
  ctx.fillStyle = 'rgba(234, 88, 12, 0.09)';
  ctx.lineWidth = 3;
  ctx.setLineDash([14, 10]);

  if (isVertical) {
    // Top bar (header / story progress)
    ctx.fillRect(0, 0, w, 210);
    ctx.strokeRect(2, 2, w - 4, 206);
    // Right action column (like, comment, share)
    ctx.fillRect(w - 175, h - 760, 175, 440);
    ctx.strokeRect(w - 175, h - 760, 173, 440);
    // Bottom caption & audio area
    ctx.fillRect(0, h - 320, w, 320);
    ctx.strokeRect(2, h - 320, w - 4, 318);

    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(234, 88, 12, 0.95)';
    ctx.font = '600 24px "Outfit", sans-serif';
    ctx.fillText('ÁREA SEGURA INSTAGRAM (9:16)', 48, 176);
    ctx.fillText('LEGENDA / BOTÕES REELS', 48, h - 270);
  } else {
    // 4:5 outer bleed margin
    ctx.strokeRect(64, 64, w - 128, h - 128);
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(234, 88, 12, 0.9)';
    ctx.font = '600 22px "Outfit", sans-serif';
    ctx.fillText('MARGEM SEGURA FEED (4:5)', 84, 104);
  }
  ctx.restore();
}

function drawTopProgressBars(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  totalScenes: number,
  activeIndex: number,
  progress: number,
  hasMedia: boolean,
  palette: StudioThemePalette
) {
  if (totalScenes <= 1) return;
  const isVertical = h > w * 1.4;
  const padX = isVertical ? 56 : 76;
  const y = isVertical ? 54 : 82;
  const gap = 12;
  const barW = (w - padX * 2 - gap * (totalScenes - 1)) / totalScenes;
  const barH = 7;

  ctx.save();
  for (let i = 0; i < totalScenes; i++) {
    const bx = padX + i * (barW + gap);
    drawRoundedRect(ctx, bx, y, barW, barH, 4);
    ctx.fillStyle = hasMedia || palette.isDark ? 'rgba(255,255,255,0.28)' : 'rgba(28,25,23,0.16)';
    ctx.fill();

    const fillPct = i < activeIndex ? 1 : i === activeIndex ? progress : 0;
    if (fillPct > 0) {
      drawRoundedRect(ctx, bx, y, Math.max(8, barW * fillPct), barH, 4);
      ctx.fillStyle = hasMedia || palette.isDark ? '#FFFFFF' : palette.accent;
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawBrandFooter(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  project: StudioProject,
  clinicProfile: Pick<ClinicProfile, 'clinicName' | 'dentistName' | 'cro' | 'phone'>,
  palette: StudioThemePalette,
  hasFullBleedMedia: boolean,
  logoImage?: HTMLImageElement | null
) {
  const { brandOverlay } = project;
  const isVertical = h > w * 1.4;
  const showAnything =
    brandOverlay.showLogo ||
    brandOverlay.showClinicName ||
    (brandOverlay.showCro && clinicProfile.cro) ||
    (brandOverlay.showPhone && clinicProfile.phone);

  if (!showAnything) return;

  const isTop = brandOverlay.position === 'top';
  // Position cleanly inside Instagram 9:16 (above h-320) and 4:5 (inside 64px margin) safe zones
  const padX = 76;
  const y = isTop
    ? isVertical
      ? 236
      : 120
    : isVertical
      ? h - 405
      : h - 152;
  const textColor = hasFullBleedMedia ? '#FFFFFF' : palette.textPrimary;
  const mutedColor = hasFullBleedMedia ? 'rgba(255,255,255,0.82)' : palette.textSecondary;

  ctx.save();

  let cursorX = padX;
  const logoSize = 58;
  if (brandOverlay.showLogo && logoImage && logoImage.naturalWidth > 0) {
    drawRoundedRect(ctx, cursorX, y - 6, logoSize, logoSize, 14);
    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(cursorX, y - 6, logoSize, logoSize);
    ctx.drawImage(logoImage, cursorX + 4, y - 2, logoSize - 8, logoSize - 8);
    ctx.restore();
    cursorX += logoSize + 20;
  }

  ctx.textBaseline = 'top';
  if (brandOverlay.showClinicName) {
    ctx.fillStyle = textColor;
    ctx.font = '700 28px "Outfit", sans-serif';
    ctx.fillText(clinicProfile.clinicName || 'Clínica Odontológica', cursorX, y - 2);
  }

  const metaParts: string[] = [];
  if (brandOverlay.showCro && clinicProfile.cro?.trim()) {
    metaParts.push(clinicProfile.cro.trim());
  }
  if (brandOverlay.showPhone && clinicProfile.phone?.trim()) {
    metaParts.push(clinicProfile.phone.trim());
  }

  if (metaParts.length > 0) {
    ctx.fillStyle = mutedColor;
    ctx.font = '500 22px "Inter", sans-serif';
    ctx.fillText(
      metaParts.join('  ·  '),
      cursorX,
      brandOverlay.showClinicName ? y + 32 : y + 10
    );
  }

  ctx.restore();
}

export function renderStudioFrame(
  ctx: CanvasRenderingContext2D,
  project: StudioProject,
  timeSec: number,
  clinicProfile: Pick<ClinicProfile, 'clinicName' | 'dentistName' | 'cro' | 'phone'>,
  mediaMap: Map<string, LoadedStudioMedia>,
  options: RenderFrameOptions = {}
) {
  const formatCfg = getFormatConfig(project.format);
  const w = formatCfg.width;
  const h = formatCfg.height;
  const isVertical = h > w * 1.4;
  const palette = resolveEffectivePalette(project);
  const variant = resolveEditorialStyleVariant(project);
  const activeFontStyle = project.customStyle?.fontStyle || 'modern-sans';
  const defaultHeadingStack =
    activeFontStyle === 'editorial-serif'
      ? '"Source Serif 4", Georgia, serif'
      : '"Outfit", sans-serif';
  const headingFontFamily = project.customStyle?.headingFontFamily
    ? `"${project.customStyle.headingFontFamily.replace(/["'<>\\;{}]/g, '').trim()}", ${defaultHeadingStack}`
    : defaultHeadingStack;
  const headingWeight =
    activeFontStyle === 'bold-condensed'
      ? '800'
      : activeFontStyle === 'editorial-serif'
        ? '600'
        : '700';
  const activeBodyFontOption =
    STUDIO_BODY_FONT_OPTIONS.find((f) => f.id === project.customStyle?.bodyFont) ||
    STUDIO_BODY_FONT_OPTIONS[0];
  const bodyFontFamily = project.customStyle?.bodyFontFamily
    ? `"${project.customStyle.bodyFontFamily.replace(/["'<>\\;{}]/g, '').trim()}", ${activeBodyFontOption.canvasFont}`
    : activeBodyFontOption.canvasFont;

  const activeInfo =
    options.staticSlideIndex !== null &&
    options.staticSlideIndex !== undefined &&
    project.scenes[options.staticSlideIndex]
      ? {
          scene: project.scenes[options.staticSlideIndex],
          sceneIndex: options.staticSlideIndex,
          localTimeSec: 1.2,
          progress: 0.45,
        }
      : getSceneAtTime(project.scenes, timeSec);

  if (!activeInfo) {
    drawEditorialBackdrop(ctx, w, h, palette, variant, 0);
    return;
  }

  const { scene, sceneIndex, localTimeSec, progress } = activeInfo;
  const media =
    (scene.assetId ? mediaMap.get(scene.assetId) : undefined) ||
    mediaMap.get(scene.id);
  const beforeMedia =
    (scene.blockData?.beforeAssetId ? mediaMap.get(scene.blockData.beforeAssetId) : undefined) ||
    (scene.blockData?.beforeImageUrl ? mediaMap.get(scene.blockData.beforeImageUrl) : undefined) ||
    mediaMap.get(`${scene.id}:before`);
  const afterMedia =
    (scene.blockData?.afterAssetId ? mediaMap.get(scene.blockData.afterAssetId) : undefined) ||
    (scene.blockData?.afterImageUrl ? mediaMap.get(scene.blockData.afterImageUrl) : undefined) ||
    mediaMap.get(`${scene.id}:after`);

  const hasFullBleedMedia = Boolean(
    media && scene.layout !== 'split' && scene.layout !== 'before-after'
  );

  // Animation entrance easing (first 0.55s of scene; settled when paused on initial frame)
  const enterT =
    options.settleAnimations || scene.animation === 'none'
      ? 1
      : Math.min(1, localTimeSec / 0.55);
  const enterEase =
    scene.animation === 'kinetic-pop' ? easeOutBack(enterT) : easeOutCubic(enterT);

  // Scene transition opacity / transform (first 0.3s)
  const transT =
    options.settleAnimations || scene.transition === 'cut'
      ? 1
      : Math.min(1, localTimeSec / 0.3);
  const transEase = easeOutCubic(transT);

  ctx.save();
  ctx.clearRect(0, 0, w, h);

  if (scene.transition === 'fade') {
    ctx.globalAlpha = 0.2 + 0.8 * transEase;
  } else if (scene.transition === 'slide-up') {
    ctx.translate(0, (1 - transEase) * 70);
  } else if (scene.transition === 'zoom') {
    const s = 1.06 - 0.06 * transEase;
    ctx.translate(w / 2, h / 2);
    ctx.scale(s, s);
    ctx.translate(-w / 2, -h / 2);
  }

  // 1. Modern Editorial Backdrop + Optional Full-Bleed or Framed Split Media
  drawEditorialBackdrop(ctx, w, h, palette, variant, progress);

  const focusX = typeof scene.mediaFocusX === 'number' ? scene.mediaFocusX : 50;
  const focusY = typeof scene.mediaFocusY === 'number' ? scene.mediaFocusY : 50;
  const customZoom = typeof scene.mediaZoom === 'number' ? scene.mediaZoom : 1;

  if (hasFullBleedMedia && media) {
    const kenBurns = (1.0 + progress * 0.06) * customZoom;
    drawCoverMediaBox(ctx, media, 0, 0, w, h, kenBurns, focusX, focusY, 0);

    // Rich directional scrim tuned for editorial readability while letting imagery breathe
    const scrim = ctx.createLinearGradient(0, 0, 0, h);
    if (scene.layout === 'media-focus') {
      scrim.addColorStop(0, 'rgba(10, 12, 16, 0.22)');
      scrim.addColorStop(0.55, 'rgba(10, 12, 16, 0.12)');
      scrim.addColorStop(1, 'rgba(10, 12, 16, 0.72)');
    } else {
      scrim.addColorStop(0, palette.scrimTop);
      scrim.addColorStop(0.42, `rgba(12, 14, 18, ${Math.max(0.26, scene.overlayOpacity * 0.78)})`);
      scrim.addColorStop(1, `rgba(10, 12, 16, ${Math.min(0.92, scene.overlayOpacity + 0.36)})`);
    }
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 0, w, h);

    // Refined editorial hairline inset over photo in magazine style
    if (variant === 'magazine') {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.lineWidth = 1.5;
      drawRoundedRectPath(ctx, 32, 32, w - 64, h - 64, 22);
      ctx.stroke();
      ctx.restore();
    }
  } else if (media && scene.layout === 'split') {
    // Elevated framed media card in upper half
    const mediaX = 64;
    const mediaY = isVertical ? 190 : 112;
    const mediaW = w - 128;
    const mediaH = isVertical ? 740 : 530;

    drawElevatedCard(
      ctx,
      mediaX,
      mediaY,
      mediaW,
      mediaH,
      30,
      palette.isDark ? '#181C24' : '#FFFFFF',
      hexToRgba(palette.textPrimary, palette.isDark ? 0.16 : 0.08),
      0.22
    );
    drawCoverMediaBox(
      ctx,
      media,
      mediaX + 8,
      mediaY + 8,
      mediaW - 16,
      mediaH - 16,
      (1.0 + progress * 0.05) * customZoom,
      focusX,
      focusY,
      24
    );
  }

  // 2. Top Progress Indicator (Multi-slide Carousels / Reels / Stories)
  drawTopProgressBars(
    ctx,
    w,
    h,
    project.scenes.length,
    sceneIndex,
    progress,
    hasFullBleedMedia,
    palette
  );

  // 3. Modern Editorial Layout Composition
  const animOffsetY =
    scene.animation === 'fade-up' || scene.animation === 'kinetic-pop'
      ? (1 - enterEase) * 44
      : 0;
  const animOffsetX = scene.animation === 'slide-left' ? (1 - enterEase) * 72 : 0;

  ctx.save();
  ctx.globalAlpha *= Math.min(1, 0.15 + 0.85 * enterT);
  ctx.translate(animOffsetX, animOffsetY);

  const renderParams = {
    ctx,
    w,
    h,
    isVertical,
    project,
    scene,
    sceneIndex,
    progress,
    palette,
    variant,
    headingFontFamily,
    headingWeight,
    bodyFontFamily,
    media,
    beforeMedia,
    afterMedia,
    clinicProfile,
    logoImage: options.logoImage,
  };

  if (scene.layout === 'before-after') {
    renderBeforeAfterLayout(renderParams);
  } else {
    renderModernEditorialSceneContent(renderParams);
  }

  ctx.restore();

  // 4. Clinic Brand Kit Bar (Logo + Name + CRO + Phone)
  drawBrandFooter(
    ctx,
    w,
    h,
    project,
    clinicProfile,
    palette,
    hasFullBleedMedia,
    options.logoImage
  );

  // 5. Optional Safe Zone Guides (Preview only)
  if (options.showSafeZones) {
    drawSafeZoneGuides(ctx, w, h, isVertical);
  }

  ctx.restore();
}

function loadImageForCanvas(src: string): Promise<LoadedStudioMedia | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () =>
      resolve({
        kind: 'image',
        element: img,
        width: img.naturalWidth || 1080,
        height: img.naturalHeight || 1080,
      });
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Loads all image assets referenced by a StudioProject (scene assetIds,
 * generatedImageUrls, and Before/After blockData URLs/assetIds) into a Canvas mediaMap.
 */
export async function loadProjectMediaMap(
  project: StudioProject,
  availableAssets: StudioMediaAsset[]
): Promise<Map<string, LoadedStudioMedia>> {
  const mediaMap = new Map<string, LoadedStudioMedia>();
  const assetById = new Map<string, StudioMediaAsset>();
  for (const a of availableAssets) {
    assetById.set(a.id, a);
  }

  const jobs: Array<Promise<void>> = [];
  const queueImage = (key: string, src?: string | null) => {
    if (!src || mediaMap.has(key)) return;
    jobs.push(
      loadImageForCanvas(src).then((loaded) => {
        if (loaded) mediaMap.set(key, loaded);
      })
    );
  };

  for (const scene of project.scenes) {
    if (scene.assetId) {
      const asset = assetById.get(scene.assetId);
      if (asset && asset.kind === 'image') {
        queueImage(scene.assetId, asset.url || asset.blobUrl || asset.thumbnailDataUrl);
      }
    }
    if (scene.generatedImageUrl) {
      queueImage(scene.id, scene.generatedImageUrl);
    }
    if (scene.blockData?.beforeAssetId) {
      const beforeAsset = assetById.get(scene.blockData.beforeAssetId);
      if (beforeAsset) {
        queueImage(
          scene.blockData.beforeAssetId,
          beforeAsset.url || beforeAsset.blobUrl || beforeAsset.thumbnailDataUrl
        );
      }
    }
    if (scene.blockData?.afterAssetId) {
      const afterAsset = assetById.get(scene.blockData.afterAssetId);
      if (afterAsset) {
        queueImage(
          scene.blockData.afterAssetId,
          afterAsset.url || afterAsset.blobUrl || afterAsset.thumbnailDataUrl
        );
      }
    }
    if (scene.blockData?.beforeImageUrl) {
      queueImage(scene.blockData.beforeImageUrl, scene.blockData.beforeImageUrl);
      queueImage(`${scene.id}:before`, scene.blockData.beforeImageUrl);
    }
    if (scene.blockData?.afterImageUrl) {
      queueImage(scene.blockData.afterImageUrl, scene.blockData.afterImageUrl);
      queueImage(`${scene.id}:after`, scene.blockData.afterImageUrl);
    }
  }

  await Promise.all(jobs);
  return mediaMap;
}

export async function exportSceneAsPng(
  project: StudioProject,
  sceneIndex: number,
  clinicProfile: Pick<ClinicProfile, 'clinicName' | 'dentistName' | 'cro' | 'phone'>,
  mediaMap: Map<string, LoadedStudioMedia>,
  logoImage?: HTMLImageElement | null,
  options?: { skipDownload?: boolean }
): Promise<{ blob: Blob; fileName: string }> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed even if fonts readiness rejects
    }
  }

  const formatCfg = getFormatConfig(project.format);
  const canvas = document.createElement('canvas');
  canvas.width = formatCfg.width;
  canvas.height = formatCfg.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Contexto gráfico indisponível para exportação.');

  renderStudioFrame(ctx, project, 0, clinicProfile, mediaMap, {
    showSafeZones: false,
    staticSlideIndex: sceneIndex,
    logoImage,
    settleAnimations: true,
  });

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/png', 1)
  );
  if (!blob) throw new Error('Falha ao gerar imagem PNG.');

  const safeName = (project.title || 'post')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const fileName = `${safeName}-slide-${sceneIndex + 1}.png`;

  if (!options?.skipDownload) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return { blob, fileName };
}

async function seekVideoTo(video: HTMLVideoElement, targetSec: number): Promise<void> {
  const clamped = Math.max(0, Math.min(targetSec, (video.duration || 10) - 0.05));
  if (Math.abs(video.currentTime - clamped) < 0.04) return;
  await new Promise<void>((resolve) => {
    const onSeeked = () => {
      video.removeEventListener('seeked', onSeeked);
      resolve();
    };
    const timer = setTimeout(() => {
      video.removeEventListener('seeked', onSeeked);
      resolve();
    }, 350);
    video.addEventListener(
      'seeked',
      () => {
        clearTimeout(timer);
        onSeeked();
      },
      { once: true }
    );
    try {
      video.currentTime = clamped;
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

async function fetchVoiceoverAudioBuffer(
  audioCtx: AudioContext,
  voiceoverUrl?: string | null
): Promise<AudioBuffer | null> {
  if (!voiceoverUrl) return null;
  try {
    const res = await fetch(voiceoverUrl);
    if (!res.ok) return null;
    const arr = await res.arrayBuffer();
    return await audioCtx.decodeAudioData(arr);
  } catch {
    return null;
  }
}

export async function exportProjectAsVideo(
  project: StudioProject,
  clinicProfile: Pick<ClinicProfile, 'clinicName' | 'dentistName' | 'cro' | 'phone'>,
  mediaMap: Map<string, LoadedStudioMedia>,
  logoImage: HTMLImageElement | null,
  onProgress?: (pct: number) => void,
  options?: { skipDownload?: boolean; voiceoverUrl?: string | null; fps?: number }
): Promise<{ blob: Blob; fileName: string; mimeType: string }> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error(
      'Seu navegador não suporta gravação de vídeo via MediaRecorder. Use Chrome, Edge ou Firefox atualizado.'
    );
  }

  const formatCfg = getFormatConfig(project.format);
  const canvas = document.createElement('canvas');
  canvas.width = formatCfg.width;
  canvas.height = formatCfg.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Contexto Canvas 2D indisponível.');

  const mimeTypes = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  const selectedMime = mimeTypes.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';
  const ext = selectedMime.includes('mp4') ? 'mp4' : 'webm';

  const exportFps = Math.min(60, Math.max(24, Math.round(options?.fps || STUDIO_FPS)));
  const canvasStream = canvas.captureStream(exportFps);
  const combinedStream = new MediaStream(canvasStream.getVideoTracks());

  let audioCtx: AudioContext | null = null;
  let voiceoverSource: AudioBufferSourceNode | null = null;
  const voiceUrl = options?.voiceoverUrl ?? project.voiceoverUrl;

  if (voiceUrl) {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }
      const decoded = await fetchVoiceoverAudioBuffer(audioCtx, voiceUrl);
      if (decoded) {
        const dest = audioCtx.createMediaStreamDestination();
        const gain = audioCtx.createGain();
        gain.gain.value =
          typeof project.voiceoverVolume === 'number' ? project.voiceoverVolume : 1;
        voiceoverSource = audioCtx.createBufferSource();
        voiceoverSource.buffer = decoded;
        voiceoverSource.connect(gain);
        gain.connect(dest);
        dest.stream.getAudioTracks().forEach((tr) => combinedStream.addTrack(tr));
      }
    } catch (err) {
      console.warn('[exportProjectAsVideo] Audio mix fallback:', err);
    }
  }

  const recorder = new MediaRecorder(combinedStream, {
    mimeType: selectedMime,
    videoBitsPerSecond: exportFps >= 60 ? 12_000_000 : 8_000_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (evt) => {
    if (evt.data && evt.data.size > 0) chunks.push(evt.data);
  };

  const stopPromise = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: selectedMime }));
    recorder.onerror = () => reject(new Error('Erro durante a gravação do vídeo.'));
  });

  const totalSec = Math.max(1, getTotalDurationSeconds(project.scenes));
  const totalFrames = Math.max(1, Math.round(totalSec * exportFps));
  const frameIntervalMs = 1000 / exportFps;

  recorder.start(250);
  if (voiceoverSource && audioCtx) {
    voiceoverSource.start(audioCtx.currentTime);
  }
  const exportStartPerf = performance.now();

  for (let frame = 0; frame < totalFrames; frame++) {
    const t = frame / exportFps;
    const active = getSceneAtTime(project.scenes, t);
    const mediaKey = active?.scene.assetId || active?.scene.id;
    if (active && mediaKey) {
      const m = mediaMap.get(mediaKey);
      if (m && m.kind === 'video') {
        const videoEl = m.element as HTMLVideoElement;
        const trimStart = active.scene.mediaTrimStartSec || 0;
        const trimEnd = active.scene.mediaTrimEndSec || videoEl.duration || 15;
        const clipLen = Math.max(0.5, trimEnd - trimStart);
        const videoTarget = trimStart + (active.localTimeSec % clipLen);
        await seekVideoTo(videoEl, videoTarget);
      }
    }

    renderStudioFrame(ctx, project, t, clinicProfile, mediaMap, {
      showSafeZones: false,
      logoImage,
    });

    onProgress?.(Math.min(99, Math.round(((frame + 1) / totalFrames) * 100)));
    const targetWallMs = exportStartPerf + (frame + 1) * frameIntervalMs;
    const waitMs = Math.max(2, targetWallMs - performance.now());
    await new Promise((r) => setTimeout(r, voiceoverSource ? waitMs : frameIntervalMs * 0.85));
  }

  try {
    voiceoverSource?.stop();
  } catch {
    // ignore
  }
  recorder.stop();
  const blob = await stopPromise;
  await audioCtx?.close().catch(() => {});
  onProgress?.(100);

  const safeName = (project.title || 'reels')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const fileName = `${safeName}-${project.format}.${ext}`;

  if (!options?.skipDownload) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  return { blob, fileName, mimeType: selectedMime };
}
