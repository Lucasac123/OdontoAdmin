export const runtime = 'edge';
export const config = {
  runtime: 'edge',
};

export default async function handler(req: any) {
  try {
    const url = new URL(req.url);
    const query = url.searchParams.get('q');
    
    if (!query) {
      return new Response(JSON.stringify({ error: "Query is required" }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const fetchUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    
    // Add AbortController for timeout to avoid serverless function hanging
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000); // 10 seconds timeout
    
    const response = await fetch(fetchUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
      },
      signal: controller.signal
    });
    
    clearTimeout(timeout);

    if (!response.ok) {
      throw new Error(`Search failed with status: ${response.status}`);
    }
    
    const html = await response.text();
    
    const results: { title: string, url: string, snippet: string }[] = [];
    const blocks = html.split('class="result__body"');
    
    for (let i = 1; i < Math.min(blocks.length, 6); i++) {
      const block = blocks[i];
      const urlMatch = block.match(/href="([^"]+)"/);
      const titleMatch = block.match(/class="result__a"[^>]*>([\s\S]*?)<\/a>/);
      const snippetMatch = block.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/);
      
      if (titleMatch && snippetMatch) {
        const title = titleMatch[1].replace(/<[^>]*>/g, '').trim();
        const snippet = snippetMatch[1].replace(/<[^>]*>/g, '').trim();
        let resultUrl = urlMatch ? urlMatch[1] : '';
        
        if (resultUrl.includes('uddg=')) {
          const parts = resultUrl.split('uddg=');
          if (parts.length > 1) {
            resultUrl = decodeURIComponent(parts[1].split('&')[0]);
          }
        }
        
        if (resultUrl.startsWith('//')) {
          resultUrl = 'https:' + resultUrl;
        }
        
        results.push({ title, url: resultUrl, snippet });
      }
    }
    
    return new Response(JSON.stringify({ results }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 's-maxage=60, stale-while-revalidate'
      },
    });

  } catch (err: any) {
    console.error("Search API Error:", err);
    return new Response(JSON.stringify({ error: err.message || String(err), results: [] }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
