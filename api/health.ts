export const maxDuration = 15;

export async function HEAD() {
  return new Response(null, {
    status: 200,
    headers: {
      'Cache-Control': 'no-store, max-age=0',
    },
  });
}

export async function GET() {
  const geminiConfigured = Boolean(
    (
      process.env.GEMINI_API_KEY ||
      process.env.CUSTOM_GEMINI_API_KEY ||
      process.env.VITE_GEMINI_API_KEY ||
      ''
    ).trim()
  );

  return new Response(
    JSON.stringify({
      status: 'ok',
      service: 'OdontoAdmin API',
      geminiConfigured,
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
