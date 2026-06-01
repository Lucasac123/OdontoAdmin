// API handler deprecated in favor of local offline Gemma 4 E2B processing.
export default async function handler(req: Request) {
  return new Response(
    JSON.stringify({
      error: {
        code: "GEMINI_API_MIGRATED_TO_GEMMA",
        message: "A API do Gemini foi substituída pelo modelo local offline Gemma 4 E2B para garantir privacidade e segurança total dos dados odontológicos."
      }
    }),
    {
      status: 400,
      headers: { 'Content-Type': 'application/json' }
    }
  );
}
