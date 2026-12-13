import crypto from 'node:crypto';

export type ThirdPartyOAuthProvider = 'canva' | 'meta';

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_SESSIONS = 5000;

export interface PendingOAuthState {
  provider: ThirdPartyOAuthProvider;
  nonceHash: string;
  codeVerifier?: string;
  expiresAt: number;
}

export interface CanvaSessionData {
  provider: 'canva';
  accessToken: string;
  refreshToken?: string;
  userId?: string;
  displayName?: string;
  expiresAt: number;
}

export interface MetaSessionData {
  provider: 'meta';
  accessToken: string;
  userName?: string;
  pages?: Array<{
    pageId: string;
    pageName: string;
    pageAccessToken?: string;
    instagramAccountId?: string;
    instagramUsername?: string;
  }>;
  whatsappAccounts?: Array<{
    wabaId: string;
    wabaName: string;
    phoneNumberId?: string;
    displayPhoneNumber?: string;
  }>;
  expiresAt: number;
}

export type OAuthSessionEntry = CanvaSessionData | MetaSessionData;

const globalStore = globalThis as typeof globalThis & {
  __odontoOAuthPendingStates?: Map<string, PendingOAuthState>;
  __odontoOAuthSessions?: Map<string, OAuthSessionEntry>;
};

const pendingStates = (globalStore.__odontoOAuthPendingStates ??= new Map());
const sessions = (globalStore.__odontoOAuthSessions ??= new Map());

export const CANVA_STATE_COOKIE = 'odonto_canva_state_nonce';
export const CANVA_SESSION_COOKIE = 'odonto_canva_session';
export const META_STATE_COOKIE = 'odonto_meta_state_nonce';
export const META_SESSION_COOKIE = 'odonto_meta_session';

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedRequestOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return false;
  if (originHeader === getExpectedOrigin()) return true;
  // Allow localhost:3000 during local development when APP_URL is unset
  if (!process.env['APP_URL'] && originHeader === 'http://localhost:3000') return true;
  return false;
}

export function getRedirectUri(callbackPath: string): string {
  return `${getAppUrl()}${callbackPath}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createPkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = crypto.randomBytes(64).toString('base64url');
  const codeChallenge = crypto
    .createHash('sha256')
    .update(codeVerifier)
    .digest('base64url');
  return { codeVerifier, codeChallenge };
}

export function createOAuthState(
  provider: ThirdPartyOAuthProvider,
  withPkce = false
): { state: string; nonce: string; codeChallenge?: string } {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }

  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  const pkce = withPkce ? createPkcePair() : null;

  pendingStates.set(state, {
    provider,
    nonceHash: sha256Hex(nonce),
    codeVerifier: pkce?.codeVerifier,
    expiresAt: now + STATE_TTL_MS,
  });

  return {
    state,
    nonce,
    ...(pkce ? { codeChallenge: pkce.codeChallenge } : {}),
  };
}

export function consumeOAuthState(
  provider: ThirdPartyOAuthProvider,
  incomingState: string | undefined,
  cookieNonce: string | undefined
): { valid: true; codeVerifier?: string } | { valid: false } {
  if (!incomingState || !cookieNonce) return { valid: false };
  const entry = pendingStates.get(incomingState);
  if (!entry) return { valid: false };
  pendingStates.delete(incomingState); // Single-use

  if (entry.provider !== provider || entry.expiresAt <= Date.now()) {
    return { valid: false };
  }

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  const matches =
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf);

  if (!matches) return { valid: false };
  return { valid: true, codeVerifier: entry.codeVerifier };
}

export function saveOAuthSession(
  entry: Omit<CanvaSessionData, 'expiresAt'> | Omit<MetaSessionData, 'expiresAt'>
): string {
  const now = Date.now();
  for (const [key, item] of sessions.entries()) {
    if (item.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }

  const sessionId = crypto.randomBytes(32).toString('hex');
  sessions.set(sessionId, {
    ...entry,
    expiresAt: now + SESSION_TTL_MS,
  } as OAuthSessionEntry);
  return sessionId;
}

export function getCanvaSession(sessionId: string | undefined): CanvaSessionData | null {
  if (!sessionId) return null;
  const entry = sessions.get(sessionId);
  if (!entry || entry.provider !== 'canva') return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return entry;
}

export function getMetaSession(sessionId: string | undefined): MetaSessionData | null {
  if (!sessionId) return null;
  const entry = sessions.get(sessionId);
  if (!entry || entry.provider !== 'meta') return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return entry;
}

export function deleteOAuthSession(sessionId: string | undefined): void {
  if (sessionId) sessions.delete(sessionId);
}

export function renderOAuthCallbackHtml(
  provider: ThirdPartyOAuthProvider,
  success: boolean,
  errorMessage?: string
): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS', provider }
    : {
        type: 'OAUTH_AUTH_ERROR',
        provider,
        error: errorMessage || 'Falha na autenticação.',
      };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'Conexão concluída com sucesso. Esta janela será fechada automaticamente.'
    : 'Não foi possível concluir a conexão. Você pode fechar esta janela e tentar novamente.';

  return `<!doctype html>
<html lang="pt-BR">
  <head><meta charset="utf-8" /><title>Conexão OdontoAdmin</title></head>
  <body style="font-family: system-ui, sans-serif; padding: 24px; color: #18181b;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
