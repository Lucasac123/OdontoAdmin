import {
  ReferenceLinkMetadata,
  StudioAmbientMusicTrack,
  StudioAnimation,
  StudioBodyFont,
  StudioBrandKit,
  StudioBrandOverlay,
  StudioBrandSurfaceStyle,
  StudioComplianceIssue,
  StudioCustomPalette,
  StudioExtractedStyle,
  StudioFontPairingId,
  StudioFontStyle,
  StudioFormat,
  StudioMediaAsset,
  StudioProject,
  StudioScene,
  StudioSceneBlock,
  StudioSceneLayout,
  StudioTemplateTone,
  StudioThemePalette,
  StudioTopicOption,
  StudioTransition,
  StudioVerbalIdentity,
  StudioVisualTheme,
} from '../types/marketingStudio';
import { checkCfoCompliance } from '../data/marketingTemplates';

export const STUDIO_FPS = 30;
export const MAX_STORED_STUDIO_PROJECTS = 24;

export const STUDIO_FORMATS: {
  id: StudioFormat;
  label: string;
  ratioLabel: string;
  width: number;
  height: number;
  isVideo: boolean;
  description: string;
}[] = [
  {
    id: 'reels',
    label: 'Reels (Vídeo)',
    ratioLabel: '9:16',
    width: 1080,
    height: 1920,
    isVideo: true,
    description: 'Vídeo vertical animado com cenas, legendas e cortes',
  },
  {
    id: 'carousel',
    label: 'Carrossel',
    ratioLabel: '4:5',
    width: 1080,
    height: 1350,
    isVideo: false,
    description: 'Sequência educativa de slides para o Feed',
  },
  {
    id: 'post',
    label: 'Post Feed',
    ratioLabel: '4:5',
    width: 1080,
    height: 1350,
    isVideo: false,
    description: 'Arte única em alta resolução para o Feed',
  },
  {
    id: 'story',
    label: 'Story',
    ratioLabel: '9:16',
    width: 1080,
    height: 1920,
    isVideo: true,
    description: 'Formato vertical rápido com safe-zone de Story',
  },
  {
    id: 'landscape',
    label: 'Vídeo 16:9',
    ratioLabel: '16:9',
    width: 1920,
    height: 1080,
    isVideo: true,
    description: 'Vídeo widescreen animado em motion graphics (HTML + GSAP + SVG)',
  },
];

export function getFormatConfig(format: StudioFormat) {
  return STUDIO_FORMATS.find((f) => f.id === format) || STUDIO_FORMATS[0];
}

export const STUDIO_THEMES: Record<StudioVisualTheme, StudioThemePalette> = {
  'editorial-warm': {
    id: 'editorial-warm',
    label: 'Editorial Quente',
    description: 'Elegante, acolhedor e alinhado à identidade clínica',
    bgPrimary: '#F7F3EC',
    bgSecondary: '#ECE4D8',
    surfaceCard: 'rgba(255, 255, 255, 0.88)',
    textPrimary: '#1C1917',
    textSecondary: '#57534E',
    accent: '#9A4A17',
    accentText: '#FFFFFF',
    border: 'rgba(28, 25, 23, 0.12)',
    scrimTop: 'rgba(20, 16, 14, 0.35)',
    scrimBottom: 'rgba(20, 16, 14, 0.84)',
    isDark: false,
  },
  'clinical-dark': {
    id: 'clinical-dark',
    label: 'Clínica Premium Escuro',
    description: 'Alto contraste sofisticado para Reels de autoridade',
    bgPrimary: '#121316',
    bgSecondary: '#1C1F26',
    surfaceCard: 'rgba(28, 31, 38, 0.86)',
    textPrimary: '#F8F7F4',
    textSecondary: '#B8B4AC',
    accent: '#D48C55',
    accentText: '#141210',
    border: 'rgba(248, 247, 244, 0.14)',
    scrimTop: 'rgba(10, 11, 14, 0.45)',
    scrimBottom: 'rgba(10, 11, 14, 0.88)',
    isDark: true,
  },
  'clean-light': {
    id: 'clean-light',
    label: 'Claro Clínico',
    description: 'Limpo, luminoso e educativo para prevenção e higiene',
    bgPrimary: '#F8FAFC',
    bgSecondary: '#E2E8F0',
    surfaceCard: 'rgba(255, 255, 255, 0.94)',
    textPrimary: '#0F172A',
    textSecondary: '#475569',
    accent: '#0369A1',
    accentText: '#FFFFFF',
    border: 'rgba(15, 23, 42, 0.10)',
    scrimTop: 'rgba(15, 23, 42, 0.35)',
    scrimBottom: 'rgba(15, 23, 42, 0.84)',
    isDark: false,
  },
  'emerald-care': {
    id: 'emerald-care',
    label: 'Saúde & Bem-Estar',
    description: 'Tons orgânicos de saúde bucal e cuidado preventivo',
    bgPrimary: '#0E2421',
    bgSecondary: '#163631',
    surfaceCard: 'rgba(22, 54, 49, 0.88)',
    textPrimary: '#F1F7F5',
    textSecondary: '#B6D0C9',
    accent: '#34D399',
    accentText: '#08201B',
    border: 'rgba(241, 247, 245, 0.14)',
    scrimTop: 'rgba(8, 24, 21, 0.42)',
    scrimBottom: 'rgba(8, 24, 21, 0.86)',
    isDark: true,
  },
  'minimal-contrast': {
    id: 'minimal-contrast',
    label: 'Minimalista P&B',
    description: 'Tipografia marcante estilo editorial contemporâneo',
    bgPrimary: '#FFFFFF',
    bgSecondary: '#F4F4F5',
    surfaceCard: 'rgba(244, 244, 245, 0.92)',
    textPrimary: '#111111',
    textSecondary: '#52525B',
    accent: '#18181B',
    accentText: '#FFFFFF',
    border: 'rgba(17, 17, 17, 0.12)',
    scrimTop: 'rgba(12, 12, 14, 0.38)',
    scrimBottom: 'rgba(12, 12, 14, 0.86)',
    isDark: false,
  },
};

export const STUDIO_LAYOUT_OPTIONS: { id: StudioSceneLayout; label: string }[] = [
  { id: 'hook', label: 'Abertura / Gancho' },
  { id: 'media-focus', label: 'Mídia em Destaque' },
  { id: 'split', label: 'Dividido (Mídia + Texto)' },
  { id: 'educational', label: 'Educativo / Dica' },
  { id: 'quote', label: 'Frase / Destaque' },
  { id: 'cta', label: 'Encerramento / CTA' },
  { id: 'myth-truth', label: 'Bloco Mito vs. Verdade' },
  { id: 'checklist', label: 'Bloco Checklist / Passo a Passo' },
  { id: 'ig-question', label: 'Bloco Caixinha de Pergunta' },
  { id: 'metric-stat', label: 'Bloco Número / Dado Clínico' },
  { id: 'before-after', label: 'Antes / Depois (comparativo)' },
  { id: 'review-quote', label: 'Bloco Depoimento Ético' },
  { id: 'cta-profile', label: 'Bloco Rodapé / Agendar' },
];

export const STUDIO_ANIMATION_OPTIONS: { id: StudioAnimation; label: string }[] = [
  { id: 'fade-up', label: 'Subida Suave' },
  { id: 'kinetic-pop', label: 'Entrada Dinâmica' },
  { id: 'slide-left', label: 'Deslize Lateral' },
  { id: 'none', label: 'Sem Animação' },
];

export const STUDIO_TRANSITION_OPTIONS: { id: StudioTransition; label: string }[] = [
  { id: 'fade', label: 'Fade Suave' },
  { id: 'slide-up', label: 'Deslizar p/ Cima' },
  { id: 'zoom', label: 'Zoom Suave' },
  { id: 'cut', label: 'Corte Seco' },
];

const VALID_FORMATS = new Set<StudioFormat>(['reels', 'post', 'carousel', 'story', 'landscape']);
const VALID_THEMES = new Set<StudioVisualTheme>([
  'editorial-warm',
  'clinical-dark',
  'clean-light',
  'emerald-care',
  'minimal-contrast',
]);
const VALID_LAYOUTS = new Set<StudioSceneLayout>([
  'hook',
  'media-focus',
  'split',
  'educational',
  'quote',
  'cta',
  'myth-truth',
  'checklist',
  'ig-question',
  'metric-stat',
  'before-after',
  'review-quote',
  'cta-profile',
]);
const VALID_ANIMATIONS = new Set<StudioAnimation>([
  'fade-up',
  'kinetic-pop',
  'slide-left',
  'none',
]);
const VALID_TRANSITIONS = new Set<StudioTransition>(['fade', 'slide-up', 'zoom', 'cut']);
const VALID_FONT_STYLES = new Set<StudioFontStyle>([
  'modern-sans',
  'editorial-serif',
  'bold-condensed',
]);

export const STUDIO_TEMPLATE_TONES: {
  id: StudioTemplateTone;
  label: string;
  guidance: string;
}[] = [
  {
    id: 'educativo',
    label: 'Educativo',
    guidance: 'Didático, claro e focado em orientar o paciente com simplicidade.',
  },
  {
    id: 'acolhedor',
    label: 'Acolhedor',
    guidance: 'Humano, próximo e empático, transmitindo confiança e conforto.',
  },
  {
    id: 'autoridade',
    label: 'Autoridade Clínica',
    guidance: 'Sofisticado, técnico na medida certa e embasado em ciência.',
  },
  {
    id: 'moderno',
    label: 'Dinâmico Reels',
    guidance: 'Ritmo ágil, títulos curtos de impacto e leitura imediata no celular.',
  },
  {
    id: 'institucional',
    label: 'Institucional',
    guidance: 'Elegante e focado na estrutura, equipe e diferenciais da clínica.',
  },
];

export const STUDIO_TOPIC_OPTIONS: StudioTopicOption[] = [
  {
    id: 'dicas-higiene',
    label: 'Dicas de Higiene',
    category: 'Prevenção',
    defaultFormat: 'carousel',
    brief:
      'Orientações práticas de escovação, uso do fio dental e higiene diária para evitar placa bacteriana e inflamação gengival.',
  },
  {
    id: 'clareamento',
    label: 'Campanha de Clareamento',
    category: 'Estética',
    defaultFormat: 'carousel',
    cfoNote:
      'Enquadramento ético CFO automático: sem descontos, preços ou promessas de resultado.',
    brief:
      'Apresentar o clareamento dental supervisionado com avaliação prévia individualizada, tirando dúvidas sobre segurança, sensibilidade e agendamento (respeitando integralmente o Código de Ética CFO sem divulgar preços ou descontos).',
  },
  {
    id: 'checkup-preventivo',
    label: 'Check-up Preventivo',
    category: 'Prevenção',
    defaultFormat: 'reels',
    brief:
      'Importância das consultas periódicas semestrais e da profilaxia profissional para diagnosticar alterações iniciais.',
  },
  {
    id: 'saude-gengival',
    label: 'Saúde da Gengiva',
    category: 'Periodontia',
    defaultFormat: 'post',
    brief:
      'Sinais de alerta como sangramento ao escovar e como o cuidado periodontal protege o sorriso e a saúde geral.',
  },
  {
    id: 'ortodontia-alinhadores',
    label: 'Ortodontia & Alinhadores',
    category: 'Ortodontia',
    defaultFormat: 'reels',
    brief:
      'Como o planejamento ortodôntico moderno contribui para função mastigatória, conforto e harmonia do sorriso.',
  },
  {
    id: 'lentes-estetica',
    label: 'Estética & Harmonização',
    category: 'Estética',
    defaultFormat: 'carousel',
    brief:
      'Planejamento individualizado e naturalidade em procedimentos estéticos odontológicos com preservação da estrutura dental.',
  },
  {
    id: 'bastidores-clinica',
    label: 'Bastidores da Clínica',
    category: 'Relacionamento',
    defaultFormat: 'reels',
    brief:
      'Mostrar o ambiente acolhedor, protocolos de biossegurança e a rotina de cuidado da equipe com cada paciente.',
  },
  {
    id: 'odontopediatria',
    label: 'Cuidado Infantil',
    category: 'Odontopediatria',
    defaultFormat: 'post',
    brief:
      'Primeira consulta odontológica na infância e hábitos saudáveis que criam uma relação positiva com o dentista.',
  },
];

export function sanitizeHexColor(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

/**
 * Computes a high-contrast foreground color (#FFFFFF or #141210) for any valid 6-digit hex color.
 */
export function computeContrastTextColor(hexColor: string): '#FFFFFF' | '#141210' {
  const safe = sanitizeHexColor(hexColor, '#9A4A17');
  const r = parseInt(safe.slice(1, 3), 16) / 255;
  const g = parseInt(safe.slice(3, 5), 16) / 255;
  const b = parseInt(safe.slice(5, 7), 16) / 255;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.56 ? '#141210' : '#FFFFFF';
}

function rgbToHex(r: number, g: number, b: number): string {
  const part = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${part(r)}${part(g)}${part(b)}`.toUpperCase();
}

/**
 * Mede uma paleta dos pixels de uma imagem (quantização por baldes 5-bit),
 * em vez de deixar a IA "chutar" as cores olhando a capa.
 * Pura e testável: recebe amostras RGB e devolve bg/texto/destaque com contraste.
 */
export function quantizePixelsToPalette(
  samples: Array<{ r: number; g: number; b: number }>
): StudioCustomPalette | null {
  const valid = samples.filter(
    (s) => Number.isFinite(s.r) && Number.isFinite(s.g) && Number.isFinite(s.b)
  );
  if (valid.length < 24) return null;

  const buckets = new Map<string, { r: number; g: number; b: number; n: number }>();
  for (const s of valid) {
    const key = `${s.r >> 5},${s.g >> 5},${s.b >> 5}`;
    const bucket = buckets.get(key) || { r: 0, g: 0, b: 0, n: 0 };
    bucket.r += s.r;
    bucket.g += s.g;
    bucket.b += s.b;
    bucket.n += 1;
    buckets.set(key, bucket);
  }

  const clusters = Array.from(buckets.values())
    .map((b) => {
      const r = b.r / b.n;
      const g = b.g / b.n;
      const bl = b.b / b.n;
      const max = Math.max(r, g, bl);
      const min = Math.min(r, g, bl);
      return {
        hex: rgbToHex(r, g, bl),
        n: b.n,
        luminance: (0.2126 * r + 0.7152 * g + 0.0722 * bl) / 255,
        saturation: max === 0 ? 0 : (max - min) / max,
      };
    })
    .sort((a, b) => b.n - a.n);

  if (clusters.length === 0) return null;

  // Fundo: cluster dominante; só troca se ele for saturado demais para ser fundo
  const dominant = clusters[0];
  const neutralDominant =
    clusters.find((c) => c.saturation < 0.45 && c.n >= dominant.n * 0.5) || dominant;
  const bg = neutralDominant;
  const isDark = bg.luminance < 0.42;

  // Texto: extremo oposto mais frequente (claro em fundo escuro e vice-versa).
  const lightest = clusters.reduce((acc, c) => (c.luminance > acc.luminance ? c : acc), clusters[0]);
  const darkest = clusters.reduce((acc, c) => (c.luminance < acc.luminance ? c : acc), clusters[0]);
  const textPrimary = isDark ? lightest : darkest;
  const textSecondary = [...clusters]
    .filter((c) => c.hex !== textPrimary.hex && c.hex !== bg.hex)
    .sort((a, b) => b.n - a.n)[0] || textPrimary;

  // Destaque: cluster mais saturado com presença mínima (cor de marca, não ruído).
  const accent =
    [...clusters]
      .filter((c) => c.saturation >= 0.32 && c.n >= valid.length * 0.02 && c.hex !== bg.hex)
      .sort((a, b) => b.saturation * Math.log(1 + b.n) - a.saturation * Math.log(1 + a.n))[0] ||
    clusters.find((c) => c.hex !== bg.hex) ||
    dominant;

  const secondary =
    clusters.find((c) => c.hex !== bg.hex && c.hex !== accent.hex && c.saturation < 0.3) || textSecondary;

  return {
    bgPrimary: bg.hex,
    bgSecondary: secondary.hex,
    textPrimary: textPrimary.hex,
    textSecondary: textSecondary.hex,
    accent: accent.hex,
    accentText: computeContrastTextColor(accent.hex),
    isDark,
  };
}

/**
 * Versão browser: desenha a imagem em canvas pequeno e mede a paleta dos pixels.
 * Retorna null fora do navegador ou se a imagem não carregar.
 */
export async function extractMeasuredPaletteFromDataUrl(
  dataUrl: string
): Promise<StudioCustomPalette | null> {
  if (typeof document === 'undefined' || !dataUrl) return null;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('image load failed'));
      image.src = dataUrl;
    });
    const size = 96;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;
    const samples: Array<{ r: number; g: number; b: number }> = [];
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 200) continue;
      samples.push({ r: data[i], g: data[i + 1], b: data[i + 2] });
    }
    return quantizePixelsToPalette(samples);
  } catch {
    return null;
  }
}

/**
 * Estima cortes de cena comparando assinaturas de frames (grade 4x4 de luminância).
 * Diferença média acima do limiar entre frames consecutivos conta como corte.
 */
export function estimateSceneCutsFromSignatures(
  signatures: number[][],
  threshold = 0.18
): number {
  let cuts = 0;
  for (let i = 1; i < signatures.length; i++) {
    const prev = signatures[i - 1];
    const curr = signatures[i];
    const len = Math.min(prev.length, curr.length);
    if (len === 0) continue;
    let sum = 0;
    for (let j = 0; j < len; j++) sum += Math.abs(curr[j] - prev[j]);
    if (sum / len > threshold) cuts += 1;
  }
  return cuts;
}

export const DEFAULT_STUDIO_BRAND_KIT: StudioBrandKit = {
  enabled: true,
  palette: {
    primary: '#9A4A17',
    secondary: '#ECE4D8',
    background: '#F7F3EC',
    text: '#1C1917',
    isDark: false,
  },
  headingFont: 'modern-sans',
  bodyFont: 'inter',
  fontPairing: 'editorial-sereno',
  surfaceStyle: 'editorial-clean',
  photoDirection: '',
  verbalIdentity: {
    instagramHandle: '',
    neighborhoodCity: '',
    signature: '',
    differentials: '',
    avoidWords: '',
  },
  useClinicLogo: true,
  customLogoDataUrl: null,
  logoPosition: 'bottom',
  brandVoiceNotes: '',
  updatedAt: '',
};

export const STUDIO_BRAND_PALETTE_PRESETS: {
  id: string;
  label: string;
  palette: StudioBrandKit['palette'];
}[] = [
  {
    id: 'editorial-terracota',
    label: 'Editorial Terracota',
    palette: {
      primary: '#9A4A17',
      secondary: '#ECE4D8',
      background: '#F7F3EC',
      text: '#1C1917',
      isDark: false,
    },
  },
  {
    id: 'clinica-escura',
    label: 'Clínica Escura',
    palette: {
      primary: '#D48C55',
      secondary: '#1C1F26',
      background: '#121316',
      text: '#F8F7F4',
      isDark: true,
    },
  },
  {
    id: 'azul-clinico',
    label: 'Azul Clínico',
    palette: {
      primary: '#0369A1',
      secondary: '#E2E8F0',
      background: '#F8FAFC',
      text: '#0F172A',
      isDark: false,
    },
  },
  {
    id: 'verde-bem-estar',
    label: 'Verde Bem-Estar',
    palette: {
      primary: '#10B981',
      secondary: '#163631',
      background: '#0E2421',
      text: '#F1F7F5',
      isDark: true,
    },
  },
];

export const STUDIO_HEADING_FONT_OPTIONS: {
  id: StudioFontStyle;
  label: string;
  description: string;
  sampleClass: string;
}[] = [
  {
    id: 'modern-sans',
    label: 'Sans Moderna',
    description: 'Limpa, geométrica e versátil para Reels e Feed',
    sampleClass: 'font-sans font-bold tracking-tight',
  },
  {
    id: 'editorial-serif',
    label: 'Editorial Serifada',
    description: 'Sofisticada e acolhedora para estética e autoridade',
    sampleClass: 'font-serif font-semibold',
  },
  {
    id: 'bold-condensed',
    label: 'Impacto Forte',
    description: 'Títulos marcantes de leitura imediata no celular',
    sampleClass: 'font-sans font-extrabold tracking-tight uppercase',
  },
];

export const STUDIO_BODY_FONT_OPTIONS: {
  id: StudioBodyFont;
  label: string;
  canvasFont: string;
}[] = [
  { id: 'inter', label: 'Inter (Clínica)', canvasFont: '"Inter", sans-serif' },
  { id: 'outfit', label: 'Outfit (Moderna)', canvasFont: '"Outfit", sans-serif' },
  { id: 'serif', label: 'Source Serif (Editorial)', canvasFont: '"Source Serif 4", Georgia, serif' },
];

const VALID_BODY_FONTS = new Set<StudioBodyFont>(['inter', 'outfit', 'serif']);
const MAX_LOGO_DATA_URL_LENGTH = 180_000;

function sanitizeLogoDataUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_LOGO_DATA_URL_LENGTH) return null;
  if (!/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function sanitizeStudioBrandKit(raw: unknown): StudioBrandKit {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_STUDIO_BRAND_KIT,
      palette: { ...DEFAULT_STUDIO_BRAND_KIT.palette },
      verbalIdentity: { ...DEFAULT_STUDIO_BRAND_KIT.verbalIdentity },
    };
  }
  const obj = raw as Record<string, any>;
  const rawPal = obj.palette && typeof obj.palette === 'object' ? obj.palette : {};
  const isDark = Boolean(rawPal.isDark);
  const validPairIds = new Set(STUDIO_FONT_PAIRINGS.map((p) => p.id));
  const validSurfaceIds = new Set(STUDIO_SURFACE_STYLES.map((s) => s.id));
  const fontPairing: StudioFontPairingId | undefined = validPairIds.has(obj.fontPairing)
    ? obj.fontPairing
    : undefined;
  const surfaceStyle: StudioBrandSurfaceStyle = validSurfaceIds.has(obj.surfaceStyle)
    ? obj.surfaceStyle
    : 'editorial-clean';
  const rawVerbal = obj.verbalIdentity && typeof obj.verbalIdentity === 'object' ? obj.verbalIdentity : {};
  const verbalIdentity: StudioVerbalIdentity = {
    instagramHandle:
      typeof rawVerbal.instagramHandle === 'string'
        ? rawVerbal.instagramHandle.trim().slice(0, 60)
        : '',
    neighborhoodCity:
      typeof rawVerbal.neighborhoodCity === 'string'
        ? rawVerbal.neighborhoodCity.trim().slice(0, 80)
        : '',
    signature:
      typeof rawVerbal.signature === 'string'
        ? rawVerbal.signature.trim().slice(0, 140)
        : '',
    differentials:
      typeof rawVerbal.differentials === 'string'
        ? rawVerbal.differentials.trim().slice(0, 220)
        : '',
    avoidWords:
      typeof rawVerbal.avoidWords === 'string'
        ? rawVerbal.avoidWords.trim().slice(0, 180)
        : '',
  };

  return {
    enabled: obj.enabled === undefined ? true : Boolean(obj.enabled),
    palette: {
      primary: sanitizeHexColor(rawPal.primary, DEFAULT_STUDIO_BRAND_KIT.palette.primary),
      secondary: sanitizeHexColor(
        rawPal.secondary,
        isDark ? '#1C1F26' : DEFAULT_STUDIO_BRAND_KIT.palette.secondary
      ),
      background: sanitizeHexColor(
        rawPal.background,
        isDark ? '#121316' : DEFAULT_STUDIO_BRAND_KIT.palette.background
      ),
      text: sanitizeHexColor(
        rawPal.text,
        isDark ? '#F8F7F4' : DEFAULT_STUDIO_BRAND_KIT.palette.text
      ),
      isDark,
    },
    headingFont: VALID_FONT_STYLES.has(obj.headingFont)
      ? obj.headingFont
      : DEFAULT_STUDIO_BRAND_KIT.headingFont,
    bodyFont: VALID_BODY_FONTS.has(obj.bodyFont)
      ? obj.bodyFont
      : DEFAULT_STUDIO_BRAND_KIT.bodyFont,
    ...(typeof obj.headingFontFamily === 'string' && obj.headingFontFamily.trim()
      ? { headingFontFamily: obj.headingFontFamily.replace(/["'<>\\;{}]/g, '').trim().slice(0, 64) }
      : {}),
    ...(typeof obj.bodyFontFamily === 'string' && obj.bodyFontFamily.trim()
      ? { bodyFontFamily: obj.bodyFontFamily.replace(/["'<>\\;{}]/g, '').trim().slice(0, 64) }
      : {}),
    ...(Array.isArray(obj.customFonts)
      ? {
          customFonts: obj.customFonts
            .filter(
              (f: any) =>
                f &&
                typeof f === 'object' &&
                typeof f.family === 'string' &&
                f.family.trim() &&
                typeof f.url === 'string' &&
                (f.url.startsWith('https://') || f.url.startsWith('data:'))
            )
            .slice(0, 8)
            .map((f: any) => ({
              id: typeof f.id === 'string' && f.id.trim() ? f.id.trim().slice(0, 60) : `font-${Math.random().toString(36).slice(2, 8)}`,
              family: f.family.replace(/["'<>\\;{}]/g, '').trim().slice(0, 64),
              fileName: typeof f.fileName === 'string' ? f.fileName.trim().slice(0, 100) : 'fonte.ttf',
              url: f.url.trim(),
              format:
                f.format === 'opentype' || f.format === 'woff2' || f.format === 'woff'
                  ? f.format
                  : 'truetype',
              uploadedAt: typeof f.uploadedAt === 'string' ? f.uploadedAt : '',
            })),
        }
      : {}),
    fontPairing,
    surfaceStyle,
    photoDirection:
      typeof obj.photoDirection === 'string'
        ? obj.photoDirection.trim().slice(0, 260)
        : '',
    verbalIdentity,
    useClinicLogo: obj.useClinicLogo === undefined ? true : Boolean(obj.useClinicLogo),
    customLogoDataUrl: sanitizeLogoDataUrl(obj.customLogoDataUrl),
    logoPosition: obj.logoPosition === 'top' ? 'top' : 'bottom',
    brandVoiceNotes:
      typeof obj.brandVoiceNotes === 'string'
        ? obj.brandVoiceNotes.trim().slice(0, 200)
        : '',
    clonedVoice:
      obj.clonedVoice &&
      typeof obj.clonedVoice === 'object' &&
      typeof obj.clonedVoice.voiceId === 'string' &&
      obj.clonedVoice.voiceId.trim()
        ? {
            provider:
              obj.clonedVoice.provider === 'fish_audio' ? 'fish_audio' : 'gemini',
            voiceId: obj.clonedVoice.voiceId.trim().slice(0, 140),
            displayName:
              typeof obj.clonedVoice.displayName === 'string' &&
              obj.clonedVoice.displayName.trim()
                ? obj.clonedVoice.displayName.trim().slice(0, 60)
                : 'Minha Voz IA',
            updatedAt:
              typeof obj.clonedVoice.updatedAt === 'string'
                ? obj.clonedVoice.updatedAt
                : '',
          }
        : null,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : '',
  };
}

export function brandKitToCustomStyle(
  brandKit: StudioBrandKit,
  clinicName: string
): StudioExtractedStyle {
  const safe = sanitizeStudioBrandKit(brandKit);
  const headingMeta =
    STUDIO_HEADING_FONT_OPTIONS.find((f) => f.id === safe.headingFont) ||
    STUDIO_HEADING_FONT_OPTIONS[0];
  const bodyMeta =
    STUDIO_BODY_FONT_OPTIONS.find((f) => f.id === safe.bodyFont) ||
    STUDIO_BODY_FONT_OPTIONS[0];

  const pairMeta = safe.fontPairing
    ? STUDIO_FONT_PAIRINGS.find((p) => p.id === safe.fontPairing)
    : undefined;

  const headingLabel = safe.headingFontFamily || headingMeta.label;
  const bodyLabel = safe.bodyFontFamily || bodyMeta.label;

  return {
    sourceUrl: 'brand-kit://clinic',
    platform: 'Identidade da Clínica',
    referenceTitle: clinicName || 'Identidade Visual',
    styleName: `Identidade · ${clinicName || 'Clínica'}`,
    styleNotes:
      safe.brandVoiceNotes ||
      `Paleta e tipografia oficiais salvas da clínica (${pairMeta?.description || `${headingLabel} + ${bodyLabel}`}).`,
    typographyNotes: `Títulos em ${headingLabel} e textos em ${bodyLabel}.`,
    imageStyle:
      safe.photoDirection ||
      'Visual alinhado à identidade oficial da clínica com logotipo e contraste legível.',
    palette: {
      bgPrimary: safe.palette.background,
      bgSecondary: safe.palette.secondary,
      textPrimary: safe.palette.text,
      textSecondary: safe.palette.isDark ? '#CBD5E1' : '#57534E',
      accent: safe.palette.primary,
      accentText: computeContrastTextColor(safe.palette.primary),
      isDark: safe.palette.isDark,
    },
    recommendedLayout: 'hook',
    recommendedAnimation: 'fade-up',
    recommendedTransition: 'fade',
    recommendedPaceSec: 3.5,
    fontStyle: safe.headingFont,
    bodyFont: safe.bodyFont,
    ...(safe.headingFontFamily ? { headingFontFamily: safe.headingFontFamily } : {}),
    ...(safe.bodyFontFamily ? { bodyFontFamily: safe.bodyFontFamily } : {}),
    ...(safe.fontPairing ? { fontPairing: safe.fontPairing } : {}),
    surfaceStyle: safe.surfaceStyle || 'editorial-clean',
  };
}

export function applyBrandKitToProject(
  project: StudioProject,
  brandKit: StudioBrandKit,
  clinicName: string
): StudioProject {
  const safe = sanitizeStudioBrandKit(brandKit);
  return {
    ...project,
    customStyle: brandKitToCustomStyle(safe, clinicName),
    brandOverlay: {
      ...project.brandOverlay,
      showLogo: true,
      showClinicName: true,
      position: safe.logoPosition,
    },
    updatedAt: new Date().toISOString(),
  };
}

export function resolveEffectivePalette(project: StudioProject): StudioThemePalette {
  const base = STUDIO_THEMES[project.theme] || STUDIO_THEMES['editorial-warm'];
  const custom = project.customStyle?.palette;
  if (!custom) return base;

  const isDark = Boolean(custom.isDark);
  return {
    ...base,
    bgPrimary: sanitizeHexColor(custom.bgPrimary, base.bgPrimary),
    bgSecondary: sanitizeHexColor(custom.bgSecondary, base.bgSecondary),
    textPrimary: sanitizeHexColor(custom.textPrimary, isDark ? '#F8F7F4' : '#18181B'),
    textSecondary: sanitizeHexColor(custom.textSecondary, isDark ? '#CBD5E1' : '#52525B'),
    accent: sanitizeHexColor(custom.accent, base.accent),
    accentText: sanitizeHexColor(custom.accentText, isDark ? '#111111' : '#FFFFFF'),
    border: isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(17, 17, 17, 0.12)',
    surfaceCard: isDark ? 'rgba(20, 22, 28, 0.88)' : 'rgba(255, 255, 255, 0.90)',
    scrimTop: isDark ? 'rgba(10, 11, 14, 0.45)' : 'rgba(15, 23, 42, 0.35)',
    scrimBottom: isDark ? 'rgba(10, 11, 14, 0.88)' : 'rgba(15, 23, 42, 0.84)',
    isDark,
  };
}

const DEFAULT_TYPOGRAPHY_NOTES: Record<StudioFontStyle, string> = {
  'modern-sans': 'Sans-serif geométrica limpa com contraste claro entre título e legenda.',
  'editorial-serif': 'Tipografia editorial serifada com títulos elegantes e apoio discreto.',
  'bold-condensed': 'Títulos condensados de alto impacto para leitura rápida no feed e Reels.',
};

/**
 * Splits a single-line or multi-line input into up to maxLinks normalized HTTP(S) URLs.
 */
export function parseReferenceLinkList(rawInput: string, maxLinks = 3): string[] {
  if (!rawInput || !rawInput.trim()) return [];
  const tokens = rawInput
    .split(/[\s,;]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const unique: string[] = [];
  const seen = new Set<string>();

  for (const token of tokens) {
    const candidate = /^https?:\/\//i.test(token) ? token : `https://${token}`;
    try {
      const parsed = new URL(candidate);
      if (
        (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        parsed.hostname.includes('.')
      ) {
        const normalized = parsed.toString();
        if (!seen.has(normalized)) {
          seen.add(normalized);
          unique.push(normalized);
        }
      }
    } catch {
      // Ignore malformed token
    }
    if (unique.length >= maxLinks) break;
  }

  return unique;
}

export function parseExtractedStyleFromAI(
  rawText: string,
  meta: ReferenceLinkMetadata,
  sourceUrls?: string[]
): StudioExtractedStyle {
  const jsonCandidate = extractJsonString(rawText);
  let parsed: any;
  try {
    parsed = JSON.parse(jsonCandidate);
  } catch {
    throw new Error(
      'A IA não retornou o estilo visual em formato JSON válido. Tente novamente.'
    );
  }

  const pal = parsed?.palette || {};
  const isDark = Boolean(pal.isDark);

  const recommendedFormat: StudioFormat = VALID_FORMATS.has(parsed?.recommendedFormat)
    ? parsed.recommendedFormat
    : meta.formatHint;

  const recommendedLayout: StudioSceneLayout = VALID_LAYOUTS.has(parsed?.recommendedLayout)
    ? parsed.recommendedLayout
    : 'hook';

  const recommendedAnimation: StudioAnimation = VALID_ANIMATIONS.has(
    parsed?.recommendedAnimation
  )
    ? parsed.recommendedAnimation
    : 'fade-up';

  const recommendedTransition: StudioTransition = VALID_TRANSITIONS.has(
    parsed?.recommendedTransition
  )
    ? parsed.recommendedTransition
    : 'fade';

  const fontStyle: StudioFontStyle = VALID_FONT_STYLES.has(parsed?.fontStyle)
    ? parsed.fontStyle
    : 'modern-sans';

  const normalizedUrls = Array.isArray(sourceUrls) && sourceUrls.length > 0
    ? sourceUrls.slice(0, 3)
    : [meta.url];

  return {
    sourceUrl: meta.url,
    sourceUrls: normalizedUrls,
    platform: meta.platform,
    referenceTitle: meta.title || `Referência ${meta.platform}`,
    thumbnailDataUrl: meta.thumbnailDataUrl,
    styleName:
      typeof parsed?.styleName === 'string' && parsed.styleName.trim()
        ? parsed.styleName.trim().slice(0, 64)
        : `Estilo ${meta.platform}`,
    styleNotes:
      typeof parsed?.styleNotes === 'string' && parsed.styleNotes.trim()
        ? parsed.styleNotes.trim().slice(0, 220)
        : 'Direção visual adaptada a partir da referência enviada.',
    typographyNotes:
      typeof parsed?.typographyNotes === 'string' && parsed.typographyNotes.trim()
        ? parsed.typographyNotes.trim().slice(0, 180)
        : DEFAULT_TYPOGRAPHY_NOTES[fontStyle],
    imageStyle:
      typeof parsed?.imageStyle === 'string' && parsed.imageStyle.trim()
        ? parsed.imageStyle.trim().slice(0, 180)
        : 'Composição limpa com contraste suave, luz natural e destaque para o conteúdo educativo.',
    palette: {
      bgPrimary: sanitizeHexColor(pal.bgPrimary, isDark ? '#14161B' : '#F6F4EF'),
      bgSecondary: sanitizeHexColor(pal.bgSecondary, isDark ? '#1E222B' : '#EAE4DA'),
      textPrimary: sanitizeHexColor(pal.textPrimary, isDark ? '#F8F7F4' : '#18181B'),
      textSecondary: sanitizeHexColor(pal.textSecondary, isDark ? '#B9BDC6' : '#52525B'),
      accent: sanitizeHexColor(pal.accent, meta.themeColor || '#9A4A17'),
      accentText: sanitizeHexColor(pal.accentText, '#FFFFFF'),
      isDark,
    },
    recommendedFormat,
    recommendedLayout,
    recommendedAnimation,
    recommendedTransition,
    recommendedPaceSec: Number(clampNumber(parsed?.recommendedPaceSec, 2, 7, 3.5).toFixed(1)),
    fontStyle,
    ...(typeof parsed?.motionNotes === 'string' && parsed.motionNotes.trim()
      ? { motionNotes: parsed.motionNotes.trim().slice(0, 220) }
      : {}),
    ...(typeof parsed?.captionNotes === 'string' && parsed.captionNotes.trim()
      ? { captionNotes: parsed.captionNotes.trim().slice(0, 220) }
      : {}),
  };
}

export function applyExtractedStyleToProject(
  project: StudioProject,
  style: StudioExtractedStyle
): StudioProject {
  const isVideoFormat = project.format === 'reels' || project.format === 'story';
  const nextScenes = project.scenes.map((scene, idx) => {
    // Ritmo da referência aplicado com variação: hook mais curto, miolo no ritmo,
    // encerramento mais longo. Antes todas as cenas ficavam com a mesma duração.
    let durationSec = scene.durationSec;
    if (isVideoFormat) {
      const pace = style.recommendedPaceSec;
      if (project.scenes.length >= 3 && idx === 0) {
        durationSec = Number(Math.max(2, pace * 0.75).toFixed(1));
      } else if (project.scenes.length >= 3 && idx === project.scenes.length - 1) {
        durationSec = Number(Math.min(7, pace * 1.25).toFixed(1));
      } else {
        durationSec = pace;
      }
    }
    return {
      ...scene,
      durationSec,
      animation: style.recommendedAnimation,
      transition: style.recommendedTransition,
      layout: idx === 0 && scene.layout !== 'cta' ? style.recommendedLayout : scene.layout,
    };
  });

  const linkCount = style.sourceUrls?.length || 1;
  const sourceLabel =
    linkCount > 1 ? `${linkCount} links de referência (${style.platform})` : style.platform;

  return {
    ...project,
    customStyle: style,
    layoutSuggestionReason: `Diretrizes visuais de ${sourceLabel}: ${style.typographyNotes} ${style.imageStyle}`.slice(
      0,
      260
    ),
    scenes: nextScenes,
    updatedAt: new Date().toISOString(),
  };
}

export function createStudioId(prefix = 'studio'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export const DEFAULT_BRAND_OVERLAY: StudioBrandOverlay = {
  showLogo: true,
  showClinicName: true,
  showCro: true,
  showPhone: true,
  position: 'bottom',
};

export interface StudioPresetTemplate {
  id: string;
  name: string;
  summary: string;
  format: StudioFormat;
  theme: StudioVisualTheme;
  scenes: Omit<StudioScene, 'id'>[];
  instagramCaption: string;
  hashtags: string[];
}

export const STUDIO_PRESET_TEMPLATES: StudioPresetTemplate[] = [
  {
    id: 'reels-prevencao',
    name: 'Reels: Check-up Preventivo',
    summary: '4 cenas rápidas (14s) explicando a importância da avaliação periódica.',
    format: 'reels',
    theme: 'clinical-dark',
    scenes: [
      {
        title: 'Você sabia que 6 meses fazem toda diferença?',
        subtitle: 'Cuidar antes de doer é o segredo de um sorriso saudável.',
        caption: 'Prevenção evita tratamentos complexos.',
        durationSec: 3.5,
        layout: 'hook',
        animation: 'kinetic-pop',
        transition: 'fade',
        overlayOpacity: 0.45,
        badgeText: 'Saúde Bucal',
      },
      {
        title: 'O que avaliamos no check-up',
        subtitle: 'Higiene gengival, desgaste dentário e prevenção de cáries silenciosas.',
        caption: 'Cada detalhe conta no diagnóstico precoce.',
        durationSec: 4,
        layout: 'educational',
        animation: 'fade-up',
        transition: 'slide-up',
        overlayOpacity: 0.45,
        badgeText: 'Etapa 01',
      },
      {
        title: 'Profilaxia profissional completa',
        subtitle: 'Remove placa bacteriana e tártaro onde a escova não alcança.',
        caption: 'Mais conforto e proteção no dia a dia.',
        durationSec: 3.5,
        layout: 'media-focus',
        animation: 'slide-left',
        transition: 'zoom',
        overlayOpacity: 0.48,
        badgeText: 'Etapa 02',
      },
      {
        title: 'Agende sua avaliação preventiva',
        subtitle: 'Converse com nossa equipe e escolha o melhor horário para você.',
        caption: 'Link e WhatsApp na bio.',
        durationSec: 3,
        layout: 'cta',
        animation: 'fade-up',
        transition: 'fade',
        overlayOpacity: 0.5,
        badgeText: 'Agendamento',
      },
    ],
    instagramCaption:
      'Manter o acompanhamento preventivo a cada 6 meses ajuda a identificar alterações iniciais na gengiva e nos dentes antes que causem desconforto. Agende sua avaliação clínica e cuide do seu sorriso com tranquilidade.',
    hashtags: ['#odontologiapreventiva', '#saudebucal', '#checkupodontologico', '#sorrisosaudavel'],
  },
  {
    id: 'reels-hyperframes-cinema',
    name: 'Reels Cinema: Foto + Número + Antes/Depois',
    summary:
      '5 cenas no padrão dos vídeos Hyperframes: foto do consultório em tela cheia, número gigante animado, checklist, comparativo antes/depois e CTA. Atribua fotos da clínica nas cenas 1, 2 e 4.',
    format: 'reels',
    theme: 'clinical-dark',
    scenes: [
      {
        title: 'Seu sorriso merece esse cuidado',
        subtitle: 'Bastidores reais da nossa clínica, sem filtros.',
        caption: 'Cuidado real, todos os dias.',
        durationSec: 3,
        layout: 'media-focus',
        animation: 'kinetic-pop',
        transition: 'zoom',
        overlayOpacity: 0.5,
        badgeText: 'Bastidores',
        dynamicSubtitles: true,
      },
      {
        title: 'De quanto em quanto tempo?',
        subtitle: '',
        caption: 'Prevenção é o melhor tratamento.',
        durationSec: 3.5,
        layout: 'metric-stat',
        animation: 'fade-up',
        transition: 'fade',
        overlayOpacity: 0.45,
        badgeText: 'Prevenção',
        dynamicSubtitles: true,
        blockData: {
          statValue: '6 meses',
          statLabel: 'Intervalo médio recomendado para a revisão preventiva.',
        },
      },
      {
        title: 'No check-up, avaliamos tudo',
        subtitle: 'Passo a passo da avaliação completa.',
        caption: 'Cada detalhe importa.',
        durationSec: 4,
        layout: 'checklist',
        animation: 'fade-up',
        transition: 'slide-up',
        overlayOpacity: 0.45,
        badgeText: 'Check-up',
        dynamicSubtitles: true,
        blockData: {
          checklistItems: [
            'Saúde da gengiva e dos tecidos',
            'Desgaste e mordida',
            'Restaurações e próteses',
            'Sinais iniciais de cárie',
          ],
        },
      },
      {
        title: 'Evolução acompanhada de perto',
        subtitle: 'Planejamento individualizado, resultado natural.',
        caption: 'Antes e depois do seu planejamento.',
        durationSec: 4,
        layout: 'before-after',
        animation: 'fade-up',
        transition: 'zoom',
        overlayOpacity: 0.45,
        badgeText: 'Evolução',
        dynamicSubtitles: true,
        blockData: {
          beforeLabel: 'Antes',
          afterLabel: 'Depois',
        },
      },
      {
        title: 'Agende sua avaliação',
        subtitle: 'Escolha o melhor horário com nossa equipe.',
        caption: 'Link e WhatsApp na bio.',
        durationSec: 3,
        layout: 'cta-profile',
        animation: 'kinetic-pop',
        transition: 'fade',
        overlayOpacity: 0.5,
        badgeText: 'Agendamento',
        dynamicSubtitles: true,
        blockData: {
          ctaLabel: 'Agendar avaliação pelo WhatsApp',
        },
      },
    ],
    instagramCaption:
      'Conheça nossa rotina de cuidado: avaliação completa, prevenção a cada 6 meses e planejamento individualizado. Agende sua avaliação e cuide do seu sorriso com tranquilidade.',
    hashtags: ['#odontologia', '#saudebucal', '#checkupodontologico', '#sorrisosaudavel'],
  },
  {
    id: 'carousel-clareamento',
    name: 'Carrossel: Mitos do Clareamento',
    summary: '4 slides educativos (4:5) esclarecendo dúvidas frequentes com ética CFO.',
    format: 'carousel',
    theme: 'editorial-warm',
    scenes: [
      {
        title: 'Clareamento dental: o que você precisa saber antes',
        subtitle: 'Deslize para entender como funciona o protocolo clínico seguro.',
        caption: 'Informação segura com acompanhamento profissional.',
        durationSec: 4,
        layout: 'hook',
        animation: 'fade-up',
        transition: 'fade',
        overlayOpacity: 0.4,
        badgeText: 'Guia Educativo',
      },
      {
        title: '01. Avaliação prévia é indispensável',
        subtitle: 'Antes de clarear, verificamos saúde gengival, restaurações e sensibilidade.',
        caption: 'Cada sorriso exige planejamento individual.',
        durationSec: 4,
        layout: 'educational',
        animation: 'fade-up',
        transition: 'slide-up',
        overlayOpacity: 0.42,
        badgeText: 'Slide 02',
      },
      {
        title: '02. Receitas caseiras podem danificar o esmalte',
        subtitle: 'Substâncias abrasivas sem supervisão desgastam os dentes e aumentam a sensibilidade.',
        caption: 'Priorize sempre técnicas validadas clinicamente.',
        durationSec: 4,
        layout: 'quote',
        animation: 'fade-up',
        transition: 'fade',
        overlayOpacity: 0.42,
        badgeText: 'Slide 03',
      },
      {
        title: 'Tire suas dúvidas em consulta',
        subtitle: 'Avaliamos o protocolo mais indicado para a saúde e estética do seu sorriso.',
        caption: 'Envie uma mensagem para agendar sua avaliação.',
        durationSec: 4,
        layout: 'cta',
        animation: 'fade-up',
        transition: 'fade',
        overlayOpacity: 0.45,
        badgeText: 'Agende sua Avaliação',
      },
    ],
    instagramCaption:
      'Pensando em realizar clareamento dental? O primeiro passo é sempre uma avaliação clínica individualizada para analisar o esmalte, a gengiva e indicar a técnica mais segura para o seu caso. Salve este carrossel para consultar depois.',
    hashtags: ['#clareamentodental', '#odontologiaetica', '#esteticadental', '#saudebucal'],
  },
  {
    id: 'reels-bastidores',
    name: 'Reels: Bastidores do Consultório',
    summary: 'Ideal para combinar com vídeos gravados no celular mostrando o ambiente.',
    format: 'reels',
    theme: 'emerald-care',
    scenes: [
      {
        title: 'Um pouco da nossa rotina por aqui',
        subtitle: 'Biossegurança, planejamento e cuidado em cada atendimento.',
        caption: 'Bastidores preparados para receber você.',
        durationSec: 3.5,
        layout: 'media-focus',
        animation: 'kinetic-pop',
        transition: 'fade',
        overlayOpacity: 0.42,
        badgeText: 'Bastidores',
      },
      {
        title: 'Ambiente pensado para o seu conforto',
        subtitle: 'Cada etapa do atendimento é explicada com calma e transparência.',
        caption: 'Atendimento humanizado do início ao fim.',
        durationSec: 4,
        layout: 'split',
        animation: 'fade-up',
        transition: 'slide-up',
        overlayOpacity: 0.45,
        badgeText: 'Experiência',
      },
      {
        title: 'Será um prazer receber você',
        subtitle: 'Agende sua consulta pelo WhatsApp da clínica.',
        caption: 'Horários disponíveis durante a semana.',
        durationSec: 3.5,
        layout: 'cta',
        animation: 'fade-up',
        transition: 'fade',
        overlayOpacity: 0.5,
        badgeText: 'Nossa Clínica',
      },
    ],
    instagramCaption:
      'Cuidar da saúde bucal começa em um ambiente acolhedor, organizado e com protocolos rigorosos de biossegurança. Venha conhecer nossa equipe e conversar sobre o seu acompanhamento preventivo.',
    hashtags: ['#consultorioodontologico', '#atendimentohumanizado', '#odontologia', '#bemestar'],
  },
  {
    id: 'post-higiene',
    name: 'Post Feed: Escovação e Fio Dental',
    summary: 'Arte única (4:5) limpa e objetiva para engajamento e salvamentos.',
    format: 'post',
    theme: 'clean-light',
    scenes: [
      {
        title: 'Fio dental antes ou depois da escovação?',
        subtitle:
          'Usar o fio dental antes ajuda a remover resíduos entre os dentes e facilita a ação do creme dental com flúor.',
        caption: 'Pequenos hábitos diários protegem sua gengiva.',
        durationSec: 5,
        layout: 'educational',
        animation: 'fade-up',
        transition: 'fade',
        overlayOpacity: 0.35,
        badgeText: 'Dica Prática',
      },
    ],
    instagramCaption:
      'Uma dúvida muito comum no consultório: o fio dental antes da escovação auxilia na limpeza dos espaços interdentais e melhora o alcance do creme dental. Qual hábito você gostaria de ver explicado no próximo post?',
    hashtags: ['#higienebucal', '#fiodental', '#prevencao', '#dentista'],
  },
];

export function createProjectFromPreset(
  preset: StudioPresetTemplate,
  assets: StudioMediaAsset[] = []
): StudioProject {
  const now = new Date().toISOString();
  const scenes: StudioScene[] = preset.scenes.map((scene, idx) => ({
    ...scene,
    id: createStudioId('scene'),
    assetId: assets[idx]?.id ?? (assets.length > 0 && scene.layout === 'media-focus' ? assets[0].id : null),
  }));

  return {
    id: createStudioId('proj'),
    title: preset.name,
    format: preset.format,
    theme: preset.theme,
    fps: STUDIO_FPS,
    scenes,
    brandOverlay: { ...DEFAULT_BRAND_OVERLAY },
    instagramCaption: preset.instagramCaption,
    hashtags: [...preset.hashtags],
    promptHistory: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function createBlankScene(index: number): StudioScene {
  return {
    id: createStudioId('scene'),
    title: `Cena ${index + 1}`,
    subtitle: 'Adicione sua mensagem educativa ou peça à IA para reescrever.',
    caption: 'Cuidado odontológico com ética e clareza.',
    durationSec: 3.5,
    layout: 'educational',
    animation: 'fade-up',
    transition: 'fade',
    assetId: null,
    mediaFocusX: 50,
    mediaFocusY: 50,
    mediaZoom: 1,
    textAlign: 'left',
    fontScale: 1,
    dynamicSubtitles: true,
    overlayOpacity: 0.45,
    badgeText: `Cena 0${index + 1}`,
  };
}

export function getTotalDurationSeconds(scenes: StudioScene[]): number {
  if (!Array.isArray(scenes) || scenes.length === 0) return 0;
  return scenes.reduce((sum, s) => sum + clampNumber(s.durationSec, 1, 30, 3.5), 0);
}

export function getTotalFrames(scenes: StudioScene[], fps = STUDIO_FPS): number {
  const totalSec = getTotalDurationSeconds(scenes);
  return Math.max(1, Math.round(totalSec * fps));
}

export interface ActiveSceneFrameInfo {
  scene: StudioScene;
  sceneIndex: number;
  localTimeSec: number;
  progress: number;
  sceneStartSec: number;
  sceneEndSec: number;
}

export function getSceneAtTime(
  scenes: StudioScene[],
  timeSec: number
): ActiveSceneFrameInfo | null {
  if (!Array.isArray(scenes) || scenes.length === 0) return null;

  const total = getTotalDurationSeconds(scenes);
  const clampedTime = Math.max(0, Math.min(timeSec, Math.max(0, total - 0.0001)));

  let cursor = 0;
  for (let i = 0; i < scenes.length; i++) {
    const dur = clampNumber(scenes[i].durationSec, 1, 30, 3.5);
    const end = cursor + dur;
    if (clampedTime < end || i === scenes.length - 1) {
      const localTimeSec = Math.max(0, Math.min(dur, clampedTime - cursor));
      return {
        scene: scenes[i],
        sceneIndex: i,
        localTimeSec,
        progress: dur > 0 ? Math.min(1, Math.max(0, localTimeSec / dur)) : 0,
        sceneStartSec: cursor,
        sceneEndSec: end,
      };
    }
    cursor = end;
  }

  return null;
}

export function getSceneStartTime(scenes: StudioScene[], sceneIndex: number): number {
  let acc = 0;
  for (let i = 0; i < sceneIndex && i < scenes.length; i++) {
    acc += clampNumber(scenes[i].durationSec, 1, 30, 3.5);
  }
  return acc;
}

export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalTenths = Math.floor(safe * 10 + 1e-6);
  const mins = Math.floor(totalTenths / 600);
  const secs = Math.floor((totalTenths % 600) / 10);
  const tenths = totalTenths % 10;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function clampNumber(
  value: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

export const STUDIO_FONT_PAIRINGS: {
  id: StudioFontPairingId;
  label: string;
  description: string;
  headingCss: string;
  bodyCss: string;
  headingFont: StudioFontStyle;
  bodyFont: StudioBodyFont;
}[] = [
  {
    id: 'editorial-sereno',
    label: 'Editorial Sereno',
    description: 'Source Serif 4 + Inter',
    headingCss: '"Source Serif 4", Georgia, serif',
    bodyCss: '"Inter", system-ui, sans-serif',
    headingFont: 'editorial-serif',
    bodyFont: 'inter',
  },
  {
    id: 'clinica-contemporanea',
    label: 'Clínica Contemporânea',
    description: 'Outfit + Inter',
    headingCss: '"Outfit", "Inter", sans-serif',
    bodyCss: '"Inter", system-ui, sans-serif',
    headingFont: 'modern-sans',
    bodyFont: 'inter',
  },
  {
    id: 'boutique-classica',
    label: 'Boutique Clássica',
    description: 'Playfair Display + DM Sans',
    headingCss: '"Playfair Display", Georgia, serif',
    bodyCss: '"DM Sans", system-ui, sans-serif',
    headingFont: 'editorial-serif',
    bodyFont: 'inter',
  },
  {
    id: 'moderna-direta',
    label: 'Moderna Direta',
    description: 'Montserrat + Plus Jakarta Sans',
    headingCss: '"Montserrat", "Outfit", sans-serif',
    bodyCss: '"Plus Jakarta Sans", system-ui, sans-serif',
    headingFont: 'bold-condensed',
    bodyFont: 'outfit',
  },
  {
    id: 'humanizada-suave',
    label: 'Humanizada Suave',
    description: 'Cormorant Garamond + Plus Jakarta Sans',
    headingCss: '"Cormorant Garamond", Georgia, serif',
    bodyCss: '"Plus Jakarta Sans", system-ui, sans-serif',
    headingFont: 'editorial-serif',
    bodyFont: 'outfit',
  },
];

export const STUDIO_SURFACE_STYLES: {
  id: StudioBrandSurfaceStyle;
  label: string;
  description: string;
  radiusPx: number;
}[] = [
  { id: 'editorial-clean', label: 'Limpo', description: 'Sem moldura pesada, foco em respiro', radiusPx: 14 },
  { id: 'framed', label: 'Emoldurado', description: 'Cartões com filete sutil de contraste', radiusPx: 12 },
  { id: 'sharp', label: 'Reto', description: 'Cantos retos e estética arquitetônica', radiusPx: 4 },
  { id: 'organic', label: 'Orgânico', description: 'Cantos suaves e acolhedores', radiusPx: 22 },
];

export const STUDIO_AMBIENT_MUSIC_TRACKS: {
  id: StudioAmbientMusicTrack;
  label: string;
  description: string;
}[] = [
  { id: 'none', label: 'Sem trilha', description: 'Apenas áudio original ou narração' },
  { id: 'calm-piano', label: 'Piano calmo', description: 'Acorde suave para conteúdos educativos' },
  { id: 'warm-acoustic', label: 'Acústico leve', description: 'Ambiência acolhedora com redução automática na voz' },
  { id: 'minimal-pulse', label: 'Pulso minimalista', description: 'Ritmo sutil para Reels dinâmicos' },
];

export function sanitizeSceneBlock(raw: unknown): StudioSceneBlock | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const checklistItems = Array.isArray(r.checklistItems)
    ? r.checklistItems
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim().slice(0, 90))
        .slice(0, 5)
    : undefined;

  const block: StudioSceneBlock = {};
  if (typeof r.myth === 'string' && r.myth.trim()) block.myth = r.myth.trim().slice(0, 140);
  if (typeof r.truth === 'string' && r.truth.trim()) block.truth = r.truth.trim().slice(0, 160);
  if (checklistItems && checklistItems.length > 0) block.checklistItems = checklistItems;
  if (typeof r.questionPrompt === 'string' && r.questionPrompt.trim()) {
    block.questionPrompt = r.questionPrompt.trim().slice(0, 120);
  }
  if (typeof r.questionPlaceholder === 'string' && r.questionPlaceholder.trim()) {
    block.questionPlaceholder = r.questionPlaceholder.trim().slice(0, 60);
  }
  if (typeof r.statValue === 'string' && r.statValue.trim()) {
    block.statValue = r.statValue.trim().slice(0, 24);
  }
  if (typeof r.statLabel === 'string' && r.statLabel.trim()) {
    block.statLabel = r.statLabel.trim().slice(0, 120);
  }
  if (typeof r.reviewQuote === 'string' && r.reviewQuote.trim()) {
    block.reviewQuote = r.reviewQuote.trim().slice(0, 200);
  }
  if (typeof r.reviewAuthor === 'string' && r.reviewAuthor.trim()) {
    block.reviewAuthor = r.reviewAuthor.trim().slice(0, 50);
  }
  if (typeof r.ctaLabel === 'string' && r.ctaLabel.trim()) {
    block.ctaLabel = r.ctaLabel.trim().slice(0, 50);
  }
  if (typeof r.beforeImageUrl === 'string' && r.beforeImageUrl.trim()) {
    const safe = sanitizeSafeMediaUrl(r.beforeImageUrl.trim());
    if (safe) block.beforeImageUrl = safe;
  }
  if (typeof r.afterImageUrl === 'string' && r.afterImageUrl.trim()) {
    const safe = sanitizeSafeMediaUrl(r.afterImageUrl.trim());
    if (safe) block.afterImageUrl = safe;
  }
  if (typeof r.beforeLabel === 'string' && r.beforeLabel.trim()) {
    block.beforeLabel = r.beforeLabel.trim().slice(0, 24);
  }
  if (typeof r.afterLabel === 'string' && r.afterLabel.trim()) {
    block.afterLabel = r.afterLabel.trim().slice(0, 24);
  }
  if (typeof r.beforeAssetId === 'string' && r.beforeAssetId.trim()) {
    block.beforeAssetId = r.beforeAssetId.trim().slice(0, 128);
  }
  if (typeof r.afterAssetId === 'string' && r.afterAssetId.trim()) {
    block.afterAssetId = r.afterAssetId.trim().slice(0, 128);
  }
  if (typeof r.tcleNote === 'string' && r.tcleNote.trim()) {
    block.tcleNote = r.tcleNote.trim().slice(0, 140);
  }

  return Object.keys(block).length > 0 ? block : undefined;
}

function extractBalancedJsonBlock(text: string, openChar: '{' | '[', closeChar: '}' | ']'): string | null {
  const start = text.indexOf(openChar);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === openChar) {
      depth++;
    } else if (ch === closeChar) {
      depth--;
      if (depth === 0) {
        return text.slice(start, i + 1);
      }
    }
  }

  const lastClose = text.lastIndexOf(closeChar);
  return lastClose > start ? text.slice(start, lastClose + 1) : null;
}

export function extractJsonString(rawText: string): string {
  const source = String(rawText || '').trim();
  if (!source) return '';

  const fenceMatch = source.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const target = (fenceMatch?.[1] ?? source)
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (
    (target.startsWith('{') && target.endsWith('}')) ||
    (target.startsWith('[') && target.endsWith(']'))
  ) {
    return target;
  }

  return (
    extractBalancedJsonBlock(target, '{', '}') ||
    extractBalancedJsonBlock(target, '[', ']') ||
    target
  );
}

export function parseStudioJsonPayload<T = any>(rawText: string): T {
  const source = String(rawText || '').trim();
  if (!source) {
    throw new Error('A IA retornou uma resposta vazia.');
  }

  const candidates: string[] = [];
  const fenceMatches = Array.from(source.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi));
  for (const m of fenceMatches) {
    if (m[1]?.trim()) candidates.push(m[1].trim());
  }

  const primary = extractJsonString(source);
  if (primary) candidates.push(primary);

  const unfenced = source
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (unfenced && !candidates.includes(unfenced)) {
    candidates.push(unfenced);
  }

  for (const candidate of candidates) {
    const cleanTrailingCommas = candidate.replace(/,\s*([}\]])/g, '$1');
    for (const attempt of [candidate, cleanTrailingCommas]) {
      try {
        return JSON.parse(attempt) as T;
      } catch {
        // Try next candidate variant
      }
    }
  }

  throw new Error(
    'A IA retornou uma resposta fora do formato esperado. Tente simplificar o prompt e gerar novamente.'
  );
}

export function parseStudioProjectFromAI(
  rawText: string,
  baseProject: StudioProject,
  availableAssets: StudioMediaAsset[]
): { project: StudioProject; summary: string } {
  let parsed: any = parseStudioJsonPayload<any>(rawText);

  if (Array.isArray(parsed)) {
    parsed = { scenes: parsed };
  } else if (parsed && typeof parsed === 'object') {
    if (!Array.isArray(parsed.scenes) && parsed.project && typeof parsed.project === 'object') {
      parsed = {
        ...parsed.project,
        summary: parsed.summary ?? parsed.project.summary,
      };
    } else if (!Array.isArray(parsed.scenes) && parsed.data && typeof parsed.data === 'object') {
      parsed = {
        ...parsed.data,
        summary: parsed.summary ?? parsed.data.summary,
      };
    }
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Estrutura de projeto inválida retornada pela IA.');
  }

  const validAssetIds = new Set(availableAssets.map((a) => a.id));

  const format: StudioFormat = VALID_FORMATS.has(parsed.format)
    ? parsed.format
    : baseProject.format;

  const theme: StudioVisualTheme = VALID_THEMES.has(parsed.theme)
    ? parsed.theme
    : baseProject.theme;

  const rawScenes = Array.isArray(parsed.scenes) ? parsed.scenes : [];
  if (rawScenes.length === 0) {
    throw new Error('A IA não gerou nenhuma cena válida para o projeto.');
  }

  const maxScenes = format === 'post' ? 1 : 8;
  const sanitizedScenes: StudioScene[] = rawScenes
    .slice(0, maxScenes)
    .map((item: any, idx: number) => {
      const existingScene = baseProject.scenes[idx];
      const rawAssetId = typeof item?.assetId === 'string' ? item.assetId : null;
      const resolvedAssetId =
        rawAssetId && validAssetIds.has(rawAssetId) ? rawAssetId : null;

      const matchedAsset = resolvedAssetId
        ? availableAssets.find((a) => a.id === resolvedAssetId)
        : undefined;

      const durationSec = Number(
        clampNumber(item?.durationSec, 1.5, 15, format === 'reels' ? 3.5 : 4).toFixed(1)
      );

      let mediaTrimStartSec: number | undefined;
      let mediaTrimEndSec: number | undefined;
      if (matchedAsset?.kind === 'video') {
        const assetDur = matchedAsset.durationSec || 15;
        const start = clampNumber(item?.mediaTrimStartSec, 0, Math.max(0, assetDur - 0.5), 0);
        const end = clampNumber(
          item?.mediaTrimEndSec,
          start + 0.5,
          assetDur,
          Math.min(assetDur, start + durationSec)
        );
        mediaTrimStartSec = Number(start.toFixed(1));
        mediaTrimEndSec = Number(end.toFixed(1));
      }

      return {
        id:
          typeof item?.id === 'string' && item.id.trim().length > 0
            ? item.id.trim()
            : existingScene?.id || createStudioId('scene'),
        title: String(item?.title || `Cena ${idx + 1}`).trim().slice(0, 110),
        subtitle: String(item?.subtitle || '').trim().slice(0, 220),
        caption: String(item?.caption || '').trim().slice(0, 120),
        durationSec,
        layout: VALID_LAYOUTS.has(item?.layout) ? item.layout : 'educational',
        animation: VALID_ANIMATIONS.has(item?.animation) ? item.animation : 'fade-up',
        transition: VALID_TRANSITIONS.has(item?.transition) ? item.transition : 'fade',
        assetId: resolvedAssetId,
        mediaTrimStartSec,
        mediaTrimEndSec,
        mediaFocusX: clampNumber(item?.mediaFocusX, 0, 100, existingScene?.mediaFocusX ?? 50),
        mediaFocusY: clampNumber(item?.mediaFocusY, 0, 100, existingScene?.mediaFocusY ?? 50),
        mediaZoom: Number(clampNumber(item?.mediaZoom, 1, 1.8, existingScene?.mediaZoom ?? 1).toFixed(2)),
        textAlign: item?.textAlign === 'center' ? 'center' : existingScene?.textAlign === 'center' ? 'center' : 'left',
        fontScale: Number(clampNumber(item?.fontScale, 0.8, 1.35, existingScene?.fontScale ?? 1).toFixed(2)),
        dynamicSubtitles:
          typeof item?.dynamicSubtitles === 'boolean'
            ? item.dynamicSubtitles
            : existingScene?.dynamicSubtitles ?? true,
        ...(sanitizeSceneBlock(item?.blockData) ? { blockData: sanitizeSceneBlock(item?.blockData) } : {}),
        overlayOpacity: Number(clampNumber(item?.overlayOpacity, 0.15, 0.85, 0.45).toFixed(2)),
        badgeText:
          typeof item?.badgeText === 'string'
            ? item.badgeText.trim().slice(0, 36)
            : undefined,
      };
    });

  const hashtags: string[] = Array.isArray(parsed.hashtags)
    ? parsed.hashtags
        .filter((h: unknown): h is string => typeof h === 'string' && h.trim().length > 1)
        .map((h: string) => {
          const clean = h.trim().replace(/\s+/g, '');
          return clean.startsWith('#') ? clean : `#${clean}`;
        })
        .slice(0, 10)
    : baseProject.hashtags;

  const nextProject: StudioProject = {
    ...baseProject,
    title:
      typeof parsed.title === 'string' && parsed.title.trim().length > 0
        ? parsed.title.trim().slice(0, 90)
        : baseProject.title,
    format,
    theme,
    layoutSuggestionReason:
      typeof parsed.layoutSuggestionReason === 'string' &&
      parsed.layoutSuggestionReason.trim().length > 0
        ? parsed.layoutSuggestionReason.trim().slice(0, 260)
        : baseProject.layoutSuggestionReason,
    scenes: sanitizedScenes,
    instagramCaption:
      typeof parsed.instagramCaption === 'string' && parsed.instagramCaption.trim().length > 0
        ? parsed.instagramCaption.trim().slice(0, 1800)
        : baseProject.instagramCaption,
    hashtags,
    updatedAt: new Date().toISOString(),
  };

  const summary =
    typeof parsed.summary === 'string' && parsed.summary.trim().length > 0
      ? parsed.summary.trim().slice(0, 220)
      : `Projeto atualizado com ${sanitizedScenes.length} ${sanitizedScenes.length === 1 ? 'cena' : 'cenas'} no estilo ${STUDIO_THEMES[theme].label}.`;

  return { project: nextProject, summary };
}

export function auditStudioProjectCompliance(
  project: StudioProject,
  clinicProfile: { cro?: string; responsibleTechnician?: string }
): StudioComplianceIssue[] {
  const issues: StudioComplianceIssue[] = [];
  const seen = new Set<string>();

  const pushWarnings = (source: string, text: string) => {
    const warnings = checkCfoCompliance(text);
    for (const w of warnings) {
      const key = `${source}:${w.rule}:${w.matched.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      issues.push({
        source,
        rule: w.rule,
        matched: w.matched,
        suggestion: w.suggestion,
        severity: 'warning',
      });
    }
  };

  project.scenes.forEach((scene, index) => {
    const label =
      project.format === 'carousel' || project.format === 'post'
        ? `Slide ${index + 1}`
        : `Cena ${index + 1}`;
    const blockStrings = scene.blockData
      ? [
          scene.blockData.myth,
          scene.blockData.truth,
          ...(scene.blockData.checklistItems || []),
          scene.blockData.questionPrompt,
          scene.blockData.statValue,
          scene.blockData.statLabel,
          scene.blockData.reviewQuote,
          scene.blockData.ctaLabel,
        ]
      : [];
    const combined = [
      scene.badgeText,
      scene.title,
      scene.subtitle,
      scene.caption,
      ...blockStrings,
    ]
      .filter(Boolean)
      .join(' ');
    pushWarnings(label, combined);
  });

  if (project.mode === 'hyperframes_code' && project.customHyperframes) {
    if (project.customHyperframes.narrationScript) {
      pushWarnings('Narração (Roteiro)', project.customHyperframes.narrationScript);
    }
    if (project.customHyperframes.html) {
      const stripped = project.customHyperframes.html
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (stripped) {
        pushWarnings('Composição HyperFrames', stripped.slice(0, 6000));
      }
    }
  }

  pushWarnings('Legenda Instagram', project.instagramCaption);

  const hasCroValue = Boolean(clinicProfile.cro?.trim());
  if (!hasCroValue) {
    issues.push({
      source: 'Identificação CFO',
      rule: 'Número do CRO não preenchido no perfil',
      matched: 'CRO ausente',
      suggestion:
        'As Resoluções CFO-118/2012 e CFO-196/2019 exigem nome do profissional/clínica e número de inscrição no CRO em materiais de divulgação. Preencha o CRO em Perfil da Clínica.',
      severity: 'info',
    });
  } else if (!project.brandOverlay.showCro) {
    issues.push({
      source: 'Identificação CFO',
      rule: 'Exibição do CRO desativada na arte',
      matched: 'Overlay CRO oculto',
      suggestion:
        'Ative "Exibir CRO" no Brand Kit para incluir a inscrição profissional diretamente no post/vídeo.',
      severity: 'info',
    });
  }

  const hasBeforeAfterScene =
    project.postCategory === 'antes_depois' ||
    project.scenes.some((s) => s.layout === 'before-after');
  if (hasBeforeAfterScene) {
    const hasTcleNote = project.scenes.some(
      (s) => Boolean(s.blockData?.tcleNote?.trim())
    );
    const captionMentionsIndividualResult =
      /cada caso|avalia[cç][aã]o|tcle|autorizad/i.test(project.instagramCaption || '');
    if (!hasTcleNote && !captionMentionsIndividualResult) {
      issues.push({
        source: 'Antes e Depois (CFO-196/2019)',
        rule: 'Confirme TCLE assinado pelo paciente',
        matched: 'Caso clínico',
        suggestion:
          'A Resolução CFO-196/2019 permite imagens reais de Antes e Depois com TCLE assinado pelo paciente e identificação do dentista/CRO. Evite prometer resultados idênticos.',
        severity: 'info',
      });
    }
  }

  return issues;
}

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_KEY_PATTERN = /^\d{2}:\d{2}$/;

function sanitizeScheduledDate(value: unknown): string | null {
  return typeof value === 'string' && DATE_KEY_PATTERN.test(value.trim())
    ? value.trim()
    : null;
}

function sanitizeScheduledTime(value: unknown): string | null {
  return typeof value === 'string' && TIME_KEY_PATTERN.test(value.trim())
    ? value.trim()
    : null;
}

function sanitizePublishStatus(
  value: unknown,
  scheduledDate: string | null
): 'draft' | 'scheduled' | 'publishing' | 'published' | 'failed' {
  if (
    value === 'published' ||
    value === 'scheduled' ||
    value === 'publishing' ||
    value === 'failed' ||
    value === 'draft'
  ) {
    return value;
  }
  return scheduledDate ? 'scheduled' : 'draft';
}

function sanitizeSafeMediaUrl(url: unknown): string | undefined {
  if (typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('https://') && trimmed.length <= 1500) return trimmed;
  if (
    (trimmed.startsWith('data:image/') || trimmed.startsWith('data:audio/')) &&
    trimmed.length <= 450_000
  ) {
    return trimmed;
  }
  return undefined;
}

/**
 * Strips heavy runtime-only fields and caps project count for Firestore / localStorage safety.
 */
export function serializeStudioProjectsForStorage(
  projects: StudioProject[]
): StudioProject[] {
  return projects.slice(0, MAX_STORED_STUDIO_PROJECTS).map((proj) => {
    const scheduledDate = sanitizeScheduledDate(proj.scheduledDate);
    const scheduledTime = scheduledDate ? sanitizeScheduledTime(proj.scheduledTime) : null;
    const publishStatus = sanitizePublishStatus(proj.publishStatus, scheduledDate);

    const serializedCustomStyle = proj.customStyle
      ? (() => {
          const { thumbnailDataUrl: _omitThumb, ...rest } = proj.customStyle;
          return rest;
        })()
      : null;

    return {
      ...proj,
      title: proj.title.slice(0, 90),
      instagramCaption: proj.instagramCaption.slice(0, 1800),
      hashtags: proj.hashtags.slice(0, 10),
      promptHistory: proj.promptHistory.slice(-12),
      layoutSuggestionReason: proj.layoutSuggestionReason
        ? proj.layoutSuggestionReason.slice(0, 260)
        : '',
      ...(typeof proj.campaignId === 'string' && proj.campaignId.trim()
        ? { campaignId: proj.campaignId.trim().slice(0, 80) }
        : {}),
      ...(typeof proj.campaignOrder === 'number' && Number.isFinite(proj.campaignOrder)
        ? { campaignOrder: Math.max(1, Math.min(20, Math.round(proj.campaignOrder))) }
        : {}),
      ...(typeof proj.campaignRationale === 'string' && proj.campaignRationale.trim()
        ? { campaignRationale: proj.campaignRationale.trim().slice(0, 260) }
        : {}),
      ...(proj.postCategory ? { postCategory: proj.postCategory } : {}),
      ...(proj.editorialStyleVariant
        ? { editorialStyleVariant: proj.editorialStyleVariant }
        : {}),
      scheduledDate,
      scheduledTime,
      publishStatus,
      autoPublish: Boolean(proj.autoPublish),
      ...(Array.isArray(proj.publishedMediaUrls)
        ? {
            publishedMediaUrls: proj.publishedMediaUrls
              .filter((u) => typeof u === 'string' && u.startsWith('https://'))
              .slice(0, 10),
          }
        : {}),
      ...(typeof proj.instagramMediaId === 'string' && proj.instagramMediaId
        ? { instagramMediaId: proj.instagramMediaId.slice(0, 120) }
        : {}),
      ...(typeof proj.canvaDesignId === 'string' && proj.canvaDesignId.trim()
        ? { canvaDesignId: proj.canvaDesignId.trim().slice(0, 64) }
        : {}),
      ...(typeof proj.canvaDesignUrl === 'string' && proj.canvaDesignUrl.startsWith('https://')
        ? { canvaDesignUrl: proj.canvaDesignUrl.slice(0, 600) }
        : {}),
      ...(typeof proj.publishError === 'string' && proj.publishError
        ? { publishError: proj.publishError.slice(0, 300) }
        : {}),
      ...(proj.mode === 'video_edit' || proj.mode === 'composition' || proj.mode === 'hyperframes_code'
        ? { mode: proj.mode }
        : {}),
      ...(proj.customHyperframes
        ? {
            customHyperframes: (() => {
              const ch = proj.customHyperframes!;
              const safeBlobUrl = sanitizeSafeMediaUrl(ch.htmlBlobUrl);
              const rawHtml = typeof ch.html === 'string' ? ch.html : '';
              const storedHtml =
                safeBlobUrl && rawHtml.length > 35_000
                  ? ''
                  : rawHtml.slice(0, 85_000);
              return {
                html: storedHtml,
                ...(safeBlobUrl ? { htmlBlobUrl: safeBlobUrl } : {}),
                durationSec: clampNumber(ch.durationSec, 1, 180, 15),
                width: clampNumber(ch.width, 320, 3840, 1080),
                height: clampNumber(ch.height, 320, 3840, 1920),
                ...(typeof ch.slideCount === 'number'
                  ? { slideCount: Math.max(1, Math.min(20, Math.round(ch.slideCount))) }
                  : {}),
                ...(typeof ch.narrationScript === 'string' && ch.narrationScript.trim()
                  ? { narrationScript: ch.narrationScript.trim().slice(0, 4000) }
                  : {}),
                ...(Array.isArray(ch.chapters)
                  ? {
                      chapters: ch.chapters
                        .filter((c) => c && typeof c.label === 'string')
                        .slice(0, 20)
                        .map((c) => ({
                          label: String(c.label).slice(0, 80),
                          startSec: clampNumber(c.startSec, 0, 180, 0),
                        })),
                    }
                  : {}),
                engine: ch.engine === 'html-slides' ? ('html-slides' as const) : ('gsap-svg' as const),
                ...(typeof ch.updatedAt === 'string' ? { updatedAt: ch.updatedAt } : {}),
              };
            })(),
          }
        : {}),
      ...(proj.videoEdit ? { videoEdit: proj.videoEdit } : {}),
      ...(sanitizeSafeMediaUrl(proj.voiceoverUrl)
        ? { voiceoverUrl: sanitizeSafeMediaUrl(proj.voiceoverUrl) }
        : {}),
      ...(proj.voiceoverEngine ? { voiceoverEngine: proj.voiceoverEngine } : {}),
      ...(typeof proj.originalAudioVolume === 'number'
        ? { originalAudioVolume: clampNumber(proj.originalAudioVolume, 0, 1, 1) }
        : {}),
      ...(typeof proj.voiceoverVolume === 'number'
        ? { voiceoverVolume: clampNumber(proj.voiceoverVolume, 0, 1, 1) }
        : {}),
      ...(proj.ambientMusicTrack ? { ambientMusicTrack: proj.ambientMusicTrack } : {}),
      ...(typeof proj.ambientMusicVolume === 'number'
        ? { ambientMusicVolume: clampNumber(proj.ambientMusicVolume, 0, 1, 0.25) }
        : {}),
      ...(typeof proj.trackingCode === 'string' && proj.trackingCode.trim()
        ? { trackingCode: proj.trackingCode.trim().slice(0, 48) }
        : {}),
      customStyle: serializedCustomStyle,
      scenes: proj.scenes.slice(0, 8).map((scene) => {
        const cleanScene: StudioScene = {
          id: scene.id,
          title: scene.title.slice(0, 110),
          subtitle: scene.subtitle.slice(0, 220),
          caption: scene.caption.slice(0, 120),
          durationSec: scene.durationSec,
          layout: VALID_LAYOUTS.has(scene.layout) ? scene.layout : 'educational',
          animation: scene.animation,
          transition: scene.transition,
          assetId: scene.assetId ?? null,
          overlayOpacity: scene.overlayOpacity,
        };
        if (typeof scene.mediaTrimStartSec === 'number') {
          cleanScene.mediaTrimStartSec = scene.mediaTrimStartSec;
        }
        if (typeof scene.mediaTrimEndSec === 'number') {
          cleanScene.mediaTrimEndSec = scene.mediaTrimEndSec;
        }
        if (typeof scene.mediaFocusX === 'number') {
          cleanScene.mediaFocusX = clampNumber(scene.mediaFocusX, 0, 100, 50);
        }
        if (typeof scene.mediaFocusY === 'number') {
          cleanScene.mediaFocusY = clampNumber(scene.mediaFocusY, 0, 100, 50);
        }
        if (typeof scene.mediaZoom === 'number') {
          cleanScene.mediaZoom = Number(clampNumber(scene.mediaZoom, 1, 1.8, 1).toFixed(2));
        }
        if (scene.textAlign === 'center' || scene.textAlign === 'left') {
          cleanScene.textAlign = scene.textAlign;
        }
        if (typeof scene.fontScale === 'number') {
          cleanScene.fontScale = Number(clampNumber(scene.fontScale, 0.8, 1.35, 1).toFixed(2));
        }
        if (typeof scene.dynamicSubtitles === 'boolean') {
          cleanScene.dynamicSubtitles = scene.dynamicSubtitles;
        }
        const safeBlock = sanitizeSceneBlock(scene.blockData);
        if (safeBlock) {
          cleanScene.blockData = safeBlock;
        }
        if (typeof scene.badgeText === 'string' && scene.badgeText.trim()) {
          cleanScene.badgeText = scene.badgeText.trim().slice(0, 36);
        }
        if (typeof scene.aiImagePrompt === 'string' && scene.aiImagePrompt.trim()) {
          cleanScene.aiImagePrompt = scene.aiImagePrompt.trim().slice(0, 300);
        }
        const safeGenImg = sanitizeSafeMediaUrl(scene.generatedImageUrl);
        if (safeGenImg) cleanScene.generatedImageUrl = safeGenImg;
        const safeVid = sanitizeSafeMediaUrl(scene.videoUrl);
        if (safeVid) cleanScene.videoUrl = safeVid;
        const safeVo = sanitizeSafeMediaUrl(scene.voiceoverUrl);
        if (safeVo) cleanScene.voiceoverUrl = safeVo;
        if (typeof scene.interactionId === 'string' && scene.interactionId.trim()) {
          cleanScene.interactionId = scene.interactionId.trim().slice(0, 120);
        }
        if (typeof scene.voiceoverText === 'string' && scene.voiceoverText.trim()) {
          cleanScene.voiceoverText = scene.voiceoverText.trim().slice(0, 500);
        }
        return cleanScene;
      }),
    };
  });
}

export function hydrateStoredStudioProjects(raw: unknown): StudioProject[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item): item is StudioProject =>
        Boolean(
          item &&
            typeof item === 'object' &&
            typeof (item as StudioProject).id === 'string' &&
            typeof (item as StudioProject).title === 'string' &&
            Array.isArray((item as StudioProject).scenes) &&
            (item as StudioProject).scenes.length > 0
        )
    )
    .slice(0, MAX_STORED_STUDIO_PROJECTS)
    .map((proj) => {
      const scheduledDate = sanitizeScheduledDate(proj.scheduledDate);
      const scheduledTime = scheduledDate ? sanitizeScheduledTime(proj.scheduledTime) : null;
      const publishStatus = sanitizePublishStatus(proj.publishStatus, scheduledDate);
      return {
        ...proj,
        format: VALID_FORMATS.has(proj.format) ? proj.format : 'reels',
        theme: VALID_THEMES.has(proj.theme) ? proj.theme : 'editorial-warm',
        scheduledDate,
        scheduledTime,
        publishStatus,
        fps: STUDIO_FPS,
        brandOverlay: {
          ...DEFAULT_BRAND_OVERLAY,
          ...(proj.brandOverlay || {}),
        },
        hashtags: Array.isArray(proj.hashtags) ? proj.hashtags : [],
        promptHistory: Array.isArray(proj.promptHistory) ? proj.promptHistory : [],
      };
    });
}
