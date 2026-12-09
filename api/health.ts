export const maxDuration = 15;

import {
  getServerGeminiKeyEntries,
  isVertexExpressApiKey,
  readFirebaseAppletConfigFile,
  sanitizeEnvValue,
} from './_lib/envKeys.js';
import { getConfiguredNativeProviders } from './_lib/freeNativeCatalog.js';

export async function HEAD() {
  return new Response(null, {
    status: 200,
    headers: {
      'Cache-Control': 'no-store, max-age=0',
    },
  });
}

export async function GET() {
  const keyEntries = getServerGeminiKeyEntries();
  const geminiConfigured = keyEntries.length > 0;
  const nativeFreeProviders = [
    ...(geminiConfigured ? ['gemini'] : []),
    ...getConfiguredNativeProviders(),
  ];
  const nativeConfigured = nativeFreeProviders.length > 0;
  const primaryEntry = keyEntries[0] || null;
  const appletConfig = readFirebaseAppletConfigFile();
  const firebaseConfigured = Boolean(
    sanitizeEnvValue(process.env.FIREBASE_PROJECT_ID) ||
      sanitizeEnvValue(process.env.VITE_FIREBASE_PROJECT_ID) ||
      appletConfig.projectId
  );

  return new Response(
    JSON.stringify({
      status: 'ok',
      service: 'OdontoAdmin API',
      geminiConfigured,
      nativeConfigured,
      nativeFreeProviders,
      geminiKeyCount: keyEntries.length,
      geminiKeySource: primaryEntry ? primaryEntry.envName : null,
      geminiBackend: primaryEntry
        ? isVertexExpressApiKey(primaryEntry.key)
          ? 'vertex-express'
          : 'gemini-developer'
        : null,
      firebaseConfigured,
      region: process.env.VERCEL_REGION || 'local',
      environment: process.env.VERCEL_ENV || 'development',
      timestamp: new Date().toISOString(),
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store, max-age=0',
      },
    }
  );
}
