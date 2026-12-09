import { ClinicProfile } from '../hooks/useClinicProfile';
import {
  StudioProject,
  StudioScene,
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

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const clean = (text || '').trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function drawCoverMedia(
  ctx: CanvasRenderingContext2D,
  media: LoadedStudioMedia,
  x: number,
  y: number,
  w: number,
  h: number,
  zoomFactor: number,
  focusXPercent = 50,
  focusYPercent = 50
) {
  const srcW =
    media.kind === 'video'
      ? (media.element as HTMLVideoElement).videoWidth || media.width || 1080
      : (media.element as HTMLImageElement).naturalWidth || media.width || 1080;
  const srcH =
    media.kind === 'video'
      ? (media.element as HTMLVideoElement).videoHeight || media.height || 1080
      : (media.element as HTMLImageElement).naturalHeight || media.height || 1080;

  if (!srcW || !srcH) return;

  const targetRatio = w / h;
  const srcRatio = srcW / srcH;

  let drawW = w;
  let drawH = h;
  if (srcRatio > targetRatio) {
    drawH = h * zoomFactor;
    drawW = drawH * srcRatio;
  } else {
    drawW = w * zoomFactor;
    drawH = drawW / srcRatio;
  }

  const fx = Math.max(0, Math.min(1, focusXPercent / 100));
  const fy = Math.max(0, Math.min(1, focusYPercent / 100));
  const dx = x + (w - drawW) * fx;
  const dy = y + (h - drawH) * fy;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  try {
    ctx.drawImage(media.element, dx, dy, drawW, drawH);
  } catch {
    // Ignore transient video frame decode errors
  }
  ctx.restore();
}

function drawArchitecturalBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  palette: StudioThemePalette,
  progress: number
) {
  const grad = ctx.createLinearGradient(0, 0, w * 0.35, h);
  grad.addColorStop(0, palette.bgPrimary);
  grad.addColorStop(1, palette.bgSecondary);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle architectural hairline grid
  ctx.save();
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.5;
  ctx.globalAlpha = 0.45;
  const step = 120;
  for (let gx = step; gx < w; gx += step) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, h);
    ctx.stroke();
  }
  for (let gy = step; gy < h; gy += step) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(w, gy);
    ctx.stroke();
  }
  ctx.restore();

  // Soft warm/editorial radial highlight that breathes subtly over scene duration
  ctx.save();
  const offset = Math.sin(progress * Math.PI) * 35;
  const radial = ctx.createRadialGradient(
    w * 0.82 + offset,
    h * 0.16,
    40,
    w * 0.82 + offset,
    h * 0.16,
    w * 0.65
  );
  radial.addColorStop(0, palette.accent);
  radial.addColorStop(1, 'transparent');
  ctx.globalAlpha = palette.isDark ? 0.14 : 0.08;
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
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
  const activeFontStyle = project.customStyle?.fontStyle || 'modern-sans';
  const activeBodyFontOption =
    STUDIO_BODY_FONT_OPTIONS.find((f) => f.id === project.customStyle?.bodyFont) ||
    STUDIO_BODY_FONT_OPTIONS[0];
  const bodyFontFamily = activeBodyFontOption.canvasFont;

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
    drawArchitecturalBackdrop(ctx, w, h, palette, 0);
    return;
  }

  const { scene, sceneIndex, localTimeSec, progress } = activeInfo;
  const media =
    (scene.assetId ? mediaMap.get(scene.assetId) : undefined) ||
    mediaMap.get(scene.id);
  const hasFullBleedMedia = Boolean(media && scene.layout !== 'split');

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

  // 1. Backdrop / Full-Bleed Media
  drawArchitecturalBackdrop(ctx, w, h, palette, progress);

  const focusX = typeof scene.mediaFocusX === 'number' ? scene.mediaFocusX : 50;
  const focusY = typeof scene.mediaFocusY === 'number' ? scene.mediaFocusY : 50;
  const customZoom = typeof scene.mediaZoom === 'number' ? scene.mediaZoom : 1;

  if (hasFullBleedMedia && media) {
    const kenBurns = (1.0 + progress * 0.07) * customZoom;
    drawCoverMedia(ctx, media, 0, 0, w, h, kenBurns, focusX, focusY);

    // Measured contrast scrim so typography always meets WCAG AA
    const scrim = ctx.createLinearGradient(0, 0, 0, h);
    scrim.addColorStop(0, palette.scrimTop);
    scrim.addColorStop(0.45, `rgba(12, 12, 14, ${Math.max(0.22, scene.overlayOpacity * 0.72)})`);
    scrim.addColorStop(1, `rgba(10, 10, 12, ${Math.min(0.92, scene.overlayOpacity + 0.35)})`);
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 0, w, h);
  } else if (media && scene.layout === 'split') {
    // Split layout: framed media in upper half with subtle rounded mask
    const mediaX = 64;
    const mediaY = isVertical ? 190 : 120;
    const mediaW = w - 128;
    const mediaH = isVertical ? 760 : 540;
    ctx.save();
    drawRoundedRect(ctx, mediaX, mediaY, mediaW, mediaH, 32);
    ctx.clip();
    drawCoverMedia(
      ctx,
      media,
      mediaX,
      mediaY,
      mediaW,
      mediaH,
      (1.0 + progress * 0.05) * customZoom,
      focusX,
      focusY
    );
    ctx.restore();
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, mediaX, mediaY, mediaW, mediaH, 32);
    ctx.stroke();
  }

  // 2. Top Progress Indicator (Reels / Carousel / Story)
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

  // 3. Typography & Content Composition
  const padX = 76;
  const contentWidth = isVertical ? w - padX * 2 - 80 : w - padX * 2;
  const fgPrimary = hasFullBleedMedia ? '#FFFFFF' : palette.textPrimary;
  const fgSecondary = hasFullBleedMedia ? 'rgba(255,255,255,0.88)' : palette.textSecondary;

  const animOffsetY =
    scene.animation === 'fade-up' || scene.animation === 'kinetic-pop'
      ? (1 - enterEase) * 44
      : 0;
  const animOffsetX = scene.animation === 'slide-left' ? (1 - enterEase) * 72 : 0;

  ctx.save();
  ctx.globalAlpha *= Math.min(1, 0.15 + 0.85 * enterT);
  ctx.translate(animOffsetX, animOffsetY);

  // Compute vertical anchor by layout
  let blockY = isVertical ? 520 : 310;
  if (scene.layout === 'hook') blockY = isVertical ? 580 : 340;
  if (scene.layout === 'media-focus' || scene.layout === 'before-after') blockY = isVertical ? 1040 : 760;
  if (scene.layout === 'split') blockY = isVertical ? 1020 : 710;
  if (scene.layout === 'educational') blockY = isVertical ? 480 : 280;
  if (scene.layout === 'quote' || scene.layout === 'review-quote') blockY = isVertical ? 540 : 320;
  if (scene.layout === 'cta' || scene.layout === 'cta-profile') blockY = isVertical ? 600 : 350;
  if (scene.layout === 'myth-truth' || scene.layout === 'checklist') blockY = isVertical ? 430 : 250;
  if (scene.layout === 'metric-stat' || scene.layout === 'ig-question') blockY = isVertical ? 510 : 300;

  // Optional clean unboxed kicker (editorial typography, never candy pill)
  const kickerParts: string[] = [];
  if (scene.badgeText?.trim()) kickerParts.push(scene.badgeText.trim());
  if (project.scenes.length > 1) {
    kickerParts.push(
      `${String(sceneIndex + 1).padStart(2, '0')} / ${String(project.scenes.length).padStart(2, '0')}`
    );
  }

  if (kickerParts.length > 0) {
    ctx.fillStyle = hasFullBleedMedia ? 'rgba(255,255,255,0.82)' : palette.accent;
    ctx.font = '600 28px "Outfit", sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(kickerParts.join('  ·  '), padX, blockY);
    blockY += 56;
  }

  // Quote editorial mark
  if (scene.layout === 'quote') {
    ctx.fillStyle = hasFullBleedMedia ? 'rgba(255,255,255,0.35)' : palette.accent;
    ctx.font = '700 120px "Source Serif 4", Georgia, serif';
    ctx.fillText('“', padX - 8, blockY - 36);
    blockY += 52;
  }

  // Main Headline
  const fontScale = typeof scene.fontScale === 'number' ? scene.fontScale : 1;
  const baseTitleSize =
    scene.layout === 'hook' ? 76 : scene.layout === 'media-focus' ? 62 : 68;
  const scaledTitleSize = Math.round(baseTitleSize * fontScale);
  const titleSize =
    activeFontStyle === 'bold-condensed' ? Math.round(scaledTitleSize * 1.06) : scaledTitleSize;
  ctx.fillStyle = fgPrimary;
  ctx.font =
    scene.layout === 'quote' || activeFontStyle === 'editorial-serif'
      ? `600 ${titleSize}px "Source Serif 4", Georgia, serif`
      : activeFontStyle === 'bold-condensed'
        ? `800 ${titleSize}px "Outfit", sans-serif`
        : `700 ${titleSize}px "Outfit", sans-serif`;
  ctx.textBaseline = 'top';
  const titleLines = wrapTextLines(ctx, scene.title, contentWidth, 4);
  const titleLineHeight = titleSize * 1.14;
  for (const line of titleLines) {
    ctx.fillText(line, padX, blockY);
    blockY += titleLineHeight;
  }

  // Accent editorial rule under title
  blockY += 20;
  ctx.fillStyle = hasFullBleedMedia ? '#FFFFFF' : palette.accent;
  ctx.fillRect(padX, blockY, 96, 6);
  blockY += 36;

  // Subtitle / Body Copy
  if (scene.subtitle?.trim()) {
    const subSize = scene.layout === 'media-focus' ? 34 : 38;
    ctx.fillStyle = fgSecondary;
    ctx.font = `400 ${subSize}px ${bodyFontFamily}`;
    const subLines = wrapTextLines(ctx, scene.subtitle, contentWidth, 5);
    const subLineHeight = subSize * 1.42;
    for (const line of subLines) {
      ctx.fillText(line, padX, blockY);
      blockY += subLineHeight;
    }
    blockY += 34;
  }

  // CTA & Rich Dental Blocks
  const bd = scene.blockData;
  if (scene.layout === 'cta' || scene.layout === 'cta-profile') {
    const ctaText =
      bd?.ctaLabel?.trim() ||
      (clinicProfile.phone?.trim()
        ? `Agendar avaliação  ·  ${clinicProfile.phone.trim()}`
        : 'Agendar avaliação pelo WhatsApp');
    ctx.font = '700 30px "Outfit", sans-serif';
    const textW = ctx.measureText(ctaText).width;
    const btnW = Math.min(contentWidth, textW + 72);
    const btnH = 82;
    drawRoundedRect(ctx, padX, blockY + 8, btnW, btnH, 18);
    ctx.fillStyle = palette.accent;
    ctx.fill();
    ctx.fillStyle = palette.accentText;
    ctx.textBaseline = 'middle';
    ctx.fillText(ctaText, padX + 36, blockY + 8 + btnH / 2);
    blockY += btnH + 34;
  } else if (scene.layout === 'myth-truth' && (bd?.myth || bd?.truth)) {
    const colW = (contentWidth - 24) / 2;
    const cardH = 220;
    drawRoundedRect(ctx, padX, blockY, colW, cardH, 16);
    ctx.fillStyle = hasFullBleedMedia ? 'rgba(18,20,24,0.78)' : palette.bgSecondary;
    ctx.fill();
    ctx.fillStyle = '#E11D48';
    ctx.font = '700 24px "Outfit", sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText('MITO', padX + 22, blockY + 22);
    ctx.fillStyle = fgPrimary;
    ctx.font = `500 24px ${bodyFontFamily}`;
    wrapTextLines(ctx, bd?.myth || '', colW - 44, 4).forEach((ln, i) => {
      ctx.fillText(ln, padX + 22, blockY + 60 + i * 32);
    });

    const rightX = padX + colW + 24;
    drawRoundedRect(ctx, rightX, blockY, colW, cardH, 16);
    ctx.fillStyle = hasFullBleedMedia ? 'rgba(18,20,24,0.78)' : palette.bgSecondary;
    ctx.fill();
    ctx.fillStyle = palette.accent;
    ctx.font = '700 24px "Outfit", sans-serif';
    ctx.fillText('VERDADE', rightX + 22, blockY + 22);
    ctx.fillStyle = fgPrimary;
    ctx.font = `500 24px ${bodyFontFamily}`;
    wrapTextLines(ctx, bd?.truth || '', colW - 44, 4).forEach((ln, i) => {
      ctx.fillText(ln, rightX + 22, blockY + 60 + i * 32);
    });
    blockY += cardH + 28;
  } else if (scene.layout === 'checklist' && bd?.checklistItems?.length) {
    const items = bd.checklistItems.slice(0, 4);
    items.forEach((item, idx) => {
      ctx.fillStyle = palette.accent;
      ctx.font = '700 28px "Outfit", sans-serif';
      ctx.textBaseline = 'top';
      ctx.fillText(`${idx + 1}.`, padX, blockY);
      ctx.fillStyle = fgPrimary;
      ctx.font = `500 28px ${bodyFontFamily}`;
      ctx.fillText(item.slice(0, 68), padX + 44, blockY);
      blockY += 48;
    });
    blockY += 16;
  } else if (scene.layout === 'metric-stat' && (bd?.statValue || bd?.statLabel)) {
    ctx.fillStyle = palette.accent;
    ctx.font = '800 84px "Outfit", sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(bd?.statValue || '', padX, blockY);
    blockY += 96;
    if (bd?.statLabel) {
      ctx.fillStyle = fgSecondary;
      ctx.font = `500 32px ${bodyFontFamily}`;
      wrapTextLines(ctx, bd.statLabel, contentWidth, 3).forEach((ln) => {
        ctx.fillText(ln, padX, blockY);
        blockY += 42;
      });
    }
    blockY += 20;
  }

  // Dynamic Reels Caption Bar (high contrast bottom subtitle strip)
  if (scene.caption?.trim()) {
    ctx.font = '600 32px "Outfit", sans-serif';
    const captionLines = wrapTextLines(ctx, scene.caption, contentWidth - 48, 2);
    if (captionLines.length > 0) {
      const boxH = captionLines.length * 44 + 34;
      const boxY = isVertical
        ? Math.min(h - 545, Math.max(blockY + 24, h - 560))
        : Math.min(h - 285, Math.max(blockY + 18, h - 300));
      const maxLineW = Math.max(...captionLines.map((l) => ctx.measureText(l).width));
      const boxW = Math.min(contentWidth, maxLineW + 56);

      drawRoundedRect(ctx, padX, boxY, boxW, boxH, 16);
      ctx.fillStyle = hasFullBleedMedia
        ? 'rgba(15, 15, 18, 0.78)'
        : palette.isDark
          ? 'rgba(255, 255, 255, 0.1)'
          : 'rgba(28, 25, 23, 0.06)';
      ctx.fill();

      ctx.fillStyle = hasFullBleedMedia ? '#FFFFFF' : palette.textPrimary;
      ctx.textBaseline = 'top';
      captionLines.forEach((line, idx) => {
        ctx.fillText(line, padX + 28, boxY + 18 + idx * 44);
      });
    }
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

export async function exportSceneAsPng(
  project: StudioProject,
  sceneIndex: number,
  clinicProfile: Pick<ClinicProfile, 'clinicName' | 'dentistName' | 'cro' | 'phone'>,
  mediaMap: Map<string, LoadedStudioMedia>,
  logoImage?: HTMLImageElement | null,
  options?: { skipDownload?: boolean }
): Promise<{ blob: Blob; fileName: string }> {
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
