import { StudioBrandKit, StudioCustomFont } from '../types/marketingStudio';

export interface CuratedGoogleFont {
  family: string;
  category: 'serif' | 'sans' | 'display';
  label: string;
  vibe: string;
}

/**
 * Curated catalog of 24 Google Fonts tuned for dental clinics (luxury, modern, warm, editorial).
 * Any additional Google Font family name can also be typed freely and loaded on demand.
 */
export const STUDIO_GOOGLE_FONTS: CuratedGoogleFont[] = [
  // Editorial / Serifa sofisticada
  { family: 'Playfair Display', category: 'serif', label: 'Playfair Display', vibe: 'Editorial de luxo' },
  { family: 'Cormorant Garamond', category: 'serif', label: 'Cormorant Garamond', vibe: 'Boutique estética' },
  { family: 'Source Serif 4', category: 'serif', label: 'Source Serif 4', vibe: 'Autoridade clínica' },
  { family: 'Lora', category: 'serif', label: 'Lora', vibe: 'Acolhedora e elegante' },
  { family: 'DM Serif Display', category: 'serif', label: 'DM Serif Display', vibe: 'Capa de revista' },
  { family: 'Fraunces', category: 'serif', label: 'Fraunces', vibe: 'Editorial orgânica' },
  { family: 'Cinzel', category: 'serif', label: 'Cinzel', vibe: 'Clássica premium' },
  { family: 'Libre Baskerville', category: 'serif', label: 'Libre Baskerville', vibe: 'Sofisticação atemporal' },

  // Moderna / Clean Sans
  { family: 'Plus Jakarta Sans', category: 'sans', label: 'Plus Jakarta Sans', vibe: 'Clínica moderna' },
  { family: 'Inter', category: 'sans', label: 'Inter', vibe: 'Limpa e versátil' },
  { family: 'Outfit', category: 'sans', label: 'Outfit', vibe: 'Geométrica contemporânea' },
  { family: 'DM Sans', category: 'sans', label: 'DM Sans', vibe: 'Minimalista suave' },
  { family: 'Montserrat', category: 'sans', label: 'Montserrat', vibe: 'Forte e corporativa' },
  { family: 'Poppins', category: 'sans', label: 'Poppins', vibe: 'Amigável e atual' },
  { family: 'Manrope', category: 'sans', label: 'Manrope', vibe: 'Tecnológica premium' },
  { family: 'Raleway', category: 'sans', label: 'Raleway', vibe: 'Leve e refinada' },
  { family: 'Lato', category: 'sans', label: 'Lato', vibe: 'Humanizada e legível' },
  { family: 'Nunito', category: 'sans', label: 'Nunito', vibe: 'Odontopediatria / suave' },
  { family: 'Work Sans', category: 'sans', label: 'Work Sans', vibe: 'Editorial direta' },
  { family: 'Figtree', category: 'sans', label: 'Figtree', vibe: 'Jovem e nítida' },

  // Display / Impacto
  { family: 'Syne', category: 'display', label: 'Syne', vibe: 'Design autoral' },
  { family: 'Space Grotesk', category: 'display', label: 'Space Grotesk', vibe: 'Inovação e tecnologia' },
  { family: 'Oswald', category: 'display', label: 'Oswald', vibe: 'Manchete condensada' },
  { family: 'Bebas Neue', category: 'display', label: 'Bebas Neue', vibe: 'Impacto para Reels' },
];

const loadedGoogleFamilies = new Set<string>();
const loadedCustomFontUrls = new Set<string>();

export function sanitizeFontFamilyName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/["'<>\\;{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64);
}

export function buildCanvasFontStack(
  customFamily: string | undefined | null,
  fallbackStack: string
): string {
  const clean = sanitizeFontFamilyName(customFamily);
  if (!clean) return fallbackStack;
  return `"${clean}", ${fallbackStack}`;
}

/**
 * Dynamically injects a Google Fonts stylesheet for any font family name and waits for document.fonts.
 * Safe no-op in non-browser environments (Node tests / SSR).
 */
export async function loadGoogleFontFamily(family: string): Promise<void> {
  const clean = sanitizeFontFamilyName(family);
  if (!clean || typeof document === 'undefined') return;
  if (loadedGoogleFamilies.has(clean.toLowerCase())) return;
  loadedGoogleFamilies.add(clean.toLowerCase());

  const encoded = encodeURIComponent(clean).replace(/%20/g, '+');
  const href = `https://fonts.googleapis.com/css2?family=${encoded}:wght@400;500;600;700;800&display=swap`;
  const existing = document.querySelector(`link[data-studio-font="${clean.toLowerCase()}"]`);
  if (!existing) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.setAttribute('data-studio-font', clean.toLowerCase());
    document.head.appendChild(link);
  }

  try {
    if ('fonts' in document) {
      await Promise.race([
        Promise.all([
          document.fonts.load(`400 24px "${clean}"`),
          document.fonts.load(`600 24px "${clean}"`),
          document.fonts.load(`700 24px "${clean}"`),
        ]),
        new Promise((r) => setTimeout(r, 2500)),
      ]);
    }
  } catch {
    // Non-fatal if font fails or is offline
  }
}

/**
 * Registers a clinic-uploaded custom font (.ttf, .otf, .woff2, .woff) in document.fonts via FontFace API.
 */
export async function loadCustomFontFace(font: StudioCustomFont): Promise<void> {
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') return;
  const clean = sanitizeFontFamilyName(font.family);
  if (!clean || !font.url) return;
  const key = `${clean.toLowerCase()}::${font.url}`;
  if (loadedCustomFontUrls.has(key)) return;
  loadedCustomFontUrls.add(key);

  try {
    const face = new FontFace(clean, `url("${font.url}") format("${font.format}")`, {
      style: 'normal',
      weight: '100 900',
    });
    const loaded = await face.load();
    document.fonts.add(loaded);
  } catch {
    // Fallback without explicit format hint (some browsers infer from file headers)
    try {
      const face = new FontFace(clean, `url("${font.url}")`);
      const loaded = await face.load();
      document.fonts.add(loaded);
    } catch {
      loadedCustomFontUrls.delete(key);
    }
  }
}

/**
 * Ensures all fonts referenced by a StudioBrandKit (custom uploaded fonts + Google Fonts)
 * are loaded into document.fonts before canvas rendering or UI preview.
 */
export async function ensureBrandKitFontsLoaded(
  brandKit?: Partial<StudioBrandKit> | null
): Promise<void> {
  if (!brandKit || typeof document === 'undefined') return;

  const customFonts = Array.isArray(brandKit.customFonts) ? brandKit.customFonts : [];
  const customNames = new Set(customFonts.map((f) => f.family.toLowerCase()));

  const tasks: Promise<void>[] = [];
  for (const cf of customFonts) {
    tasks.push(loadCustomFontFace(cf));
  }

  const heading = sanitizeFontFamilyName(brandKit.headingFontFamily);
  if (heading && !customNames.has(heading.toLowerCase())) {
    tasks.push(loadGoogleFontFamily(heading));
  }

  const body = sanitizeFontFamilyName(brandKit.bodyFontFamily);
  if (body && !customNames.has(body.toLowerCase())) {
    tasks.push(loadGoogleFontFamily(body));
  }

  if (tasks.length > 0) {
    await Promise.allSettled(tasks);
  }
}

export function inferCustomFontFormat(
  fileName: string
): 'truetype' | 'opentype' | 'woff2' | 'woff' {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.woff2')) return 'woff2';
  if (lower.endsWith('.woff')) return 'woff';
  if (lower.endsWith('.otf')) return 'opentype';
  return 'truetype';
}

export function deriveFontFamilyFromFileName(fileName: string): string {
  const base = fileName
    .replace(/\.(ttf|otf|woff2?|TTF|OTF|WOFF2?)$/, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\b(regular|bold|medium|semibold|light|italic|variable|vf)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return sanitizeFontFamilyName(base) || 'Fonte da Clínica';
}
