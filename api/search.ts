export const maxDuration = 60;

import { put } from '@vercel/blob';
import { verifyFirebaseIdToken } from './_lib/verifyFirebaseAuth.js';
import { isBlockedIpAddress } from './_lib/urlSafety.js';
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

interface WebImageResult {
  id: string;
  url: string;
  thumbnailUrl: string;
  title: string;
  credit: string;
  sourceUrl: string;
  width?: number;
  height?: number;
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

function isSafePublicHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host.endsWith('.local') || isBlockedIpAddress(host)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

const PT_TO_EN_IMAGE_TERMS: Array<[RegExp, string]> = [
  [/clareamento\s*(dental|dent[aá]rio)?/gi, 'teeth whitening smile'],
  [/implantes?\s*(dent[aá]rios?)?/gi, 'dental implant dentist'],
  [/lentes?\s*de\s*contato\s*dental|facetas?/gi, 'dental veneers aesthetic smile'],
  [/ortodontia|aparelho\s*ortod[oô]ntico|alinhador(es)?/gi, 'orthodontics clear aligner smile'],
  [/limpeza\s*dental|profilaxia|higiene\s*bucal/gi, 'dental hygiene toothbrush smile'],
  [/odontopediatria|crian[cç]a/gi, 'pediatric dentist child smile'],
  [/harmoniza[cç][aã]o\s*orofacial|botox|preenchimento/gi, 'facial aesthetics clinic'],
  [/cl[ií]nica\s*odontol[oó]gica|consult[oó]rio/gi, 'modern dental clinic interior'],
  [/dentista|odontologia/gi, 'dentist dental care'],
  [/sorriso/gi, 'healthy bright smile'],
  [/escova[cç][aã]o|fio\s*dental/gi, 'dental floss brushing teeth'],
  [/gengiva|periodontia/gi, 'dental care healthy gums'],
  [/canal|endodontia/gi, 'dentist dental treatment'],
  [/pr[oó]tese/gi, 'dental prosthetics smile'],
];

function buildImageSearchQueries(rawQuery: string): string[] {
  const cleaned = rawQuery.replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!cleaned) return ['dentist smile dental clinic'];

  const translatedHits: string[] = [];
  for (const [rx, en] of PT_TO_EN_IMAGE_TERMS) {
    if (rx.test(cleaned)) {
      translatedHits.push(en);
    }
  }
  const queries: string[] = [];
  if (translatedHits.length > 0) {
    queries.push(Array.from(new Set(translatedHits)).slice(0, 2).join(' '));
  }
  queries.push(cleaned);
  return Array.from(new Set(queries));
}

async function searchOpenverseImages(
  query: string,
  limit: number,
  requestSignal?: AbortSignal
): Promise<WebImageResult[]> {
  const upstream = createUpstreamSignal(requestSignal, 9000);
  try {
    const endpoint = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&page_size=${Math.min(20, limit * 3)}&mature=false&filter_dead=true`;
    const res = await fetch(endpoint, {
      headers: {
        'User-Agent': 'OdontoAdmin/1.0 (https://odonto-admin.vercel.app)',
        Accept: 'application/json',
      },
      signal: upstream.signal,
    });
    if (!res.ok) return [];
    const data = (await res.json().catch(() => ({}))) as { results?: any[] };
    const rows = Array.isArray(data?.results) ? data.results : [];
    const out: WebImageResult[] = [];
    for (const item of rows) {
      const url = typeof item?.url === 'string' ? item.url : '';
      const thumb = typeof item?.thumbnail === 'string' && item.thumbnail ? item.thumbnail : url;
      if (!url || !isSafePublicHttpsUrl(url)) continue;
      if (/\.(svg|gif)(\?|$)/i.test(url)) continue;
      const w = typeof item?.width === 'number' ? item.width : undefined;
      const h = typeof item?.height === 'number' ? item.height : undefined;
      if (w && w < 480) continue;
      if (h && h < 360) continue;
      out.push({
        id: String(item.id || `ov-${out.length}`),
        url,
        thumbnailUrl: isSafePublicHttpsUrl(thumb) ? thumb : url,
        title: String(item.title || query).trim().slice(0, 100),
        credit: String(item.creator || item.source || 'Openverse').trim().slice(0, 60),
        sourceUrl:
          typeof item.foreign_landing_url === 'string' && item.foreign_landing_url
            ? item.foreign_landing_url
            : url,
        width: w,
        height: h,
      });
      if (out.length >= limit) break;
    }
    return out;
  } catch {
    return [];
  } finally {
    upstream.cleanup();
  }
}

async function searchWikimediaImages(
  query: string,
  limit: number,
  requestSignal?: AbortSignal
): Promise<WebImageResult[]> {
  const upstream = createUpstreamSignal(requestSignal, 9000);
  try {
    const endpoint =
      `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6` +
      `&gsrlimit=${Math.min(20, limit * 3)}&gsrsearch=${encodeURIComponent(query)}` +
      `&prop=imageinfo&iiprop=url|mime|size|extmetadata&iiurlwidth=1200&format=json&origin=*`;
    const res = await fetch(endpoint, {
      headers: {
        'User-Agent': 'OdontoAdmin/1.0 (https://odonto-admin.vercel.app)',
        Accept: 'application/json',
      },
      signal: upstream.signal,
    });
    if (!res.ok) return [];
    const data = (await res.json().catch(() => ({}))) as {
      query?: { pages?: Record<string, any> };
    };
    const pages = data?.query?.pages ? Object.values(data.query.pages) : [];
    const out: WebImageResult[] = [];
    for (const page of pages) {
      const info = Array.isArray(page?.imageinfo) ? page.imageinfo[0] : null;
      if (!info) continue;
      const mime = String(info.mime || '');
      if (!/^image\/(jpeg|jpg|png|webp)$/i.test(mime)) continue;
      const w = typeof info.width === 'number' ? info.width : undefined;
      const h = typeof info.height === 'number' ? info.height : undefined;
      if (w && w < 480) continue;
      if (h && h < 360) continue;
      const url = typeof info.thumburl === 'string' && info.thumburl ? info.thumburl : info.url;
      if (!url || !isSafePublicHttpsUrl(url)) continue;
      const rawTitle = String(page?.title || query)
        .replace(/^File:/i, '')
        .replace(/\.[a-z0-9]+$/i, '')
        .replace(/_/g, ' ')
        .trim();
      const artistHtml = String(info?.extmetadata?.Artist?.value || 'Wikimedia Commons');
      const credit = artistHtml.replace(/<[^>]+>/g, '').trim().slice(0, 60) || 'Wikimedia Commons';
      out.push({
        id: `wm-${page.pageid || out.length}`,
        url,
        thumbnailUrl: url,
        title: rawTitle.slice(0, 100) || query,
        credit,
        sourceUrl: String(info.descriptionurl || url),
        width: typeof info.thumbwidth === 'number' ? info.thumbwidth : w,
        height: typeof info.thumbheight === 'number' ? info.thumbheight : h,
      });
      if (out.length >= limit) break;
    }
    return out;
  } catch {
    return [];
  } finally {
    upstream.cleanup();
  }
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
    const mode = (url.searchParams.get('mode') || 'default').trim().toLowerCase();

    if (!query) {
      return new Response(JSON.stringify({ error: 'Query is required', results: [], images: [] }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const customKey = sanitizeEnvValue(request.headers.get('x-gemini-api-key'));

    if (!customKey || mode === 'images') {
      const authCheck = await verifyFirebaseIdToken(request.headers.get('authorization'));
      if (!authCheck.ok) {
        return new Response(JSON.stringify({ error: authCheck.message, results: [], images: [] }), {
          status: authCheck.status,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // Mode: Web image search for @web_image skill (Openverse + Wikimedia Commons)
    if (mode === 'images') {
      const limit = Math.min(12, Math.max(2, Number(url.searchParams.get('limit')) || 6));
      const candidateQueries = buildImageSearchQueries(query);
      const collected: WebImageResult[] = [];
      const seenUrls = new Set<string>();

      for (const qCandidate of candidateQueries) {
        if (collected.length >= limit) break;
        const [ovResults, wmResults] = await Promise.all([
          searchOpenverseImages(qCandidate, limit, request.signal),
          searchWikimediaImages(qCandidate, limit, request.signal),
        ]);
        for (const item of [...ovResults, ...wmResults]) {
          if (seenUrls.has(item.url)) continue;
          seenUrls.add(item.url);
          collected.push(item);
          if (collected.length >= limit) break;
        }
      }

      return new Response(
        JSON.stringify({
          ok: true,
          query,
          images: collected.slice(0, limit),
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'private, max-age=120',
          },
        }
      );
    }

    const results: SearchResult[] = [];
    let fullSummary = '';
    const serverKeys = getServerGeminiKeys();
    const candidateKeys = Array.from(new Set([customKey, ...serverKeys].filter(Boolean)));

    // Strategy 1: Google Search Grounding via Gemini API (supports both AIza and AQ. keys)
    keyLoop: for (const apiKey of candidateKeys) {
      const backends = getGeminiBackendsForKey(apiKey);
      for (const backend of backends) {
        const upstream = createUpstreamSignal(request.signal, 22000);
        try {
          const geminiSearchUrl = buildGeminiEndpointUrl(
            backend,
            'gemini-2.5-flash',
            'generateContent'
          );

          const promptText =
            mode === 'web_info'
              ? `Pesquise na internet em tempo real informações atualizadas, dados confiáveis, estatísticas, tendências e referências práticas sobre: "${query}". Responda em português do Brasil em tópicos claros e objetivos (máximo 1200 caracteres) para embasar posts educativos de uma clínica odontológica.`
              : `Pesquise na internet em tempo real informações atualizadas sobre: "${query}". Forneça dados objetivos, valores, resoluções e links oficiais relevantes em português do Brasil.`;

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
                  parts: [{ text: promptText }],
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
            if (text.trim()) {
              fullSummary = text.trim().slice(0, 1800);
            }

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
                title: `Informações da Web: ${query}`,
                url: 'https://cfo.org.br',
                snippet: text.slice(0, 320),
              });
            }
            if (results.length > 0 || fullSummary) break keyLoop;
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
            if (!fullSummary) fullSummary = String(ddgData.AbstractText).slice(0, 1200);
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

    return new Response(
      JSON.stringify({
        summary: fullSummary || results.map((r) => `${r.title}: ${r.snippet}`).join('\n'),
        results,
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'private, max-age=60',
        },
      }
    );
  } catch (err: any) {
    console.error('[api/search] Search API Error:', err);
    return new Response(
      JSON.stringify({ error: err?.message || String(err), results: [], images: [] }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }
}

export async function POST(request: Request) {
  try {
    const authCheck = await verifyFirebaseIdToken(request.headers.get('authorization'));
    if (!authCheck.ok) {
      return new Response(JSON.stringify({ error: authCheck.message }), {
        status: authCheck.status,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const body = (await request.json().catch(() => null)) as Record<string, any> | null;
    if (!body || body.action !== 'import_web_image') {
      return new Response(JSON.stringify({ error: 'Ação inválida.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const imageUrl = String(body.imageUrl || '').trim();
    if (!isSafePublicHttpsUrl(imageUrl)) {
      return new Response(
        JSON.stringify({ error: 'URL de imagem inválida ou não permitida (use HTTPS público).' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const upstream = createUpstreamSignal(request.signal, 12000);
    try {
      const imgRes = await fetch(imageUrl, {
        headers: {
          'User-Agent': 'OdontoAdmin/1.0 (https://odonto-admin.vercel.app)',
          Accept: 'image/*',
        },
        signal: upstream.signal,
      });
      if (!imgRes.ok) {
        return new Response(
          JSON.stringify({ error: `Falha ao baixar imagem da web (HTTP ${imgRes.status}).` }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const contentType = (imgRes.headers.get('content-type') || 'image/jpeg')
        .split(';')[0]
        .trim()
        .toLowerCase();
      if (!contentType.startsWith('image/')) {
        return new Response(
          JSON.stringify({ error: 'O link informado não retornou uma imagem válida.' }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const arrayBuffer = await imgRes.arrayBuffer();
      if (arrayBuffer.byteLength === 0 || arrayBuffer.byteLength > 8 * 1024 * 1024) {
        return new Response(
          JSON.stringify({ error: 'Imagem muito grande ou vazia (máx. 8 MB).' }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const buffer = Buffer.from(arrayBuffer);
      const ext = contentType.includes('png')
        ? 'png'
        : contentType.includes('webp')
          ? 'webp'
          : 'jpg';
      const blobToken = sanitizeEnvValue(process.env.BLOB_READ_WRITE_TOKEN);

      if (blobToken) {
        const pathname = `studio/${authCheck.uid}/web-images/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
        const uploaded = await put(pathname, buffer, {
          access: 'public',
          contentType,
          token: blobToken,
        });
        return new Response(
          JSON.stringify({ ok: true, url: uploaded.url, storage: 'blob' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({
          ok: true,
          url: `data:${contentType};base64,${buffer.toString('base64')}`,
          storage: 'data_url',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    } finally {
      upstream.cleanup();
    }
  } catch (err: any) {
    console.error('[api/search] POST import_web_image error:', err);
    return new Response(
      JSON.stringify({ error: err?.message || 'Erro ao importar imagem da web.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}
