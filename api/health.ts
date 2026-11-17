export const runtime = 'edge';
export const config = {
  runtime: 'edge',
};

export default async function handler(req: Request) {
  return new Response(
    JSON.stringify({
      status: 'ok',
      service: 'OdontoAdmin API',
      timestamp: new Date().toISOString()
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store, max-age=0'
      }
    }
  );
}
