import fs from 'fs';
import path from 'path';

export interface FirebaseTokenCheckResult {
  ok: boolean;
  uid: string;
  status: number;
  message: string;
}

const TOKEN_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;
const tokenCache = new Map<string, { uid: string; expiresAt: number }>();

let cachedFirebaseApiKey: string | null = null;

function getFirebaseApiKey(): string | null {
  const envKey = (
    process.env.VITE_FIREBASE_API_KEY ||
    process.env.FIREBASE_API_KEY ||
    ''
  ).trim();
  if (envKey) return envKey;

  if (cachedFirebaseApiKey) return cachedFirebaseApiKey;

  try {
    const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      const key = typeof parsed?.apiKey === 'string' ? parsed.apiKey.trim() : '';
      if (key) {
        cachedFirebaseApiKey = key;
        return key;
      }
    }
  } catch (err) {
    console.error('[verifyFirebaseAuth] Failed to read firebase-applet-config.json:', err);
  }

  return null;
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

  const firebaseApiKey = getFirebaseApiKey();
  if (!firebaseApiKey) {
    return {
      ok: false,
      uid: '',
      status: 500,
      message: 'Configuração do servidor incompleta (Firebase API Key ausente).',
    };
  }

  try {
    const verifyRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${firebaseApiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );

    if (!verifyRes.ok) {
      return {
        ok: false,
        uid: '',
        status: 401,
        message: 'Sessão inválida ou expirada. Faça login novamente.',
      };
    }

    const data = await verifyRes.json().catch(() => null);
    const uid =
      (Array.isArray(data?.users) && typeof data.users[0]?.localId === 'string'
        ? data.users[0].localId
        : '') || 'authenticated';

    if (tokenCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = tokenCache.keys().next().value;
      if (oldestKey) tokenCache.delete(oldestKey);
    }
    tokenCache.set(idToken, { uid, expiresAt: now + TOKEN_CACHE_TTL_MS });

    return { ok: true, uid, status: 200, message: '' };
  } catch (err) {
    console.error('[verifyFirebaseAuth] Token verification failed:', err);
    return {
      ok: false,
      uid: '',
      status: 500,
      message: 'Erro ao verificar autenticação.',
    };
  }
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
