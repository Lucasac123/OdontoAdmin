import crypto from 'node:crypto';
import { readFirebaseAppletConfigFile, sanitizeEnvValue } from './envKeys.js';

export interface FirebaseTokenCheckResult {
  ok: boolean;
  uid: string;
  status: number;
  message: string;
}

const TOKEN_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;
const tokenCache = new Map<string, { uid: string; expiresAt: number }>();

const CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
let cachedCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

function getAllowedFirebaseProjectIds(): string[] {
  const { projectId: appletProjectId } = readFirebaseAppletConfigFile();
  const candidates = [
    appletProjectId,
    sanitizeEnvValue(process.env.FIREBASE_PROJECT_ID),
    sanitizeEnvValue(process.env.VITE_FIREBASE_PROJECT_ID),
  ].filter((id): id is string => Boolean(id));
  return Array.from(new Set(candidates));
}

function getFirebaseApiKey(): string | null {
  const envKey =
    sanitizeEnvValue(process.env.FIREBASE_API_KEY) ||
    sanitizeEnvValue(process.env.VITE_FIREBASE_API_KEY);
  if (envKey) return envKey;

  const envProject =
    sanitizeEnvValue(process.env.FIREBASE_PROJECT_ID) ||
    sanitizeEnvValue(process.env.VITE_FIREBASE_PROJECT_ID);
  const config = readFirebaseAppletConfigFile();

  // If Vercel overrides projectId to a different Firebase project without supplying its API key,
  // skip the bundled project's API key so verification falls through cleanly to Google JWT certs.
  if (envProject && config.projectId && envProject !== config.projectId) {
    return null;
  }

  return config.apiKey || null;
}

function decodeBase64Url(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4;
  return Buffer.from(pad ? normalized + '='.repeat(4 - pad) : normalized, 'base64');
}

async function getGooglePublicCerts(forceRefresh = false): Promise<Record<string, string> | null> {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && cachedCerts.expiresAt > now) {
    return cachedCerts.certs;
  }

  const res = await fetch(CERTS_URL, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) return null;
  const certs = (await res.json().catch(() => null)) as Record<string, string> | null;
  if (!certs || typeof certs !== 'object') return null;

  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) * 1000 : 3600 * 1000;
  cachedCerts = { certs, expiresAt: now + ttlMs };
  return certs;
}

async function verifyJwtWithGoogleCerts(
  idToken: string,
  allowedProjectIds: string[]
): Promise<FirebaseTokenCheckResult> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    return {
      ok: false,
      uid: '',
      status: 401,
      message: 'Sessão inválida ou expirada. Faça login novamente.',
    };
  }

  let header: any;
  let payload: any;
  try {
    header = JSON.parse(decodeBase64Url(parts[0]).toString('utf8'));
    payload = JSON.parse(decodeBase64Url(parts[1]).toString('utf8'));
  } catch {
    return {
      ok: false,
      uid: '',
      status: 401,
      message: 'Sessão inválida ou expirada. Faça login novamente.',
    };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const CLOCK_SKEW_SEC = 60;
  const tokenAud = typeof payload?.aud === 'string' ? payload.aud : '';
  const isAllowedProject = tokenAud.length > 0 && allowedProjectIds.includes(tokenAud);
  if (
    header?.alg !== 'RS256' ||
    !header?.kid ||
    !isAllowedProject ||
    payload?.iss !== `https://securetoken.google.com/${tokenAud}` ||
    typeof payload?.sub !== 'string' ||
    !payload.sub ||
    typeof payload?.exp !== 'number' ||
    payload.exp <= nowSec - CLOCK_SKEW_SEC
  ) {
    return {
      ok: false,
      uid: '',
      status: 401,
      message: 'Sessão inválida ou expirada. Faça login novamente.',
    };
  }

  let certs = await getGooglePublicCerts(false);
  if (!certs) {
    return {
      ok: false,
      uid: '',
      status: 503,
      message: 'Certificados públicos do Google indisponíveis no momento.',
    };
  }
  let cert = certs?.[String(header.kid)];
  if (!cert) {
    // Google may have rotated signing keys while cachedCerts was warm in Lambda memory
    certs = await getGooglePublicCerts(true);
    if (!certs) {
      return {
        ok: false,
        uid: '',
        status: 503,
        message: 'Certificados públicos do Google indisponíveis no momento.',
      };
    }
    cert = certs?.[String(header.kid)];
  }
  if (!cert) {
    return {
      ok: false,
      uid: '',
      status: 401,
      message: 'Sessão inválida ou expirada. Faça login novamente.',
    };
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();
  const validSig = verifier.verify(cert, decodeBase64Url(parts[2]));
  if (!validSig) {
    return {
      ok: false,
      uid: '',
      status: 401,
      message: 'Sessão inválida ou expirada. Faça login novamente.',
    };
  }

  return { ok: true, uid: payload.sub, status: 200, message: '' };
}

export async function verifyFirebaseIdToken(
  authHeader: string | null | undefined
): Promise<FirebaseTokenCheckResult> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return {
      ok: false,
      uid: '',
      status: 401,
      message: 'Não autorizado. Faça login novamente.',
    };
  }

  const idToken = authHeader.slice(7).trim();
  if (!idToken) {
    return {
      ok: false,
      uid: '',
      status: 401,
      message: 'Não autorizado. Token ausente.',
    };
  }

  const now = Date.now();
  const cached = tokenCache.get(idToken);
  if (cached && cached.expiresAt > now) {
    return { ok: true, uid: cached.uid, status: 200, message: '' };
  }
  if (cached) {
    tokenCache.delete(idToken);
  }

  const cacheValidToken = (uid: string) => {
    if (tokenCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = tokenCache.keys().next().value;
      if (oldestKey) tokenCache.delete(oldestKey);
    }
    tokenCache.set(idToken, { uid, expiresAt: now + TOKEN_CACHE_TTL_MS });
  };

  const allowedProjectIds = getAllowedFirebaseProjectIds();

  // Prefer fast local RS256 JWT verification using cached Google public certs (<1ms warm)
  if (allowedProjectIds.length > 0) {
    try {
      const jwtResult = await verifyJwtWithGoogleCerts(idToken, allowedProjectIds);
      if (jwtResult.ok) {
        cacheValidToken(jwtResult.uid);
        return jwtResult;
      }
      // Only return 401 immediately when token signature/claims are invalid;
      // if certs could not be fetched, fall through to Identity Toolkit below.
      if (jwtResult.status === 401) {
        return jwtResult;
      }
    } catch (err) {
      console.warn('[verifyFirebaseAuth] Local JWT verification failed, trying Identity Toolkit:', err);
    }
  }

  const firebaseApiKey = getFirebaseApiKey();
  if (firebaseApiKey) {
    try {
      const verifyRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${firebaseApiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
          signal: AbortSignal.timeout(8000),
        }
      );

      if (!verifyRes.ok) {
        const errBody = await verifyRes.json().catch(() => null);
        const errMsg = String(errBody?.error?.message || '').toUpperCase();
        const isTokenRejected =
          errMsg.includes('INVALID_ID_TOKEN') ||
          errMsg.includes('TOKEN_EXPIRED') ||
          errMsg.includes('USER_DISABLED') ||
          errMsg.includes('USER_NOT_FOUND');

        if (isTokenRejected || allowedProjectIds.length === 0) {
          return {
            ok: false,
            uid: '',
            status: 401,
            message: 'Sessão inválida ou expirada. Faça login novamente.',
          };
        }
        console.warn(
          `[verifyFirebaseAuth] Identity Toolkit returned ${verifyRes.status} (${errMsg || 'no message'}).`
        );
      } else {
        const data = await verifyRes.json().catch(() => null);
        const uid =
          (Array.isArray(data?.users) && typeof data.users[0]?.localId === 'string'
            ? data.users[0].localId
            : '') || 'authenticated';

        cacheValidToken(uid);
        return { ok: true, uid, status: 200, message: '' };
      }
    } catch (err) {
      console.error('[verifyFirebaseAuth] Token verification via Identity Toolkit failed:', err);
      return {
        ok: false,
        uid: '',
        status: 503,
        message: 'Serviço de autenticação temporariamente indisponível. Tente novamente.',
      };
    }
  }

  return {
    ok: false,
    uid: '',
    status: 500,
    message: 'Configuração do servidor incompleta (Firebase API Key ausente).',
  };
}

export function sanitizeMimeHeader(value: unknown): string {
  return String(value ?? '')
    .replace(/[\r\n\x00-\x1F\x7F]+/g, ' ')
    .trim();
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
