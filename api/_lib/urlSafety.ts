import net from 'net';

/**
 * Allowed public social & visual inspiration platforms for reference-style extraction.
 */
export const ALLOWED_REFERENCE_HOST_SUFFIXES = [
  'instagram.com',
  'instagr.am',
  'cdninstagram.com',
  'fbcdn.net',
  'youtube.com',
  'youtu.be',
  'ytimg.com',
  'tiktok.com',
  'tiktokcdn.com',
  'vimeo.com',
  'vimeocdn.com',
  'pinterest.com',
  'pin.it',
  'pinimg.com',
  'behance.net',
  'dribbble.com',
  'canva.com',
  'threads.net',
  'facebook.com',
  'fb.watch',
  'linkedin.com',
  'x.com',
  'twitter.com',
];

export function isBlockedIpAddress(ip: string): boolean {
  const clean = ip.trim().toLowerCase();
  if (!clean) return true;

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  if (clean.startsWith('::ffff:')) {
    return isBlockedIpAddress(clean.slice(7));
  }

  const version = net.isIP(clean);
  if (version === 4) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8 private
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }

  if (version === 6) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true; // ULA private
    if (clean.startsWith('fe8') || clean.startsWith('fe9') || clean.startsWith('fea') || clean.startsWith('feb')) {
      return true; // link-local fe80::/10
    }
    if (clean.startsWith('ff')) return true; // multicast
    return false;
  }

  return true;
}

export function isAllowedReferenceHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return false;
  }
  if (net.isIP(host) !== 0) {
    return false;
  }
  return ALLOWED_REFERENCE_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`)
  );
}

export function validateExternalReferenceUrl(rawUrl: string):
  | { ok: true; url: URL }
  | { ok: false; error: string } {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Informe um link de referência válido.' };
  }
  if (trimmed.length > 1000) {
    return { ok: false, error: 'O link informado é muito longo.' };
  }

  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return { ok: false, error: 'Formato de link inválido. Cole a URL completa do post ou vídeo.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Apenas links HTTP ou HTTPS são permitidos.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Links com credenciais embutidas não são permitidos.' };
  }

  if (!isAllowedReferenceHostname(parsed.hostname)) {
    return {
      ok: false,
      error:
        'Use um link de plataforma suportada: Instagram, TikTok, YouTube, Pinterest, Behance, Dribbble, Vimeo, Canva, LinkedIn, Facebook ou X.',
    };
  }

  return { ok: true, url: parsed };
}

/**
 * Qualquer pagina web publica HTTPS pode virar referencia de estilo.
 * A seguranca aqui e estrutural: so HTTPS, sem credenciais, sem localhost/.local
 * e sem IP literal bloqueado; a resolucao DNS e revalidada a cada fetch/redirect
 * no servidor (assertPublicHost), entao dominios que apontam para rede privada
 * sao barrados mesmo passando nesta etapa.
 */
export function validateGenericWebReferenceUrl(rawUrl: string):
  | { ok: true; url: URL }
  | { ok: false; error: string } {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return { ok: false, error: 'Informe um link de referência válido.' };
  if (trimmed.length > 1000) return { ok: false, error: 'O link informado é muito longo.' };
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return { ok: false, error: 'Formato de link inválido. Cole a URL completa da página.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Páginas web genéricas precisam ser HTTPS.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Links com credenciais embutidas não são permitidos.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return { ok: false, error: 'Domínio não permitido para referência.' };
  }
  // IP literal: so passa se nao for endereco bloqueado (privado/loopback/link-local)
  if (/^[0-9.]+$/.test(host) || host.includes(':')) {
    if (isBlockedIpAddress(host)) {
      return { ok: false, error: 'Endereço IP não permitido para referência.' };
    }
  }
  return { ok: true, url: parsed };
}

export function detectPlatformFromUrl(url: URL): {
  platform: string;
  formatHint: 'reels' | 'post' | 'carousel' | 'story';
} {
  const host = url.hostname.toLowerCase();
  const path = url.pathname.toLowerCase();

  if (host.includes('instagram.com') || host.includes('instagr.am')) {
    if (path.includes('/stories/')) {
      return { platform: 'Instagram Story', formatHint: 'story' };
    }
    if (path.includes('/reel/') || path.includes('/reels/')) {
      return { platform: 'Instagram Reels', formatHint: 'reels' };
    }
    return { platform: 'Instagram Post', formatHint: 'carousel' };
  }

  if (host.includes('tiktok.com')) {
    return { platform: 'TikTok', formatHint: 'reels' };
  }

  if (host.includes('youtube.com') || host.includes('youtu.be')) {
    if (path.includes('/shorts/')) {
      return { platform: 'YouTube Shorts', formatHint: 'reels' };
    }
    return { platform: 'YouTube', formatHint: 'reels' };
  }

  if (host.includes('pinterest.') || host.includes('pin.it')) {
    return { platform: 'Pinterest', formatHint: 'post' };
  }

  if (host.includes('behance.net')) {
    return { platform: 'Behance', formatHint: 'carousel' };
  }

  if (host.includes('dribbble.com')) {
    return { platform: 'Dribbble', formatHint: 'post' };
  }

  if (host.includes('canva.com')) {
    return { platform: 'Canva', formatHint: 'post' };
  }

  if (host.includes('vimeo.com')) {
    return { platform: 'Vimeo', formatHint: 'reels' };
  }

  if (host.includes('threads.net')) {
    return { platform: 'Threads', formatHint: 'post' };
  }

  return { platform: 'Página Web', formatHint: 'post' };
}
