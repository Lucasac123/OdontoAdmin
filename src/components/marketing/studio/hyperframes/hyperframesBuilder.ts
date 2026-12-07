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

function getFontStack(fontStyle?: string): string {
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

function getBodyFontStack(bodyFont?: string): string {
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
  return `background: rgba(15, 17, 21, 0.72); backdrop-filter: blur(8px); color: #ffffff; padding: 16px 28px; border-radius: 18px; border-left: 5px solid ${accent};`;
}

function resolvePalette(project: StudioProject, brandKit?: StudioBrandKit | null) {
  const custom = project.customStyle?.palette;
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
  };
}

function buildFooterHtml(
  project: StudioProject,
  clinicProfile: Pick<ClinicProfile, 'clinicName' | 'dentistName' | 'cro' | 'phone'>,
  logoUrl: string,
  textColor: string,
  accentColor: string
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
      : 'bottom: 44px; top: auto;';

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
        : 'bottom: 290px; top: auto;';

  const footerHtml = videoEdit.showBrandFooter
    ? buildFooterHtml(
        options.project,
        options.clinicProfile,
        logoUrl,
        '#FFFFFF',
        palette.accent
      )
    : '';

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(videoEdit.title || options.project.title)}</title>
<style>
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&family=Outfit:wght@600;700;800&family=Source+Serif+4:wght@600;700&display=swap');
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: ${dims.width}px; height: ${dims.height}px; overflow: hidden; background: #0f1216; font-family: ${getBodyFontStack(palette.bodyFont)}; }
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
  .hf-safezone { position: absolute; inset: 0; pointer-events: none; border-top: 180px solid rgba(245,158,11,0.16); border-bottom: 260px solid rgba(245,158,11,0.16); border-right: 120px solid rgba(245,158,11,0.1); }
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

export function buildHyperframesDocument(
  options: HyperframesBuildOptions
): HyperframesBuildResult {
  const { project, clinicProfile, brandKit, assets } = options;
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
      trimStart: scene.mediaTrimStartSec || 0,
      animation: scene.animation,
      scene,
    };
  });

  const sceneNodesHtml = scenesMeta
    .map((m) => {
      const { scene } = m;
      const hasMedia = Boolean(m.vidUrl || m.imgUrl);
      const isSplit = scene.layout === 'split' && hasMedia;
      const textCol = hasMedia && !isSplit ? '#FFFFFF' : palette.textPrimary;
      const subCol = hasMedia && !isSplit ? 'rgba(255,255,255,0.9)' : palette.textSecondary;

      const mediaTag = m.vidUrl
        ? `<video class="hf-scene-media hf-scene-video" data-scene-idx="${m.index}" src="${escapeHtml(m.vidUrl)}" playsinline muted loop preload="auto"></video>`
        : m.imgUrl
          ? `<img class="hf-scene-media" src="${escapeHtml(m.imgUrl)}" alt="${escapeHtml(scene.title)}" />`
          : '';

      const bgVisual = isSplit
        ? `<div class="hf-split-top">${mediaTag}</div><div class="hf-split-bottom" style="background:${palette.bgSecondary};"></div>`
        : hasMedia
          ? `${mediaTag}<div class="hf-media-scrim" style="background: rgba(12, 14, 18, ${Math.min(
              0.82,
              Math.max(0.25, scene.overlayOpacity || 0.45)
            )});"></div>`
          : `<div class="hf-editorial-bg" style="background: radial-gradient(circle at 85% 15%, ${palette.accent}24 0%, transparent 55%), linear-gradient(155deg, ${palette.bgPrimary}, ${palette.bgSecondary});"></div>`;

      const titleSize = fmt.isVideo ? 68 : 60;
      const subSize = fmt.isVideo ? 34 : 31;

      const textAlignStyle =
        scene.layout === 'quote'
          ? 'text-align:center; align-items:center;'
          : scene.layout === 'cta'
            ? 'text-align:center; align-items:center; justify-content:center;'
            : isSplit
              ? 'justify-content:flex-end; padding-bottom: 145px;'
              : 'justify-content:center;';

      const bodyHtml = `<div class="hf-content" style="${textAlignStyle}">
        ${
          scene.badgeText?.trim()
            ? `<div class="hf-badge" style="background:${palette.accent}; color:${palette.accentText};">${escapeHtml(scene.badgeText)}</div>`
            : ''
        }
        <h1 class="hf-title" style="font-family:${getFontStack(palette.headingFont)}; font-size:${titleSize}px; color:${textCol};">${escapeHtml(scene.title)}</h1>
        ${
          scene.subtitle?.trim()
            ? `<p class="hf-subtitle" style="font-size:${subSize}px; color:${subCol};">${escapeHtml(scene.subtitle)}</p>`
            : ''
        }
        ${
          scene.caption?.trim()
            ? `<div class="hf-caption-pill">${escapeHtml(scene.caption)}</div>`
            : ''
        }
      </div>`;

      const footer = buildFooterHtml(
        project,
        clinicProfile,
        logoUrl,
        hasMedia && !isSplit ? '#FFFFFF' : palette.textPrimary,
        palette.accent
      );

      return `<section class="hf-scene" data-track-index="0" data-scene-index="${m.index}" data-start="${m.start}" data-duration="${m.duration}" data-animation="${scene.animation}">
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
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&family=Outfit:wght@600;700;800&family=Source+Serif+4:wght@600;700&display=swap');
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: ${fmt.width}px; height: ${fmt.height}px; overflow: hidden; background: ${palette.bgPrimary}; font-family: ${getBodyFontStack(palette.bodyFont)}; }
  .hf-stage { position: relative; width: ${fmt.width}px; height: ${fmt.height}px; overflow: hidden; }
  .hf-scene { position: absolute; inset: 0; display: none; overflow: hidden; }
  .hf-scene.is-active { display: block; }
  .hf-editorial-bg, .hf-media-scrim { position: absolute; inset: 0; }
  .hf-scene-media { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .hf-split-top { position: absolute; top: 0; left: 0; right: 0; height: 50%; overflow: hidden; }
  .hf-split-bottom { position: absolute; bottom: 0; left: 0; right: 0; height: 50%; }
  .hf-content { position: relative; z-index: 2; width: 100%; height: 100%; padding: 130px 76px 170px 76px; display: flex; flex-direction: column; gap: 26px; }
  .hf-badge { align-self: flex-start; padding: 10px 22px; border-radius: 999px; font-size: 24px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; }
  .hf-title { font-weight: 800; line-height: 1.12; letter-spacing: -0.02em; }
  .hf-subtitle { line-height: 1.42; font-weight: 500; }
  .hf-caption-pill { margin-top: 12px; align-self: flex-start; background: rgba(15,17,21,0.78); color: #FFFFFF; padding: 14px 24px; border-radius: 16px; font-size: 27px; font-weight: 600; border-left: 4px solid ${palette.accent}; }
  .hf-brand-bar { position: absolute; z-index: 3; left: 68px; right: 68px; display: flex; align-items: center; gap: 16px; font-size: 24px; font-weight: 600; }
  .hf-logo { height: 52px; width: auto; max-width: 170px; object-fit: contain; border-radius: 10px; }
  .hf-brand-dot { width: 12px; height: 12px; border-radius: 999px; display: inline-block; }
  .hf-safezone { position: absolute; z-index: 10; inset: 0; pointer-events: none; border-top: ${fmt.isVideo ? '180px' : '64px'} solid rgba(245,158,11,0.16); border-bottom: ${fmt.isVideo ? '250px' : '64px'} solid rgba(245,158,11,0.16); }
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
<script>
(function(){
  var scenes = Array.prototype.slice.call(document.querySelectorAll('.hf-scene'));
  var meta = ${JSON.stringify(
    scenesMeta.map((m) => ({
      index: m.index,
      start: m.start,
      duration: m.duration,
      trimStart: m.trimStart,
      animation: m.animation,
    }))
  )};
  var vo = document.getElementById('hf-voiceover');
  var voVol = ${typeof project.voiceoverVolume === 'number' ? project.voiceoverVolume : 1};
  var pinned = ${pinnedIdx !== null ? pinnedIdx : 'null'};
  var isPlaying = false;

  window.__hfSeek = function(timeSec) {
    var t = Math.max(0, Number(timeSec) || 0);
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
        var local = pinned !== null ? 0.8 : Math.max(0, t - m.start);
        var progress = Math.min(1, local / 0.45);
        var content = el.querySelector('.hf-content');
        if (content) {
          if (m.animation === 'fade-up') {
            content.style.opacity = String(progress);
            content.style.transform = 'translateY(' + ((1 - progress) * 28).toFixed(1) + 'px)';
          } else if (m.animation === 'kinetic-pop') {
            content.style.opacity = String(progress);
            content.style.transform = 'scale(' + (0.94 + progress * 0.06).toFixed(3) + ')';
          } else if (m.animation === 'slide-left') {
            content.style.opacity = String(progress);
            content.style.transform = 'translateX(' + ((1 - progress) * 40).toFixed(1) + 'px)';
          } else {
            content.style.opacity = '1';
            content.style.transform = 'none';
          }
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
    window.__hfSeek(timeSec);
    if (vo) {
      if (isPlaying && vo.paused) vo.play().catch(function(){});
      else if (!isPlaying && !vo.paused) vo.pause();
    }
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
