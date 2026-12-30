import type { StudioFormat } from '../types/marketingStudio';

export type OdontoCalendarKind = 'clinical' | 'marketing_posts';

export interface OdontoGoogleCalendarSpec {
  kind: OdontoCalendarKind;
  summary: string;
  description: string;
  colorId: string;
  shortLabel: string;
}

export const ODONTO_GOOGLE_CALENDARS: Record<OdontoCalendarKind, OdontoGoogleCalendarSpec> = {
  clinical: {
    kind: 'clinical',
    summary: 'Agenda Clínica — OdontoAdmin',
    description:
      'Consultas, retornos e agendamentos de pacientes sincronizados automaticamente pelo OdontoAdmin.',
    colorId: '9',
    shortLabel: 'Agenda Clínica',
  },
  marketing_posts: {
    kind: 'marketing_posts',
    summary: 'Calendário de Posts — OdontoAdmin',
    description:
      'Calendário editorial separado para postagens, artes e vídeos criados no Estúdio de Marketing (Cora / Canva) do OdontoAdmin.',
    colorId: '6',
    shortLabel: 'Calendário de Posts',
  },
};

export interface DualGoogleCalendarIds {
  clinicalId: string | null;
  marketingPostsId: string | null;
  clinicalSummary?: string;
  marketingPostsSummary?: string;
  updatedAt?: string;
}

export interface GoogleCalendarListItem {
  id: string;
  summary?: string;
  description?: string;
  primary?: boolean;
  accessRole?: string;
}

const STORAGE_KEY_DUAL_CALENDARS = 'odontoadmin_google_dual_calendars_v1';

function normalizeCalendarName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[—–-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Finds an existing secondary OdontoAdmin calendar inside Google Calendar's calendarList
 * so repeated setup clicks never create duplicate calendars.
 */
export function findMatchingCalendarId(
  items: GoogleCalendarListItem[],
  kind: OdontoCalendarKind
): GoogleCalendarListItem | null {
  if (!Array.isArray(items) || items.length === 0) return null;
  const targetNorm = normalizeCalendarName(ODONTO_GOOGLE_CALENDARS[kind].summary);

  const exact = items.find(
    (item) => item?.id && typeof item.summary === 'string' && normalizeCalendarName(item.summary) === targetNorm
  );
  if (exact) return exact;

  const fallbackKeywords =
    kind === 'clinical'
      ? ['agenda clinica', 'odontoadmin']
      : ['calendario de posts', 'odontoadmin'];

  return (
    items.find((item) => {
      if (!item?.id || typeof item.summary !== 'string' || item.primary) return false;
      const norm = normalizeCalendarName(item.summary);
      return fallbackKeywords.every((kw) => norm.includes(kw));
    }) || null
  );
}

export function getStoredDualCalendarIds(): DualGoogleCalendarIds {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return { clinicalId: null, marketingPostsId: null };
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY_DUAL_CALENDARS);
    if (!raw) return { clinicalId: null, marketingPostsId: null };
    const parsed = JSON.parse(raw);
    return {
      clinicalId: typeof parsed?.clinicalId === 'string' && parsed.clinicalId.trim() ? parsed.clinicalId.trim() : null,
      marketingPostsId:
        typeof parsed?.marketingPostsId === 'string' && parsed.marketingPostsId.trim()
          ? parsed.marketingPostsId.trim()
          : null,
      clinicalSummary: typeof parsed?.clinicalSummary === 'string' ? parsed.clinicalSummary : undefined,
      marketingPostsSummary:
        typeof parsed?.marketingPostsSummary === 'string' ? parsed.marketingPostsSummary : undefined,
      updatedAt: typeof parsed?.updatedAt === 'string' ? parsed.updatedAt : undefined,
    };
  } catch {
    return { clinicalId: null, marketingPostsId: null };
  }
}

export function saveStoredDualCalendarIds(ids: DualGoogleCalendarIds): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      STORAGE_KEY_DUAL_CALENDARS,
      JSON.stringify({
        ...ids,
        updatedAt: ids.updatedAt || new Date().toISOString(),
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function clearStoredDualCalendarIds(): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(STORAGE_KEY_DUAL_CALENDARS);
  } catch {
    // Ignore
  }
}

export function clearStoredCalendarId(kind: OdontoCalendarKind): void {
  const stored = getStoredDualCalendarIds();
  saveStoredDualCalendarIds({
    ...stored,
    ...(kind === 'clinical'
      ? { clinicalId: null }
      : { marketingPostsId: null }),
  });
}

/**
 * Parses a local YYYY-MM-DD date string and HH:mm time string safely in local timezone
 * (avoids UTC midnight shift from `new Date("YYYY-MM-DD")` in negative-offset timezones like America/Sao_Paulo).
 */
export function parseLocalDateAndTime(dateYmd: string, timeHm = '09:00'): Date {
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(dateYmd.trim())
    ? dateYmd.trim()
    : '';
  const safeTime = /^\d{2}:\d{2}$/.test(timeHm.trim()) ? timeHm.trim() : '09:00';
  const [hh, mm] = safeTime.split(':').map(Number);

  if (safeDate) {
    const [y, m, d] = safeDate.split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0);
  }

  const fallback = new Date(dateYmd);
  if (!Number.isNaN(fallback.getTime())) {
    fallback.setHours(hh || 0, mm || 0, 0, 0);
    return fallback;
  }

  const now = new Date();
  now.setHours(hh || 0, mm || 0, 0, 0);
  return now;
}

export function buildClinicalEventPayload(params: {
  title: string;
  dateIso: string;
  durationMin: number;
  notes?: string;
  timeZone?: string;
}) {
  const tz =
    params.timeZone ||
    (typeof Intl !== 'undefined'
      ? Intl.DateTimeFormat().resolvedOptions().timeZone
      : 'America/Sao_Paulo');
  const startDate = new Date(params.dateIso);
  const safeDuration = Number.isFinite(params.durationMin) && params.durationMin > 0 ? params.durationMin : 30;
  const endDate = new Date(startDate.getTime() + safeDuration * 60_000);

  return {
    summary: params.title.trim() || 'Consulta Odontológica',
    description: (params.notes || '').trim(),
    start: {
      dateTime: startDate.toISOString(),
      timeZone: tz,
    },
    end: {
      dateTime: endDate.toISOString(),
      timeZone: tz,
    },
    colorId: ODONTO_GOOGLE_CALENDARS.clinical.colorId,
  };
}

const FORMAT_LABELS: Record<StudioFormat, string> = {
  post: 'Post Feed',
  carousel: 'Carrossel',
  reels: 'Reels / Vídeo',
  story: 'Story',
  landscape: 'Vídeo 16:9',
};

export function buildMarketingPostEventPayload(params: {
  title: string;
  format: StudioFormat;
  scheduledDate: string; // YYYY-MM-DD
  scheduledTime?: string | null; // HH:mm
  instagramCaption?: string;
  hashtags?: string[];
  canvaDesignUrl?: string;
  timeZone?: string;
}) {
  const tz =
    params.timeZone ||
    (typeof Intl !== 'undefined'
      ? Intl.DateTimeFormat().resolvedOptions().timeZone
      : 'America/Sao_Paulo');
  const safeTime = /^\d{2}:\d{2}$/.test(params.scheduledTime || '') ? params.scheduledTime! : '18:00';
  const startDate = parseLocalDateAndTime(params.scheduledDate, safeTime);
  const endDate = new Date(startDate.getTime() + 30 * 60_000);

  const formatLabel = FORMAT_LABELS[params.format] || params.format;
  const lines: string[] = [
    `Formato: ${formatLabel}`,
    params.canvaDesignUrl ? `Design no Canva / Cora: ${params.canvaDesignUrl}` : '',
    params.instagramCaption ? `\nLegenda:\n${params.instagramCaption.trim()}` : '',
    params.hashtags && params.hashtags.length > 0 ? `\n${params.hashtags.join(' ')}` : '',
  ].filter(Boolean);

  return {
    summary: `[${formatLabel}] ${params.title.trim() || 'Publicação da Clínica'}`,
    description: lines.join('\n').trim(),
    start: {
      dateTime: startDate.toISOString(),
      timeZone: tz,
    },
    end: {
      dateTime: endDate.toISOString(),
      timeZone: tz,
    },
    colorId: ODONTO_GOOGLE_CALENDARS.marketing_posts.colorId,
  };
}
