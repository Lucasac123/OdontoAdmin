import { ClinicProfile } from '../hooks/useClinicProfile';
import {
  StudioEditorialStyleVariant,
  StudioProject,
  StudioScene,
  StudioThemePalette,
} from '../types/marketingStudio';
import type { LoadedStudioMedia } from './marketingStudioRenderer';

export interface EditorialStyleVariantMeta {
  id: StudioEditorialStyleVariant;
  label: string;
  description: string;
}

export const STUDIO_EDITORIAL_STYLE_VARIANTS: EditorialStyleVariantMeta[] = [
  {
    id: 'magazine',
    label: 'Editorial Revista',
    description: 'Moldura fina, respiro sofisticado e hierarquia clássica de revista de saúde.',
  },
  {
    id: 'minimal-card',
    label: 'Card Clean',
    description: 'Cartão elevado com sombra suave, cantos arredondados e leitura limpa.',
  },
  {
    id: 'bold-editorial',
    label: 'Impacto Moderno',
    description: 'Faixa geométrica marcante, badges em destaque e alto contraste visual.',
  },
  {
    id: 'organic-curves',
    label: 'Orgânico Acolhedor',
    description: 'Curvas suaves translúcidas e estética contemporânea de clínica boutique.',
  },
];

export function resolveEditorialStyleVariant(
  project: Pick<StudioProject, 'editorialStyleVariant' | 'customStyle' | 'theme' | 'postCategory'>
): StudioEditorialStyleVariant {
  if (
    project.editorialStyleVariant === 'magazine' ||
    project.editorialStyleVariant === 'minimal-card' ||
    project.editorialStyleVariant === 'bold-editorial' ||
    project.editorialStyleVariant === 'organic-curves'
  ) {
    return project.editorialStyleVariant;
  }

  const surface = project.customStyle?.surfaceStyle;
  if (surface === 'organic') return 'organic-curves';
  if (surface === 'sharp') return 'bold-editorial';
  if (surface === 'framed') return 'minimal-card';

  if (project.postCategory === 'antes_depois') return 'minimal-card';
  if (project.postCategory === 'clinica' || project.postCategory === 'bastidores') {
    return 'magazine';
  }
  if (project.theme === 'clinical-dark' || project.theme === 'minimal-contrast') {
    return 'bold-editorial';
  }
  if (project.theme === 'emerald-care') return 'organic-curves';
  if (project.theme === 'clean-light') return 'minimal-card';
  return 'magazine';
}

export function cycleEditorialStyleVariant(
  current: StudioEditorialStyleVariant
): StudioEditorialStyleVariant {
  const order: StudioEditorialStyleVariant[] = [
    'magazine',
    'minimal-card',
    'bold-editorial',
    'organic-curves',
  ];
  const idx = order.indexOf(current);
  return order[(idx + 1) % order.length];
}

export interface RectBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function computeBeforeAfterFrameRects(
  canvasW: number,
  canvasH: number,
  topY: number,
  bottomLimitY: number
): { beforeRect: RectBox; afterRect: RectBox; orientation: 'horizontal' | 'vertical' } {
  const padX = 64;
  const availableW = Math.max(240, canvasW - padX * 2);
  const availableH = Math.max(260, bottomLimitY - topY);
  const isTall = canvasH > canvasW * 1.4;

  if (isTall) {
    const gap = 24;
    const frameH = Math.floor((availableH - gap) / 2);
    return {
      orientation: 'vertical',
      beforeRect: { x: padX, y: topY, w: availableW, h: frameH },
      afterRect: { x: padX, y: topY + frameH + gap, w: availableW, h: frameH },
    };
  }

  const gap = 22;
  const frameW = Math.floor((availableW - gap) / 2);
  return {
    orientation: 'horizontal',
    beforeRect: { x: padX, y: topY, w: frameW, h: availableH },
    afterRect: { x: padX + frameW + gap, y: topY, w: frameW, h: availableH },
  };
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || '#9A4A17').replace('#', '').trim();
  const normalized =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(normalized, 16);
  if (Number.isNaN(num)) return `rgba(154, 74, 23, ${alpha})`;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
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

export function wrapEditorialLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        if (lines.length >= maxLines) {
          // Append ellipsis if text still remains
          const last = lines[lines.length - 1];
          lines[lines.length - 1] = last.endsWith('…') ? last : `${last.replace(/[.,;:\s]+$/, '')}…`;
          return lines;
        }
        current = word;
      } else {
        lines.push(word);
        if (lines.length >= maxLines) return lines;
        current = '';
      }
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

export function drawCoverMediaBox(
  ctx: CanvasRenderingContext2D,
  media: LoadedStudioMedia,
  x: number,
  y: number,
  w: number,
  h: number,
  zoomFactor = 1,
  focusXPercent = 50,
  focusYPercent = 50,
  cornerRadius = 0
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
  if (cornerRadius > 0) {
    drawRoundedRectPath(ctx, x, y, w, h, cornerRadius);
  } else {
    ctx.beginPath();
    ctx.rect(x, y, w, h);
  }
  ctx.clip();
  try {
    ctx.drawImage(media.element, dx, dy, drawW, drawH);
  } catch {
    // Ignore transient video frame decode errors
  }
  ctx.restore();
}

export function drawEditorialBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  palette: StudioThemePalette,
  variant: StudioEditorialStyleVariant,
  progress: number
) {
  // Base rich multi-stop gradient
  const grad = ctx.createLinearGradient(0, 0, w * 0.45, h);
  grad.addColorStop(0, palette.bgPrimary);
  grad.addColorStop(1, palette.bgSecondary);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const drift = Math.sin(progress * Math.PI) * 28;

  ctx.save();
  if (variant === 'organic-curves') {
    // Large layered organic arcs
    ctx.fillStyle = hexToRgba(palette.accent, palette.isDark ? 0.14 : 0.09);
    ctx.beginPath();
    ctx.arc(w * 0.92 + drift, h * 0.12, w * 0.44, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = hexToRgba(palette.accent, palette.isDark ? 0.09 : 0.06);
    ctx.beginPath();
    ctx.arc(w * 0.06 - drift, h * 0.88, w * 0.38, 0, Math.PI * 2);
    ctx.fill();

    // Delicate inner concentric stroke ring
    ctx.strokeStyle = hexToRgba(palette.accent, palette.isDark ? 0.24 : 0.16);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(w * 0.92 + drift, h * 0.12, w * 0.34, 0, Math.PI * 2);
    ctx.stroke();
  } else if (variant === 'bold-editorial') {
    // Bold vertical architectural accent rail + high-contrast diagonal glow
    ctx.fillStyle = palette.accent;
    ctx.fillRect(0, 0, 18, h);

    ctx.fillStyle = hexToRgba(palette.accent, palette.isDark ? 0.16 : 0.08);
    ctx.beginPath();
    ctx.moveTo(w * 0.62, 0);
    ctx.lineTo(w, 0);
    ctx.lineTo(w, h * 0.34);
    ctx.closePath();
    ctx.fill();

    // Crisp geometric accent circle
    ctx.strokeStyle = hexToRgba(palette.accent, palette.isDark ? 0.25 : 0.18);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(w - 96, 130, 160, 0, Math.PI * 2);
    ctx.stroke();
  } else if (variant === 'minimal-card') {
    // Soft ambient radial glow + clean dot matrix in top-right corner
    const radial = ctx.createRadialGradient(
      w * 0.85 + drift,
      h * 0.14,
      20,
      w * 0.85 + drift,
      h * 0.14,
      w * 0.58
    );
    radial.addColorStop(0, hexToRgba(palette.accent, palette.isDark ? 0.18 : 0.1));
    radial.addColorStop(1, 'transparent');
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, w, h);

    // Subtle decorative dot grid (top-right)
    ctx.fillStyle = hexToRgba(palette.accent, palette.isDark ? 0.22 : 0.16);
    const cols = 6;
    const rows = 5;
    const startX = w - 210;
    const startY = 86;
    const step = 24;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.beginPath();
        ctx.arc(startX + c * step, startY + r * step, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else {
    // 'magazine' — Refined editorial framing + warm spotlight
    const radial = ctx.createRadialGradient(
      w * 0.82 + drift,
      h * 0.16,
      30,
      w * 0.82 + drift,
      h * 0.16,
      w * 0.62
    );
    radial.addColorStop(0, hexToRgba(palette.accent, palette.isDark ? 0.18 : 0.1));
    radial.addColorStop(1, 'transparent');
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, w, h);

    // Subtle inset editorial magazine frame
    const inset = 34;
    ctx.strokeStyle = hexToRgba(palette.textPrimary, palette.isDark ? 0.16 : 0.12);
    ctx.lineWidth = 1.5;
    drawRoundedRectPath(ctx, inset, inset, w - inset * 2, h - inset * 2, 20);
    ctx.stroke();

    // Fine corner accent tick
    ctx.fillStyle = palette.accent;
    ctx.fillRect(inset, inset + 42, 4, 72);
  }
  ctx.restore();
}

export function drawPillBadge(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  bgColor: string,
  textColor: string,
  options?: {
    fontSize?: number;
    padX?: number;
    height?: number;
    borderColor?: string;
    alignCenterX?: number;
  }
): { width: number; height: number; x: number } {
  const fontSize = options?.fontSize ?? 22;
  const padX = options?.padX ?? 24;
  const height = options?.height ?? 48;
  ctx.save();
  ctx.font = `700 ${fontSize}px "Outfit", sans-serif`;
  const cleanText = text.trim().toUpperCase();
  const textW = ctx.measureText(cleanText).width;
  const pillW = Math.min(820, textW + padX * 2);
  const drawX =
    typeof options?.alignCenterX === 'number' ? options.alignCenterX - pillW / 2 : x;

  drawRoundedRectPath(ctx, drawX, y, pillW, height, height / 2);
  ctx.fillStyle = bgColor;
  ctx.fill();
  if (options?.borderColor) {
    ctx.strokeStyle = options.borderColor;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  ctx.fillStyle = textColor;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(cleanText, drawX + padX, y + height / 2 + 1);
  ctx.restore();

  return { width: pillW, height, x: drawX };
}

export function drawElevatedCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  fill: string,
  borderColor?: string,
  shadowAlpha = 0.14
) {
  ctx.save();
  ctx.shadowColor = `rgba(15, 23, 42, ${shadowAlpha})`;
  ctx.shadowBlur = 36;
  ctx.shadowOffsetY = 14;
  drawRoundedRectPath(ctx, x, y, w, h, radius);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();

  if (borderColor) {
    ctx.save();
    drawRoundedRectPath(ctx, x, y, w, h, radius);
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }
}

export interface EditorialSceneRenderParams {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  isVertical: boolean;
  project: StudioProject;
  scene: StudioScene;
  sceneIndex: number;
  progress: number;
  palette: StudioThemePalette;
  variant: StudioEditorialStyleVariant;
  headingFontFamily: string;
  headingWeight: string;
  bodyFontFamily: string;
  media?: LoadedStudioMedia;
  beforeMedia?: LoadedStudioMedia;
  afterMedia?: LoadedStudioMedia;
  clinicProfile: Pick<ClinicProfile, 'clinicName' | 'dentistName' | 'cro' | 'phone'>;
  logoImage?: HTMLImageElement | null;
}

function drawVectorArrow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  direction: 'right' | 'down',
  color: string,
  size = 12,
  lineWidth = 3
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (direction === 'right') {
    ctx.moveTo(cx - size, cy);
    ctx.lineTo(cx + size, cy);
    ctx.moveTo(cx + size - 7, cy - 7);
    ctx.lineTo(cx + size, cy);
    ctx.lineTo(cx + size - 7, cy + 7);
  } else {
    ctx.moveTo(cx, cy - size);
    ctx.lineTo(cx, cy + size);
    ctx.moveTo(cx - 7, cy + size - 7);
    ctx.lineTo(cx, cy + size);
    ctx.lineTo(cx + 7, cy + size - 7);
  }
  ctx.stroke();
  ctx.restore();
}

export function drawSwipeCue(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  isVertical: boolean,
  sceneIndex: number,
  totalScenes: number,
  hasFullBleedMedia: boolean,
  palette: StudioThemePalette
) {
  if (totalScenes <= 1 || sceneIndex >= totalScenes - 1) return;
  const label = 'Deslize';
  ctx.save();
  ctx.font = '600 22px "Outfit", sans-serif';
  const textW = ctx.measureText(label).width;
  const pillW = textW + 64;
  const pillH = 44;
  const x = w - 68 - pillW;
  const y = isVertical ? h - 404 : h - 148;
  drawRoundedRectPath(ctx, x, y, pillW, pillH, 22);
  ctx.fillStyle = hasFullBleedMedia
    ? 'rgba(255,255,255,0.18)'
    : hexToRgba(palette.accent, palette.isDark ? 0.22 : 0.12);
  ctx.fill();
  const fg = hasFullBleedMedia ? '#FFFFFF' : palette.accent;
  ctx.fillStyle = fg;
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + 20, y + pillH / 2 + 1);
  drawVectorArrow(ctx, x + pillW - 24, y + pillH / 2, 'right', fg, 8, 2.5);
  ctx.restore();
}

/**
 * Renders the dedicated editorial Before & After clinical comparison layout (CFO-196/2019).
 * Keeps real patient photography crisp, undistorted, and side-by-side (or stacked on 9:16).
 */
export function renderBeforeAfterLayout(params: EditorialSceneRenderParams) {
  const {
    ctx,
    w,
    h,
    isVertical,
    project,
    scene,
    sceneIndex,
    palette,
    headingFontFamily,
    headingWeight,
    bodyFontFamily,
    beforeMedia,
    afterMedia,
    media,
  } = params;

  const padX = 64;
  const contentW = w - padX * 2;
  const bd = scene.blockData;
  const badgeLabel =
    scene.badgeText?.trim() ||
    (project.scenes.length > 1
      ? `CASO CLÍNICO · ${String(sceneIndex + 1).padStart(2, '0')}/${String(project.scenes.length).padStart(2, '0')}`
      : 'CASO CLÍNICO REAL');

  let cursorY = isVertical ? 225 : 96;

  // Eyebrow pill
  drawPillBadge(
    ctx,
    badgeLabel,
    padX,
    cursorY,
    hexToRgba(palette.accent, palette.isDark ? 0.24 : 0.13),
    palette.accent,
    { fontSize: 20, height: 42, padX: 22 }
  );
  cursorY += 56;

  // Crisp Headline
  const fontScale = typeof scene.fontScale === 'number' ? scene.fontScale : 1;
  const titleSize = Math.round((isVertical ? 58 : 50) * fontScale);
  ctx.fillStyle = palette.textPrimary;
  ctx.font = `${headingWeight} ${titleSize}px ${headingFontFamily}`;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  const titleLines = wrapEditorialLines(ctx, scene.title, contentW, 2);
  for (const line of titleLines) {
    ctx.fillText(line, padX, cursorY);
    cursorY += titleSize * 1.14;
  }

  if (scene.subtitle?.trim()) {
    cursorY += 8;
    const subSize = isVertical ? 30 : 27;
    ctx.fillStyle = palette.textSecondary;
    ctx.font = `400 ${subSize}px ${bodyFontFamily}`;
    const subLines = wrapEditorialLines(ctx, scene.subtitle, contentW, 2);
    for (const line of subLines) {
      ctx.fillText(line, padX, cursorY);
      cursorY += subSize * 1.32;
    }
  }

  cursorY += 22;

  // Compute comparison frames cleanly above the TCLE note & brand footer
  const footerReserve = isVertical ? 470 : 254;
  const bottomLimitY = h - footerReserve;
  const { beforeRect, afterRect, orientation } = computeBeforeAfterFrameRects(
    w,
    h,
    cursorY,
    bottomLimitY
  );

  const resolvedBefore = beforeMedia || media;
  const resolvedAfter = afterMedia;

  const drawFrame = (
    rect: RectBox,
    frameMedia: LoadedStudioMedia | undefined,
    tag: string,
    isAccentTag: boolean,
    placeholderHint: string
  ) => {
    // Card elevation & frame background
    drawElevatedCard(
      ctx,
      rect.x,
      rect.y,
      rect.w,
      rect.h,
      26,
      palette.isDark ? '#1B2028' : '#FFFFFF',
      hexToRgba(palette.textPrimary, palette.isDark ? 0.16 : 0.1),
      0.16
    );

    const inset = 10;
    const imgX = rect.x + inset;
    const imgY = rect.y + inset;
    const imgW = rect.w - inset * 2;
    const imgH = rect.h - inset * 2;

    if (frameMedia) {
      drawCoverMediaBox(ctx, frameMedia, imgX, imgY, imgW, imgH, 1.0, 50, 50, 20);
      // Very subtle bottom vignette for tag legibility without touching center teeth
      const tagScrim = ctx.createLinearGradient(0, imgY + imgH - 110, 0, imgY + imgH);
      tagScrim.addColorStop(0, 'rgba(0,0,0,0)');
      tagScrim.addColorStop(1, 'rgba(10,12,16,0.52)');
      ctx.save();
      drawRoundedRectPath(ctx, imgX, imgY, imgW, imgH, 20);
      ctx.clip();
      ctx.fillStyle = tagScrim;
      ctx.fillRect(imgX, imgY + imgH - 110, imgW, 110);
      ctx.restore();
    } else {
      // Clean photographic placeholder slot
      ctx.save();
      drawRoundedRectPath(ctx, imgX, imgY, imgW, imgH, 20);
      ctx.fillStyle = palette.isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.04)';
      ctx.fill();
      ctx.setLineDash([10, 8]);
      ctx.strokeStyle = hexToRgba(palette.accent, 0.45);
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = palette.textSecondary;
      ctx.font = `600 24px ${bodyFontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const lines = wrapEditorialLines(ctx, placeholderHint, imgW - 48, 3);
      const startY = imgY + imgH / 2 - ((lines.length - 1) * 32) / 2;
      lines.forEach((ln, idx) => {
        ctx.fillText(ln, imgX + imgW / 2, startY + idx * 32);
      });
      ctx.restore();
    }

    // Crisp minimal pill tag (ANTES / DEPOIS)
    drawPillBadge(
      ctx,
      tag,
      imgX + 18,
      imgY + imgH - 60,
      isAccentTag ? palette.accent : 'rgba(15, 23, 42, 0.78)',
      isAccentTag ? palette.accentText : '#FFFFFF',
      { fontSize: 19, height: 42, padX: 20 }
    );
  };

  drawFrame(
    beforeRect,
    resolvedBefore,
    bd?.beforeLabel?.trim() || 'ANTES',
    false,
    'Adicione a foto real de ANTES em Marca & Fotos'
  );
  drawFrame(
    afterRect,
    resolvedAfter,
    bd?.afterLabel?.trim() || 'DEPOIS',
    true,
    'Adicione a foto real de DEPOIS em Marca & Fotos'
  );

  // Center connector medallion between Antes and Depois (crisp vector arrow)
  const cx =
    orientation === 'horizontal'
      ? beforeRect.x + beforeRect.w + (afterRect.x - (beforeRect.x + beforeRect.w)) / 2
      : w / 2;
  const cy =
    orientation === 'horizontal'
      ? beforeRect.y + beforeRect.h / 2
      : beforeRect.y + beforeRect.h + (afterRect.y - (beforeRect.y + beforeRect.h)) / 2;
  ctx.save();
  ctx.shadowColor = 'rgba(15, 23, 42, 0.25)';
  ctx.shadowBlur = 18;
  ctx.beginPath();
  ctx.arc(cx, cy, 30, 0, Math.PI * 2);
  ctx.fillStyle = palette.accent;
  ctx.fill();
  ctx.strokeStyle = palette.bgPrimary;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.restore();
  drawVectorArrow(
    ctx,
    cx,
    cy,
    orientation === 'horizontal' ? 'right' : 'down',
    palette.accentText,
    11,
    3.4
  );

  // Subtle CFO-196/2019 clinical disclaimer right under the comparison frames with generous space above footer
  const noteY = afterRect.y + afterRect.h + 18;
  const tcleText =
    bd?.tcleNote?.trim() ||
    'Imagens reais autorizadas pelo paciente (TCLE · CFO-196/2019). Resultados variam conforme avaliação clínica.';
  ctx.save();
  ctx.fillStyle = palette.textSecondary;
  ctx.font = `400 18px ${bodyFontFamily}`;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  const noteLines = wrapEditorialLines(ctx, tcleText, contentW, 2);
  noteLines.forEach((ln, idx) => {
    ctx.fillText(ln, padX, noteY + idx * 23);
  });
  ctx.restore();
}

/**
 * Renders the modern editorial layout content for non-Before/After slides:
 * elevated cards, clean visual hierarchy, structured checklist rows, myth/truth cards,
 * metric spotlight, interactive question sticker, review quote, clinic showcase, and CTA.
 */
export function renderModernEditorialSceneContent(params: EditorialSceneRenderParams) {
  const {
    ctx,
    w,
    h,
    isVertical,
    project,
    scene,
    sceneIndex,
    palette,
    variant,
    headingFontFamily,
    headingWeight,
    bodyFontFamily,
    media,
    clinicProfile,
    logoImage,
  } = params;

  const isCentered = scene.textAlign === 'center';
  const hasFullBleedMedia = Boolean(
    media && scene.layout !== 'split' && scene.layout !== 'before-after'
  );
  const padX = 76;
  const contentWidth = isVertical ? w - padX * 2 - 72 : w - padX * 2;
  const fontScale = typeof scene.fontScale === 'number' ? scene.fontScale : 1;
  const bd = scene.blockData;

  // --- SPECIAL LAYOUT 1: MEDIA-FOCUS (Clinic Showcase with Floating Glass Card) ---
  if (scene.layout === 'media-focus' && media) {
    const cardW = w - 112;
    const cardX = 56;
    const cardH = isVertical ? 430 : 340;
    const cardY = isVertical ? h - 870 : h - 520;

    drawElevatedCard(
      ctx,
      cardX,
      cardY,
      cardW,
      cardH,
      30,
      palette.isDark ? 'rgba(15, 18, 24, 0.88)' : 'rgba(255, 255, 255, 0.94)',
      hexToRgba(palette.accent, 0.25),
      0.28
    );

    // Accent top bar inside card
    ctx.fillStyle = palette.accent;
    drawRoundedRectPath(ctx, cardX + 42, cardY + 34, 72, 6, 3);
    ctx.fill();

    let cy = cardY + 56;
    if (scene.badgeText?.trim()) {
      ctx.fillStyle = palette.accent;
      ctx.font = '700 21px "Outfit", sans-serif';
      ctx.textBaseline = 'top';
      ctx.fillText(scene.badgeText.trim().toUpperCase(), cardX + 42, cy);
      cy += 36;
    }

    const titleSize = Math.round(48 * fontScale);
    ctx.fillStyle = palette.textPrimary;
    ctx.font = `${headingWeight} ${titleSize}px ${headingFontFamily}`;
    ctx.textBaseline = 'top';
    const titleLines = wrapEditorialLines(ctx, scene.title, cardW - 84, 3);
    for (const ln of titleLines) {
      ctx.fillText(ln, cardX + 42, cy);
      cy += titleSize * 1.15;
    }

    if (scene.subtitle?.trim()) {
      cy += 12;
      ctx.fillStyle = palette.textSecondary;
      ctx.font = `400 28px ${bodyFontFamily}`;
      const subLines = wrapEditorialLines(ctx, scene.subtitle, cardW - 84, 3);
      for (const ln of subLines) {
        ctx.fillText(ln, cardX + 42, cy);
        cy += 38;
      }
    }

    drawSwipeCue(ctx, w, h, isVertical, sceneIndex, project.scenes.length, true, palette);
    return;
  }

  // --- SPECIAL LAYOUT 2: IG-QUESTION (Interactive Q&A Card) ---
  if (scene.layout === 'ig-question') {
    const cardW = w - 128;
    const cardX = 64;
    let cy = isVertical ? 360 : 180;

    // Eyebrow pill
    drawPillBadge(
      ctx,
      scene.badgeText?.trim() || 'DÚVIDA FREQUENTE',
      cardX,
      cy,
      hasFullBleedMedia ? 'rgba(255,255,255,0.2)' : hexToRgba(palette.accent, 0.14),
      hasFullBleedMedia ? '#FFFFFF' : palette.accent,
      { fontSize: 20, height: 42 }
    );
    cy += 68;

    // Instagram Question Sticker Box
    const stickerH = 260;
    drawElevatedCard(
      ctx,
      cardX,
      cy,
      cardW,
      stickerH,
      28,
      palette.isDark ? '#1A2029' : '#FFFFFF',
      hexToRgba(palette.accent, 0.25),
      0.22
    );
    // Colored top header of sticker
    ctx.save();
    drawRoundedRectPath(ctx, cardX, cy, cardW, 118, 28);
    ctx.fillStyle = palette.accent;
    ctx.fill();
    ctx.fillRect(cardX, cy + 90, cardW, 28);
    ctx.fillStyle = palette.accentText;
    ctx.font = `700 32px ${headingFontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const qLines = wrapEditorialLines(
      ctx,
      bd?.questionPrompt?.trim() || scene.title,
      cardW - 72,
      2
    );
    const qStartY = cy + 59 - ((qLines.length - 1) * 38) / 2;
    qLines.forEach((ln, idx) => ctx.fillText(ln, cardX + cardW / 2, qStartY + idx * 38));

    // Inner answer input bubble
    drawRoundedRectPath(ctx, cardX + 34, cy + 146, cardW - 68, 82, 18);
    ctx.fillStyle = palette.isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.05)';
    ctx.fill();
    ctx.fillStyle = palette.textSecondary;
    ctx.font = `500 26px ${bodyFontFamily}`;
    ctx.fillText(
      bd?.questionPlaceholder?.trim() || 'Escreva sua dúvida aqui...',
      cardX + cardW / 2,
      cy + 188
    );
    ctx.restore();

    cy += stickerH + 46;

    // Dentist answer / explanation below
    if (scene.subtitle?.trim()) {
      ctx.fillStyle = hasFullBleedMedia ? '#FFFFFF' : palette.textPrimary;
      ctx.font = `500 34px ${bodyFontFamily}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      const subLines = wrapEditorialLines(ctx, scene.subtitle, cardW, 5);
      for (const ln of subLines) {
        ctx.fillText(ln, cardX, cy);
        cy += 48;
      }
    }

    drawSwipeCue(
      ctx,
      w,
      h,
      isVertical,
      sceneIndex,
      project.scenes.length,
      hasFullBleedMedia,
      palette
    );
    return;
  }

  // --- SPECIAL LAYOUT 3: CTA / CTA-PROFILE (Elevated Conversion Card) ---
  if (scene.layout === 'cta' || scene.layout === 'cta-profile') {
    const cardW = w - 120;
    const cardX = 60;
    const cardY = isVertical ? 410 : 210;
    const cardH = isVertical ? 820 : 760;
    const surfaceBg = hasFullBleedMedia
      ? 'rgba(15, 18, 24, 0.86)'
      : palette.isDark
        ? 'rgba(255, 255, 255, 0.06)'
        : '#FFFFFF';

    drawElevatedCard(
      ctx,
      cardX,
      cardY,
      cardW,
      cardH,
      34,
      surfaceBg,
      hexToRgba(palette.accent, 0.28),
      0.22
    );

    const centerX = cardX + cardW / 2;
    let cy = cardY + 64;

    // Clinic avatar circle or logo medallion
    const avatarR = 54;
    ctx.save();
    ctx.beginPath();
    ctx.arc(centerX, cy + avatarR, avatarR, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 4;
    ctx.stroke();
    if (logoImage && logoImage.naturalWidth > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(centerX, cy + avatarR, avatarR - 6, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(
        logoImage,
        centerX - avatarR + 8,
        cy + 8,
        (avatarR - 8) * 2,
        (avatarR - 8) * 2
      );
      ctx.restore();
    } else {
      const initials = (clinicProfile.clinicName || 'OA')
        .split(/\s+/)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() || '')
        .join('');
      ctx.fillStyle = palette.accent;
      ctx.font = '800 36px "Outfit", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(initials || 'OD', centerX, cy + avatarR + 2);
    }
    ctx.restore();
    cy += avatarR * 2 + 26;

    // Eyebrow pill
    drawPillBadge(
      ctx,
      scene.badgeText?.trim() || 'AGENDE SUA AVALIAÇÃO',
      cardX,
      cy,
      hexToRgba(palette.accent, palette.isDark || hasFullBleedMedia ? 0.26 : 0.13),
      hasFullBleedMedia ? '#FFFFFF' : palette.accent,
      { fontSize: 20, height: 42, alignCenterX: centerX }
    );
    cy += 64;

    // Centered Title
    const fgMain = hasFullBleedMedia ? '#FFFFFF' : palette.textPrimary;
    const fgSub = hasFullBleedMedia ? 'rgba(255,255,255,0.86)' : palette.textSecondary;
    const titleSize = Math.round(56 * fontScale);
    ctx.fillStyle = fgMain;
    ctx.font = `${headingWeight} ${titleSize}px ${headingFontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const titleLines = wrapEditorialLines(ctx, scene.title, cardW - 96, 3);
    for (const ln of titleLines) {
      ctx.fillText(ln, centerX, cy);
      cy += titleSize * 1.15;
    }

    if (scene.subtitle?.trim()) {
      cy += 18;
      ctx.fillStyle = fgSub;
      ctx.font = `400 30px ${bodyFontFamily}`;
      const subLines = wrapEditorialLines(ctx, scene.subtitle, cardW - 108, 3);
      for (const ln of subLines) {
        ctx.fillText(ln, centerX, cy);
        cy += 42;
      }
    }

    // Prominent CTA Button Pill
    const ctaText =
      bd?.ctaLabel?.trim() ||
      (clinicProfile.phone?.trim()
        ? `Agendar avaliação  ·  ${clinicProfile.phone.trim()}`
        : 'Agendar avaliação pelo WhatsApp');
    const ctaY = Math.min(cardY + cardH - 138, cy + 36);
    ctx.save();
    ctx.font = '700 28px "Outfit", sans-serif';
    const textW = ctx.measureText(ctaText).width;
    const btnW = Math.min(cardW - 84, textW + 116);
    const btnH = 82;
    const btnX = centerX - btnW / 2;
    ctx.shadowColor = hexToRgba(palette.accent, 0.36);
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    drawRoundedRectPath(ctx, btnX, ctaY, btnW, btnH, 41);
    ctx.fillStyle = palette.accent;
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = palette.accentText;
    ctx.font = '700 28px "Outfit", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(ctaText, btnX + 38, ctaY + btnH / 2 + 1);
    drawVectorArrow(ctx, btnX + btnW - 40, ctaY + btnH / 2, 'right', palette.accentText, 10, 3);
    return;
  }

  // --- STANDARD + ENHANCED EDITORIAL LAYOUTS ---
  const fgPrimary = hasFullBleedMedia ? '#FFFFFF' : palette.textPrimary;
  const fgSecondary = hasFullBleedMedia ? 'rgba(255,255,255,0.88)' : palette.textSecondary;

  // Optional elevated container card for non-media educational/quote/checklist slides in minimal-card variant
  const shouldUseSurfaceCard =
    !hasFullBleedMedia &&
    scene.layout !== 'split' &&
    (variant === 'minimal-card' || scene.layout === 'quote' || scene.layout === 'review-quote');

  let innerPadX = padX;
  let innerWidth = contentWidth;
  let blockY = isVertical ? 450 : 210;

  if (scene.layout === 'hook') blockY = isVertical ? 520 : 290;
  if (scene.layout === 'split') blockY = isVertical ? 990 : 690;
  if (scene.layout === 'educational') blockY = isVertical ? 380 : 190;
  if (scene.layout === 'quote' || scene.layout === 'review-quote') blockY = isVertical ? 460 : 240;
  if (scene.layout === 'myth-truth' || scene.layout === 'checklist') blockY = isVertical ? 320 : 165;
  if (scene.layout === 'metric-stat') blockY = isVertical ? 410 : 215;

  if (shouldUseSurfaceCard) {
    const cardX = 56;
    const cardW = w - 112;
    const cardY = isVertical ? 260 : 138;
    const cardH = isVertical ? h - 710 : h - 335;
    drawElevatedCard(
      ctx,
      cardX,
      cardY,
      cardW,
      cardH,
      32,
      palette.isDark ? 'rgba(255,255,255,0.06)' : '#FFFFFF',
      hexToRgba(palette.textPrimary, palette.isDark ? 0.14 : 0.08),
      0.14
    );
    // Subtle left editorial bar on quote cards or top accent strip on minimal-card
    ctx.fillStyle = palette.accent;
    if (scene.layout === 'quote' || scene.layout === 'review-quote') {
      drawRoundedRectPath(ctx, cardX + 36, cardY + 52, 8, cardH - 104, 4);
      ctx.fill();
      innerPadX = cardX + 76;
      innerWidth = cardW - 120;
    } else {
      drawRoundedRectPath(ctx, cardX + 48, cardY + 38, 84, 7, 4);
      ctx.fill();
      innerPadX = cardX + 48;
      innerWidth = cardW - 96;
    }
    blockY = cardY + 74;
  }

  const alignAnchorX = isCentered ? innerPadX + innerWidth / 2 : innerPadX;

  // 1. Pill Badge / Eyebrow
  const kickerParts: string[] = [];
  if (scene.badgeText?.trim()) kickerParts.push(scene.badgeText.trim());
  if (project.scenes.length > 1) {
    kickerParts.push(
      `${String(sceneIndex + 1).padStart(2, '0')} / ${String(project.scenes.length).padStart(2, '0')}`
    );
  }
  if (kickerParts.length > 0) {
    drawPillBadge(
      ctx,
      kickerParts.join('  ·  '),
      innerPadX,
      blockY,
      hasFullBleedMedia
        ? 'rgba(255,255,255,0.18)'
        : hexToRgba(palette.accent, palette.isDark ? 0.24 : 0.13),
      hasFullBleedMedia ? '#FFFFFF' : palette.accent,
      {
        fontSize: 21,
        height: 44,
        padX: 22,
        borderColor: hasFullBleedMedia ? 'rgba(255,255,255,0.3)' : undefined,
        alignCenterX: isCentered ? alignAnchorX : undefined,
      }
    );
    blockY += 68;
  }

  // 2. Oversized Editorial Quotation Mark for Quote / Review-Quote
  if (scene.layout === 'quote' || scene.layout === 'review-quote') {
    ctx.save();
    ctx.fillStyle = hasFullBleedMedia ? 'rgba(255,255,255,0.38)' : hexToRgba(palette.accent, 0.36);
    ctx.font = '700 132px "Source Serif 4", Georgia, serif';
    ctx.textBaseline = 'top';
    ctx.textAlign = isCentered ? 'center' : 'left';
    ctx.fillText('“', isCentered ? alignAnchorX : innerPadX - 8, blockY - 34);
    ctx.restore();
    blockY += 58;
  }

  // 3. Metric Stat Spotlight (renders ABOVE or with title for dramatic hierarchy)
  if (scene.layout === 'metric-stat' && (bd?.statValue || bd?.statLabel)) {
    const statW = innerWidth;
    const statH = 210;
    drawElevatedCard(
      ctx,
      innerPadX,
      blockY,
      statW,
      statH,
      26,
      hasFullBleedMedia
        ? 'rgba(15,18,24,0.72)'
        : hexToRgba(palette.accent, palette.isDark ? 0.16 : 0.09),
      hexToRgba(palette.accent, 0.35),
      0.1
    );
    ctx.save();
    ctx.fillStyle = hasFullBleedMedia ? '#FFFFFF' : palette.accent;
    ctx.font = '800 96px "Outfit", sans-serif';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText(bd?.statValue || '', innerPadX + 36, blockY + 26);
    if (bd?.statLabel) {
      ctx.fillStyle = fgPrimary;
      ctx.font = `500 28px ${bodyFontFamily}`;
      wrapEditorialLines(ctx, bd.statLabel, statW - 72, 2).forEach((ln, idx) => {
        ctx.fillText(ln, innerPadX + 36, blockY + 132 + idx * 34);
      });
    }
    ctx.restore();
    blockY += statH + 34;
  }

  // 4. Main Headline
  const baseTitleSize =
    scene.layout === 'hook'
      ? 74
      : scene.layout === 'split'
        ? 54
        : scene.layout === 'checklist' || scene.layout === 'myth-truth'
          ? 52
          : 64;
  const titleSize = Math.round(baseTitleSize * fontScale);
  ctx.fillStyle = fgPrimary;
  ctx.font =
    scene.layout === 'quote' || scene.layout === 'review-quote'
      ? `600 ${titleSize}px "Source Serif 4", Georgia, serif`
      : `${headingWeight} ${titleSize}px ${headingFontFamily}`;
  ctx.textBaseline = 'top';
  ctx.textAlign = isCentered ? 'center' : 'left';
  const headlineSource =
    scene.layout === 'review-quote' && bd?.reviewQuote?.trim()
      ? bd.reviewQuote.trim()
      : scene.title;
  const titleLines = wrapEditorialLines(ctx, headlineSource, innerWidth, 4);
  const titleLineHeight = titleSize * 1.14;
  for (const line of titleLines) {
    ctx.fillText(line, alignAnchorX, blockY);
    blockY += titleLineHeight;
  }

  // Accent editorial rule
  blockY += 18;
  ctx.fillStyle = hasFullBleedMedia ? '#FFFFFF' : palette.accent;
  const ruleW = 92;
  drawRoundedRectPath(
    ctx,
    isCentered ? alignAnchorX - ruleW / 2 : innerPadX,
    blockY,
    ruleW,
    6,
    3
  );
  ctx.fill();
  blockY += 32;

  // 5. Subtitle / Body Copy (or Review Author)
  const bodyCopy =
    scene.layout === 'review-quote' && bd?.reviewAuthor?.trim()
      ? `— ${bd.reviewAuthor.trim()}`
      : scene.subtitle;
  if (bodyCopy?.trim()) {
    const subSize = scene.layout === 'split' ? 30 : 34;
    ctx.fillStyle = fgSecondary;
    ctx.font = `${scene.layout === 'review-quote' ? '600' : '400'} ${subSize}px ${bodyFontFamily}`;
    ctx.textAlign = isCentered ? 'center' : 'left';
    const subLines = wrapEditorialLines(
      ctx,
      bodyCopy,
      innerWidth,
      scene.layout === 'split' || scene.layout === 'checklist' || scene.layout === 'myth-truth'
        ? 3
        : 5
    );
    const subLineHeight = subSize * 1.4;
    for (const line of subLines) {
      ctx.fillText(line, alignAnchorX, blockY);
      blockY += subLineHeight;
    }
    blockY += 28;
  }
  ctx.textAlign = 'left';

  // 6. Structured Content Blocks (Myth vs Truth / Checklist Cards)
  if (scene.layout === 'myth-truth' && (bd?.myth || bd?.truth)) {
    const stackVertically = isVertical || innerWidth < 760;
    const cardGap = 22;
    const cardW = stackVertically ? innerWidth : (innerWidth - cardGap) / 2;
    const cardH = stackVertically ? 220 : 410;

    // MITO Card
    drawElevatedCard(
      ctx,
      innerPadX,
      blockY,
      cardW,
      cardH,
      24,
      hasFullBleedMedia
        ? 'rgba(24, 16, 20, 0.84)'
        : palette.isDark
          ? 'rgba(225, 29, 72, 0.14)'
          : '#FFF1F2',
      'rgba(225, 29, 72, 0.35)',
      0.1
    );
    drawPillBadge(ctx, '✕  MITO', innerPadX + 24, blockY + 24, '#E11D48', '#FFFFFF', {
      fontSize: 18,
      height: 38,
      padX: 18,
    });
    ctx.fillStyle = hasFullBleedMedia ? '#FFFFFF' : palette.textPrimary;
    ctx.font = `500 26px ${bodyFontFamily}`;
    ctx.textBaseline = 'top';
    wrapEditorialLines(ctx, bd?.myth || '', cardW - 48, stackVertically ? 3 : 6).forEach(
      (ln, idx) => {
        ctx.fillText(ln, innerPadX + 24, blockY + 78 + idx * 34);
      }
    );

    // VERDADE Card
    const truthX = stackVertically ? innerPadX : innerPadX + cardW + cardGap;
    const truthY = stackVertically ? blockY + cardH + cardGap : blockY;
    drawElevatedCard(
      ctx,
      truthX,
      truthY,
      cardW,
      cardH,
      24,
      hasFullBleedMedia
        ? 'rgba(12, 24, 20, 0.84)'
        : palette.isDark
          ? hexToRgba(palette.accent, 0.18)
          : hexToRgba(palette.accent, 0.08),
      hexToRgba(palette.accent, 0.45),
      0.1
    );
    drawPillBadge(ctx, '✓  VERDADE', truthX + 24, truthY + 24, palette.accent, palette.accentText, {
      fontSize: 18,
      height: 38,
      padX: 18,
    });
    ctx.fillStyle = hasFullBleedMedia ? '#FFFFFF' : palette.textPrimary;
    ctx.font = `500 26px ${bodyFontFamily}`;
    wrapEditorialLines(ctx, bd?.truth || '', cardW - 48, stackVertically ? 3 : 6).forEach(
      (ln, idx) => {
        ctx.fillText(ln, truthX + 24, truthY + 78 + idx * 34);
      }
    );
    blockY = truthY + cardH + 24;
  } else if (scene.layout === 'checklist' && bd?.checklistItems?.length) {
    const items = bd.checklistItems.slice(0, 4);
    for (let idx = 0; idx < items.length; idx++) {
      const itemText = items[idx];
      ctx.font = `500 26px ${bodyFontFamily}`;
      const wrapped = wrapEditorialLines(ctx, itemText, innerWidth - 110, 2);
      const rowH = Math.max(76, wrapped.length * 34 + 34);

      drawElevatedCard(
        ctx,
        innerPadX,
        blockY,
        innerWidth,
        rowH,
        20,
        hasFullBleedMedia
          ? 'rgba(15, 18, 24, 0.78)'
          : palette.isDark
            ? 'rgba(255,255,255,0.08)'
            : palette.bgSecondary,
        hexToRgba(palette.accent, 0.24),
        0.08
      );

      // Accent numbered circle
      const circleX = innerPadX + 42;
      const circleY = blockY + rowH / 2;
      ctx.beginPath();
      ctx.arc(circleX, circleY, 22, 0, Math.PI * 2);
      ctx.fillStyle = palette.accent;
      ctx.fill();
      ctx.fillStyle = palette.accentText;
      ctx.font = '700 22px "Outfit", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(idx + 1), circleX, circleY + 1);

      ctx.fillStyle = fgPrimary;
      ctx.font = `500 26px ${bodyFontFamily}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const textStartY = circleY - ((wrapped.length - 1) * 34) / 2;
      wrapped.forEach((ln, li) => {
        ctx.fillText(ln, innerPadX + 82, textStartY + li * 34);
      });

      blockY += rowH + 16;
    }
  }

  // 7. Dynamic Reels Caption Strip (when caption exists)
  if (scene.caption?.trim()) {
    ctx.font = '600 28px "Outfit", sans-serif';
    const captionLines = wrapEditorialLines(ctx, scene.caption, innerWidth - 48, 2);
    if (captionLines.length > 0) {
      const boxH = captionLines.length * 38 + 30;
      const maxBottomY = isVertical ? h - 540 : h - 275;
      const boxY = Math.min(maxBottomY, Math.max(blockY + 14, maxBottomY - 24));
      const maxLineW = Math.max(...captionLines.map((l) => ctx.measureText(l).width));
      const boxW = Math.min(innerWidth, maxLineW + 52);

      drawRoundedRectPath(ctx, innerPadX, boxY, boxW, boxH, 16);
      ctx.fillStyle = hasFullBleedMedia
        ? 'rgba(15, 18, 24, 0.8)'
        : hexToRgba(palette.textPrimary, palette.isDark ? 0.12 : 0.06);
      ctx.fill();

      ctx.fillStyle = hasFullBleedMedia ? '#FFFFFF' : palette.textPrimary;
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      captionLines.forEach((line, idx) => {
        ctx.fillText(line, innerPadX + 26, boxY + 15 + idx * 38);
      });
    }
  }

  // 8. Carousel Swipe Cue on multi-slide posts
  drawSwipeCue(
    ctx,
    w,
    h,
    isVertical,
    sceneIndex,
    project.scenes.length,
    hasFullBleedMedia,
    palette
  );
}
