import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
let cachedFirebaseConfig: { apiKey: string; projectId: string } | null = null;

function readFirebaseAppletConfig(): { apiKey: string; projectId: string } {
  if (cachedFirebaseConfig) return cachedFirebaseConfig;

  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidatePaths = [
    path.join(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(currentDir, '../../firebase-applet-config.json'),
  ];

  for (const configPath of candidatePaths) {
    try {
      if (fs.existsSync(configPath)) {
        const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        const apiKey = typeof parsed?.apiKey === 'string' ? parsed.apiKey.trim() : '';
        const projectId = typeof parsed?.projectId === 'string' ? parsed.projectId.trim() : '';
        if (apiKey || projectId) {
          cachedFirebaseConfig = { apiKey, projectId };
          return cachedFirebaseConfig;
        }
      }
    } catch (err) {
      console.error('[verifyFirebaseAuth] Failed to read firebase-applet-config.json:', err);
    }
  }

  return { apiKey: '', projectId: '' };
}

function getFirebaseApiKey(): string | null {
  const envKey = (
    process.env.VITE_FIREBASE_API_KEY ||
    process.env.FIREBASE_API_KEY ||
    ''
  ).trim();
  if (envKey) return envKey;

  const { apiKey } = readFirebaseAppletConfig();
  return apiKey || null;
}

function getFirebaseProjectId(): string | null {
  const envProject = (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    ''
  ).trim();
  if (envProject) return envProject;

  const { projectId } = readFirebaseAppletConfig();
  return projectId || null;
}

function decodeBase64Url(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4;
  return Buffer.from(pad ? normalized + '='.repeat(4 - pad) : normalized, 'base64');
}

async function getGooglePublicCerts(): Promise<Record<string, string> | null> {
  const now = Date.now();
  if (cachedCerts && cachedCerts.expiresAt > now) {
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
  projectId: string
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
  if (
    header?.alg !== 'RS256' ||
    !header?.kid ||
    payload?.aud !== projectId ||
    payload?.iss !== `https://securetoken.google.com/${projectId}` ||
    typeof payload?.sub !== 'string' ||
    !payload.sub ||
    typeof payload?.exp !== 'number' ||
    payload.exp <= nowSec
  ) {
    return {
      ok: false,
      uid: '',
      status: 401,
      message: 'Sessão inválida ou expirada. Faça login novamente.',
    };
  }

  const certs = await getGooglePublicCerts();
  const cert = certs?.[String(header.kid)];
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

  const firebaseApiKey = getFirebaseApiKey();
  const firebaseProjectId = getFirebaseProjectId();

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

        if (isTokenRejected || !firebaseProjectId) {
          return {
            ok: false,
            uid: '',
            status: 401,
            message: 'Sessão inválida ou expirada. Faça login novamente.',
          };
        }
        // Key may have HTTP-referer restrictions or transient error: fall through to JWT cert verification
        console.warn(
          `[verifyFirebaseAuth] Identity Toolkit returned ${verifyRes.status} (${errMsg || 'no message'}), falling back to JWT cert verification.`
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
      if (!firebaseProjectId) {
        return {
          ok: false,
          uid: '',
          status: 503,
          message: 'Serviço de autenticação temporariamente indisponível. Tente novamente.',
        };
      }
    }
  }

  if (firebaseProjectId) {
    try {
      const jwtResult = await verifyJwtWithGoogleCerts(idToken, firebaseProjectId);
      if (jwtResult.ok) {
        cacheValidToken(jwtResult.uid);
      }
      return jwtResult;
    } catch (err) {
      console.error('[verifyFirebaseAuth] Fallback JWT verification failed:', err);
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
