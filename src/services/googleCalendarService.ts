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
  DualGoogleCalendarIds,
  findMatchingCalendarId,
  getStoredDualCalendarIds,
  GoogleCalendarListItem,
  ODONTO_GOOGLE_CALENDARS,
  OdontoCalendarKind,
  saveStoredDualCalendarIds,
} from '../utils/googleCalendarSync';
import type { StudioFormat } from '../types/marketingStudio';

const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/calendar.app.created',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/contacts',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/presentations',
];

/**
 * In-memory ONLY OAuth access token cache (never stored in localStorage/sessionStorage).
 * Cleared automatically whenever Firebase Auth signs out.
 */
let inMemoryAccessToken: string | null = null;
let authListenerBound = false;

function ensureAuthSignOutCleanup() {
  if (authListenerBound || typeof window === 'undefined') return;
  authListenerBound = true;
  try {
    onAuthStateChanged(auth, (user) => {
      if (!user) {
        inMemoryAccessToken = null;
      }
    });
  } catch {
    // Safe guard in unit-test or non-browser environments
  }
}

ensureAuthSignOutCleanup();

export function isGoogleCalendarConnected(): boolean {
  return Boolean(inMemoryAccessToken);
}

export function clearGoogleCalendarToken(): void {
  inMemoryAccessToken = null;
}

export const getCalendarAccessToken = async (interactive = true): Promise<string | null> => {
  ensureAuthSignOutCleanup();

  if (inMemoryAccessToken) {
    return inMemoryAccessToken;
  }

  if (!interactive) {
    return null;
  }

  if (Capacitor.isNativePlatform()) {
    try {
      const googleUser = await GoogleAuth.signIn();
      if (googleUser.authentication.accessToken) {
        inMemoryAccessToken = googleUser.authentication.accessToken;
        return inMemoryAccessToken;
      }
      return null;
    } catch (error) {
      console.error('Error getting Calendar token natively:', error);
      return null;
    }
  }

  try {
    const provider = new GoogleAuthProvider();
    for (const scope of WORKSPACE_SCOPES) {
      provider.addScope(scope);
    }
    provider.setCustomParameters({
      prompt: 'consent',
    });

    let result;
    try {
      result = await signInWithPopup(auth, provider);
    } catch (popupError: any) {
      if (
        popupError?.code === 'auth/popup-blocked' ||
        String(popupError?.message || '').includes('popup-blocked')
      ) {
        await signInWithRedirect(auth, provider);
        return null;
      }
      throw popupError;
    }

    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken) {
      inMemoryAccessToken = credential.accessToken;
      return inMemoryAccessToken;
    }
    return null;
  } catch (error) {
    console.error('Error getting Calendar token via Firebase:', error);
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
    inMemoryAccessToken = null;
  }
  return res;
}

async function listUserCalendarsWithToken(token: string): Promise<GoogleCalendarListItem[]> {
  const res = await googleCalendarFetch('/users/me/calendarList?maxResults=100', token);
  if (!res.ok) {
    console.error('Failed to list Google Calendars:', await res.text());
    return [];
  }
  const data = await res.json();
  return Array.isArray(data?.items) ? data.items : [];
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

  const res = await googleCalendarFetch('/calendars', token, {
    method: 'POST',
    body: JSON.stringify({
      summary: spec.summary,
      description: spec.description,
      timeZone: tz,
    }),
  });

  if (!res.ok) {
    console.error(`Failed to create secondary calendar (${kind}):`, await res.text());
    return null;
  }

  const created = await res.json();
  if (!created?.id) return null;

  // Apply distinctive color in user's calendarList (best-effort)
  try {
    await googleCalendarFetch(`/users/me/calendarList/${encodeURIComponent(created.id)}`, token, {
      method: 'PATCH',
      body: JSON.stringify({
        colorId: spec.colorId,
        selected: true,
      }),
    });
  } catch {
    // Non-fatal
  }

  return { id: String(created.id), summary: String(created.summary || spec.summary) };
}

export const googleCalendarService = {
  isConnected: isGoogleCalendarConnected,

  connect: async (): Promise<boolean> => {
    const token = await getCalendarAccessToken(true);
    return Boolean(token);
  },

  disconnect: (): void => {
    clearGoogleCalendarToken();
  },

  getStoredCalendars: (): DualGoogleCalendarIds => getStoredDualCalendarIds(),

  /**
   * Finds or creates the TWO distinct secondary calendars in Google Calendar:
   * 1. "Agenda Clínica — OdontoAdmin"
   * 2. "Calendário de Posts — OdontoAdmin"
   * Call ONLY after explicit user confirmation!
   */
  ensureDualGoogleCalendars: async (): Promise<{
    ids: DualGoogleCalendarIds;
    createdClinical: boolean;
    createdMarketing: boolean;
  } | null> => {
    const token = await getCalendarAccessToken(true);
    if (!token) return null;

    const existingList = await listUserCalendarsWithToken(token);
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
    token: string
  ): Promise<string> => {
    const stored = getStoredDualCalendarIds();
    const cachedId = kind === 'clinical' ? stored.clinicalId : stored.marketingPostsId;
    if (cachedId) return cachedId;

    // Look up in calendarList before creating
    const list = await listUserCalendarsWithToken(token);
    const matched = findMatchingCalendarId(list, kind);
    if (matched?.id) {
      saveStoredDualCalendarIds({
        ...stored,
        ...(kind === 'clinical'
          ? { clinicalId: matched.id, clinicalSummary: matched.summary }
          : { marketingPostsId: matched.id, marketingPostsSummary: matched.summary }),
      });
      return matched.id;
    }

    const created = await createSecondaryCalendarWithToken(token, kind);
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
    const token = await getCalendarAccessToken(true);
    if (!token) return null;

    try {
      const calendarId = await googleCalendarService.resolveCalendarId(calendarKind, token);
      const event = buildClinicalEventPayload({ title, dateIso, durationMin, notes });

      const response = await googleCalendarFetch(
        `/calendars/${encodeURIComponent(calendarId)}/events`,
        token,
        {
          method: 'POST',
          body: JSON.stringify(event),
        }
      );

      if (!response.ok) {
        console.error('Failed to create Google Calendar event:', await response.text());
        return null;
      }

      const data = await response.json();
      return { id: data.id, htmlLink: data.htmlLink, calendarId };
    } catch (error) {
      console.error('Error creating Google Calendar event:', error);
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
    const token = await getCalendarAccessToken(true);
    if (!token) return null;

    try {
      const calendarId = await googleCalendarService.resolveCalendarId('marketing_posts', token);
      const event = buildMarketingPostEventPayload(params);

      const response = await googleCalendarFetch(
        `/calendars/${encodeURIComponent(calendarId)}/events`,
        token,
        {
          method: 'POST',
          body: JSON.stringify(event),
        }
      );

      if (!response.ok) {
        console.error('Failed to create Marketing Post calendar event:', await response.text());
        return null;
      }

      const data = await response.json();
      return { id: data.id, htmlLink: data.htmlLink, calendarId };
    } catch (error) {
      console.error('Error creating Marketing Post calendar event:', error);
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
    const token = await getCalendarAccessToken(true);
    if (!token) return false;

    try {
      const calendarId =
        explicitCalendarId || (await googleCalendarService.resolveCalendarId(calendarKind, token));
      const event = buildClinicalEventPayload({ title, dateIso, durationMin, notes });

      const response = await googleCalendarFetch(
        `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
        token,
        {
          method: 'PATCH',
          body: JSON.stringify(event),
        }
      );

      if (!response.ok) {
        console.error('Failed to update Google Calendar event:', await response.text());
        return false;
      }

      return true;
    } catch (error) {
      console.error('Error updating Google Calendar event:', error);
      return false;
    }
  },

  deleteEvent: async (
    eventId: string,
    calendarKind: OdontoCalendarKind = 'clinical',
    explicitCalendarId?: string
  ): Promise<boolean> => {
    const token = await getCalendarAccessToken(true);
    if (!token) return false;

    try {
      const calendarId =
        explicitCalendarId || (await googleCalendarService.resolveCalendarId(calendarKind, token));

      const response = await googleCalendarFetch(
        `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
        token,
        {
          method: 'DELETE',
        }
      );

      if (!response.ok && response.status !== 404 && response.status !== 410) {
        console.error('Failed to delete Google Calendar event:', await response.text());
        return false;
      }

      return true;
    } catch (error) {
      console.error('Error deleting Google Calendar event:', error);
      return false;
    }
  },
};
