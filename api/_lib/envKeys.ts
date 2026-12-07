import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface FirebaseAppletConfigValues {
  apiKey: string;
  projectId: string;
  firestoreDatabaseId: string;
}

let cachedAppletConfig: FirebaseAppletConfigValues | null = null;

/**
 * Normalizes environment variables and header values by trimming whitespace
 * and removing accidental surrounding quotes (common when pasting into Vercel).
 */
export function sanitizeEnvValue(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim().replace(/^["']|["']$/g, '').trim();
  if (!trimmed || trimmed === 'undefined' || trimmed === 'null') return '';
  return trimmed;
}

/**
 * Resolves server-side Gemini API keys in priority order.
 * Prefers server-only variables (GEMINI_API_KEY, CUSTOM_GEMINI_API_KEY).
 */
export function getServerGeminiKeys(): string[] {
  const keys = [
    process.env.GEMINI_API_KEY,
    process.env.CUSTOM_GEMINI_API_KEY,
    process.env.VITE_GEMINI_API_KEY,
  ]
    .map((k) => sanitizeEnvValue(k))
    .filter(Boolean);

  return Array.from(new Set(keys));
}

export function getPrimaryServerGeminiKey(): string {
  return getServerGeminiKeys()[0] || '';
}

export function hasServerGeminiKey(): boolean {
  return getServerGeminiKeys().length > 0;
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
 * - `AQ.*` keys try Vertex AI Express Mode first, then fall back to Gemini Developer API
 *   in case the key was issued for Google AI Studio.
 * - Legacy `AIza*` keys target Gemini Developer API directly.
 */
export function getGeminiBackendsForKey(apiKey: string): GeminiApiBackend[] {
  if (isVertexExpressApiKey(apiKey)) {
    return ['vertex-express', 'gemini-developer'];
  }
  return ['gemini-developer'];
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
 * bundled with Vercel Serverless Functions (`includeFiles`) and local dev server.
 */
export function readFirebaseAppletConfigFile(): FirebaseAppletConfigValues {
  if (cachedAppletConfig) return cachedAppletConfig;

  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidatePaths = [
    path.join(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(currentDir, '../../firebase-applet-config.json'),
  ];

  for (const configPath of candidatePaths) {
    try {
      if (fs.existsSync(configPath)) {
        const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        const apiKey = sanitizeEnvValue(parsed?.apiKey);
        const projectId = sanitizeEnvValue(parsed?.projectId);
        const firestoreDatabaseId = sanitizeEnvValue(parsed?.firestoreDatabaseId);
        if (apiKey || projectId || firestoreDatabaseId) {
          cachedAppletConfig = { apiKey, projectId, firestoreDatabaseId };
          return cachedAppletConfig;
        }
      }
    } catch (err) {
      console.error('[envKeys] Failed to read firebase-applet-config.json:', err);
    }
  }

  return { apiKey: '', projectId: '', firestoreDatabaseId: '' };
}
