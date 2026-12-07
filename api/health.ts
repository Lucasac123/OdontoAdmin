export const maxDuration = 15;

import {
  hasServerGeminiKey,
  readFirebaseAppletConfigFile,
  sanitizeEnvValue,
} from './_lib/envKeys.js';

export async function HEAD() {
  return new Response(null, {
    status: 200,
    headers: {
      'Cache-Control': 'no-store, max-age=0',
    },
  });
}

export async function GET() {
  const geminiConfigured = hasServerGeminiKey();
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
