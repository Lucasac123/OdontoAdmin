import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface FirebaseAppletConfigValues {
  apiKey: string;
  projectId: string;
  firestoreDatabaseId: string;
}

export interface ServerGeminiKeyEntry {
  envName: string;
  key: string;
}

// Public Firebase Web config fallback (identical to firebase-applet-config.json)
// Ensures Vercel serverless functions never fail auth verification if NFT bundling shifts relative file paths.
const PUBLIC_FIREBASE_FALLBACK: FirebaseAppletConfigValues = {
  apiKey: 'AIzaSyCr5TDqbUrHjb6QHgzHM9k2Tf_RgKKbB_4',
  projectId: 'gen-lang-client-0836656699',
  firestoreDatabaseId: 'ai-studio-odontoadmin-661122ea-b2ff-42a6-9e42-d0f06d382235',
};

const SERVER_GEMINI_ENV_NAMES = [
  'GEMINI_API_KEY',
  'CUSTOM_GEMINI_API_KEY',
  'GOOGLE_API_KEY',
  'GOOGLE_GEMINI_API_KEY',
  'GOOGLE_GENERATIVE_AI_API_KEY',
  'VITE_GEMINI_API_KEY',
  'API_KEY',
] as const;

let cachedAppletConfig: FirebaseAppletConfigValues | null = null;

/**
 * Normalizes environment variables and header values by trimming whitespace,
 * control characters, and removing accidental surrounding quotes (common when pasting into Vercel).
 */
export function sanitizeEnvValue(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value
    .replace(/[\r\n\t]+/g, '')
    .trim()
    .replace(/^["'`]+|["'`]+$/g, '')
    .trim();
  if (!trimmed || trimmed === 'undefined' || trimmed === 'null') return '';
  return trimmed;
}

/**
 * Resolves server-side Gemini API keys in priority order alongside their env variable names.
 * Supports standard Vercel / Google / AI Studio variable names without exposing key values.
 */
export function getServerGeminiKeyEntries(
  env: Record<string, string | undefined> = process.env
): ServerGeminiKeyEntry[] {
  const seen = new Set<string>();
  const entries: ServerGeminiKeyEntry[] = [];

  for (const envName of SERVER_GEMINI_ENV_NAMES) {
    const cleaned = sanitizeEnvValue(env[envName]);
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned);
      entries.push({ envName, key: cleaned });
    }
  }

  return entries;
}

/**
 * Resolves server-side Gemini API keys in priority order.
 * Prefers server-only variables (GEMINI_API_KEY, CUSTOM_GEMINI_API_KEY, GOOGLE_API_KEY, etc.).
 */
export function getServerGeminiKeys(
  env: Record<string, string | undefined> = process.env
): string[] {
  return getServerGeminiKeyEntries(env).map((entry) => entry.key);
}

export function getPrimaryServerGeminiKey(
  env: Record<string, string | undefined> = process.env
): string {
  return getServerGeminiKeys(env)[0] || '';
}

export function hasServerGeminiKey(
  env: Record<string, string | undefined> = process.env
): boolean {
  return getServerGeminiKeys(env).length > 0;
}

export type GeminiApiBackend = 'vertex-express' | 'gemini-developer';

/**
 * Detects Google Cloud / Vertex AI Express Mode API keys (prefix `AQ.`).
 */
export function isVertexExpressApiKey(apiKey: string): boolean {
  return sanitizeEnvValue(apiKey).startsWith('AQ.');
}

/**
 * Returns the ordered upstream backends to try for a given API key.
 * Both `AIza*` and `AQ.*` keys try Gemini Developer API first (which supports live `/v1beta/models`
 * discovery and current Gemini 3.x/4.x models), and automatically fall back to Vertex AI Express
 * if the key is restricted to `aiplatform.googleapis.com`.
 */
export function getGeminiBackendsForKey(_apiKey: string): GeminiApiBackend[] {
  return ['gemini-developer', 'vertex-express'];
}

export function buildGeminiEndpointUrl(
  backend: GeminiApiBackend,
  model: string,
  method: 'streamGenerateContent' | 'generateContent'
): string {
  const safeModel = encodeURIComponent(model);
  const sseQuery = method === 'streamGenerateContent' ? '?alt=sse' : '';
  if (backend === 'vertex-express') {
    return `https://aiplatform.googleapis.com/v1beta1/publishers/google/models/${safeModel}:${method}${sseQuery}`;
  }
  return `https://generativelanguage.googleapis.com/v1beta/models/${safeModel}:${method}${sseQuery}`;
}

/**
 * Reads public Firebase Web client configuration from firebase-applet-config.json
 * bundled with Vercel Serverless Functions (`includeFiles`) and local dev server,
 * with a safe public fallback if the bundler relocates the file.
 */
export function readFirebaseAppletConfigFile(): FirebaseAppletConfigValues {
  if (cachedAppletConfig) return cachedAppletConfig;

  let currentDir = process.cwd();
  try {
    currentDir = path.dirname(fileURLToPath(import.meta.url));
  } catch {
    // Fallback to process.cwd() if import.meta.url is non-file
  }

  const candidatePaths = [
    path.join(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(currentDir, '../../firebase-applet-config.json'),
    path.resolve(currentDir, '../firebase-applet-config.json'),
    path.resolve(currentDir, 'firebase-applet-config.json'),
    '/var/task/firebase-applet-config.json',
  ];

  for (const configPath of candidatePaths) {
    try {
      if (fs.existsSync(configPath)) {
        const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        const apiKey = sanitizeEnvValue(parsed?.apiKey);
        const projectId = sanitizeEnvValue(parsed?.projectId);
        const firestoreDatabaseId = sanitizeEnvValue(parsed?.firestoreDatabaseId);
        if (apiKey || projectId || firestoreDatabaseId) {
          cachedAppletConfig = {
            apiKey: apiKey || PUBLIC_FIREBASE_FALLBACK.apiKey,
            projectId: projectId || PUBLIC_FIREBASE_FALLBACK.projectId,
            firestoreDatabaseId:
              firestoreDatabaseId || PUBLIC_FIREBASE_FALLBACK.firestoreDatabaseId,
          };
          return cachedAppletConfig;
        }
      }
    } catch (err) {
      console.error('[envKeys] Failed to read firebase-applet-config.json:', err);
    }
  }

  cachedAppletConfig = { ...PUBLIC_FIREBASE_FALLBACK };
  return cachedAppletConfig;
}
