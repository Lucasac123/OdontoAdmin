import * as crypto from 'node:crypto';
import { readFirebaseAppletConfigFile, sanitizeEnvValue } from './envKeys.js';

interface ServiceAccountConfig {
  projectId: string;
  clientEmail: string;
  privateKey: string;
  databaseId: string;
}

let cachedToken: { accessToken: string; expiresAtMs: number } | null = null;

function resolveDatabaseId(projectId: string): string {
  const serverEnvDbId = sanitizeEnvValue(process.env.FIREBASE_FIRESTORE_DATABASE_ID);
  if (serverEnvDbId) return serverEnvDbId;

  const viteProjectId = sanitizeEnvValue(process.env.VITE_FIREBASE_PROJECT_ID);
  const viteEnvDbId = sanitizeEnvValue(process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID);
  if (viteEnvDbId && (!viteProjectId || viteProjectId === projectId)) {
    return viteEnvDbId;
  }

  const config = readFirebaseAppletConfigFile();
  if (config.firestoreDatabaseId && (!config.projectId || config.projectId === projectId)) {
    return config.firestoreDatabaseId;
  }

  return '(default)';
}

function getServiceAccountConfig(): ServiceAccountConfig | null {
  const rawJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (parsed?.project_id && parsed?.client_email && parsed?.private_key) {
        const projectId = sanitizeEnvValue(String(parsed.project_id));
        return {
          projectId,
          clientEmail: sanitizeEnvValue(String(parsed.client_email)),
          privateKey: String(parsed.private_key).trim().replace(/\\n/g, '\n'),
          databaseId: resolveDatabaseId(projectId),
        };
      }
    } catch {
      // Fall through to individual env vars
    }
  }

  const appletConfig = readFirebaseAppletConfigFile();
  const projectId =
    sanitizeEnvValue(process.env.FIREBASE_PROJECT_ID) ||
    sanitizeEnvValue(process.env.VITE_FIREBASE_PROJECT_ID) ||
    appletConfig.projectId;
  const clientEmail = sanitizeEnvValue(process.env.FIREBASE_CLIENT_EMAIL);
  const privateKey = sanitizeEnvValue(process.env.FIREBASE_PRIVATE_KEY).replace(/\\n/g, '\n');

  if (!projectId || !clientEmail || !privateKey) {
    return null;
  }

  return {
    projectId,
    clientEmail,
    privateKey,
    databaseId: resolveDatabaseId(projectId),
  };
}

export function isFirestoreAdminConfigured(): boolean {
  return getServiceAccountConfig() !== null;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function getAccessToken(cfg: ServiceAccountConfig): Promise<string> {
  const nowMs = Date.now();
  if (cachedToken && cachedToken.expiresAtMs > nowMs + 60_000) {
    return cachedToken.accessToken;
  }

  const nowSec = Math.floor(nowMs / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: cfg.clientEmail,
      scope: 'https://www.googleapis.com/auth/datastore',
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );

  const unsigned = `${header}.${payload}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  const signature = base64UrlEncode(signer.sign(cfg.privateKey));
  const assertion = `${unsigned}.${signature}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text().catch(() => '');
    throw new Error(
      `Falha ao obter token OAuth2 do Firestore (${tokenRes.status}): ${errText}`
    );
  }

  const tokenData = (await tokenRes.json()) as {
    access_token?: string;
    expires_in?: number;
  };
  if (!tokenData.access_token) {
    throw new Error('Token OAuth2 ausente na resposta do Google.');
  }

  cachedToken = {
    accessToken: tokenData.access_token,
    expiresAtMs: nowMs + (Number(tokenData.expires_in) || 3600) * 1000,
  };
  return cachedToken.accessToken;
}

function getBaseUrl(cfg: ServiceAccountConfig): string {
  const dbId = encodeURIComponent(cfg.databaseId || '(default)');
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId
  )}/databases/${dbId}/documents`;
}

function toFirestoreValue(val: any): any {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'string') return { stringValue: val };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.filter((v) => v !== undefined).map(toFirestoreValue),
      },
    };
  }
  if (typeof val === 'object') {
    const fields: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function toFirestoreFields(data: Record<string, any>): Record<string, any> {
  const fields: Record<string, any> = {};
  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined) {
      fields[key] = toFirestoreValue(value);
    }
  }
  return fields;
}

function fromFirestoreValue(val: any): any {
  if (!val || typeof val !== 'object') return null;
  if ('nullValue' in val) return null;
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) {
    const items = Array.isArray(val.arrayValue?.values)
      ? val.arrayValue.values
      : [];
    return items.map(fromFirestoreValue);
  }
  if ('mapValue' in val) {
    const obj: Record<string, any> = {};
    const fields = val.mapValue?.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      obj[k] = fromFirestoreValue(v);
    }
    return obj;
  }
  return null;
}

function decodeDoc<T>(docJson: any): (T & { id: string }) | null {
  if (!docJson?.name) return null;
  const parts = String(docJson.name).split('/');
  const id = parts[parts.length - 1];
  const out: Record<string, any> = { id };
  const fields = docJson.fields || {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = fromFirestoreValue(v);
  }
  return out as T & { id: string };
}

export async function fsGetDoc<T = Record<string, any>>(
  collection: string,
  docId: string
): Promise<(T & { id: string }) | null> {
  const cfg = getServiceAccountConfig();
  if (!cfg) {
    throw new Error('Firestore Admin não configurado nas variáveis de ambiente.');
  }
  const token = await getAccessToken(cfg);
  const url = `${getBaseUrl(cfg)}/${encodeURIComponent(
    collection
  )}/${encodeURIComponent(docId)}`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (res.status === 404) return null;
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Firestore GET erro (${res.status}): ${txt}`);
  }
  const json = await res.json();
  return decodeDoc<T>(json);
}

export async function fsQueryByField<T = Record<string, any>>(
  collection: string,
  field: string,
  value: string
): Promise<(T & { id: string })[]> {
  const cfg = getServiceAccountConfig();
  if (!cfg) {
    throw new Error('Firestore Admin não configurado nas variáveis de ambiente.');
  }
  const token = await getAccessToken(cfg);
  const url = `${getBaseUrl(cfg)}:runQuery`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: collection }],
        where: {
          fieldFilter: {
            field: { fieldPath: field },
            op: 'EQUAL',
            value: { stringValue: value },
          },
        },
      },
    }),
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Firestore runQuery erro (${res.status}): ${txt}`);
  }

  const rows = (await res.json()) as any[];
  const results: (T & { id: string })[] = [];
  for (const row of rows) {
    if (row?.document) {
      const decoded = decodeDoc<T>(row.document);
      if (decoded) results.push(decoded);
    }
  }
  return results;
}

export async function fsSetDoc(
  collection: string,
  docId: string,
  data: Record<string, any>,
  merge = true
): Promise<void> {
  const cfg = getServiceAccountConfig();
  if (!cfg) {
    throw new Error('Firestore Admin não configurado nas variáveis de ambiente.');
  }
  const token = await getAccessToken(cfg);
  const cleanFields = toFirestoreFields(data);
  const queryParams = merge
    ? Object.keys(cleanFields)
        .map((f) => `updateMask.fieldPaths=${encodeURIComponent(f)}`)
        .join('&')
    : '';
  const url = `${getBaseUrl(cfg)}/${encodeURIComponent(
    collection
  )}/${encodeURIComponent(docId)}${queryParams ? `?${queryParams}` : ''}`;

  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields: cleanFields }),
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Firestore SET erro (${res.status}): ${txt}`);
  }
}

export async function fsPatchDoc(
  collection: string,
  docId: string,
  fields: Record<string, any>
): Promise<void> {
  await fsSetDoc(collection, docId, fields, true);
}

export async function fsAddDoc(
  collection: string,
  data: Record<string, any>
): Promise<string> {
  const cfg = getServiceAccountConfig();
  if (!cfg) {
    throw new Error('Firestore Admin não configurado nas variáveis de ambiente.');
  }
  const token = await getAccessToken(cfg);
  const url = `${getBaseUrl(cfg)}/${encodeURIComponent(collection)}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields: toFirestoreFields(data) }),
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Firestore ADD erro (${res.status}): ${txt}`);
  }

  const created = await res.json();
  const parts = String(created?.name || '').split('/');
  return parts[parts.length - 1] || '';
}

export async function fsListCollection<T = Record<string, any>>(
  collection: string,
  pageSize = 200
): Promise<(T & { id: string })[]> {
  const cfg = getServiceAccountConfig();
  if (!cfg) {
    throw new Error('Firestore Admin não configurado nas variáveis de ambiente.');
  }
  const token = await getAccessToken(cfg);
  const safePageSize = Math.min(Math.max(Math.round(pageSize), 1), 300);
  const url = `${getBaseUrl(cfg)}/${encodeURIComponent(collection)}?pageSize=${safePageSize}`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (res.status === 404) return [];
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Firestore LIST erro (${res.status}): ${txt}`);
  }

  const json = (await res.json()) as { documents?: any[] };
  const docs = Array.isArray(json?.documents) ? json.documents : [];
  const results: (T & { id: string })[] = [];
  for (const d of docs) {
    const decoded = decodeDoc<T>(d);
    if (decoded) results.push(decoded);
  }
  return results;
}

