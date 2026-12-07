import { ClinicProfile } from '../hooks/useClinicProfile';
import {
  StudioBrandKit,
  StudioExportPlatform,
  StudioSubtitleCue,
  StudioVideoEditProject,
} from '../types/marketingStudio';
import {
  buildExportVideoFilename,
  exportSubtitlesToSrt,
  formatVideoProjectForPlatform,
  getActiveSubtitleCueAtTime,
  getEditedVideoDuration,
  getOrderedVideoExportMimeCandidates,
  getVideoPlaybackPointAtTime,
  STUDIO_VIDEO_FILTERS,
  VideoExportMimeOption,
} from './studioVideoEditorUtils';

export function getVideoAspectDimensions(
  aspectRatio: '9:16' | '4:5' | '1:1'
): { width: number; height: number } {
  switch (aspectRatio) {
    case '4:5':
      return { width: 1080, height: 1350 };
    case '1:1':
      return { width: 1080, height: 1080 };
    case '9:16':
    default:
      return { width: 1080, height: 1920 };
  }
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
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function getFontFamilyForBrand(brandKit?: StudioBrandKit | null): string {
  switch (brandKit?.headingFont) {
    case 'editorial-serif':
      return 'Georgia, "Times New Roman", serif';
    case 'bold-condensed':
      return '"Outfit", "Inter", system-ui, sans-serif';
    case 'modern-sans':
    default:
      return '"Inter", system-ui, -apple-system, sans-serif';
  }
}

function normalizeWord(word: string): string {
  return word
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function wrapWordsIntoLines(
  ctx: CanvasRenderingContext2D,
  words: string[],
  maxWidth: number
): string[][] {
  const lines: string[][] = [];
  let currentLine: string[] = [];

  for (const word of words) {
    const candidate = [...currentLine, word].join(' ');
    if (currentLine.length > 0 && ctx.measureText(candidate).width > maxWidth) {
      lines.push(currentLine);
      currentLine = [word];
    } else {
      currentLine.push(word);
    }
  }
  if (currentLine.length > 0) {
    lines.push(currentLine);
  }
  return lines.slice(0, 3);
}

/**
 * Draws a polished animated clinic-footage simulation when no raw video file
 * has been uploaded yet (demo mode), so cuts, zoom, transitions, filters,
 * and burned-in subtitles are immediately previewable and exportable.
 */
function drawDemoClinicBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  sourceTimeSec: number,
  clipIndex: number,
  clipLabel: string,
  accentColor: string,
  clinicName: string
) {
  const scenePalettes = [
    ['#1A242D', '#293947', '#3D505E'],
    ['#212529', '#313B44', '#4B5563'],
    ['#1B2A29', '#25423F', '#335954'],
    ['#282124', '#3E3237', '#54434A'],
  ];
  const pal = scenePalettes[clipIndex % scenePalettes.length];

  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, pal[0]);
  grad.addColorStop(0.55, pal[1]);
  grad.addColorStop(1, pal[2]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Soft studio lighting bokeh moving smoothly with sourceTimeSec
  const phase = sourceTimeSec * 0.7;
  const cx1 = width * (0.28 + Math.sin(phase) * 0.08);
  const cy1 = height * (0.3 + Math.cos(phase * 0.8) * 0.05);
  const orb1 = ctx.createRadialGradient(cx1, cy1, 10, cx1, cy1, width * 0.55);
  orb1.addColorStop(0, `${accentColor}44`);
  orb1.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = orb1;
  ctx.fillRect(0, 0, width, height);

  const cx2 = width * (0.76 + Math.cos(phase * 0.9) * 0.07);
  const cy2 = height * (0.62 + Math.sin(phase * 0.6) * 0.06);
  const orb2 = ctx.createRadialGradient(cx2, cy2, 10, cx2, cy2, width * 0.45);
  orb2.addColorStop(0, 'rgba(255,255,255,0.14)');
  orb2.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = orb2;
  ctx.fillRect(0, 0, width, height);

  // Architectural studio framing card simulating vertical clinic footage
  const framePadX = width * 0.11;
  const frameY = height * 0.25;
  const frameW = width - framePadX * 2;
  const frameH = height * 0.34;

  ctx.save();
  drawRoundedRect(ctx, framePadX, frameY, frameW, frameH, 36);
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Subtle waveform bars animating to simulate dentist voiceover
  const barCount = 18;
  const barAreaW = frameW * 0.64;
  const startX = framePadX + (frameW - barAreaW) / 2;
  const midY = frameY + frameH * 0.52;
  const barStep = barAreaW / barCount;

  for (let i = 0; i < barCount; i++) {
    const wave =
      0.3 +
      0.7 * Math.abs(Math.sin(sourceTimeSec * 4.5 + i * 0.65 + clipIndex * 1.1));
    const bh = 22 + wave * 76;
    const bx = startX + i * barStep + barStep * 0.2;
    const bw = Math.max(8, barStep * 0.48);
    drawRoundedRect(ctx, bx, midY - bh / 2, bw, bh, bw / 2);
    ctx.fillStyle = i % 4 === 0 ? accentColor : 'rgba(255,255,255,0.42)';
    ctx.fill();
  }

  // Scene label & source timecode chip inside preview card
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = '600 28px "Inter", system-ui, sans-serif';
  ctx.fillText(
    `CENA DEMO ${String(clipIndex + 1).padStart(2, '0')} · ${clipLabel.toUpperCase()}`,
    width / 2,
    frameY + 62
  );

  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.font = '500 24px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(
    `${clinicName} · Vídeo base ${sourceTimeSec.toFixed(1)}s`,
    width / 2,
    frameY + frameH - 54
  );
  ctx.restore();
}

function drawSubtitleCue(
  ctx: CanvasRenderingContext2D,
  cue: StudioSubtitleCue,
  project: StudioVideoEditProject,
  width: number,
  height: number,
  accentColor: string,
  fontFamily: string,
  platformSafeZone?: StudioExportPlatform
) {
  const isVertical = project.aspectRatio === '9:16';
  const isTikTokSafe = isVertical && platformSafeZone === 'tiktok';
  const isReelsSafe = isVertical && platformSafeZone === 'reels';
  const style = project.captionStyle;
  const rawText = style === 'bold-outline' ? cue.text.toUpperCase() : cue.text;
  const words = rawText.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return;

  const fontSize =
    style === 'minimal-editorial'
      ? Math.round(width * 0.048)
      : style === 'bold-outline'
        ? Math.round(width * 0.054)
        : Math.round(width * 0.051);

  const fontWeight =
    style === 'minimal-editorial' ? '600' : style === 'bold-outline' ? '900' : '800';
  const effectiveFont =
    style === 'minimal-editorial' ? 'Georgia, "Times New Roman", serif' : fontFamily;

  ctx.save();
  ctx.font = `${fontWeight} ${fontSize}px ${effectiveFont}`;
  ctx.textBaseline = 'middle';

  const maxLineWidth = isTikTokSafe
    ? width * 0.72
    : isReelsSafe
      ? width * 0.76
      : width * 0.8;
  const centerX = isTikTokSafe ? width * 0.46 : isReelsSafe ? width * 0.48 : width / 2;

  const lines = wrapWordsIntoLines(ctx, words, maxLineWidth);
  const lineHeight = Math.round(fontSize * 1.32);
  const totalTextHeight = lines.length * lineHeight;

  let centerY: number;
  if (project.captionPosition === 'top') {
    centerY = isVertical ? height * 0.24 : height * 0.2;
  } else if (project.captionPosition === 'center') {
    centerY = height * 0.52;
  } else if (isTikTokSafe) {
    centerY = height * 0.675;
  } else if (isReelsSafe) {
    centerY = height * 0.72;
  } else {
    centerY = isVertical ? height * 0.75 : height * 0.77;
  }

  const startY = centerY - totalTextHeight / 2 + lineHeight / 2;
  const targetNorm = cue.highlightWord ? normalizeWord(cue.highlightWord) : '';

  if (style === 'classic-bar') {
    const widest = Math.max(
      ...lines.map((line) => ctx.measureText(line.join(' ')).width)
    );
    const padX = 34;
    const padY = 22;
    const boxW = Math.min(maxLineWidth + padX * 2, widest + padX * 2);
    const boxH = totalTextHeight + padY * 2;
    drawRoundedRect(
      ctx,
      centerX - boxW / 2,
      centerY - boxH / 2,
      boxW,
      boxH,
      24
    );
    ctx.fillStyle = 'rgba(12, 16, 23, 0.82)';
    ctx.fill();
  }

  lines.forEach((lineWords, lineIdx) => {
    const y = startY + lineIdx * lineHeight;
    const spaceW = ctx.measureText(' ').width;
    const wordWidths = lineWords.map((w) => ctx.measureText(w).width);
    const lineWidth =
      wordWidths.reduce((s, w) => s + w, 0) + spaceW * Math.max(0, lineWords.length - 1);
    let cursorX = centerX - lineWidth / 2;

    lineWords.forEach((word, wIdx) => {
      const wWidth = wordWidths[wIdx];
      const isHighlight =
        Boolean(targetNorm) && normalizeWord(word).includes(targetNorm);

      ctx.textAlign = 'left';

      if (style === 'reels-highlight') {
        if (isHighlight) {
          drawRoundedRect(
            ctx,
            cursorX - 14,
            y - fontSize * 0.64,
            wWidth + 28,
            fontSize * 1.24,
            16
          );
          ctx.fillStyle = accentColor;
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.shadowColor = 'rgba(0,0,0,0.22)';
          ctx.shadowBlur = 6;
          ctx.fillText(word, cursorX, y);
        } else {
          ctx.shadowColor = 'rgba(0,0,0,0.82)';
          ctx.shadowBlur = 14;
          ctx.shadowOffsetY = 3;
          ctx.lineJoin = 'round';
          ctx.strokeStyle = 'rgba(10,12,16,0.85)';
          ctx.lineWidth = Math.max(6, Math.round(fontSize * 0.14));
          ctx.strokeText(word, cursorX, y);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(word, cursorX, y);
        }
      } else if (style === 'classic-bar') {
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
        ctx.fillStyle = isHighlight ? accentColor : '#FFFFFF';
        ctx.fillText(word, cursorX, y);
      } else if (style === 'minimal-editorial') {
        ctx.shadowColor = 'rgba(0,0,0,0.75)';
        ctx.shadowBlur = 16;
        ctx.shadowOffsetY = 2;
        ctx.fillStyle = isHighlight ? '#FDE68A' : '#FFFFFF';
        ctx.fillText(word, cursorX, y);
        if (isHighlight) {
          ctx.fillStyle = accentColor;
          ctx.fillRect(cursorX, y + fontSize * 0.56, wWidth, 5);
        }
      } else {
        // bold-outline
        ctx.shadowColor = 'rgba(0,0,0,0.6)';
        ctx.shadowBlur = 10;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = '#0F172A';
        ctx.lineWidth = Math.max(10, Math.round(fontSize * 0.22));
        ctx.strokeText(word, cursorX, y);
        ctx.fillStyle = isHighlight ? accentColor : '#FFFFFF';
        ctx.fillText(word, cursorX, y);
      }

      cursorX += wWidth + spaceW;
    });
  });

  ctx.restore();
}

export interface RenderVideoFrameOptions {
  showSafeZones?: boolean;
  platformSafeZone?: StudioExportPlatform;
}

export function renderVideoEditFrame(
  ctx: CanvasRenderingContext2D,
  project: StudioVideoEditProject,
  editedTimeSec: number,
  videoEl: HTMLVideoElement | null,
  clinicProfile: Pick<ClinicProfile, 'clinicName' | 'cro'>,
  brandKit?: StudioBrandKit | null,
  logoImage?: HTMLImageElement | null,
  options: RenderVideoFrameOptions = {}
) {
  const { width, height } = getVideoAspectDimensions(project.aspectRatio);
  const accentColor = brandKit?.enabled ? brandKit.palette.primary : '#D97757';
  const fontFamily = getFontFamilyForBrand(brandKit);

  ctx.save();
  ctx.fillStyle = '#111827';
  ctx.fillRect(0, 0, width, height);

  const point = getVideoPlaybackPointAtTime(project.clips, editedTimeSec);
  const activeFilter =
    STUDIO_VIDEO_FILTERS.find((f) => f.id === project.filter)?.canvasFilter || 'none';

  if (point) {
    const { clip, clipIndex, localEditedTimeSec, clipProgress, sourceTimeSec } = point;

    // Entrance transition math (first 0.32s of each non-opening cut)
    const transDur = 0.32;
    const transT =
      clipIndex === 0 || clip.transition === 'cut'
        ? 1
        : Math.min(1, localEditedTimeSec / transDur);

    const baseZoom = Math.max(1, clip.zoom || 1);
    const gentleMotion = 1 + clipProgress * 0.03;
    const transitionZoom =
      clip.transition === 'zoom' ? 1 + (1 - transT) * 0.12 : 1;
    const totalZoom = baseZoom * gentleMotion * transitionZoom;

    ctx.save();
    if (clip.transition === 'fade' && clipIndex > 0) {
      ctx.globalAlpha = 0.25 + 0.75 * transT;
    }

    ctx.translate(width / 2, height / 2);
    ctx.scale(totalZoom, totalZoom);
    ctx.translate(-width / 2, -height / 2);

    const hasReadyVideo = Boolean(
      videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0 && videoEl.videoHeight > 0
    );

    if (hasReadyVideo && videoEl) {
      if (activeFilter !== 'none') {
        ctx.filter = activeFilter;
      }
      const vw = videoEl.videoWidth;
      const vh = videoEl.videoHeight;
      const scale = Math.max(width / vw, height / vh);
      const dw = vw * scale;
      const dh = vh * scale;
      const dx = (width - dw) / 2;
      const dy = (height - dh) / 2;
      ctx.drawImage(videoEl, dx, dy, dw, dh);
      ctx.filter = 'none';
    } else {
      drawDemoClinicBackdrop(
        ctx,
        width,
        height,
        sourceTimeSec,
        clipIndex,
        clip.label,
        accentColor,
        clinicProfile.clinicName || 'Clínica Odontológica'
      );
      if (project.filter === 'warm-clinic') {
        ctx.fillStyle = 'rgba(255, 224, 188, 0.06)';
        ctx.fillRect(0, 0, width, height);
      } else if (project.filter === 'crisp-bright') {
        ctx.fillStyle = 'rgba(240, 249, 255, 0.07)';
        ctx.fillRect(0, 0, width, height);
      } else if (project.filter === 'editorial-contrast') {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
        ctx.fillRect(0, 0, width, height);
      }
    }

    ctx.restore();
  }

  // Subtle top & bottom gradient scrims for guaranteed subtitle/brand legibility
  const topScrim = ctx.createLinearGradient(0, 0, 0, height * 0.24);
  topScrim.addColorStop(0, 'rgba(10, 12, 16, 0.56)');
  topScrim.addColorStop(1, 'rgba(10, 12, 16, 0)');
  ctx.fillStyle = topScrim;
  ctx.fillRect(0, 0, width, height * 0.24);

  const bottomScrim = ctx.createLinearGradient(0, height * 0.62, 0, height);
  bottomScrim.addColorStop(0, 'rgba(10, 12, 16, 0)');
  bottomScrim.addColorStop(1, 'rgba(10, 12, 16, 0.72)');
  ctx.fillStyle = bottomScrim;
  ctx.fillRect(0, height * 0.62, width, height * 0.38);

  // Opening hook title overlay (visible during first 2.6 seconds)
  if (project.overlayTitle.trim() && editedTimeSec <= 2.75) {
    const fadeIn = Math.min(1, editedTimeSec / 0.25);
    const fadeOut = editedTimeSec > 2.3 ? Math.max(0, 1 - (editedTimeSec - 2.3) / 0.45) : 1;
    const alpha = Math.min(fadeIn, fadeOut);

    if (alpha > 0.02) {
      ctx.save();
      ctx.globalAlpha = alpha;
      const hookFontSize = Math.round(width * 0.036);
      ctx.font = `700 ${hookFontSize}px ${fontFamily}`;
      const text = project.overlayTitle.trim();
      const textW = Math.min(width * 0.74, ctx.measureText(text).width);
      const pillW = textW + 56;
      const pillH = hookFontSize + 36;
      const pillX = (width - pillW) / 2;
      const pillY =
        project.aspectRatio === '9:16'
          ? options.platformSafeZone === 'tiktok'
            ? height * 0.155
            : height * 0.135
          : height * 0.085;

      drawRoundedRect(ctx, pillX, pillY, pillW, pillH, pillH / 2);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
      ctx.fill();
      ctx.strokeStyle = `${accentColor}AA`;
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, width / 2, pillY + pillH / 2, width * 0.74);
      ctx.restore();
    }
  }

  // Active time-synced subtitle cue
  const activeCue = getActiveSubtitleCueAtTime(project.subtitles, editedTimeSec);
  if (activeCue) {
    drawSubtitleCue(
      ctx,
      activeCue,
      project,
      width,
      height,
      accentColor,
      fontFamily,
      options.platformSafeZone
    );
  }

  // Clinic brand footer (logo + name + CRO)
  if (project.showBrandFooter) {
    const isTikTok =
      project.aspectRatio === '9:16' && options.platformSafeZone === 'tiktok';
    const isReels =
      project.aspectRatio === '9:16' && options.platformSafeZone === 'reels';
    const footerY = isTikTok
      ? height * 0.78
      : isReels
        ? height * 0.825
        : project.aspectRatio === '9:16'
          ? height * 0.885
          : height * 0.915;
    const footerCenterX = isTikTok ? width * 0.46 : width / 2;

    const clinicLabel = clinicProfile.clinicName || 'Clínica Odontológica';
    const croLabel = clinicProfile.cro ? ` · ${clinicProfile.cro}` : '';
    const fullLabel = `${clinicLabel}${croLabel}`;

    ctx.save();
    const fontSize = Math.round(width * 0.025);
    ctx.font = `600 ${fontSize}px "Inter", system-ui, sans-serif`;
    const textW = Math.min(width * 0.64, ctx.measureText(fullLabel).width);
    const hasLogo = Boolean(logoImage && logoImage.complete && logoImage.naturalWidth > 0);
    const logoSize = 42;
    const totalW = textW + (hasLogo ? logoSize + 14 : 0) + 40;
    const pillH = 58;
    const pillX = footerCenterX - totalW / 2;
    const pillY = footerY - pillH / 2;

    drawRoundedRect(ctx, pillX, pillY, totalW, pillH, pillH / 2);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.68)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 2;
    ctx.stroke();

    let textX = footerCenterX;
    if (hasLogo && logoImage) {
      const lx = pillX + 16;
      const ly = footerY - logoSize / 2;
      ctx.save();
      drawRoundedRect(ctx, lx, ly, logoSize, logoSize, logoSize / 2);
      ctx.clip();
      ctx.drawImage(logoImage, lx, ly, logoSize, logoSize);
      ctx.restore();
      ctx.textAlign = 'left';
      textX = lx + logoSize + 12;
    } else {
      ctx.textAlign = 'center';
    }

    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.textBaseline = 'middle';
    ctx.fillText(fullLabel, textX, footerY, width * 0.64);
    ctx.restore();
  }

  // Optional Instagram Reels / TikTok Safe Zone guide
  if (options.showSafeZones) {
    const isTikTokGuide = options.platformSafeZone === 'tiktok';
    const topSafe =
      project.aspectRatio === '9:16'
        ? isTikTokGuide
          ? height * 0.14
          : height * 0.12
        : height * 0.06;
    const bottomSafe =
      project.aspectRatio === '9:16'
        ? isTikTokGuide
          ? height * 0.77
          : height * 0.82
        : height * 0.88;
    const leftSafe = width * 0.05;
    const rightSafe =
      project.aspectRatio === '9:16'
        ? isTikTokGuide
          ? width * 0.83
          : width * 0.86
        : width * 0.94;

    ctx.save();
    ctx.strokeStyle = isTikTokGuide
      ? 'rgba(56, 189, 248, 0.72)'
      : 'rgba(255, 255, 255, 0.58)';
    ctx.setLineDash([12, 10]);
    ctx.lineWidth = 3;
    ctx.strokeRect(leftSafe, topSafe, rightSafe - leftSafe, bottomSafe - topSafe);

    ctx.setLineDash([]);
    ctx.font = '700 22px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = isTikTokGuide
      ? 'rgba(56, 189, 248, 0.92)'
      : 'rgba(255, 255, 255, 0.85)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(
      isTikTokGuide ? 'ZONA SEGURA · TIKTOK 9:16' : 'ZONA SEGURA · REELS 9:16',
      leftSafe + 10,
      topSafe - 10
    );
    ctx.restore();
  }

  ctx.restore();
}

function seekVideoForExport(video: HTMLVideoElement, targetSec: number): Promise<void> {
  return new Promise((resolve) => {
    const safe = Math.max(0, Math.min(targetSec, Math.max(0, (video.duration || 1) - 0.04)));
    if (Math.abs(video.currentTime - safe) < 0.025) {
      resolve();
      return;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      video.onseeked = null;
      resolve();
    };
    const timer = setTimeout(finish, 350);
    video.onseeked = () => {
      clearTimeout(timer);
      finish();
    };
    try {
      video.currentTime = safe;
    } catch {
      clearTimeout(timer);
      finish();
    }
  });
}

export interface QuickVideoExportResult {
  fileName: string;
  formatLabel: string;
  extension: 'mp4' | 'webm';
  platform: StudioExportPlatform | 'custom';
  presetLabel: string;
  durationSec: number;
  resolutionLabel: string;
  adjustments: string[];
  blob: Blob;
  mimeType: string;
}

export interface VideoAudioExportOptions {
  skipDownload?: boolean;
  voiceoverUrl?: string | null;
  originalAudioVolume?: number;
  voiceoverVolume?: number;
}

async function decodeUrlToAudioBuffer(
  audioCtx: AudioContext,
  url?: string | null
): Promise<AudioBuffer | null> {
  if (!url) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const arr = await res.arrayBuffer();
    return await audioCtx.decodeAudioData(arr);
  } catch {
    return null;
  }
}

async function renderAndDownloadVideo({
  project,
  videoEl,
  clinicProfile,
  brandKit,
  logoImage,
  targetWidth,
  fps,
  videoBitsPerSecond,
  platform,
  presetLabel,
  adjustments,
  onProgress,
  audioOptions,
}: {
  project: StudioVideoEditProject;
  videoEl: HTMLVideoElement | null;
  clinicProfile: Pick<ClinicProfile, 'clinicName' | 'cro'>;
  brandKit?: StudioBrandKit | null;
  logoImage?: HTMLImageElement | null;
  targetWidth: number;
  fps: number;
  videoBitsPerSecond: number;
  platform: StudioExportPlatform | 'custom';
  presetLabel: string;
  adjustments: string[];
  onProgress?: (pct: number) => void;
  audioOptions?: VideoAudioExportOptions;
}): Promise<QuickVideoExportResult> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Seu navegador não suporta exportação direta de vídeo.');
  }

  const baseDims = getVideoAspectDimensions(project.aspectRatio);
  const scale = targetWidth / baseDims.width;
  const exportW = Math.round(baseDims.width * scale);
  const exportH = Math.round(baseDims.height * scale);

  const canvas = document.createElement('canvas');
  canvas.width = exportW;
  canvas.height = exportH;
  canvas.style.cssText =
    'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0.01;pointer-events:none;';
  document.body.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    throw new Error('Não foi possível inicializar o renderizador de vídeo.');
  }

  const candidates = getOrderedVideoExportMimeCandidates((mime) =>
    MediaRecorder.isTypeSupported(mime)
  );
  // Keep primary MP4 candidate + first WebM fallback so we never produce an empty/header-only file
  const primary = candidates[0];
  const webmFallback = candidates.find((c) => c.extension === 'webm');
  const attempts: VideoExportMimeOption[] =
    webmFallback && webmFallback.mimeType !== primary.mimeType
      ? [primary, webmFallback]
      : [primary];

  const totalDuration = Math.max(0.5, getEditedVideoDuration(project.clips));
  const totalFrames = Math.max(1, Math.round(totalDuration * fps));
  const frameDelayMs = Math.round(1000 / fps);
  const safeZoneOption = platform === 'custom' ? undefined : platform;

  if (videoEl) {
    videoEl.pause();
  }

  const recordWithCodec = async (
    option: VideoExportMimeOption
  ): Promise<{ blob: Blob; stoppedCleanly: boolean }> => {
    // Paint frame 0 before captureStream/start so MediaRecorder immediately receives a valid frame
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    renderVideoEditFrame(
      ctx,
      project,
      0,
      videoEl,
      clinicProfile,
      brandKit,
      logoImage,
      { showSafeZones: false, platformSafeZone: safeZoneOption }
    );
    ctx.restore();

    const canvasStream = canvas.captureStream(0);
    const videoTrack = canvasStream.getVideoTracks()[0] as
      | (MediaStreamTrack & { requestFrame?: () => void })
      | undefined;

    const combinedStream = new MediaStream(canvasStream.getVideoTracks());
    let audioCtx: AudioContext | null = null;
    const scheduledSources: AudioBufferSourceNode[] = [];
    let hasMixedAudio = false;

    const origVol =
      typeof audioOptions?.originalAudioVolume === 'number'
        ? audioOptions.originalAudioVolume
        : 1;
    const voVol =
      typeof audioOptions?.voiceoverVolume === 'number'
        ? audioOptions.voiceoverVolume
        : 1;
    const videoSrc = videoEl?.currentSrc || videoEl?.src || '';
    const voUrl = audioOptions?.voiceoverUrl || '';

    if ((videoSrc && origVol > 0.01) || (voUrl && voVol > 0.01)) {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        audioCtx = new AudioCtx();
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume();
        }
        const dest = audioCtx.createMediaStreamDestination();

        const [origBuf, voBuf] = await Promise.all([
          videoSrc && origVol > 0.01
            ? decodeUrlToAudioBuffer(audioCtx, videoSrc)
            : Promise.resolve(null),
          voUrl && voVol > 0.01
            ? decodeUrlToAudioBuffer(audioCtx, voUrl)
            : Promise.resolve(null),
        ]);

        const baseStartTime = audioCtx.currentTime + 0.05;
        if (origBuf) {
          const origGain = audioCtx.createGain();
          origGain.gain.value = origVol;
          origGain.connect(dest);
          let timelineCursor = 0;
          for (const clip of project.clips) {
            const speed = Math.min(2, Math.max(0.5, clip.speed || 1));
            const srcDur = Math.max(0.2, clip.sourceEndSec - clip.sourceStartSec);
            const editedDur = srcDur / speed;
            if (!clip.muted && clip.sourceStartSec < origBuf.duration) {
              const srcNode = audioCtx.createBufferSource();
              srcNode.buffer = origBuf;
              srcNode.playbackRate.value = speed;
              srcNode.connect(origGain);
              const playableSrcDur = Math.min(
                srcDur,
                Math.max(0, origBuf.duration - clip.sourceStartSec)
              );
              if (playableSrcDur > 0.05) {
                srcNode.start(
                  baseStartTime + timelineCursor,
                  clip.sourceStartSec,
                  playableSrcDur
                );
                scheduledSources.push(srcNode);
                hasMixedAudio = true;
              }
            }
            timelineCursor += editedDur;
          }
        }

        if (voBuf) {
          const voGain = audioCtx.createGain();
          voGain.gain.value = voVol;
          voGain.connect(dest);
          const voNode = audioCtx.createBufferSource();
          voNode.buffer = voBuf;
          voNode.connect(voGain);
          voNode.start(baseStartTime, 0, Math.min(voBuf.duration, totalDuration));
          scheduledSources.push(voNode);
          hasMixedAudio = true;
        }

        if (hasMixedAudio) {
          dest.stream.getAudioTracks().forEach((tr) => combinedStream.addTrack(tr));
        } else {
          await audioCtx.close().catch(() => {});
          audioCtx = null;
        }
      } catch (audioErr) {
        console.warn('[studioVideoRenderer] Audio mix fallback:', audioErr);
        await audioCtx?.close().catch(() => {});
        audioCtx = null;
      }
    }

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(combinedStream, {
        mimeType: option.mimeType,
        videoBitsPerSecond,
      });
    } catch {
      recorder = new MediaRecorder(combinedStream);
    }

    const chunks: BlobPart[] = [];
    let totalBytes = 0;
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunks.push(ev.data);
        totalBytes += ev.data.size;
      }
    };

    let finishResolve: ((res: { blob: Blob; stoppedCleanly: boolean }) => void) | null = null;
    const recordingFinished = new Promise<{ blob: Blob; stoppedCleanly: boolean }>((resolve) => {
      finishResolve = resolve;
    });
    const settleRecording = (stoppedCleanly: boolean) => {
      if (!finishResolve) return;
      const done = finishResolve;
      finishResolve = null;
      done({
        blob: new Blob(chunks, { type: recorder.mimeType || option.mimeType }),
        stoppedCleanly,
      });
    };

    recorder.onstop = () => settleRecording(true);
    recorder.onerror = () => settleRecording(false);

    recorder.start(100);
    const exportStartPerf = performance.now();

    for (let frame = 0; frame < totalFrames; frame++) {
      const frameStart = performance.now();
      const editedTimeSec = frame / fps;
      const point = getVideoPlaybackPointAtTime(project.clips, editedTimeSec);

      if (videoEl && point && videoEl.readyState >= 2) {
        await seekVideoForExport(videoEl, point.sourceTimeSec);
      }

      ctx.save();
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      renderVideoEditFrame(
        ctx,
        project,
        editedTimeSec,
        videoEl,
        clinicProfile,
        brandKit,
        logoImage,
        { showSafeZones: false, platformSafeZone: safeZoneOption }
      );
      ctx.restore();

      if (videoTrack && typeof videoTrack.requestFrame === 'function') {
        videoTrack.requestFrame();
      }

      if (onProgress) {
        onProgress(Math.min(99, Math.round(((frame + 1) / totalFrames) * 100)));
      }

      if (hasMixedAudio) {
        const targetWallMs = exportStartPerf + (frame + 1) * frameDelayMs;
        const waitMs = Math.max(2, targetWallMs - performance.now());
        await new Promise((r) => setTimeout(r, waitMs));
      } else {
        const elapsed = performance.now() - frameStart;
        await new Promise((r) => setTimeout(r, Math.max(4, frameDelayMs - elapsed)));
      }

      // Fast-fail MP4 if browser claims support but only emits an empty header (< 512 bytes)
      if (option.extension === 'mp4' && frame === Math.min(totalFrames - 1, 6) && totalBytes < 512) {
        break;
      }
    }

    scheduledSources.forEach((src) => {
      try {
        src.stop();
      } catch {
        // ignore
      }
    });

    const stopTimeout = setTimeout(() => settleRecording(false), 750);
    try {
      if (recorder.state === 'recording') {
        recorder.requestData();
      }
      if (recorder.state !== 'inactive') {
        recorder.stop();
      } else {
        settleRecording(true);
      }
    } catch {
      settleRecording(false);
    }

    const result = await recordingFinished;
    clearTimeout(stopTimeout);
    combinedStream.getTracks().forEach((track) => track.stop());
    await audioCtx?.close().catch(() => {});
    return result;
  };

  let finalBlob: Blob | null = null;
  let usedOption: VideoExportMimeOption = attempts[0];

  try {
    for (const option of attempts) {
      try {
        const { blob, stoppedCleanly } = await recordWithCodec(option);
        // Reject empty blobs or header-only MP4 stubs (< 1KB) so WebM fallback runs seamlessly
        const minValidBytes = option.extension === 'mp4' ? 1024 : 256;
        if (blob.size >= minValidBytes && (stoppedCleanly || option.extension === 'webm')) {
          finalBlob = blob;
          usedOption = option;
          break;
        }
      } catch {
        // Try next supported codec fallback
      }
    }
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    canvas.remove();
  }

  if (!finalBlob || finalBlob.size === 0) {
    throw new Error(
      'Não foi possível codificar o arquivo de vídeo neste navegador. Tente novamente ou use outro navegador.'
    );
  }

  if (onProgress) onProgress(100);

  const fileName = buildExportVideoFilename(project.title, platform, usedOption.extension);

  if (!audioOptions?.skipDownload) {
    const downloadUrl = URL.createObjectURL(finalBlob);
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(downloadUrl), 4000);
  }

  return {
    fileName,
    formatLabel: usedOption.formatLabel,
    extension: usedOption.extension,
    platform,
    presetLabel,
    durationSec: Number(totalDuration.toFixed(1)),
    resolutionLabel: `${project.aspectRatio} (${exportW}×${exportH}) · ${fps} FPS`,
    adjustments,
    blob: finalBlob,
    mimeType: usedOption.mimeType,
  };
}

/**
 * One-click Quick Export that automatically formats the video for Instagram Reels
 * or TikTok (9:16 vertical, 30 FPS, platform safe zones, duration guard, MP4/WebM)
 * and immediately downloads the posting-ready file.
 */
export async function exportQuickPlatformVideo(
  project: StudioVideoEditProject,
  platform: StudioExportPlatform,
  videoEl: HTMLVideoElement | null,
  clinicProfile: Pick<ClinicProfile, 'clinicName' | 'cro'>,
  brandKit?: StudioBrandKit | null,
  logoImage?: HTMLImageElement | null,
  onProgress?: (pct: number) => void,
  audioOptions?: VideoAudioExportOptions
): Promise<QuickVideoExportResult> {
  const { formattedProject, preset, adjustments } = formatVideoProjectForPlatform(
    project,
    platform
  );

  return renderAndDownloadVideo({
    project: formattedProject,
    videoEl,
    clinicProfile,
    brandKit,
    logoImage,
    targetWidth: preset.targetWidth,
    fps: preset.fps,
    videoBitsPerSecond: preset.videoBitsPerSecond,
    platform,
    presetLabel: preset.label,
    adjustments,
    onProgress,
    audioOptions,
  });
}

export async function exportEditedVideoAsWebm(
  project: StudioVideoEditProject,
  videoEl: HTMLVideoElement | null,
  clinicProfile: Pick<ClinicProfile, 'clinicName' | 'cro'>,
  brandKit?: StudioBrandKit | null,
  logoImage?: HTMLImageElement | null,
  onProgress?: (pct: number) => void,
  audioOptions?: VideoAudioExportOptions
): Promise<QuickVideoExportResult> {
  return renderAndDownloadVideo({
    project,
    videoEl,
    clinicProfile,
    brandKit,
    logoImage,
    targetWidth: 720,
    fps: 24,
    videoBitsPerSecond: 3_500_000,
    platform: 'custom',
    presetLabel: `Personalizado (${project.aspectRatio})`,
    adjustments: [`Proporção atual ${project.aspectRatio} preservada`],
    onProgress,
    audioOptions,
  });
}

export function downloadSrtFile(project: StudioVideoEditProject): void {
  const srt = exportSubtitlesToSrt(project.subtitles);
  const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
  const safeSlug = (project.title || 'legendas')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeSlug || 'legendas'}.srt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
