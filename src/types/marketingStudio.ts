export type StudioFormat = 'reels' | 'post' | 'carousel' | 'story' | 'landscape';

export type StudioVisualTheme =
  | 'editorial-warm'
  | 'clinical-dark'
  | 'clean-light'
  | 'emerald-care'
  | 'minimal-contrast';

export type StudioSceneLayout =
  | 'hook'
  | 'media-focus'
  | 'split'
  | 'educational'
  | 'quote'
  | 'cta'
  | 'myth-truth'
  | 'checklist'
  | 'ig-question'
  | 'metric-stat'
  | 'before-after'
  | 'review-quote'
  | 'cta-profile';

export type StudioTransition = 'fade' | 'slide-up' | 'zoom' | 'cut';

export type StudioAnimation = 'fade-up' | 'kinetic-pop' | 'slide-left' | 'none';

export type StudioFontStyle = 'modern-sans' | 'editorial-serif' | 'bold-condensed';

export type StudioBodyFont = 'inter' | 'outfit' | 'serif';

export type StudioBrandSurfaceStyle = 'editorial-clean' | 'framed' | 'sharp' | 'organic';

export type StudioFontPairingId =
  | 'editorial-sereno'
  | 'clinica-contemporanea'
  | 'boutique-classica'
  | 'moderna-direta'
  | 'humanizada-suave';

export interface StudioVerbalIdentity {
  instagramHandle?: string;
  neighborhoodCity?: string;
  signature?: string;
  differentials?: string;
  avoidWords?: string;
}

export interface StudioSceneBlock {
  myth?: string;
  truth?: string;
  checklistItems?: string[];
  questionPrompt?: string;
  questionPlaceholder?: string;
  statValue?: string;
  statLabel?: string;
  reviewQuote?: string;
  reviewAuthor?: string;
  ctaLabel?: string;
  /** URLs (ou assets resolvidos) do comparativo antes/depois. */
  beforeImageUrl?: string;
  afterImageUrl?: string;
  beforeAssetId?: string;
  afterAssetId?: string;
  beforeLabel?: string;
  afterLabel?: string;
  tcleNote?: string;
}

export type StudioAmbientMusicTrack =
  | 'none'
  | 'calm-piano'
  | 'warm-acoustic'
  | 'minimal-pulse';

export interface StudioClonedVoiceProfile {
  provider: 'gemini' | 'fish_audio';
  voiceId: string;
  displayName: string;
  updatedAt: string;
}

export interface StudioCustomFont {
  id: string;
  family: string;
  fileName: string;
  url: string;
  format: 'truetype' | 'opentype' | 'woff2' | 'woff';
  uploadedAt: string;
}

export interface StudioBrandKit {
  enabled: boolean;
  palette: {
    primary: string;
    secondary: string;
    background: string;
    text: string;
    isDark: boolean;
  };
  headingFont: StudioFontStyle;
  bodyFont: StudioBodyFont;
  /** Família de fonte exata (Google Fonts ou fonte própria enviada) para títulos */
  headingFontFamily?: string;
  /** Família de fonte exata (Google Fonts ou fonte própria enviada) para textos */
  bodyFontFamily?: string;
  /** Fontes próprias enviadas pela clínica (.ttf, .otf, .woff2, .woff) */
  customFonts?: StudioCustomFont[];
  fontPairing?: StudioFontPairingId;
  surfaceStyle?: StudioBrandSurfaceStyle;
  photoDirection?: string;
  verbalIdentity?: StudioVerbalIdentity;
  useClinicLogo: boolean;
  customLogoDataUrl: string | null;
  logoPosition: 'top' | 'bottom';
  brandVoiceNotes: string;
  clonedVoice?: StudioClonedVoiceProfile | null;
  updatedAt: string;
}

export type StudioTemplateTone =
  | 'educativo'
  | 'acolhedor'
  | 'autoridade'
  | 'moderno'
  | 'institucional';

export interface StudioCustomPalette {
  bgPrimary: string;
  bgSecondary: string;
  textPrimary: string;
  textSecondary: string;
  accent: string;
  accentText: string;
  isDark: boolean;
}

export interface StudioExtractedStyle {
  sourceUrl: string;
  sourceUrls?: string[];
  platform: string;
  referenceTitle: string;
  thumbnailDataUrl?: string;
  styleName: string;
  styleNotes: string;
  typographyNotes: string;
  imageStyle: string;
  palette: StudioCustomPalette;
  recommendedFormat?: StudioFormat;
  recommendedLayout: StudioSceneLayout;
  recommendedAnimation: StudioAnimation;
  recommendedTransition: StudioTransition;
  recommendedPaceSec: number;
  fontStyle: StudioFontStyle;
  bodyFont?: StudioBodyFont;
  headingFontFamily?: string;
  bodyFontFamily?: string;
  fontPairing?: StudioFontPairingId;
  surfaceStyle?: StudioBrandSurfaceStyle;
  /** Movimento observado nos frames (zoom, cortes, texto sobre vídeo). */
  motionNotes?: string;
  /** Estilo de legenda observado (cinética, palavra destacada, barra). */
  captionNotes?: string;
  /** Quantos frames do vídeo foram realmente analisados. */
  sampledFrameCount?: number;
  /** 'measured' quando a paleta veio dos pixels da imagem, não da impressão da IA. */
  paletteSource?: 'measured' | 'ai';
}

export interface ReferenceLinkMetadata {
  url: string;
  platform: string;
  formatHint: StudioFormat;
  title: string;
  description: string;
  authorName?: string;
  themeColor?: string;
  thumbnailDataUrl?: string;
  /** Página web genérica aberta (fora das plataformas sociais suportadas). */
  isGenericWebPage?: boolean;
  /** Frames extras do vídeo (ex.: hq1/hq2/hq3 do YouTube), em ordem cronológica. */
  frameDataUrls?: string[];
  metadataRestricted: boolean;
}

export interface StudioTopicOption {
  id: string;
  label: string;
  category: string;
  defaultFormat: StudioFormat;
  cfoNote?: string;
  brief: string;
}

export type StudioClinicMediaCategory =
  | 'clinic'
  | 'team'
  | 'equipment'
  | 'care'
  | 'before_after'
  | 'other';

export type StudioPostCategory =
  | 'educativo'
  | 'antes_depois'
  | 'clinica'
  | 'autoridade'
  | 'bastidores'
  | 'institucional';

export type StudioEditorialStyleVariant =
  | 'magazine'
  | 'minimal-card'
  | 'bold-editorial'
  | 'organic-curves';

export interface StudioClinicMediaItem {
  id: string;
  dentistId?: string;
  kind?: 'image' | 'video' | 'audio';
  title: string;
  category: StudioClinicMediaCategory;
  description: string;
  tags: string[];
  /** Compressed JPEG/WebP data URL (<= 960px, capped <= 440KB for Firestore safety) */
  dataUrl: string;
  /** Persistent Vercel Blob HTTPS URL for large photos, videos, and AI voiceovers */
  blobUrl?: string;
  /** Lightweight JPEG thumbnail data URL (<= 360px) for fast gallery & multimodal AI */
  thumbnailDataUrl: string;
  mimeType: string;
  width: number;
  height: number;
  durationSec?: number;
  aiGenerated?: boolean;
  /** When true, AI automatically considers and integrates this photo into generated templates */
  autoUseInAI: boolean;
  /** For 'before_after' clinical cases (CFO-196/2019): identifies Antes vs Depois photo */
  beforeAfterRole?: 'before' | 'after';
  /** Shared case identifier grouping matching Antes + Depois photos of the same patient */
  caseGroup?: string;
  /** Explicit TCLE patient image-use consent confirmation per CFO-196/2019 */
  tcleAuthorized?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StudioMediaAsset {
  id: string;
  name: string;
  kind: 'image' | 'video';
  /** Runtime object URL, persistent data URL, or remote URL */
  url: string;
  /** Persistent Vercel Blob HTTPS URL when uploaded/generated */
  blobUrl?: string;
  /** Lightweight JPEG base64 data URL used for thumbnails and multimodal AI context */
  thumbnailDataUrl?: string;
  mimeType: string;
  durationSec?: number;
  width?: number;
  height?: number;
  aiGenerated?: boolean;
  /** Optional metadata when asset comes from the persistent clinic Media Library */
  source?: 'session' | 'library';
  category?: StudioClinicMediaCategory;
  description?: string;
  tags?: string[];
  autoUseInAI?: boolean;
  beforeAfterRole?: 'before' | 'after';
  caseGroup?: string;
  tcleAuthorized?: boolean;
}

export interface StudioScene {
  id: string;
  title: string;
  subtitle: string;
  caption: string;
  durationSec: number;
  layout: StudioSceneLayout;
  animation: StudioAnimation;
  transition: StudioTransition;
  assetId?: string | null;
  mediaTrimStartSec?: number;
  mediaTrimEndSec?: number;
  mediaFocusX?: number;
  mediaFocusY?: number;
  mediaZoom?: number;
  textAlign?: 'left' | 'center';
  fontScale?: number;
  dynamicSubtitles?: boolean;
  blockData?: StudioSceneBlock;
  overlayOpacity: number;
  badgeText?: string;
  aiImagePrompt?: string;
  generatedImageUrl?: string;
  videoUrl?: string;
  interactionId?: string;
  voiceoverText?: string;
  voiceoverUrl?: string;
  customHtmlOverlay?: string;
}

export interface StudioBrandOverlay {
  showLogo: boolean;
  showClinicName: boolean;
  showCro: boolean;
  showPhone: boolean;
  position: 'top' | 'bottom';
}

export interface StudioChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  appliedSummary?: string;
}

export type StudioPublishStatus =
  | 'draft'
  | 'scheduled'
  | 'publishing'
  | 'published'
  | 'failed';

export type StudioVoiceoverEngine =
  | 'gemini_cloned'
  | 'gemini_preset'
  | 'fish_audio';

export interface StudioHyperframesChapter {
  label: string;
  startSec: number;
}

export interface StudioCustomHyperframes {
  html: string;
  htmlBlobUrl?: string | null;
  durationSec: number;
  width: number;
  height: number;
  slideCount?: number;
  narrationScript?: string;
  chapters?: StudioHyperframesChapter[];
  engine: 'gsap-svg' | 'html-slides';
  updatedAt?: string;
}

export interface StudioProject {
  id: string;
  mode?: 'composition' | 'hyperframes_code' | 'video_edit';
  title: string;
  format: StudioFormat;
  theme: StudioVisualTheme;
  customStyle?: StudioExtractedStyle | null;
  customHyperframes?: StudioCustomHyperframes | null;
  layoutSuggestionReason?: string;
  campaignId?: string;
  campaignOrder?: number;
  campaignRationale?: string;
  postCategory?: StudioPostCategory;
  editorialStyleVariant?: StudioEditorialStyleVariant;
  scheduledDate?: string | null;
  scheduledTime?: string | null;
  publishStatus?: StudioPublishStatus;
  autoPublish?: boolean;
  publishedMediaUrls?: string[];
  instagramMediaId?: string;
  publishError?: string;
  googleCalendarEventId?: string;
  googleCalendarLink?: string;
  canvaDesignId?: string;
  canvaDesignUrl?: string;
  fps: number;
  scenes: StudioScene[];
  videoEdit?: StudioVideoEditProject | null;
  voiceoverUrl?: string | null;
  voiceoverEngine?: StudioVoiceoverEngine;
  originalAudioVolume?: number;
  voiceoverVolume?: number;
  ambientMusicTrack?: StudioAmbientMusicTrack;
  ambientMusicVolume?: number;
  trackingCode?: string;
  brandOverlay: StudioBrandOverlay;
  instagramCaption: string;
  hashtags: string[];
  promptHistory: StudioChatMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface StudioThemePalette {
  id: StudioVisualTheme;
  label: string;
  description: string;
  bgPrimary: string;
  bgSecondary: string;
  surfaceCard: string;
  textPrimary: string;
  textSecondary: string;
  accent: string;
  accentText: string;
  border: string;
  scrimTop: string;
  scrimBottom: string;
  isDark: boolean;
}

export interface StudioComplianceIssue {
  source: string;
  rule: string;
  matched: string;
  suggestion: string;
  severity: 'warning' | 'info';
}

export type StudioSubtitleStyle =
  | 'reels-highlight'
  | 'classic-bar'
  | 'minimal-editorial'
  | 'bold-outline';

export type StudioVideoFilter =
  | 'none'
  | 'warm-clinic'
  | 'crisp-bright'
  | 'editorial-contrast';

export interface StudioVideoClip {
  id: string;
  label: string;
  sourceStartSec: number;
  sourceEndSec: number;
  speed: number;
  zoom: number;
  transition: 'cut' | 'fade' | 'zoom';
  muted?: boolean;
}

export interface StudioSubtitleCue {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
  highlightWord?: string;
}

export interface StudioVideoKeyframe {
  timeSec: number;
  dataUrl: string;
}

export interface StudioVideoEditProject {
  id: string;
  title: string;
  aspectRatio: '9:16' | '4:5' | '1:1';
  sourceDurationSec: number;
  clips: StudioVideoClip[];
  subtitles: StudioSubtitleCue[];
  captionStyle: StudioSubtitleStyle;
  captionPosition: 'bottom' | 'center' | 'top';
  filter: StudioVideoFilter;
  overlayTitle: string;
  showBrandFooter: boolean;
  instagramCaption: string;
  hashtags: string[];
  lastAiSummary?: string;
  updatedAt: string;
}

export type StudioExportPlatform = 'reels' | 'tiktok';

export interface StudioPlatformExportPreset {
  id: StudioExportPlatform;
  label: string;
  shortLabel: string;
  aspectRatio: '9:16';
  targetWidth: number;
  targetHeight: number;
  fps: number;
  videoBitsPerSecond: number;
  maxDurationSec: number;
  filenameSuffix: string;
  safeZoneNote: string;
}


