import { ClinicProfile } from '../../../../hooks/useClinicProfile';
import {
  StudioBrandKit,
  StudioMediaAsset,
  StudioProject,
  StudioSubtitleStyle,
  StudioVideoEditProject,
  StudioVideoFilter,
} from '../../../../types/marketingStudio';
import {
  getFormatConfig,
  getSceneStartTime,
  getTotalDurationSeconds,
  STUDIO_FONT_PAIRINGS,
  STUDIO_SURFACE_STYLES,
  STUDIO_THEMES,
} from '../../../../utils/marketingStudioUtils';
import {
  getClipEditedDuration,
  getEditedVideoDuration,
} from '../../../../utils/studioVideoEditorUtils';

export interface HyperframesBuildOptions {
  project: StudioProject;
  clinicProfile: Pick<ClinicProfile, 'clinicName' | 'dentistName' | 'cro' | 'phone'>;
  brandKit?: StudioBrandKit | null;
  assets: StudioMediaAsset[];
  logoUrl?: string | null;
  showSafeZones?: boolean;
  /** When set on Post/Carousel, pins preview to that slide cleanly */
  pinnedSceneIndex?: number | null;
  /** Optional local/blob URL for pre-recorded video in video_edit mode */
  sourceVideoUrl?: string | null;
  /** Optional override for voiceover audio URL */
  voiceoverUrl?: string | null;
}

export interface HyperframesBuildResult {
  html: string;
  durationSec: number;
  width: number;
  height: number;
  layoutWarnings: string[];
}

export function escapeHtml(input: unknown): string {
  const str = typeof input === 'string' ? input : String(input ?? '');
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeHyperframesMediaUrl(raw?: string | null): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('data:audio/') ||
    trimmed.startsWith('data:video/')
  ) {
    return trimmed;
  }
  return '';
}

function getFontStack(fontStyle?: string, fontPairingId?: string): string {
  if (fontPairingId) {
    const pair = STUDIO_FONT_PAIRINGS.find((p) => p.id === fontPairingId);
    if (pair) return pair.headingCss;
  }
  switch (fontStyle) {
    case 'editorial-serif':
      return "'Source Serif 4', Georgia, serif";
    case 'bold-condensed':
      return "'Outfit', 'Inter', system-ui, sans-serif";
    case 'modern-sans':
    default:
      return "'Inter', system-ui, -apple-system, sans-serif";
  }
}

function getBodyFontStack(bodyFont?: string, fontPairingId?: string): string {
  if (fontPairingId) {
    const pair = STUDIO_FONT_PAIRINGS.find((p) => p.id === fontPairingId);
    if (pair) return pair.bodyCss;
  }
  switch (bodyFont) {
    case 'outfit':
      return "'Outfit', 'Inter', sans-serif";
    case 'serif':
      return "'Source Serif 4', Georgia, serif";
    case 'inter':
    default:
      return "'Inter', system-ui, sans-serif";
  }
}

const GOOGLE_FONTS_IMPORT =
  "https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@600;700&family=DM+Sans:wght@400;500;700&family=Inter:wght@400;500;600;700;800&family=Montserrat:wght@600;700;800&family=Outfit:wght@600;700;800&family=Playfair+Display:wght@600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&family=Source+Serif+4:wght@600;700&display=swap";

function getCssFilter(filter: StudioVideoFilter): string {
  switch (filter) {
    case 'warm-clinic':
      return 'sepia(0.14) saturate(1.12) brightness(1.03)';
    case 'crisp-bright':
      return 'contrast(1.08) brightness(1.07) saturate(1.05)';
    case 'editorial-contrast':
      return 'contrast(1.18) saturate(0.88) brightness(0.98)';
    case 'none':
    default:
      return 'none';
  }
}

function getSubtitleStyleCss(style: StudioSubtitleStyle, accent: string): string {
  if (style === 'classic-bar') {
    return `background: rgba(15, 17, 21, 0.86); color: #ffffff; padding: 14px 26px; border-radius: 14px; border: 1px solid rgba(255,255,255,0.14);`;
  }
  if (style === 'minimal-editorial') {
    return `background: rgba(250, 248, 244, 0.94); color: #161618; padding: 14px 26px; border-radius: 14px; box-shadow: 0 12px 30px rgba(0,0,0,0.22);`;
  }
  if (style === 'bold-outline') {
    return `background: transparent; color: #ffffff; text-shadow: 0 3px 14px rgba(0,0,0,0.95), 0 0 4px rgba(0,0,0,0.9); font-weight: 800;`;
  }
  return `background: rgba(15, 17, 21, 0.88); color: #ffffff; padding: 16px 28px; border-radius: 18px; border-left: 5px solid ${accent};`;
}

function resolvePalette(project: StudioProject, brandKit?: StudioBrandKit | null) {
  const custom = project.customStyle?.palette;
  const surfaceStyle =
    project.customStyle?.surfaceStyle || brandKit?.surfaceStyle || 'editorial-clean';
  const surfaceMeta =
    STUDIO_SURFACE_STYLES.find((s) => s.id === surfaceStyle) ||
    STUDIO_SURFACE_STYLES[0];
  const fontPairing = project.customStyle?.fontPairing || brandKit?.fontPairing;

  if (custom) {
    return {
      bgPrimary: custom.bgPrimary,
      bgSecondary: custom.bgSecondary,
      textPrimary: custom.textPrimary,
      textSecondary: custom.textSecondary,
      accent: custom.accent,
      accentText: custom.accentText,
      isDark: custom.isDark,
      headingFont: project.customStyle?.fontStyle || brandKit?.headingFont || 'modern-sans',
      bodyFont: project.customStyle?.bodyFont || brandKit?.bodyFont || 'inter',
      fontPairing,
      surfaceStyle,
      surfaceRadiusPx: surfaceMeta.radiusPx,
    };
  }
  if (brandKit?.enabled) {
    return {
      bgPrimary: brandKit.palette.background,
      bgSecondary: brandKit.palette.secondary,
      textPrimary: brandKit.palette.text,
      textSecondary: brandKit.palette.isDark ? '#CBD5E1' : '#57534E',
      accent: brandKit.palette.primary,
      accentText: '#FFFFFF',
      isDark: brandKit.palette.isDark,
      headingFont: brandKit.headingFont,
      bodyFont: brandKit.bodyFont,
      fontPairing,
      surfaceStyle,
      surfaceRadiusPx: surfaceMeta.radiusPx,
    };
  }
  const pal = STUDIO_THEMES[project.theme] || STUDIO_THEMES['editorial-warm'];
  return {
    bgPrimary: pal.bgPrimary,
    bgSecondary: pal.bgSecondary,
    textPrimary: pal.textPrimary,
    textSecondary: pal.textSecondary,
    accent: pal.accent,
    accentText: pal.accentText,
    isDark: pal.isDark,
    headingFont: 'modern-sans',
    bodyFont: 'inter',
    fontPairing: undefined,
    surfaceStyle: 'editorial-clean' as const,
    surfaceRadiusPx: 14,
  };
}

function buildFooterHtml(
  project: StudioProject,
  clinicProfile: Pick<ClinicProfile, 'clinicName' | 'dentistName' | 'cro' | 'phone'>,
  logoUrl: string,
  textColor: string,
  accentColor: string,
  bottomOffsetPx = 44
): string {
  const { brandOverlay } = project;
  const parts: string[] = [];
  if (brandOverlay.showClinicName && clinicProfile.clinicName) {
    parts.push(escapeHtml(clinicProfile.clinicName));
  }
  if (brandOverlay.showCro && clinicProfile.cro) {
    parts.push(escapeHtml(`CRO ${clinicProfile.cro}`));
  }
  if (brandOverlay.showPhone && clinicProfile.phone) {
    parts.push(escapeHtml(clinicProfile.phone));
  }

  if (parts.length === 0 && !(brandOverlay.showLogo && logoUrl)) {
    return '';
  }

  const positionStyle =
    brandOverlay.position === 'top'
      ? 'top: 44px; bottom: auto;'
      : `bottom: ${bottomOffsetPx}px; top: auto;`;

  return `<div class="hf-brand-bar" style="${positionStyle} color: ${textColor};">
    ${
      brandOverlay.showLogo && logoUrl
        ? `<img class="hf-logo" src="${escapeHtml(logoUrl)}" alt="Logo" />`
        : `<span class="hf-brand-dot" style="background:${accentColor};"></span>`
    }
    <span class="hf-brand-text">${parts.join(' · ')}</span>
  </div>`;
}

function buildVideoEditHtml(
  options: HyperframesBuildOptions,
  videoEdit: StudioVideoEditProject,
  palette: ReturnType<typeof resolvePalette>,
  logoUrl: string
): HyperframesBuildResult {
  const layoutWarnings: string[] = [];
  const dims =
    videoEdit.aspectRatio === '4:5'
      ? { width: 1080, height: 1350 }
      : videoEdit.aspectRatio === '1:1'
        ? { width: 1080, height: 1080 }
        : { width: 1080, height: 1920 };

  const durationSec = Math.max(0.5, getEditedVideoDuration(videoEdit.clips));
  const safeVideoUrl = sanitizeHyperframesMediaUrl(options.sourceVideoUrl);
  const safeVoUrl = sanitizeHyperframesMediaUrl(
    options.voiceoverUrl || options.project.voiceoverUrl
  );

  if (videoEdit.overlayTitle.length > 52) {
    layoutWarnings.push(
      'Título de gancho muito longo para o formato vertical — considere encurtar para até 5 palavras.'
    );
  }

  // Build clip timeline segments
  let cursor = 0;
  const clipSegments = videoEdit.clips.map((clip, idx) => {
    const dur = getClipEditedDuration(clip);
    const start = cursor;
    cursor += dur;
    return {
      index: idx,
      id: clip.id,
      label: clip.label,
      start: Number(start.toFixed(3)),
      duration: Number(dur.toFixed(3)),
      sourceStartSec: clip.sourceStartSec,
      sourceEndSec: clip.sourceEndSec,
      speed: clip.speed || 1,
      zoom: clip.zoom || 1,
      transition: clip.transition,
      muted: Boolean(clip.muted),
    };
  });

  const subtitleNodesHtml = videoEdit.subtitles
    .map((cue, idx) => {
      const dur = Math.max(0.3, cue.endSec - cue.startSec);
      const rawWords = cue.text.split(/\s+/).filter(Boolean);
      const hlNorm = (cue.highlightWord || '').toLowerCase();
      const wordsHtml = rawWords
        .map((w) => {
          const clean = w.toLowerCase().replace(/[^a-zà-ÿ0-9]/gi, '');
          if (hlNorm && clean === hlNorm) {
            return `<span style="color:${palette.accent}; font-weight:800;">${escapeHtml(w)}</span>`;
          }
          return escapeHtml(w);
        })
        .join(' ');
      return `<div class="hf-sub-cue" data-track-index="2" data-start="${cue.startSec.toFixed(
        3
      )}" data-duration="${dur.toFixed(3)}" data-cue-index="${idx}">${wordsHtml}</div>`;
    })
    .join('\n');

  const safeZoneOverlay = options.showSafeZones
    ? `<div class="hf-safezone">
        <div class="hf-safezone-top">Área segura superior (Reels/TikTok)</div>
        <div class="hf-safezone-bottom">Área protegida · botões e legenda do app</div>
      </div>`
    : '';

  const subtitlePosStyle =
    videoEdit.captionPosition === 'top'
      ? 'top: 260px; bottom: auto;'
      : videoEdit.captionPosition === 'center'
        ? 'top: 50%; transform: translateY(-50%); bottom: auto;'
        : 'bottom: 320px; top: auto;';

  const footerHtml = videoEdit.showBrandFooter
    ? buildFooterHtml(
        options.project,
        options.clinicProfile,
        logoUrl,
        '#FFFFFF',
        palette.accent,
        dims.height > dims.width ? 262 : 64
      )
    : '';

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(videoEdit.title || options.project.title)}</title>
<style>
  @import url('${GOOGLE_FONTS_IMPORT}');
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: ${dims.width}px; height: ${dims.height}px; overflow: hidden; background: #0f1216; font-family: ${getBodyFontStack(palette.bodyFont, palette.fontPairing)}; }
  .hf-stage { position: relative; width: ${dims.width}px; height: ${dims.height}px; overflow: hidden; background: #101418; }
  .hf-video-layer { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; filter: ${getCssFilter(videoEdit.filter)}; transform-origin: center center; transition: opacity 0.18s ease; }
  .hf-demo-backdrop { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; background: linear-gradient(155deg, ${palette.bgPrimary}, ${palette.bgSecondary}); color: ${palette.textPrimary}; text-align: center; padding: 80px; }
  .hf-scrim { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(10,12,16,0.45) 0%, rgba(10,12,16,0.05) 35%, rgba(10,12,16,0.12) 65%, rgba(10,12,16,0.72) 100%); pointer-events: none; }
  .hf-hook-title { position: absolute; top: 120px; left: 72px; right: 72px; text-align: center; font-family: ${getFontStack(palette.headingFont)}; font-size: 56px; line-height: 1.15; font-weight: 800; color: #FFFFFF; text-shadow: 0 4px 20px rgba(0,0,0,0.6); }
  .hf-sub-wrap { position: absolute; left: 68px; right: 68px; display: flex; justify-content: center; pointer-events: none; ${subtitlePosStyle} }
  .hf-sub-cue { display: none; max-width: 920px; text-align: center; font-size: 42px; line-height: 1.28; font-weight: 700; ${getSubtitleStyleCss(videoEdit.captionStyle, palette.accent)} }
  .hf-sub-cue.is-active { display: inline-block; }
  .hf-brand-bar { position: absolute; left: 56px; right: 56px; display: flex; align-items: center; justify-content: center; gap: 16px; font-size: 26px; font-weight: 600; text-shadow: 0 2px 10px rgba(0,0,0,0.65); }
  .hf-logo { height: 52px; width: auto; max-width: 160px; object-fit: contain; border-radius: 10px; }
  .hf-brand-dot { width: 12px; height: 12px; border-radius: 999px; display: inline-block; }
  .hf-safezone { position: absolute; inset: 0; pointer-events: none; border-top: ${getSafeZoneInsets(true, dims.width, dims.height).top}px solid rgba(245,158,11,0.16); border-bottom: ${getSafeZoneInsets(true, dims.width, dims.height).bottom}px solid rgba(245,158,11,0.16); border-right: 120px solid rgba(245,158,11,0.1); }
  .hf-safezone-top, .hf-safezone-bottom { position: fixed; left: 24px; color: #fbbf24; font-size: 22px; font-weight: 700; background: rgba(0,0,0,0.65); padding: 6px 14px; border-radius: 8px; }
  .hf-safezone-top { top: 24px; }
  .hf-safezone-bottom { bottom: 24px; }
</style>
</head>
<body>
<div class="hf-stage" data-composition-id="${escapeHtml(options.project.id)}" data-duration="${durationSec.toFixed(3)}" data-width="${dims.width}" data-height="${dims.height}">
  ${
    safeVideoUrl
      ? `<video id="hf-main-video" class="hf-video-layer" src="${escapeHtml(safeVideoUrl)}" playsinline preload="auto"></video>`
      : `<div class="hf-demo-backdrop">
          <div style="font-size:24px;font-weight:700;color:${palette.accent};margin-bottom:20px;letter-spacing:0.08em;text-transform:uppercase;">HyperFrames Studio · Prévia</div>
          <div style="font-family:${getFontStack(palette.headingFont)};font-size:62px;font-weight:800;line-height:1.15;">${escapeHtml(videoEdit.title)}</div>
          <div id="hf-demo-clip-label" style="margin-top:26px;font-size:30px;opacity:0.8;"></div>
        </div>`
  }
  <div class="hf-scrim"></div>
  ${
    videoEdit.overlayTitle?.trim()
      ? `<div class="hf-hook-title" data-track-index="1" data-start="0" data-duration="${Math.min(4.5, durationSec).toFixed(2)}">${escapeHtml(videoEdit.overlayTitle)}</div>`
      : ''
  }
  <div class="hf-sub-wrap">${subtitleNodesHtml}</div>
  ${footerHtml}
  ${safeZoneOverlay}
  ${safeVoUrl ? `<audio id="hf-voiceover" src="${escapeHtml(safeVoUrl)}" preload="auto"></audio>` : ''}
</div>
<script>
(function(){
  var clips = ${JSON.stringify(clipSegments)};
  var video = document.getElementById('hf-main-video');
  var vo = document.getElementById('hf-voiceover');
  var demoClipLabel = document.getElementById('hf-demo-clip-label');
  var cues = Array.prototype.slice.call(document.querySelectorAll('.hf-sub-cue'));
  var origVol = ${typeof options.project.originalAudioVolume === 'number' ? options.project.originalAudioVolume : 1};
  var voVol = ${typeof options.project.voiceoverVolume === 'number' ? options.project.voiceoverVolume : 1};
  var isPlaying = false;

  function findClipAt(t) {
    for (var i = 0; i < clips.length; i++) {
      var c = clips[i];
      if (t >= c.start && t <= c.start + c.duration + 0.001) return c;
    }
    return clips[clips.length - 1] || null;
  }

  window.__hfSeek = function(timeSec) {
    var t = Math.max(0, Number(timeSec) || 0);
    window.__hfCurrentTime = t;
    var active = findClipAt(t);
    if (active) {
      var local = Math.max(0, t - active.start);
      var srcTime = active.sourceStartSec + local * (active.speed || 1);
      if (video) {
        video.style.transform = 'scale(' + (active.zoom || 1) + ')';
        video.muted = Boolean(active.muted) || origVol <= 0.01;
        video.volume = Math.max(0, Math.min(1, origVol));
        try { video.playbackRate = Math.min(2, Math.max(0.5, active.speed || 1)); } catch(e){}
        if (Math.abs((video.currentTime || 0) - srcTime) > (isPlaying ? 0.25 : 0.05)) {
          try { video.currentTime = srcTime; } catch(e){}
        }
      }
      if (demoClipLabel) {
        demoClipLabel.textContent = active.label + ' (' + active.start.toFixed(1) + 's)';
      }
    }
    if (vo && Math.abs((vo.currentTime || 0) - t) > (isPlaying ? 0.25 : 0.05)) {
      try { vo.currentTime = t; } catch(e){}
      vo.volume = Math.max(0, Math.min(1, voVol));
    }
    for (var j = 0; j < cues.length; j++) {
      var el = cues[j];
      var cs = parseFloat(el.getAttribute('data-start') || '0');
      var cd = parseFloat(el.getAttribute('data-duration') || '0');
      if (t >= cs && t <= cs + cd) {
        el.classList.add('is-active');
      } else {
        el.classList.remove('is-active');
      }
    }
  };

  window.__hfSetPlaying = function(playing, timeSec) {
    isPlaying = Boolean(playing);
    window.__hfSeek(timeSec);
    if (video) {
      if (isPlaying && video.paused) { video.play().catch(function(){}); }
      else if (!isPlaying && !video.paused) { video.pause(); }
    }
    if (vo) {
      if (isPlaying && vo.paused) { vo.play().catch(function(){}); }
      else if (!isPlaying && !vo.paused) { vo.pause(); }
    }
  };

  window.addEventListener('message', function(ev) {
    var d = ev && ev.data;
    if (!d || typeof d !== 'object') return;
    if (d.type === 'hf:seek') window.__hfSeek(d.timeSec);
    if (d.type === 'hf:play') window.__hfSetPlaying(d.playing, d.timeSec);
    if (d.type === 'hf:volume') {
      if (typeof d.original === 'number') origVol = d.original;
      if (typeof d.voiceover === 'number') voVol = d.voiceover;
      if (video) { video.volume = origVol; video.muted = origVol <= 0.01; }
      if (vo) { vo.volume = voVol; }
    }
  });

  try {
    window.__timelines = window.__timelines || {};
    window.__timelines[${JSON.stringify(options.project.id)}] = {
      time: function(t) { window.__hfSeek(t); },
      duration: function() { return ${durationSec.toFixed(3)}; },
      pause: function() { window.__hfSetPlaying(false, window.__hfCurrentTime || 0); },
      play: function() { window.__hfSetPlaying(true, window.__hfCurrentTime || 0); }
    };
  } catch (e) {}
  window.__hfSeek(0);
})();
</script>
</body>
</html>`;

  return {
    html,
    durationSec,
    width: dims.width,
    height: dims.height,
    layoutWarnings,
  };
}

const ALLOWED_GSAP_SCRIPT_PREFIXES = [
  'https://cdnjs.cloudflare.com/ajax/libs/gsap/',
  'https://cdn.jsdelivr.net/npm/gsap',
  'https://unpkg.com/gsap',
];

const GSAP_CDN_URL =
  'https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js';

/** Única definição de safe zone (Instagram/Reels) usada por todos os builders. */
export const HF_SAFE_ZONES = {
  videoPortrait: { top: 180, bottom: 260 },
  videoLandscape: { top: 72, bottom: 96 },
  post: { top: 64, bottom: 180 },
} as const;

export function getSafeZoneInsets(isVideo: boolean, width: number, height: number) {
  if (!isVideo) return HF_SAFE_ZONES.post;
  return width > height ? HF_SAFE_ZONES.videoLandscape : HF_SAFE_ZONES.videoPortrait;
}

export function sanitizeCustomHyperframesHtml(rawHtml: string): string {
  if (typeof rawHtml !== 'string') return '';
  let out = rawHtml;
  out = out.replace(/<iframe\b[\s\S]*?<\/iframe>/gi, '');
  out = out.replace(/<iframe\b[^>]*\/?>/gi, '');
  out = out.replace(/<object\b[\s\S]*?<\/object>/gi, '');
  out = out.replace(/<embed\b[^>]*\/?>/gi, '');
  out = out.replace(/<base\b[^>]*\/?>/gi, '');
  out = out.replace(/<meta[^>]+http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi, '');
  // Strip external scripts except allowlisted GSAP 3 CDNs
  out = out.replace(
    /<script\b([^>]*)\bsrc\s*=\s*["']([^"']+)["']([^>]*)>[\s\S]*?<\/script>/gi,
    (full, _before, src) => {
      const cleanSrc = String(src || '').trim();
      const allowed = ALLOWED_GSAP_SCRIPT_PREFIXES.some((prefix) =>
        cleanSrc.startsWith(prefix)
      );
      return allowed ? full : '';
    }
  );
  // Neutralize parent/top frame navigation tampering
  out = out.replace(
    /\b(?:window\.)?(?:top|parent)\s*\.\s*location\b/gi,
    'void 0'
  );
  return out.trim();
}

function buildCustomHyperframesDocument(
  options: HyperframesBuildOptions
): HyperframesBuildResult {
  const { project } = options;
  const custom = project.customHyperframes!;
  const fmt = getFormatConfig(project.format);
  const width = Math.round(custom.width || fmt.width || 1080);
  const height = Math.round(custom.height || fmt.height || 1920);
  const isSlides = custom.engine === 'html-slides';
  const slideCount = Math.max(1, Math.round(custom.slideCount || 1));
  const durationSec = isSlides
    ? slideCount
    : Math.max(1, Math.min(180, Number(custom.durationSec) || 15));

  const safeVoUrl = sanitizeHyperframesMediaUrl(
    options.voiceoverUrl || project.voiceoverUrl
  );
  const pinnedIdx =
    typeof options.pinnedSceneIndex === 'number' && options.pinnedSceneIndex >= 0
      ? options.pinnedSceneIndex
      : null;

  let docHtml = sanitizeCustomHyperframesHtml(custom.html);
  const hasFullDoc = /<html[\s>]/i.test(docHtml) && /<body[\s>]/i.test(docHtml);
  if (!hasFullDoc) {
    docHtml = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(project.title)}</title>
</head>
<body>
${docHtml}
</body>
</html>`;
  }

  const hasGsapScript = /cdnjs\.cloudflare\.com\/ajax\/libs\/gsap|cdn\.jsdelivr\.net\/npm\/gsap|unpkg\.com\/gsap/i.test(
    docHtml
  );
  const hasGoogleFonts = /fonts\.googleapis\.com/i.test(docHtml);

  const headInject = `${!hasGoogleFonts ? `<link rel="stylesheet" href="${GOOGLE_FONTS_IMPORT}" />` : ''}
${!isSlides && !hasGsapScript ? `<script src="${GSAP_CDN_URL}"></script>` : ''}
<style data-hf-runtime="true">
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    width: ${width}px !important;
    height: ${height}px !important;
    overflow: hidden !important;
    position: relative;
  }
  .hf-custom-stage-meta { position: absolute; inset: 0; pointer-events: none; z-index: 9998; }
  ${
    isSlides
      ? `.hf-slide, [data-slide-index] { position: absolute !important; inset: 0 !important; width: ${width}px !important; height: ${height}px !important; }
  .hf-slide.hf-slide-hidden, [data-slide-index].hf-slide-hidden { display: none !important; }`
      : ''
  }
  .hf-safezone { position: absolute; z-index: 9999; inset: 0; pointer-events: none; border-top: ${getSafeZoneInsets(fmt.isVideo, width, height).top}px solid rgba(245,158,11,0.16); border-bottom: ${getSafeZoneInsets(fmt.isVideo, width, height).bottom}px solid rgba(245,158,11,0.16); }
  .hf-safezone-top, .hf-safezone-bottom { position: fixed; left: 24px; color: #fbbf24; font-size: 20px; font-weight: 700; font-family: Inter, sans-serif; background: rgba(0,0,0,0.68); padding: 6px 14px; border-radius: 8px; }
  .hf-safezone-top { top: 20px; }
  .hf-safezone-bottom { bottom: 20px; }
</style>`;

  if (/<\/head>/i.test(docHtml)) {
    docHtml = docHtml.replace(/<\/head>/i, `${headInject}\n</head>`);
  } else {
    docHtml = docHtml.replace(/<body/i, `<head>${headInject}</head><body`);
  }

  // Ensure composition attributes exist on a root container for HyperFrames CLI / exporters
  const metaAttrs = `data-composition-id="${escapeHtml(project.id)}" data-duration="${durationSec.toFixed(3)}" data-width="${width}" data-height="${height}"`;
  if (!/data-composition-id=/i.test(docHtml)) {
    docHtml = docHtml.replace(/<body([^>]*)>/i, `<body$1 ${metaAttrs}>`);
  }

  const safeZoneHtml = options.showSafeZones
    ? `<div class="hf-safezone"><div class="hf-safezone-top">Área segura superior</div><div class="hf-safezone-bottom">Área protegida</div></div>`
    : '';
  const voHtml = safeVoUrl
    ? `<audio id="hf-voiceover" src="${escapeHtml(safeVoUrl)}" preload="auto"></audio>`
    : '';

  const bridgeScript = `<script data-hf-bridge="true">
(function(){
  var vo = document.getElementById('hf-voiceover');
  var voVol = ${typeof project.voiceoverVolume === 'number' ? project.voiceoverVolume : 1};
  var isSlides = ${isSlides ? 'true' : 'false'};
  var pinnedSlide = ${pinnedIdx !== null ? pinnedIdx : 'null'};
  var totalDur = ${durationSec.toFixed(3)};
  var isPlaying = false;

  function getSlideNodes() {
    var nodes = Array.prototype.slice.call(document.querySelectorAll('[data-slide-index]'));
    if (nodes.length === 0) {
      nodes = Array.prototype.slice.call(document.querySelectorAll('.hf-slide'));
    }
    return nodes;
  }

  function showSlide(idx) {
    var slides = getSlideNodes();
    if (slides.length === 0) return;
    var safeIdx = Math.max(0, Math.min(slides.length - 1, Number(idx) || 0));
    for (var i = 0; i < slides.length; i++) {
      if (i === safeIdx) {
        slides[i].classList.remove('hf-slide-hidden');
        slides[i].classList.add('is-active');
      } else {
        slides[i].classList.add('hf-slide-hidden');
        slides[i].classList.remove('is-active');
      }
    }
  }

  function seekGsap(t) {
    try {
      if (window.__hfTimeline && typeof window.__hfTimeline.time === 'function') {
        window.__hfTimeline.pause();
        window.__hfTimeline.time(Math.min(t, window.__hfTimeline.duration ? window.__hfTimeline.duration() : t));
      } else if (window.gsap && window.gsap.globalTimeline) {
        window.gsap.globalTimeline.pause();
        window.gsap.globalTimeline.time(t);
      }
    } catch (e) {}
  }

  window.__hfSeek = function(timeSec) {
    var t = Math.max(0, Math.min(totalDur, Number(timeSec) || 0));
    window.__hfCurrentTime = t;
    if (isSlides) {
      var targetSlide = pinnedSlide !== null ? pinnedSlide : Math.floor(t);
      showSlide(targetSlide);
    } else {
      seekGsap(t);
    }
    try {
      window.dispatchEvent(new CustomEvent('hf:time', { detail: { timeSec: t } }));
    } catch (e) {}
    if (vo && !isSlides) {
      vo.volume = Math.max(0, Math.min(1, voVol));
      if (Math.abs((vo.currentTime || 0) - t) > (isPlaying ? 0.28 : 0.08)) {
        try { vo.currentTime = t; } catch (e) {}
      }
    }
  };

  window.__hfSetPlaying = function(playing, timeSec) {
    isPlaying = Boolean(playing);
    window.__hfSeek(timeSec);
    if (vo && !isSlides) {
      if (isPlaying && vo.paused) vo.play().catch(function(){});
      else if (!isPlaying && !vo.paused) vo.pause();
    }
  };

  window.addEventListener('message', function(ev) {
    var d = ev && ev.data;
    if (!d || typeof d !== 'object') return;
    if (d.type === 'hf:seek') window.__hfSeek(d.timeSec);
    if (d.type === 'hf:play') window.__hfSetPlaying(d.playing, d.timeSec);
    if (d.type === 'hf:slide') {
      pinnedSlide = typeof d.slideIndex === 'number' ? d.slideIndex : 0;
      showSlide(pinnedSlide);
    }
    if (d.type === 'hf:volume' && typeof d.voiceover === 'number') {
      voVol = d.voiceover;
      if (vo) vo.volume = Math.max(0, Math.min(1, voVol));
    }
  });

  function initBridge() {
    try {
      window.__timelines = window.__timelines || {};
      if (window.__hfTimeline) {
        window.__timelines[${JSON.stringify(project.id)}] = window.__hfTimeline;
      } else {
        window.__timelines[${JSON.stringify(project.id)}] = {
          time: function(t) { seekGsap(Math.max(0, Math.min(totalDur, Number(t) || 0))); },
          duration: function() { return totalDur; },
          pause: function() { seekGsap(window.__hfCurrentTime || 0); },
          play: function() { window.__hfSetPlaying(true, window.__hfCurrentTime || 0); }
        };
      }
    } catch (e) {}
    if (isSlides) {
      showSlide(pinnedSlide !== null ? pinnedSlide : 0);
    } else {
      window.__hfSeek(0);
      if (window.self === window.top && window.__hfTimeline && typeof window.__hfTimeline.play === 'function') {
        try { window.__hfTimeline.play(0); } catch (e) {}
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initBridge);
  } else {
    setTimeout(initBridge, 0);
  }
})();
</script>`;

  const bodyInject = `${safeZoneHtml}\n${voHtml}\n${bridgeScript}`;
  if (/<\/body>/i.test(docHtml)) {
    docHtml = docHtml.replace(/<\/body>/i, `${bodyInject}\n</body>`);
  } else {
    docHtml += bodyInject;
  }

  return {
    html: docHtml,
    durationSec,
    width,
    height,
    layoutWarnings: [],
  };
}

export interface HyperframesLintIssue {
  level: 'error' | 'warning';
  message: string;
}

/**
 * QA leve de composição antes do render final: garante contrato com o
 * renderizador oficial (timeline registrada) e sinaliza riscos de layout.
 */
export function lintHyperframesHtml(html: string): HyperframesLintIssue[] {
  const issues: HyperframesLintIssue[] = [];
  if (!html || !html.trim()) {
    return [{ level: 'error', message: 'Composição vazia.' }];
  }
  if (!html.includes('window.__timelines')) {
    issues.push({
      level: 'error',
      message: 'Timeline oficial não registrada (window.__timelines). O render frame a frame pode ignorar a animação.',
    });
  }
  if (!html.includes('data-composition-id')) {
    issues.push({ level: 'error', message: 'Falta data-composition-id na raiz da composição.' });
  }
  if (!/name=["']viewport["']/.test(html)) {
    issues.push({ level: 'warning', message: 'Falta meta viewport; o tamanho de saída pode divergir do palco.' });
  }
  const titleSize = html.match(/hf-title[^>]*font-size:\s*(\d+)px/);
  if (titleSize && Number(titleSize[1]) > 110) {
    issues.push({ level: 'warning', message: `Título muito grande (${titleSize[1]}px); risco de estourar a área segura.` });
  }
  if (html.includes('backdrop-filter')) {
    issues.push({ level: 'warning', message: 'backdrop-filter detectado: caro e inconsistente na captura/renderização.' });
  }
  const externalRefs = (html.match(/(?:src|href)=["']https?:\/\//g) || []).length;
  if (externalRefs > 8) {
    issues.push({ level: 'warning', message: `${externalRefs} recursos externos; considere embutir mídia/fontes para render determinístico.` });
  }
  return issues;
}

export function buildHyperframesDocument(
  options: HyperframesBuildOptions
): HyperframesBuildResult {
  const { project, clinicProfile, brandKit, assets } = options;
  if (project.mode === 'hyperframes_code' && project.customHyperframes?.html?.trim()) {
    return buildCustomHyperframesDocument(options);
  }

  const palette = resolvePalette(project, brandKit);
  const logoUrl = sanitizeHyperframesMediaUrl(options.logoUrl);

  if (project.mode === 'video_edit' && project.videoEdit) {
    return buildVideoEditHtml(options, project.videoEdit, palette, logoUrl);
  }

  const fmt = getFormatConfig(project.format);
  const totalDuration = Math.max(1, getTotalDurationSeconds(project.scenes));
  const layoutWarnings: string[] = [];
  const safeVoUrl = sanitizeHyperframesMediaUrl(
    options.voiceoverUrl || project.voiceoverUrl
  );

  const scenesMeta = project.scenes.map((scene, idx) => {
    const start = getSceneStartTime(project.scenes, idx);
    if (scene.title.length > 68) {
      layoutWarnings.push(
        `Cena ${idx + 1}: título extenso (${scene.title.length} chars) pode reduzir a legibilidade no celular.`
      );
    }
    if (scene.subtitle.length > 160) {
      layoutWarnings.push(
        `Cena ${idx + 1}: subtítulo muito longo (${scene.subtitle.length} chars).`
      );
    }

    const asset = scene.assetId
      ? assets.find((a) => a.id === scene.assetId)
      : undefined;
    const imgUrl = sanitizeHyperframesMediaUrl(
      scene.generatedImageUrl || (asset?.kind === 'image' ? asset.url : '')
    );
    const vidUrl = sanitizeHyperframesMediaUrl(
      scene.videoUrl || (asset?.kind === 'video' ? asset.url : '')
    );

    return {
      index: idx,
      id: scene.id,
      start: Number(start.toFixed(3)),
      duration: Number(scene.durationSec.toFixed(3)),
      hasVideo: Boolean(vidUrl),
      vidUrl,
      imgUrl,
      photoHero: scene.layout === 'media-focus' && Boolean(vidUrl || imgUrl),
      trimStart: scene.mediaTrimStartSec || 0,
      mediaZoom: scene.mediaZoom || 1,
      animation: scene.animation,
      scene,
    };
  });

  const sceneNodesHtml = scenesMeta
    .map((m) => {
      const { scene } = m;
      const hasMedia = Boolean(m.vidUrl || m.imgUrl);
      const isSplit = scene.layout === 'split' && hasMedia;
      const isPhotoHero = scene.layout === 'media-focus' && hasMedia;
      const bdEarly = scene.blockData || {};
      const beforeImg = sanitizeHyperframesMediaUrl(bdEarly.beforeImageUrl);
      const afterImg = sanitizeHyperframesMediaUrl(bdEarly.afterImageUrl) || m.imgUrl;
      const hasBeforeAfter =
        scene.layout === 'before-after' && Boolean(beforeImg && afterImg);
      const textCol = hasBeforeAfter || (hasMedia && !isSplit) ? '#FFFFFF' : palette.textPrimary;
      const subCol =
        hasBeforeAfter || (hasMedia && !isSplit)
          ? 'rgba(255,255,255,0.92)'
          : palette.textSecondary;

      const mediaFocusX = typeof scene.mediaFocusX === 'number' ? scene.mediaFocusX : 50;
      const mediaFocusY = typeof scene.mediaFocusY === 'number' ? scene.mediaFocusY : 50;
      const mediaZoom = typeof scene.mediaZoom === 'number' ? scene.mediaZoom : 1;
      const mediaStyle = `object-position:${mediaFocusX}% ${mediaFocusY}%; transform: scale(${mediaZoom}); transform-origin:${mediaFocusX}% ${mediaFocusY}%;`;

      const mediaTag = m.vidUrl
        ? `<video class="hf-scene-media hf-scene-video" style="${mediaStyle}" data-scene-idx="${m.index}" src="${escapeHtml(m.vidUrl)}" playsinline muted loop preload="auto"></video>`
        : m.imgUrl
          ? `<img class="hf-scene-media" style="${mediaStyle}" src="${escapeHtml(m.imgUrl)}" alt="${escapeHtml(scene.title)}" />`
          : '';

      const baDirection = fmt.height > fmt.width ? 'column' : 'row';
      const bgVisual = hasBeforeAfter
        ? `<div class="hf-ba" style="flex-direction:${baDirection};">
            <figure class="hf-ba-pane"><img src="${escapeHtml(beforeImg)}" alt="Antes" /><figcaption style="background:${palette.accent}; color:${palette.accentText};">${escapeHtml(bdEarly.beforeLabel || 'Antes')}</figcaption></figure>
            <figure class="hf-ba-pane"><img src="${escapeHtml(afterImg)}" alt="Depois" /><figcaption style="background:${palette.accent}; color:${palette.accentText};">${escapeHtml(bdEarly.afterLabel || 'Depois')}</figcaption></figure>
            <div class="hf-ba-divider" style="background:${palette.accent}; ${baDirection === 'row' ? 'left:50%; right:auto; top:0; bottom:0; width:6px; height:auto; transform:translateX(-50%);' : ''}"></div>
          </div><div class="hf-media-scrim" style="background: linear-gradient(to top, rgba(10,12,16,0.82) 0%, rgba(10,12,16,0.25) 34%, rgba(10,12,16,0) 55%);"></div>`
        : isSplit
        ? `<div class="hf-split-top">${mediaTag}</div><div class="hf-split-bottom" style="background:${palette.bgSecondary};"></div>`
        : hasMedia
          ? `${mediaTag}<div class="${isPhotoHero ? 'hf-media-scrim hf-photo-scrim' : 'hf-media-scrim'}" style="${isPhotoHero ? '' : `background: rgba(12, 14, 18, ${Math.min(
              0.82,
              Math.max(0.25, scene.overlayOpacity || 0.45)
            )});`} "></div>`
          : `<div class="hf-editorial-bg" style="background: radial-gradient(circle at 85% 15%, ${palette.accent}24 0%, transparent 55%), linear-gradient(155deg, ${palette.bgPrimary}, ${palette.bgSecondary});"></div>`;

      const fontScale = typeof scene.fontScale === 'number' ? scene.fontScale : 1;
      const titleSize = Math.round(
        (isPhotoHero ? 88 : hasBeforeAfter ? 60 : fmt.isVideo ? 68 : 60) * fontScale
      );
      const subSize = Math.round((fmt.isVideo ? 34 : 31) * fontScale);

      const isCentered =
        scene.textAlign === 'center' ||
        scene.layout === 'quote' ||
        scene.layout === 'cta' ||
        scene.layout === 'metric-stat' ||
        scene.layout === 'ig-question' ||
        scene.layout === 'cta-profile';

      const textAlignStyle = isPhotoHero
        ? `justify-content:flex-end; text-align:left; padding-bottom: ${getSafeZoneInsets(fmt.isVideo, fmt.width, fmt.height).bottom + 36}px;`
        : hasBeforeAfter
          ? `text-align:center; align-items:center; justify-content:flex-end; padding-bottom: ${getSafeZoneInsets(fmt.isVideo, fmt.width, fmt.height).bottom + 28}px;`
          : isCentered
        ? isSplit
          ? `text-align:center; align-items:center; justify-content:flex-end; padding-bottom: ${getSafeZoneInsets(fmt.isVideo, fmt.width, fmt.height).bottom}px;`
          : 'text-align:center; align-items:center; justify-content:center;'
        : isSplit
          ? `justify-content:flex-end; padding-bottom: ${getSafeZoneInsets(fmt.isVideo, fmt.width, fmt.height).bottom}px;`
          : 'justify-content:center;';

      const cardSurfaceBg = hasMedia && !isSplit
        ? 'rgba(17, 19, 24, 0.82)'
        : palette.isDark
          ? 'rgba(255, 255, 255, 0.06)'
          : 'rgba(255, 255, 255, 0.85)';
      const cardBorder = palette.surfaceStyle === 'framed'
        ? `2px solid ${palette.accent}55`
        : `1px solid ${hasMedia && !isSplit ? 'rgba(255,255,255,0.18)' : `${palette.textPrimary}18`}`;
      const cardStyle = `background:${cardSurfaceBg}; border:${cardBorder}; border-radius:${palette.surfaceRadiusPx}px;`;

      let richBlockHtml = '';
      const bd = scene.blockData || {};
      if (scene.layout === 'myth-truth') {
        const mythTxt = bd.myth || 'Claremanto caseiro desgasta todo o esmalte.';
        const truthTxt = bd.truth || 'Quando supervisionado por dentista, é seguro e controlado.';
        richBlockHtml = `<div class="hf-myth-grid">
          <div class="hf-block-card" style="${cardStyle} border-top: 4px solid #b42318;">
            <div class="hf-block-kicker" style="color:#fda29b;">Mito</div>
            <div class="hf-block-text" style="color:${textCol};">${escapeHtml(mythTxt)}</div>
          </div>
          <div class="hf-block-card" style="${cardStyle} border-top: 4px solid ${palette.accent};">
            <div class="hf-block-kicker" style="color:${palette.accent};">Verdade clínica</div>
            <div class="hf-block-text" style="color:${textCol};">${escapeHtml(truthTxt)}</div>
          </div>
        </div>`;
      } else if (scene.layout === 'checklist') {
        const items =
          bd.checklistItems && bd.checklistItems.length > 0
            ? bd.checklistItems
            : [
                'Escovação suave após as refeições',
                'Uso diário do fio dental antes de dormir',
                'Revisão preventiva a cada 6 meses',
              ];
        richBlockHtml = `<div class="hf-checklist" style="${cardStyle}">
          ${items
            .map(
              (item, idx) =>
                `<div class="hf-check-item"><span class="hf-check-num" style="background:${palette.accent}; color:${palette.accentText};">${idx + 1}</span><span style="color:${textCol};">${escapeHtml(item)}</span></div>`
            )
            .join('')}
        </div>`;
      } else if (scene.layout === 'ig-question') {
        const qPrompt = bd.questionPrompt || scene.title || 'Qual sua dúvida sobre este tratamento?';
        const qPh = bd.questionPlaceholder || 'Escreva aqui sua pergunta...';
        richBlockHtml = `<div class="hf-ig-box" style="${cardStyle}">
          <div class="hf-ig-box-head" style="background:${palette.accent}; color:${palette.accentText};">${escapeHtml(qPrompt)}</div>
          <div class="hf-ig-box-body" style="color:${subCol};">${escapeHtml(qPh)}</div>
        </div>`;
      } else if (scene.layout === 'metric-stat') {
        const statVal = bd.statValue || '6 meses';
        const statLbl = bd.statLabel || scene.subtitle || 'Intervalo médio recomendado para revisão preventiva.';
        const numMatch = statVal.trim().match(/^([\d][\d.,]*)\s*(.*)$/);
        const statTarget = numMatch ? Number(numMatch[1].replace(/\.(?=\d{3}\b)/g, '').replace(',', '.')) : NaN;
        const statSuffix = numMatch ? numMatch[2] : '';
        const statDecimals = numMatch && numMatch[1].includes(',') ? (numMatch[1].split(',')[1]?.length || 0) : 0;
        const countAttrs = Number.isFinite(statTarget)
          ? ` data-count-target="${statTarget}" data-count-suffix="${escapeHtml(statSuffix)}" data-count-decimals="${statDecimals}"`
          : '';
        richBlockHtml = `<div class="hf-stat-card" style="${cardStyle}">
          <div class="hf-stat-num"${countAttrs} style="color:${palette.accent}; font-family:${getFontStack(palette.headingFont, palette.fontPairing)}; font-size:${fmt.isVideo ? 176 : 128}px;">${escapeHtml(statVal)}</div>
          <div class="hf-stat-lbl" style="color:${textCol};">${escapeHtml(statLbl)}</div>
        </div>`;
      } else if (scene.layout === 'review-quote') {
        const rQuote = bd.reviewQuote || scene.subtitle || 'Atendimento tranquilo, explicação clara e acompanhamento em cada etapa.';
        const rAuthor = bd.reviewAuthor || 'Experiência do paciente';
        richBlockHtml = `<div class="hf-review-card" style="${cardStyle}">
          <div class="hf-review-text" style="color:${textCol}; font-family:${getFontStack(palette.headingFont, palette.fontPairing)};">“${escapeHtml(rQuote)}”</div>
          <div class="hf-review-author" style="color:${subCol};">— ${escapeHtml(rAuthor)}</div>
        </div>`;
      } else if (scene.layout === 'cta-profile') {
        const ctaText = bd.ctaLabel || 'Agendar avaliação pelo WhatsApp';
        const igHandle = options.brandKit?.verbalIdentity?.instagramHandle || '';
        const city = options.brandKit?.verbalIdentity?.neighborhoodCity || '';
        const metaLine = [igHandle, city, clinicProfile.cro ? `CRO ${clinicProfile.cro}` : '']
          .filter(Boolean)
          .join(' · ');
        richBlockHtml = `<div class="hf-cta-card" style="${cardStyle}">
          <div class="hf-cta-btn" style="background:${palette.accent}; color:${palette.accentText}; border-radius:${Math.min(18, palette.surfaceRadiusPx)}px;">${escapeHtml(ctaText)}</div>
          ${metaLine ? `<div class="hf-cta-meta" style="color:${subCol};">${escapeHtml(metaLine)}</div>` : ''}
        </div>`;
      }

      const dynamicCapHtml = (() => {
        if (!scene.caption?.trim()) return '';
        if (scene.dynamicSubtitles === false) {
          return `<div class="hf-caption-pill" style="${isCentered ? 'align-self:center;' : ''}">${escapeHtml(scene.caption)}</div>`;
        }
        const words = scene.caption.trim().split(/\s+/).filter(Boolean);
        const spans = words
          .map((w, idx) => {
            const ratio = (idx / Math.max(1, words.length)).toFixed(3);
            return `<span class="hf-sub-word" data-word-ratio="${ratio}">${escapeHtml(w)}</span>`;
          })
          .join(' ');
        return `<div class="hf-caption-pill hf-dynamic-caption" style="${isCentered ? 'align-self:center;' : ''}">${spans}</div>`;
      })();

      const showStandardSubtitle =
        scene.subtitle?.trim() &&
        !['metric-stat', 'review-quote'].includes(scene.layout);

      const bodyHtml = `<div class="hf-content" style="${textAlignStyle}">
        ${
          scene.badgeText?.trim()
            ? `<div class="hf-badge" style="background:${palette.accent}; color:${palette.accentText}; border-radius:${Math.min(999, palette.surfaceRadiusPx)}px; ${isCentered ? 'align-self:center;' : ''}">${escapeHtml(scene.badgeText)}</div>`
            : ''
        }
        <h1 class="hf-title" style="font-family:${getFontStack(palette.headingFont, palette.fontPairing)}; font-size:${titleSize}px; color:${textCol};">${escapeHtml(scene.title)}</h1>
        ${
          showStandardSubtitle
            ? `<p class="hf-subtitle" style="font-size:${subSize}px; color:${subCol};">${escapeHtml(scene.subtitle)}</p>`
            : ''
        }
        ${richBlockHtml}
        ${dynamicCapHtml}
      </div>`;

      const footer = buildFooterHtml(
        project,
        clinicProfile,
        logoUrl,
        hasMedia && !isSplit ? '#FFFFFF' : palette.textPrimary,
        palette.accent,
        fmt.isVideo ? (fmt.height > fmt.width ? 264 : 112) : 44
      );

      return `<section id="scene-${m.index + 1}" class="hf-scene clip" data-track-index="0" data-scene-index="${m.index}" data-start="${m.start}" data-duration="${m.duration}" data-animation="${scene.animation}">
        ${bgVisual}
        ${bodyHtml}
        ${footer}
      </section>`;
    })
    .join('\n');

  const safeZoneOverlay = options.showSafeZones
    ? `<div class="hf-safezone">
        <div class="hf-safezone-top">Área segura superior</div>
        <div class="hf-safezone-bottom">Área protegida (UI Instagram)</div>
      </div>`
    : '';

  const pinnedIdx =
    typeof options.pinnedSceneIndex === 'number' && options.pinnedSceneIndex >= 0
      ? options.pinnedSceneIndex
      : null;

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(project.title)}</title>
<style>
  @import url('${GOOGLE_FONTS_IMPORT}');
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: ${fmt.width}px; height: ${fmt.height}px; overflow: hidden; background: ${palette.bgPrimary}; font-family: ${getBodyFontStack(palette.bodyFont, palette.fontPairing)}; }
  .hf-stage { position: relative; width: ${fmt.width}px; height: ${fmt.height}px; overflow: hidden; }
  .hf-scene { position: absolute; inset: 0; display: none; overflow: hidden; }
  .hf-scene.is-active { display: block; }
  .hf-editorial-bg, .hf-media-scrim { position: absolute; inset: 0; }
  .hf-scene-media { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .hf-split-top { position: absolute; top: 0; left: 0; right: 0; height: 50%; overflow: hidden; }
  .hf-split-bottom { position: absolute; bottom: 0; left: 0; right: 0; height: 50%; }
  .hf-content { position: relative; z-index: 2; width: 100%; height: 100%; padding: 130px 76px ${getSafeZoneInsets(fmt.isVideo, fmt.width, fmt.height).bottom}px 76px; display: flex; flex-direction: column; gap: 26px; }
  .hf-badge { align-self: flex-start; padding: 10px 22px; font-size: 24px; font-weight: 700; letter-spacing: 0.02em; }
  .hf-title { font-weight: 800; line-height: 1.12; letter-spacing: -0.02em; }
  .hf-subtitle { line-height: 1.42; font-weight: 500; }
  .hf-caption-pill { margin-top: 12px; align-self: flex-start; background: rgba(15,17,21,0.78); color: #FFFFFF; padding: 14px 24px; border-radius: ${palette.surfaceRadiusPx}px; font-size: 27px; font-weight: 600; border-left: 4px solid ${palette.accent}; }
  .hf-sub-word { opacity: 0.68; }
  .hf-sub-word.is-spoken { opacity: 1; color: #FFFFFF; }
  .hf-sub-word.is-current { opacity: 1; color: ${palette.accent}; text-decoration: underline; text-underline-offset: 6px; }
  .hf-myth-grid { display: grid; grid-template-columns: ${fmt.height > fmt.width ? '1fr' : '1fr 1fr'}; gap: 20px; width: 100%; margin-top: 8px; }
  .hf-block-card { padding: 28px; display: flex; flex-direction: column; gap: 12px; text-align: left; }
  .hf-block-kicker { font-size: 21px; font-weight: 700; }
  .hf-block-text { font-size: 26px; line-height: 1.38; font-weight: 500; }
  .hf-checklist { width: 100%; padding: 28px 32px; display: flex; flex-direction: column; gap: 20px; text-align: left; }
  .hf-check-item { display: flex; align-items: center; gap: 18px; font-size: 28px; font-weight: 600; line-height: 1.35; }
  .hf-check-num { width: 42px; height: 42px; border-radius: 999px; display: inline-flex; align-items: center; justify-content: center; font-size: 22px; font-weight: 700; flex-shrink: 0; }
  .hf-ig-box { width: 88%; max-width: 780px; overflow: hidden; text-align: center; }
  .hf-ig-box-head { padding: 24px 30px; font-size: 28px; font-weight: 700; line-height: 1.3; }
  .hf-ig-box-body { padding: 30px; font-size: 24px; font-weight: 500; }
  .hf-stat-card { width: 88%; max-width: 760px; padding: 38px 32px; text-align: center; display: flex; flex-direction: column; gap: 12px; }
  .hf-stat-num { font-weight: 800; line-height: 1.02; font-variant-numeric: tabular-nums; letter-spacing: -0.03em; text-shadow: 0 10px 40px rgba(0,0,0,0.35); }
  .hf-photo-scrim { background: linear-gradient(to top, rgba(9,11,15,0.9) 0%, rgba(9,11,15,0.45) 38%, rgba(9,11,15,0.05) 62%, rgba(9,11,15,0.25) 100%); }
  .hf-ba { position: absolute; inset: 0; display: flex; }
  .hf-ba-pane { position: relative; flex: 1; min-height: 0; min-width: 0; overflow: hidden; }
  .hf-ba-pane img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .hf-ba-pane figcaption { position: absolute; top: 34px; left: 34px; padding: 10px 22px; border-radius: 999px; font-size: 26px; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; }
  .hf-ba-divider { position: absolute; left: 0; right: 0; top: 50%; height: 6px; transform: translateY(-50%); }
  .hf-ba { --ba-row: 0; }
  .hf-stat-lbl { font-size: 30px; line-height: 1.38; font-weight: 500; }
  .hf-review-card { width: 100%; padding: 34px; display: flex; flex-direction: column; gap: 18px; text-align: left; }
  .hf-review-text { font-size: 32px; line-height: 1.38; font-weight: 600; }
  .hf-review-author { font-size: 22px; font-weight: 600; }
  .hf-cta-card { width: 100%; max-width: 780px; padding: 30px; display: flex; flex-direction: column; align-items: center; gap: 16px; }
  .hf-cta-btn { width: 100%; padding: 22px 28px; font-size: 28px; font-weight: 700; text-align: center; }
  .hf-cta-meta { font-size: 22px; font-weight: 500; text-align: center; }
  .hf-brand-bar { position: absolute; z-index: 3; left: 68px; right: 68px; display: flex; align-items: center; gap: 16px; font-size: 24px; font-weight: 600; }
  .hf-logo { height: 52px; width: auto; max-width: 170px; object-fit: contain; border-radius: 10px; }
  .hf-brand-dot { width: 12px; height: 12px; border-radius: 999px; display: inline-block; }
  .hf-safezone { position: absolute; z-index: 10; inset: 0; pointer-events: none; border-top: ${getSafeZoneInsets(fmt.isVideo, fmt.width, fmt.height).top}px solid rgba(245,158,11,0.16); border-bottom: ${getSafeZoneInsets(fmt.isVideo, fmt.width, fmt.height).bottom}px solid rgba(245,158,11,0.16); }
  .hf-safezone-top, .hf-safezone-bottom { position: fixed; left: 24px; color: #fbbf24; font-size: 22px; font-weight: 700; background: rgba(0,0,0,0.65); padding: 6px 14px; border-radius: 8px; }
  .hf-safezone-top { top: 20px; }
  .hf-safezone-bottom { bottom: 20px; }
</style>
</head>
<body>
<div class="hf-stage" data-composition-id="${escapeHtml(project.id)}" data-duration="${totalDuration.toFixed(3)}" data-width="${fmt.width}" data-height="${fmt.height}">
  ${sceneNodesHtml}
  ${safeZoneOverlay}
  ${safeVoUrl ? `<audio id="hf-voiceover" src="${escapeHtml(safeVoUrl)}" preload="auto"></audio>` : ''}
</div>
<script src="${GSAP_CDN_URL}"></script>
<script>
(function(){
  var scenes = Array.prototype.slice.call(document.querySelectorAll('.hf-scene'));
  var meta = ${JSON.stringify(
    scenesMeta.map((m) => ({
      index: m.index,
      start: m.start,
      duration: m.duration,
      trimStart: m.trimStart,
      mediaZoom: m.mediaZoom || 1,
      photoHero: Boolean(m.photoHero),
      animation: m.animation,
    }))
  )};
  var vo = document.getElementById('hf-voiceover');
  var voVol = ${typeof project.voiceoverVolume === 'number' ? project.voiceoverVolume : 1};
  var ambientTrack = ${JSON.stringify(project.ambientMusicTrack || 'none')};
  var ambientVol = ${typeof project.ambientMusicVolume === 'number' ? project.ambientMusicVolume : 0.22};
  var pinned = ${pinnedIdx !== null ? pinnedIdx : 'null'};
  var isPlaying = false;
  var ambientCtx = null;
  var ambientGain = null;

  function ensureAmbientBed() {
    if (ambientTrack === 'none' || ambientCtx || typeof window.AudioContext === 'undefined') return;
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      ambientCtx = new Ctx();
      ambientGain = ambientCtx.createGain();
      ambientGain.gain.value = 0;
      ambientGain.connect(ambientCtx.destination);
      var freqs = ambientTrack === 'minimal-pulse' ? [220, 277.18, 329.63] : ambientTrack === 'warm-acoustic' ? [196, 246.94, 293.66] : [174.61, 220, 261.63];
      for (var i = 0; i < freqs.length; i++) {
        var osc = ambientCtx.createOscillator();
        osc.type = i === 0 ? 'sine' : 'triangle';
        osc.frequency.value = freqs[i];
        var subGain = ambientCtx.createGain();
        subGain.gain.value = 0.05;
        osc.connect(subGain);
        subGain.connect(ambientGain);
        osc.start();
      }
    } catch (e) {}
  }

  function syncAmbientVolume() {
    if (!ambientGain || !ambientCtx) return;
    var hasVoPlaying = Boolean(vo && !vo.paused && voVol > 0.05);
    var target = isPlaying && ambientTrack !== 'none'
      ? Math.max(0, Math.min(0.6, ambientVol)) * (hasVoPlaying ? 0.35 : 1)
      : 0;
    try {
      ambientGain.gain.setTargetAtTime(target, ambientCtx.currentTime, 0.12);
    } catch (e) {}
  }

  window.__hfSeek = function(timeSec) {
    var t = Math.max(0, Number(timeSec) || 0);
    window.__hfCurrentTime = t;
    var activeIdx = pinned !== null ? pinned : 0;
    if (pinned === null) {
      for (var i = 0; i < meta.length; i++) {
        if (t >= meta[i].start && t <= meta[i].start + meta[i].duration + 0.001) {
          activeIdx = i;
          break;
        }
      }
    }
    for (var k = 0; k < scenes.length; k++) {
      var el = scenes[k];
      var m = meta[k];
      var vid = el.querySelector('.hf-scene-video');
      if (k === activeIdx) {
        el.classList.add('is-active');
        var local = pinned !== null ? m.duration * 0.85 : Math.max(0, t - m.start);
        var sceneRatio = m.duration > 0 ? Math.min(1, local / m.duration) : 1;
        var words = el.querySelectorAll('.hf-sub-word');
        for (var w = 0; w < words.length; w++) {
          var wr = parseFloat(words[w].getAttribute('data-word-ratio') || '0');
          var nextWr = w + 1 < words.length ? parseFloat(words[w + 1].getAttribute('data-word-ratio') || '1') : 1.05;
          words[w].classList.toggle('is-spoken', sceneRatio >= wr);
          words[w].classList.toggle('is-current', sceneRatio >= wr && sceneRatio < nextWr);
        }
        var settled = (!isPlaying && local <= 0.05);
        var content = el.querySelector('.hf-content');
        if (content) {
          var kids = content.children;
          for (var ci = 0; ci < kids.length; ci++) {
            var child = kids[ci];
            var delay = ci * 0.09;
            var childRaw = settled ? 1 : Math.min(1, Math.max(0, (local - delay) / 0.55));
            var ce = m.animation === 'kinetic-pop'
              ? (function(t){ var c1 = 1.70158; var c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); })(childRaw)
              : 1 - Math.pow(1 - childRaw, 3);
            child.style.opacity = String(Math.max(0, Math.min(1, ce)));
            if (m.animation === 'kinetic-pop') {
              child.style.transform = 'scale(' + (0.92 + ce * 0.08).toFixed(3) + ') translateY(' + ((1 - ce) * 10).toFixed(1) + 'px)';
            } else if (m.animation === 'slide-left') {
              child.style.transform = 'translateX(' + ((1 - ce) * 44).toFixed(1) + 'px)';
            } else if (m.animation === 'fade-up') {
              child.style.transform = 'translateY(' + ((1 - ce) * 30).toFixed(1) + 'px)';
            } else {
              child.style.opacity = '1';
              child.style.transform = 'none';
            }
          }
        }
        var mediaEl = el.querySelector('.hf-scene-media');
        if (mediaEl) {
          var baseZoom = (typeof m.mediaZoom === 'number' && m.mediaZoom > 0) ? m.mediaZoom : 1;
          var kbRange = m.photoHero ? 0.12 : 0.07;
          mediaEl.style.transform = 'scale(' + (baseZoom * (1 + sceneRatio * kbRange)).toFixed(3) + ')';
        }
        var statEl = el.querySelector('.hf-stat-num[data-count-target]');
        if (statEl) {
          var sTarget = parseFloat(statEl.getAttribute('data-count-target') || '0');
          var sDec = parseInt(statEl.getAttribute('data-count-decimals') || '0', 10);
          var sSuffix = statEl.getAttribute('data-count-suffix') || '';
          var sProg = Math.min(1, local / 0.9);
          var sEased = 1 - Math.pow(1 - sProg, 3);
          var sVal = sTarget * sEased;
          var sTxt = sDec > 0 ? sVal.toFixed(sDec).replace('.', ',') : String(Math.round(sVal));
          statEl.textContent = sTxt + (sTxt && sSuffix ? (' ' + sSuffix) : sSuffix);
        }
        if (vid) {
          var targetVidTime = m.trimStart + local;
          if (Math.abs((vid.currentTime || 0) - targetVidTime) > (isPlaying ? 0.3 : 0.08)) {
            try { vid.currentTime = targetVidTime; } catch(e){}
          }
          if (isPlaying && vid.paused) vid.play().catch(function(){});
          if (!isPlaying && !vid.paused) vid.pause();
        }
      } else {
        el.classList.remove('is-active');
        if (vid && !vid.paused) vid.pause();
      }
    }
    if (vo && pinned === null) {
      vo.volume = Math.max(0, Math.min(1, voVol));
      if (Math.abs((vo.currentTime || 0) - t) > (isPlaying ? 0.25 : 0.08)) {
        try { vo.currentTime = t; } catch(e){}
      }
    }
  };

  window.__hfSetPlaying = function(playing, timeSec) {
    isPlaying = Boolean(playing);
    if (isPlaying && ambientTrack !== 'none') {
      ensureAmbientBed();
      if (ambientCtx && ambientCtx.state === 'suspended') {
        ambientCtx.resume().catch(function(){});
      }
    }
    window.__hfSeek(timeSec);
    if (vo) {
      if (isPlaying && vo.paused) vo.play().catch(function(){});
      else if (!isPlaying && !vo.paused) vo.pause();
    }
    syncAmbientVolume();
  };

  window.addEventListener('message', function(ev) {
    var d = ev && ev.data;
    if (!d || typeof d !== 'object') return;
    if (d.type === 'hf:seek') window.__hfSeek(d.timeSec);
    if (d.type === 'hf:play') window.__hfSetPlaying(d.playing, d.timeSec);
    if (d.type === 'hf:volume' && typeof d.voiceover === 'number') {
      voVol = d.voiceover;
      if (vo) vo.volume = voVol;
    }
  });

  try {
    window.__timelines = window.__timelines || {};
    var __metaDur = meta.length ? meta[meta.length - 1].start + meta[meta.length - 1].duration : 0;
    var __registered = null;
    if (window.gsap) {
      window.__timelines[${JSON.stringify(project.id)}] = gsap.timeline({ paused: true });
      var master = window.__timelines[${JSON.stringify(project.id)}];
      scenes.forEach(function(el, idx) {
        var m = meta[idx];
        if (!m) return;
        master.set(el, { display: 'block' }, m.start);
        master.set(el, { display: 'none' }, m.start + m.duration);
        var kids = el.querySelectorAll('.hf-content > *');
        if (kids.length) {
          master.fromTo(kids, {
            opacity: 0,
            y: m.animation === 'slide-left' ? 0 : 28,
            x: m.animation === 'slide-left' ? 44 : 0,
            scale: m.animation === 'kinetic-pop' ? 0.92 : 1
          }, {
            opacity: 1, y: 0, x: 0, scale: 1, duration: 0.55, ease: 'power3.out', stagger: 0.09
          }, m.start);
        }
        var mediaEl2 = el.querySelector('.hf-scene-media');
        if (mediaEl2) {
          var bz2 = (typeof m.mediaZoom === 'number' && m.mediaZoom > 0) ? m.mediaZoom : 1;
          master.fromTo(mediaEl2, { scale: bz2 }, {
            scale: bz2 * (1 + (m.photoHero ? 0.12 : 0.07)), duration: m.duration, ease: 'none'
          }, m.start);
        }
        var words2 = el.querySelectorAll('.hf-sub-word');
        if (words2.length) {
          master.to(words2, {
            opacity: 1, duration: 0.05, ease: 'none',
            stagger: Math.max(0.05, (m.duration * 0.85) / words2.length)
          }, m.start + 0.05);
        }
        var statEl2 = el.querySelector('.hf-stat-num[data-count-target]');
        if (statEl2) {
          var sObj = { v: 0 };
          var sTarget2 = parseFloat(statEl2.getAttribute('data-count-target') || '0');
          var sDec2 = parseInt(statEl2.getAttribute('data-count-decimals') || '0', 10);
          var sSuffix2 = statEl2.getAttribute('data-count-suffix') || '';
          master.to(sObj, {
            v: sTarget2, duration: 0.9, ease: 'power2.out',
            onUpdate: function() {
              var txt = sDec2 > 0 ? sObj.v.toFixed(sDec2).replace('.', ',') : String(Math.round(sObj.v));
              statEl2.textContent = txt + (txt && sSuffix2 ? (' ' + sSuffix2) : sSuffix2);
            }
          }, m.start);
        }
      });
      master.set({}, {}, __metaDur);
      __registered = master;
    }
    if (!__registered) {
      window.__timelines[${JSON.stringify(project.id)}] = {
        time: function(t) { window.__hfSeek(t); },
        seek: function(t) { window.__hfSeek(t); },
        duration: function() { return __metaDur; },
        totalDuration: function() { return __metaDur; },
        pause: function() { window.__hfSetPlaying(false, window.__hfCurrentTime || 0); },
        play: function() { window.__hfSetPlaying(true, window.__hfCurrentTime || 0); }
      };
    }
  } catch (e) {}
  window.__hfSeek(pinned !== null ? meta[pinned]?.start || 0 : 0);
})();
</script>
</body>
</html>`;

  return {
    html,
    durationSec: totalDuration,
    width: fmt.width,
    height: fmt.height,
    layoutWarnings,
  };
}
