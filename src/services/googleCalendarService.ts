import { Capacitor } from '@capacitor/core';
import { GoogleAuth } from '@codetrix-studio/capacitor-google-auth';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
} from 'firebase/auth';
import { auth } from '../firebase';
import {
  buildClinicalEventPayload,
  buildMarketingPostEventPayload,
  clearStoredCalendarId,
  DualGoogleCalendarIds,
  findMatchingCalendarId,
  getStoredDualCalendarIds,
  GoogleCalendarListItem,
  ODONTO_GOOGLE_CALENDARS,
  OdontoCalendarKind,
  saveStoredDualCalendarIds,
} from '../utils/googleCalendarSync';
import type { StudioFormat } from '../types/marketingStudio';

/**
 * Least-privilege Google Calendar scopes only (no restricted Gmail/Drive scopes).
 * Extra scopes (e.g. Gmail reminders) are requested incrementally only when explicitly passed.
 */
export const GOOGLE_CALENDAR_SCOPES = [
  'https://www.googleapis.com/auth/calendar.app.created',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.events',
] as const;

export const GOOGLE_REMINDER_EXTRA_SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/contacts',
] as const;

const TOKEN_TTL_MS = 55 * 60 * 1000; // 55 min safety window (Google tokens expire in 60 min)
export const GCAL_REDIRECT_PENDING_KEY = 'odonto_gcal_redirect_pending';

/**
 * In-memory ONLY OAuth access token cache (never persisted to localStorage/sessionStorage).
 * Cleared automatically whenever Firebase Auth signs out or token TTL expires.
 */
let inMemoryAccessToken: string | null = null;
let inMemoryTokenExpiresAtMs = 0;
let inMemoryGrantedExtras = new Set<string>();
let lastCalendarError: string | null = null;
let authListenerBound = false;

type ConnectionListener = (connected: boolean) => void;
const connectionListeners = new Set<ConnectionListener>();

function notifyConnectionListeners() {
  const connected = isGoogleCalendarConnected();
  connectionListeners.forEach((fn) => {
    try {
      fn(connected);
    } catch {
      // Ignore listener errors
    }
  });
}

function setLastError(msg: string | null) {
  lastCalendarError = msg;
}

function formatGoogleAuthError(error: any): string {
  const code = String(error?.code || '');
  const message = String(error?.message || '');
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'A janela de login do Google foi fechada antes da autorização.';
  }
  if (code === 'auth/popup-blocked') {
    return 'O navegador bloqueou o pop-up do Google. Permita pop-ups para este site e tente novamente.';
  }
  if (code === 'auth/unauthorized-domain') {
    const domain = typeof window !== 'undefined' ? window.location.hostname : 'este domínio';
    return `O domínio "${domain}" precisa estar listado em Domínios Autorizados no Firebase Authentication.`;
  }
  if (code === 'auth/network-request-failed') {
    return 'Sem conexão estável com o Google no momento. Verifique sua internet e tente novamente.';
  }
  if (message.includes('access_denied')) {
    return 'Permissão do Google Agenda recusada ou conta ainda não adicionada aos usuários de teste no Google Cloud.';
  }
  return 'Não foi possível autorizar o Google Agenda agora. Tente novamente.';
}

function formatCalendarHttpError(status: number, bodyText: string): string {
  if (status === 401) {
    return 'Sessão do Google Agenda expirada. Clique em Reconectar para renovar o acesso.';
  }
  if (status === 403) {
    if (bodyText.includes('accessNotConfigured') || bodyText.includes('has not been used in project')) {
      return 'A Google Calendar API precisa estar ativada no projeto Google Cloud.';
    }
    if (bodyText.includes('insufficientPermissions') || bodyText.includes('ACCESS_TOKEN_SCOPE_INSUFFICIENT')) {
      return 'Permissões insuficientes no Google Agenda. Reconecte e marque as caixas de permissão do Google Agenda na tela do Google.';
    }
    return 'Acesso negado pelo Google Agenda (403). Verifique as permissões concedidas na conta Google.';
  }
  if (status === 404) {
    return 'Calendário ou evento não encontrado no Google Agenda.';
  }
  return `Erro ao comunicar com o Google Agenda (HTTP ${status}).`;
}

function ensureAuthSignOutCleanup() {
  if (authListenerBound || typeof window === 'undefined') return;
  authListenerBound = true;
  try {
    onAuthStateChanged(auth, (user) => {
      if (!user) {
        clearGoogleCalendarToken();
      }
    });
  } catch {
    // Safe guard in unit-test or non-browser environments
  }
}

ensureAuthSignOutCleanup();

export function isGoogleCalendarConnected(): boolean {
  if (!inMemoryAccessToken) return false;
  if (Date.now() >= inMemoryTokenExpiresAtMs) {
    inMemoryAccessToken = null;
    inMemoryTokenExpiresAtMs = 0;
    inMemoryGrantedExtras.clear();
    return false;
  }
  return true;
}

export function setGoogleCalendarAccessToken(
  token: string,
  extraScopes: readonly string[] = []
): void {
  const clean = token.trim();
  if (!clean) return;
  inMemoryAccessToken = clean;
  inMemoryTokenExpiresAtMs = Date.now() + TOKEN_TTL_MS;
  for (const s of extraScopes) {
    inMemoryGrantedExtras.add(s);
  }
  setLastError(null);
  notifyConnectionListeners();
}

export function clearGoogleCalendarToken(): void {
  const wasConnected = Boolean(inMemoryAccessToken);
  inMemoryAccessToken = null;
  inMemoryTokenExpiresAtMs = 0;
  inMemoryGrantedExtras.clear();
  if (wasConnected) {
    notifyConnectionListeners();
  }
}

export function getGoogleCalendarLastError(): string | null {
  return lastCalendarError;
}

export function subscribeGoogleCalendarStatus(listener: ConnectionListener): () => void {
  connectionListeners.add(listener);
  return () => {
    connectionListeners.delete(listener);
  };
}

export const getCalendarAccessToken = async (
  interactive = true,
  extraScopes: readonly string[] = []
): Promise<string | null> => {
  ensureAuthSignOutCleanup();

  const hasAllExtras = extraScopes.every((s) => inMemoryGrantedExtras.has(s));
  if (isGoogleCalendarConnected() && hasAllExtras) {
    return inMemoryAccessToken;
  }

  if (!interactive) {
    return null;
  }

  setLastError(null);

  if (Capacitor.isNativePlatform()) {
    try {
      const googleUser = await GoogleAuth.signIn();
      if (googleUser.authentication.accessToken) {
        setGoogleCalendarAccessToken(googleUser.authentication.accessToken, extraScopes);
        return inMemoryAccessToken;
      }
      setLastError('Não foi possível obter o token do Google Agenda no dispositivo.');
      return null;
    } catch (error) {
      console.error('Error getting Calendar token natively:', error);
      setLastError(formatGoogleAuthError(error));
      return null;
    }
  }

  try {
    const provider = new GoogleAuthProvider();
    const scopes = Array.from(new Set([...GOOGLE_CALENDAR_SCOPES, ...extraScopes]));
    for (const scope of scopes) {
      provider.addScope(scope);
    }
    provider.setCustomParameters({
      prompt: 'consent',
      include_granted_scopes: 'true',
    });

    let result;
    try {
      result = await signInWithPopup(auth, provider);
    } catch (popupError: any) {
      if (
        popupError?.code === 'auth/popup-blocked' ||
        String(popupError?.message || '').includes('popup-blocked')
      ) {
        try {
          sessionStorage.setItem(GCAL_REDIRECT_PENDING_KEY, '1');
        } catch {
          // Ignore storage errors
        }
        await signInWithRedirect(auth, provider);
        return null;
      }
      throw popupError;
    }

    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken) {
      setGoogleCalendarAccessToken(credential.accessToken, extraScopes);
      return inMemoryAccessToken;
    }
    setLastError('O Google não retornou um token de acesso válido para o Google Agenda.');
    return null;
  } catch (error) {
    console.error('Error getting Calendar token via Firebase:', error);
    setLastError(formatGoogleAuthError(error));
    return null;
  }
};

async function googleCalendarFetch(
  path: string,
  token: string,
  init: RequestInit = {}
): Promise<Response> {
  const res = await fetch(`https://www.googleapis.com/calendar/v3${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
  });
  if (res.status === 401) {
    clearGoogleCalendarToken();
  }
  return res;
}

async function googleCalendarFetchWithRefresh(
  path: string,
  initialToken: string,
  init: RequestInit = {},
  allowInteractiveRetry = true
): Promise<{ res: Response; token: string }> {
  let token = initialToken;
  let res = await googleCalendarFetch(path, token, init);
  if (res.status === 401 && allowInteractiveRetry) {
    const refreshed = await getCalendarAccessToken(true);
    if (refreshed) {
      token = refreshed;
      res = await googleCalendarFetch(path, token, init);
    }
  }
  return { res, token };
}

async function listUserCalendarsWithToken(
  token: string
): Promise<{ items: GoogleCalendarListItem[]; token: string; ok: boolean }> {
  const { res, token: nextToken } = await googleCalendarFetchWithRefresh(
    '/users/me/calendarList?maxResults=100',
    token
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    console.error('Failed to list Google Calendars:', errText);
    setLastError(formatCalendarHttpError(res.status, errText));
    return { items: [], token: nextToken, ok: false };
  }
  const data = await res.json();
  return {
    items: Array.isArray(data?.items) ? data.items : [],
    token: nextToken,
    ok: true,
  };
}

async function createSecondaryCalendarWithToken(
  token: string,
  kind: OdontoCalendarKind
): Promise<{ id: string; summary: string } | null> {
  const spec = ODONTO_GOOGLE_CALENDARS[kind];
  const tz =
    typeof Intl !== 'undefined'
      ? Intl.DateTimeFormat().resolvedOptions().timeZone
      : 'America/Sao_Paulo';

  const { res, token: activeToken } = await googleCalendarFetchWithRefresh('/calendars', token, {
    method: 'POST',
    body: JSON.stringify({
      summary: spec.summary,
      description: spec.description,
      timeZone: tz,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    console.error(`Failed to create secondary calendar (${kind}):`, errText);
    setLastError(formatCalendarHttpError(res.status, errText));
    return null;
  }

  const created = await res.json();
  if (!created?.id) return null;

  // Apply distinctive color in user's calendarList (best-effort)
  try {
    await googleCalendarFetch(
      `/users/me/calendarList/${encodeURIComponent(created.id)}`,
      activeToken,
      {
        method: 'PATCH',
        body: JSON.stringify({
          colorId: spec.colorId,
          selected: true,
        }),
      }
    );
  } catch {
    // Non-fatal
  }

  return { id: String(created.id), summary: String(created.summary || spec.summary) };
}

export const googleCalendarService = {
  isConnected: isGoogleCalendarConnected,
  getLastError: getGoogleCalendarLastError,
  subscribe: subscribeGoogleCalendarStatus,

  connect: async (): Promise<boolean> => {
    const token = await getCalendarAccessToken(true);
    return Boolean(token);
  },

  disconnect: (): void => {
    clearGoogleCalendarToken();
    setLastError(null);
  },

  getStoredCalendars: (): DualGoogleCalendarIds => getStoredDualCalendarIds(),

  /**
   * Finds or creates the TWO distinct secondary calendars in Google Calendar:
   * 1. "Agenda Clínica — OdontoAdmin"
   * 2. "Calendário de Posts — OdontoAdmin"
   */
  ensureDualGoogleCalendars: async (): Promise<{
    ids: DualGoogleCalendarIds;
    createdClinical: boolean;
    createdMarketing: boolean;
  } | null> => {
    setLastError(null);
    const initialToken = await getCalendarAccessToken(true);
    if (!initialToken) return null;

    const listed = await listUserCalendarsWithToken(initialToken);
    if (!listed.ok) return null;

    const token = listed.token;
    const existingList = listed.items;
    const existingClinical = findMatchingCalendarId(existingList, 'clinical');
    const existingMarketing = findMatchingCalendarId(existingList, 'marketing_posts');

    let clinicalId = existingClinical?.id || null;
    let clinicalSummary = existingClinical?.summary || ODONTO_GOOGLE_CALENDARS.clinical.summary;
    let createdClinical = false;

    if (!clinicalId) {
      const created = await createSecondaryCalendarWithToken(token, 'clinical');
      if (created) {
        clinicalId = created.id;
        clinicalSummary = created.summary;
        createdClinical = true;
      }
    }

    let marketingPostsId = existingMarketing?.id || null;
    let marketingPostsSummary =
      existingMarketing?.summary || ODONTO_GOOGLE_CALENDARS.marketing_posts.summary;
    let createdMarketing = false;

    if (!marketingPostsId) {
      const created = await createSecondaryCalendarWithToken(token, 'marketing_posts');
      if (created) {
        marketingPostsId = created.id;
        marketingPostsSummary = created.summary;
        createdMarketing = true;
      }
    }

    if (!clinicalId && !marketingPostsId) {
      return null;
    }

    const ids: DualGoogleCalendarIds = {
      clinicalId,
      marketingPostsId,
      clinicalSummary,
      marketingPostsSummary,
      updatedAt: new Date().toISOString(),
    };
    saveStoredDualCalendarIds(ids);

    return { ids, createdClinical, createdMarketing };
  },

  resolveCalendarId: async (
    kind: OdontoCalendarKind,
    token: string,
    bypassCache = false
  ): Promise<string> => {
    const stored = getStoredDualCalendarIds();
    const cachedId = kind === 'clinical' ? stored.clinicalId : stored.marketingPostsId;
    if (cachedId && !bypassCache) return cachedId;

    // Look up in calendarList before creating
    const listed = await listUserCalendarsWithToken(token);
    const matched = findMatchingCalendarId(listed.items, kind);
    if (matched?.id) {
      saveStoredDualCalendarIds({
        ...stored,
        ...(kind === 'clinical'
          ? { clinicalId: matched.id, clinicalSummary: matched.summary }
          : { marketingPostsId: matched.id, marketingPostsSummary: matched.summary }),
      });
      return matched.id;
    }

    const created = await createSecondaryCalendarWithToken(listed.token, kind);
    if (created?.id) {
      saveStoredDualCalendarIds({
        ...stored,
        ...(kind === 'clinical'
          ? { clinicalId: created.id, clinicalSummary: created.summary }
          : { marketingPostsId: created.id, marketingPostsSummary: created.summary }),
      });
      return created.id;
    }

    return 'primary';
  },

  createEvent: async (
    title: string,
    dateIso: string,
    durationMin: number,
    notes: string,
    calendarKind: OdontoCalendarKind = 'clinical'
  ): Promise<{ id: string; htmlLink: string; calendarId: string } | null> => {
    setLastError(null);
    const initialToken = await getCalendarAccessToken(true);
    if (!initialToken) return null;

    try {
      let calendarId = await googleCalendarService.resolveCalendarId(calendarKind, initialToken);
      const event = buildClinicalEventPayload({ title, dateIso, durationMin, notes });

      let { res, token } = await googleCalendarFetchWithRefresh(
        `/calendars/${encodeURIComponent(calendarId)}/events`,
        initialToken,
        {
          method: 'POST',
          body: JSON.stringify(event),
        }
      );

      // If cached secondary calendar was deleted by the user in Google Calendar, re-resolve & retry once
      if (res.status === 404 && calendarId !== 'primary') {
        clearStoredCalendarId(calendarKind);
        calendarId = await googleCalendarService.resolveCalendarId(calendarKind, token, true);
        ({ res } = await googleCalendarFetchWithRefresh(
          `/calendars/${encodeURIComponent(calendarId)}/events`,
          token,
          {
            method: 'POST',
            body: JSON.stringify(event),
          },
          false
        ));
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        console.error('Failed to create Google Calendar event:', errText);
        setLastError(formatCalendarHttpError(res.status, errText));
        return null;
      }

      const data = await res.json();
      return { id: data.id, htmlLink: data.htmlLink, calendarId };
    } catch (error) {
      console.error('Error creating Google Calendar event:', error);
      setLastError(formatGoogleAuthError(error));
      return null;
    }
  },

  createMarketingPostEvent: async (params: {
    title: string;
    format: StudioFormat;
    scheduledDate: string;
    scheduledTime?: string | null;
    instagramCaption?: string;
    hashtags?: string[];
    canvaDesignUrl?: string;
  }): Promise<{ id: string; htmlLink: string; calendarId: string } | null> => {
    setLastError(null);
    const initialToken = await getCalendarAccessToken(true);
    if (!initialToken) return null;

    try {
      let calendarId = await googleCalendarService.resolveCalendarId('marketing_posts', initialToken);
      const event = buildMarketingPostEventPayload(params);

      let { res, token } = await googleCalendarFetchWithRefresh(
        `/calendars/${encodeURIComponent(calendarId)}/events`,
        initialToken,
        {
          method: 'POST',
          body: JSON.stringify(event),
        }
      );

      if (res.status === 404 && calendarId !== 'primary') {
        clearStoredCalendarId('marketing_posts');
        calendarId = await googleCalendarService.resolveCalendarId('marketing_posts', token, true);
        ({ res } = await googleCalendarFetchWithRefresh(
          `/calendars/${encodeURIComponent(calendarId)}/events`,
          token,
          {
            method: 'POST',
            body: JSON.stringify(event),
          },
          false
        ));
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        console.error('Failed to create Marketing Post calendar event:', errText);
        setLastError(formatCalendarHttpError(res.status, errText));
        return null;
      }

      const data = await res.json();
      return { id: data.id, htmlLink: data.htmlLink, calendarId };
    } catch (error) {
      console.error('Error creating Marketing Post calendar event:', error);
      setLastError(formatGoogleAuthError(error));
      return null;
    }
  },

  updateMarketingPostEvent: async (
    eventId: string,
    params: {
      title: string;
      format: StudioFormat;
      scheduledDate: string;
      scheduledTime?: string | null;
      instagramCaption?: string;
      hashtags?: string[];
      canvaDesignUrl?: string;
    },
    explicitCalendarId?: string
  ): Promise<{ id: string; htmlLink: string; calendarId: string } | null> => {
    setLastError(null);
    const initialToken = await getCalendarAccessToken(true);
    if (!initialToken) return null;

    try {
      const calendarId =
        explicitCalendarId ||
        (await googleCalendarService.resolveCalendarId('marketing_posts', initialToken));
      const event = buildMarketingPostEventPayload(params);

      const { res } = await googleCalendarFetchWithRefresh(
        `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
        initialToken,
        {
          method: 'PATCH',
          body: JSON.stringify(event),
        }
      );

      // If old event or calendar was deleted, re-create cleanly instead of failing
      if (res.status === 404 || res.status === 410) {
        return await googleCalendarService.createMarketingPostEvent(params);
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        console.error('Failed to update Marketing Post calendar event:', errText);
        setLastError(formatCalendarHttpError(res.status, errText));
        return null;
      }

      const data = await res.json();
      return { id: data.id || eventId, htmlLink: data.htmlLink, calendarId };
    } catch (error) {
      console.error('Error updating Marketing Post calendar event:', error);
      setLastError(formatGoogleAuthError(error));
      return null;
    }
  },

  updateEvent: async (
    eventId: string,
    title: string,
    dateIso: string,
    durationMin: number,
    notes: string,
    calendarKind: OdontoCalendarKind = 'clinical',
    explicitCalendarId?: string
  ): Promise<boolean> => {
    setLastError(null);
    const initialToken = await getCalendarAccessToken(true);
    if (!initialToken) return false;

    try {
      const calendarId =
        explicitCalendarId ||
        (await googleCalendarService.resolveCalendarId(calendarKind, initialToken));
      const event = buildClinicalEventPayload({ title, dateIso, durationMin, notes });

      const { res } = await googleCalendarFetchWithRefresh(
        `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
        initialToken,
        {
          method: 'PATCH',
          body: JSON.stringify(event),
        }
      );

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        console.error('Failed to update Google Calendar event:', errText);
        setLastError(formatCalendarHttpError(res.status, errText));
        return false;
      }

      return true;
    } catch (error) {
      console.error('Error updating Google Calendar event:', error);
      setLastError(formatGoogleAuthError(error));
      return false;
    }
  },

  deleteEvent: async (
    eventId: string,
    calendarKind: OdontoCalendarKind = 'clinical',
    explicitCalendarId?: string
  ): Promise<boolean> => {
    setLastError(null);
    const initialToken = await getCalendarAccessToken(true);
    if (!initialToken) return false;

    try {
      const calendarId =
        explicitCalendarId ||
        (await googleCalendarService.resolveCalendarId(calendarKind, initialToken));

      const { res } = await googleCalendarFetchWithRefresh(
        `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
        initialToken,
        {
          method: 'DELETE',
        }
      );

      if (!res.ok && res.status !== 404 && res.status !== 410) {
        const errText = await res.text().catch(() => '');
        console.error('Failed to delete Google Calendar event:', errText);
        setLastError(formatCalendarHttpError(res.status, errText));
        return false;
      }

      return true;
    } catch (error) {
      console.error('Error deleting Google Calendar event:', error);
      setLastError(formatGoogleAuthError(error));
      return false;
    }
  },
};
