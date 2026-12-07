import { readFirebaseAppletConfigFile, sanitizeEnvValue } from './envKeys.js';

export interface PwaBrandingRecord {
  id: string;
  appName: string;
  shortName: string;
  themeColor: string;
  backgroundColor: string;
  icon192Png: string;
  icon512Png: string;
  maskable512Png: string;
  version: string;
  updatedAt: string;
}

export type PwaIconSizeVariant = '192' | '512' | 'maskable' | 'apple';

const BRAND_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const VERSION_REGEX = /^[a-zA-Z0-9._-]{1,40}$/;
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;
const PNG_DATA_URL_PREFIX = 'data:image/png;base64,';
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_DECODED_PNG_BYTES = 400 * 1024;

interface CacheEntry {
  record: PwaBrandingRecord | null;
  expiresAt: number;
}

const BRAND_CACHE = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 60;

export function sanitizeBrandId(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!BRAND_ID_REGEX.test(trimmed)) return null;
  return trimmed;
}

export function sanitizeVersion(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  return VERSION_REGEX.test(trimmed) ? trimmed : '';
}

export function sanitizeHexColor(raw: string | null | undefined, fallback: string): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return HEX_COLOR_REGEX.test(trimmed) ? trimmed.toLowerCase() : fallback;
}

export function sanitizeDisplayName(
  raw: string | null | undefined,
  fallback: string,
  maxLength: number
): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\r\n\t\0-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLength).trim() || fallback;
}

export function formatPwaShortName(appName: string, fallback = 'OdontoAdmin'): string {
  const cleaned = sanitizeDisplayName(appName, fallback, 60);
  if (cleaned.length <= 12) return cleaned;

  const withoutGenericPrefix = cleaned
    .replace(/^(cl[ií]nica|consult[oó]rio|instituto|centro|espa[cç]o)\s+/i, '')
    .trim();
  const target = withoutGenericPrefix.length >= 3 ? withoutGenericPrefix : cleaned;
  if (target.length <= 12) return target;

  // Prefer clean word boundary within 12 chars if available (>= 4 chars)
  const slice12 = target.slice(0, 12);
  const lastSpace = slice12.lastIndexOf(' ');
  if (lastSpace >= 4) {
    return slice12.slice(0, lastSpace).trim();
  }
  return slice12.trim();
}

export function sanitizeIconVariant(raw: string | null | undefined): PwaIconSizeVariant {
  if (raw === '512' || raw === 'maskable' || raw === 'apple') return raw;
  return '192';
}

export function decodeValidatedPngDataUrl(dataUrl: string | null | undefined): Buffer | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  if (!dataUrl.startsWith(PNG_DATA_URL_PREFIX)) return null;

  const base64Part = dataUrl.slice(PNG_DATA_URL_PREFIX.length).trim();
  if (!base64Part || base64Part.length > 560_000) return null;
  if (!/^[A-Za-z0-9+/=]+$/.test(base64Part)) return null;

  const buf = Buffer.from(base64Part, 'base64');
  if (buf.length < PNG_MAGIC.length || buf.length > MAX_DECODED_PNG_BYTES) {
    return null;
  }
  if (!buf.subarray(0, 8).equals(PNG_MAGIC)) {
    return null;
  }
  return buf;
}

export function buildServerManifestJson(options: {
  brandId: string | null;
  version?: string;
  branding: PwaBrandingRecord | null;
}) {
  const safeBrandId = sanitizeBrandId(options.brandId);
  const branding = safeBrandId ? options.branding : null;
  const effectiveVersion = sanitizeVersion(options.version || branding?.version || '');

  const appName = sanitizeDisplayName(branding?.appName, 'OdontoAdmin', 60);
  const shortName = formatPwaShortName(branding?.shortName || appName, 'OdontoAdmin');
  const themeColor = sanitizeHexColor(branding?.themeColor, '#9a4a17');
  const backgroundColor = sanitizeHexColor(branding?.backgroundColor, '#f6f4f0');

  const hasValidCustomIcons = Boolean(
    safeBrandId &&
      branding &&
      branding.icon192Png?.startsWith(PNG_DATA_URL_PREFIX) &&
      branding.icon512Png?.startsWith(PNG_DATA_URL_PREFIX)
  );

  const versionQuery = effectiveVersion ? `&v=${encodeURIComponent(effectiveVersion)}` : '';

  const icons = hasValidCustomIcons && safeBrandId
    ? [
        {
          src: `/api/pwa-icon?b=${encodeURIComponent(safeBrandId)}&size=192${versionQuery}`,
          sizes: '192x192',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: `/api/pwa-icon?b=${encodeURIComponent(safeBrandId)}&size=512${versionQuery}`,
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: `/api/pwa-icon?b=${encodeURIComponent(safeBrandId)}&size=maskable${versionQuery}`,
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ]
    : [
        {
          src: '/icon-192.png',
          sizes: '192x192',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: '/icon-512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: '/icon-512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ];

  return {
    id: '/',
    name: appName,
    short_name: shortName,
    description: 'Gestão clínica, financeira e operacional para o seu consultório odontológico.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: backgroundColor,
    theme_color: themeColor,
    icons,
  };
}

export function validateBrandEmailLogoUrl(
  rawUrl: string | null | undefined,
  requestOrigin?: string
): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 512) return null;

  try {
    const parsed = new URL(trimmed);
    const isHttps = parsed.protocol === 'https:';
    const isLocalDev =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');

    if (!isHttps && !isLocalDev) return null;

    // Restrict strictly to our own /api/pwa-icon endpoint (or Firebase Storage) to prevent arbitrary external image injection
    if (requestOrigin) {
      const originUrl = new URL(requestOrigin);
      if (parsed.origin === originUrl.origin && parsed.pathname === '/api/pwa-icon') {
        return parsed.toString();
      }
    }

    if (
      parsed.pathname === '/api/pwa-icon' &&
      (parsed.hostname.endsWith('.vercel.app') ||
        parsed.hostname.endsWith('.run.app') ||
        parsed.hostname === 'localhost')
    ) {
      return parsed.toString();
    }

    return null;
  } catch {
    return null;
  }
}

function getFirestorePublicConfig() {
  const appletConfig = readFirebaseAppletConfigFile();
  const projectId =
    sanitizeEnvValue(process.env.FIREBASE_PROJECT_ID) ||
    sanitizeEnvValue(process.env.VITE_FIREBASE_PROJECT_ID) ||
    appletConfig.projectId;
  const isCustomProject = Boolean(
    sanitizeEnvValue(process.env.VITE_FIREBASE_PROJECT_ID) &&
      sanitizeEnvValue(process.env.VITE_FIREBASE_PROJECT_ID) !== appletConfig.projectId
  );
  const databaseId =
    sanitizeEnvValue(process.env.FIREBASE_FIRESTORE_DATABASE_ID) ||
    sanitizeEnvValue(process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID) ||
    (isCustomProject ? '(default)' : appletConfig.firestoreDatabaseId || '(default)');
  const apiKey =
    sanitizeEnvValue(process.env.FIREBASE_API_KEY) ||
    sanitizeEnvValue(process.env.VITE_FIREBASE_API_KEY) ||
    appletConfig.apiKey;

  return { projectId, databaseId, apiKey };
}

function readStringField(fields: Record<string, any>, key: string): string {
  const value = fields?.[key]?.stringValue;
  return typeof value === 'string' ? value : '';
}

function pruneCacheIfNeeded() {
  if (BRAND_CACHE.size < MAX_CACHE_ENTRIES) return;
  const firstKey = BRAND_CACHE.keys().next().value;
  if (firstKey) BRAND_CACHE.delete(firstKey);
}

/**
 * Fetches the public non-PII `pwa_branding/{brandId}` document via Firestore REST API.
 * Uses the project's public Firebase web API key so it works identically on local Express,
 * Vercel Serverless, and Starter-Tier Firebase projects without requiring Admin IAM secrets.
 */
export async function fetchPublicPwaBranding(
  rawBrandId: string | null | undefined,
  versionHint?: string
): Promise<PwaBrandingRecord | null> {
  const brandId = sanitizeBrandId(rawBrandId);
  if (!brandId) return null;

  const cacheKey = `${brandId}:${sanitizeVersion(versionHint)}`;
  const cached = BRAND_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.record;
  }

  const { projectId, databaseId, apiKey } = getFirestorePublicConfig();
  if (!projectId) return null;

  const encodedDb = encodeURIComponent(databaseId || '(default)');
  const encodedId = encodeURIComponent(brandId);
  const keyParam = apiKey ? `?key=${encodeURIComponent(apiKey)}` : '';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodedDb}/documents/pwa_branding/${encodedId}${keyParam}`;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }

    if (!res.ok) {
      pruneCacheIfNeeded();
      BRAND_CACHE.set(cacheKey, { record: null, expiresAt: Date.now() + 15_000 });
      return null;
    }

    const docJson = (await res.json()) as { fields?: Record<string, any> };
    const fields = docJson?.fields;
    if (!fields) return null;

    const record: PwaBrandingRecord = {
      id: brandId,
      appName: sanitizeDisplayName(readStringField(fields, 'appName'), 'OdontoAdmin', 60),
      shortName: formatPwaShortName(
        readStringField(fields, 'shortName') || readStringField(fields, 'appName'),
        'OdontoAdmin'
      ),
      themeColor: sanitizeHexColor(readStringField(fields, 'themeColor'), '#9a4a17'),
      backgroundColor: sanitizeHexColor(readStringField(fields, 'backgroundColor'), '#f6f4f0'),
      icon192Png: readStringField(fields, 'icon192Png'),
      icon512Png: readStringField(fields, 'icon512Png'),
      maskable512Png: readStringField(fields, 'maskable512Png'),
      version: sanitizeVersion(readStringField(fields, 'version')),
      updatedAt: readStringField(fields, 'updatedAt'),
    };

    pruneCacheIfNeeded();
    BRAND_CACHE.set(cacheKey, { record, expiresAt: Date.now() + CACHE_TTL_MS });
    return record;
  } catch {
    return null;
  }
}
