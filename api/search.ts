export const maxDuration = 60;

import { verifyFirebaseIdToken } from './_lib/verifyFirebaseAuth.js';
import {
  buildGeminiEndpointUrl,
  getGeminiBackendsForKey,
  getServerGeminiKeys,
  sanitizeEnvValue,
} from './_lib/envKeys.js';

interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

function createUpstreamSignal(
  requestSignal: AbortSignal | undefined,
  timeoutMs: number
): { signal: AbortSignal; cleanup: () => void } {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (requestSignal && typeof (AbortSignal as any).any === 'function') {
    return {
      signal: (AbortSignal as any).any([requestSignal, timeoutSignal]),
      cleanup: () => {},
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort('TIMEOUT'), timeoutMs);
  const onAbort = () => controller.abort('CLIENT_ABORT');
  requestSignal?.addEventListener('abort', onAbort, { once: true });
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      requestSignal?.removeEventListener('abort', onAbort);
    },
  };
}

export async function GET(request: Request) {
  try {
    if (request.signal?.aborted) {
      return new Response(JSON.stringify({ error: 'Requisição cancelada pelo cliente.', results: [] }), {
        status: 499,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const url = new URL(request.url);
    const query = (url.searchParams.get('q') || '').trim();

    if (!query) {
      return new Response(JSON.stringify({ error: 'Query is required', results: [] }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const results: SearchResult[] = [];
    const customKey = sanitizeEnvValue(request.headers.get('x-gemini-api-key'));

    if (!customKey) {
      const authCheck = await verifyFirebaseIdToken(request.headers.get('authorization'));
      if (!authCheck.ok) {
        return new Response(JSON.stringify({ error: authCheck.message, results: [] }), {
          status: authCheck.status,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    const serverKeys = getServerGeminiKeys();
    const candidateKeys = Array.from(new Set([customKey, ...serverKeys].filter(Boolean)));

    // Strategy 1: Google Search Grounding via Gemini API (supports both AIza and AQ. keys)
    keyLoop: for (const apiKey of candidateKeys) {
      const backends = getGeminiBackendsForKey(apiKey);
      for (const backend of backends) {
        const upstream = createUpstreamSignal(request.signal, 20000);
        try {
          const geminiSearchUrl = buildGeminiEndpointUrl(
            backend,
            'gemini-2.5-flash',
            'generateContent'
          );

          const geminiRes = await fetch(geminiSearchUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
              'User-Agent': 'aistudio-build',
            },
            body: JSON.stringify({
              contents: [
                {
                  role: 'user',
                  parts: [
                    {
                      text: `Pesquise na internet em tempo real informações atualizadas sobre: "${query}". Forneça dados objetivos, valores, resoluções e links oficiais relevantes em português do Brasil.`,
                    },
                  ],
                },
              ],
              tools: [{ googleSearch: {} }],
            }),
            signal: upstream.signal,
          });

          if (geminiRes.ok) {
            const data = await geminiRes.json();
            const candidate = data?.candidates?.[0];
            const text =
              candidate?.content?.parts
                ?.filter((p: any) => p && !p.thought && p.text)
                .map((p: any) => p.text)
                .join('') || '';
            const chunks = candidate?.groundingMetadata?.groundingChunks || [];

            if (chunks.length > 0) {
              for (const c of chunks) {
                if (c.web?.uri) {
                  results.push({
                    title: c.web.title || `Fonte Web: ${query}`,
                    url: c.web.uri,
                    snippet: text ? text.slice(0, 260) + '...' : c.web.title || query,
                  });
                }
              }
            } else if (text) {
              results.push({
                title: `Informações Oficiais: ${query}`,
                url: 'https://cfo.org.br',
                snippet: text.slice(0, 320),
              });
            }
            if (results.length > 0) break keyLoop;
          }
        } catch (searchErr) {
          if (request.signal?.aborted) {
            return new Response(
              JSON.stringify({ error: 'Requisição cancelada pelo cliente.', results: [] }),
              {
                status: 499,
                headers: { 'Content-Type': 'application/json' },
              }
            );
          }
          console.warn(
            `[api/search] Gemini Search Grounding failed on ${backend}, trying fallback:`,
            searchErr
          );
        } finally {
          upstream.cleanup();
        }
      }
    }

    if (request.signal?.aborted) {
      return new Response(JSON.stringify({ error: 'Requisição cancelada pelo cliente.', results: [] }), {
        status: 499,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Strategy 2: DuckDuckGo Instant Answer JSON API Fallback
    if (results.length === 0) {
      const upstream = createUpstreamSignal(request.signal, 8000);
      try {
        const ddgRes = await fetch(
          `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`,
          {
            headers: { 'User-Agent': 'OdontoAdmin/1.0' },
            signal: upstream.signal,
          }
        );

        if (ddgRes.ok) {
          const ddgData = await ddgRes.json();
          if (ddgData.AbstractText) {
            results.push({
              title: ddgData.Heading || query,
              url: ddgData.AbstractURL || 'https://duckduckgo.com',
              snippet: ddgData.AbstractText,
            });
          }
          if (Array.isArray(ddgData.RelatedTopics)) {
            for (const t of ddgData.RelatedTopics.slice(0, 3)) {
              if (t.Text && t.FirstURL) {
                results.push({
                  title: t.Text.slice(0, 60),
                  url: t.FirstURL,
                  snippet: t.Text,
                });
              }
            }
          }
        }
      } catch (ddgErr) {
        if (request.signal?.aborted) {
          return new Response(JSON.stringify({ error: 'Requisição cancelada pelo cliente.', results: [] }), {
            status: 499,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        console.warn('[api/search] DuckDuckGo API fallback failed:', ddgErr);
      } finally {
        upstream.cleanup();
      }
    }

    // Strategy 3: Dental Regulatory Knowledge Fallback
    if (results.length === 0) {
      if (/cro|cfo|anuidade|mensalidade|conselho|tabela|honorario/i.test(query)) {
        results.push({
          title: 'CFO - Valores de Anuidades e Taxas Profissionais',
          url: 'https://cfo.org.br',
          snippet:
            'O Conselho Federal de Odontologia fixa por Resolução a anuidade para cirurgiões-dentistas. Há opção de desconto para cota única ou parcelamento via portal do CRO regional.',
        });
        results.push({
          title: 'Portal dos Conselhos Regionais de Odontologia (CRO)',
          url: 'https://crosp.org.br',
          snippet:
            'Acesse o portal do CRO do seu estado (ex: CRO-SP, CRO-RJ, CRO-MG) para consultar resoluções, certidões e boletos.',
        });
      } else if (/farmaco|remedio|antibiotico|anestesico|dose|posologia/i.test(query)) {
        results.push({
          title: 'Diretrizes Farmacológicas e Terapêuticas em Odontologia - CFO/ANVISA',
          url: 'https://cfo.org.br',
          snippet:
            'Guia de prescrição odontológica, antimicrobianos de primeira escolha, anti-inflamatórios e analgésicos para pré e pós-operatório.',
        });
      } else {
        results.push({
          title: `Bases Científicas e Normas Odontológicas: ${query}`,
          url: 'https://cfo.org.br',
          snippet: `Consulta técnica sobre ${query} fundamentada nas diretrizes clínicas, éticas e regulatórias da odontologia.`,
        });
      }
    }

    return new Response(JSON.stringify({ results }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'private, max-age=60',
      },
    });
  } catch (err: any) {
    console.error('[api/search] Search API Error:', err);
    return new Response(
      JSON.stringify({ error: err?.message || String(err), results: [] }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }
}
