import { auth } from '../firebase';
import { StudioFormat } from '../types/marketingStudio';
import { StudioPluginId } from '../utils/studioPluginsUtils';

const PLUGINS_ENABLED_STORAGE_KEY = 'odontoadmin_studio_enabled_plugins_v1';

export interface CanvaPluginStatus {
  configured: boolean;
  connected: boolean;
  displayName: string | null;
  connectedAt: string | null;
  callbackUrl: string;
  mcpEndpoint: string;
}

export interface CanvaBrandTemplateSummary {
  id: string;
  title: string;
  thumbnailUrl?: string;
}

export interface CanvaMcpDesignResult {
  designId: string;
  editUrl: string;
  viewUrl: string;
  title: string;
  exportedImageUrls: string[];
}

export function loadEnabledStudioPlugins(): StudioPluginId[] {
  if (typeof window === 'undefined') return ['canva', 'instagram', 'google_calendar'];
  try {
    const raw = window.localStorage.getItem(PLUGINS_ENABLED_STORAGE_KEY);
    if (!raw) return ['canva', 'instagram', 'google_calendar'];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (id): id is StudioPluginId =>
          id === 'canva' || id === 'instagram' || id === 'google_calendar'
      );
    }
  } catch {
    // ignore storage errors
  }
  return ['canva', 'instagram', 'google_calendar'];
}

export function saveEnabledStudioPlugins(ids: StudioPluginId[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PLUGINS_ENABLED_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // ignore storage errors
  }
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  await auth.authStateReady().catch(() => {});
  const token = await auth.currentUser?.getIdToken().catch(() => null);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export async function getCanvaPluginStatus(): Promise<CanvaPluginStatus> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/canva-mcp?action=status', { headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      configured: false,
      connected: false,
      displayName: null,
      connectedAt: null,
      callbackUrl: `${window.location.origin}/api/canva-mcp?action=callback`,
      mcpEndpoint: 'https://mcp.canva.com/mcp',
    };
  }
  return {
    configured: Boolean(data.configured),
    connected: Boolean(data.connected),
    displayName: data.displayName || null,
    connectedAt: data.connectedAt || null,
    callbackUrl: data.callbackUrl || `${window.location.origin}/api/canva-mcp?action=callback`,
    mcpEndpoint: data.mcpEndpoint || 'https://mcp.canva.com/mcp',
  };
}

/**
 * Opens Canva's official OAuth 2.0 PKCE consent screen in a centered popup window
 * and resolves once the user completes authorization.
 */
export async function connectCanvaPluginPopup(): Promise<{
  ok: boolean;
  displayName?: string;
  error?: string;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/canva-mcp?action=auth_url', { headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.url) {
    return {
      ok: false,
      error:
        data?.error ||
        'Credenciais do app Canva MCP ainda não configuradas no servidor.',
    };
  }

  return await new Promise((resolve) => {
    const width = 560;
    const height = 720;
    const left = Math.max(0, Math.round((window.screen.width - width) / 2));
    const top = Math.max(0, Math.round((window.screen.height - height) / 2));
    const popup = window.open(
      data.url,
      'odontoadmin_canva_oauth',
      `width=${width},height=${height},left=${left},top=${top},noopener=false`
    );

    if (!popup) {
      resolve({
        ok: false,
        error: 'O navegador bloqueou o popup de login do Canva. Permita popups para este site e tente novamente.',
      });
      return;
    }

    let settled = false;
    const finish = (result: { ok: boolean; displayName?: string; error?: string }) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', onMessage);
      clearInterval(pollTimer);
      clearTimeout(timeoutTimer);
      resolve(result);
    };

    const onMessage = (evt: MessageEvent) => {
      if (evt.data?.type === 'ODONTO_CANVA_AUTH') {
        finish({
          ok: Boolean(evt.data.ok),
          displayName: evt.data.displayName || undefined,
          error: evt.data.ok ? undefined : evt.data.message || 'Falha na autenticação Canva.',
        });
      }
    };

    window.addEventListener('message', onMessage);

    const pollTimer = window.setInterval(async () => {
      if (popup.closed) {
        const status = await getCanvaPluginStatus().catch(() => null);
        if (status?.connected) {
          finish({ ok: true, displayName: status.displayName || undefined });
        } else {
          finish({ ok: false, error: 'Conexão com o Canva cancelada.' });
        }
      }
    }, 800);

    const timeoutTimer = window.setTimeout(() => {
      finish({ ok: false, error: 'Tempo esgotado aguardando autorização no Canva.' });
    }, 180_000);
  });
}

export async function disconnectCanvaPlugin(): Promise<void> {
  const headers = await getAuthHeaders();
  await fetch('/api/canva-mcp', {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'disconnect' }),
  });
}

export async function listCanvaBrandTemplates(
  query?: string
): Promise<CanvaBrandTemplateSummary[]> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/canva-mcp', {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'list_brand_templates', query }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !Array.isArray(data.templates)) return [];
  return data.templates.map((t: any) => ({
    id: String(t.id || t.brand_template_id || ''),
    title: String(t.title || t.name || 'Template de Marca'),
    thumbnailUrl: t.thumbnail?.url || t.thumbnail_url || undefined,
  })).filter((t: CanvaBrandTemplateSummary) => Boolean(t.id));
}

export function mapStudioFormatToCanvaFormat(format: StudioFormat): string {
  switch (format) {
    case 'story':
    case 'reels':
      return 'Instagram Story';
    case 'landscape':
      return 'Presentation';
    case 'carousel':
    case 'post':
    default:
      return 'Instagram Post (4:5)';
  }
}

export async function createCanvaDesignViaMcp({
  title,
  brief,
  format,
  brandTemplateId,
  brandKitId,
  referenceImageUrls,
}: {
  title: string;
  brief: string;
  format: StudioFormat;
  brandTemplateId?: string;
  brandKitId?: string;
  referenceImageUrls?: string[];
}): Promise<CanvaMcpDesignResult> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/canva-mcp', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      action: 'create_design',
      title,
      brief,
      format: mapStudioFormatToCanvaFormat(format),
      ...(brandTemplateId ? { brandTemplateId } : {}),
      ...(brandKitId ? { brandKitId } : {}),
      ...(referenceImageUrls?.length ? { referenceImageUrls } : {}),
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || 'Não foi possível gerar o design no Canva.');
  }
  return {
    designId: data.designId || '',
    editUrl: data.editUrl || '',
    viewUrl: data.viewUrl || data.editUrl || '',
    title: data.title || title,
    exportedImageUrls: Array.isArray(data.exportedImageUrls) ? data.exportedImageUrls : [],
  };
}

export async function syncCanvaDesignExport(
  designId: string,
  exportType: 'png' | 'mp4' = 'png'
): Promise<string[]> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/canva-mcp', {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'export_design', designId, exportType }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || 'Falha ao sincronizar design atualizado do Canva.');
  }
  return Array.isArray(data.exportedUrls) ? data.exportedUrls : [];
}

/**
 * Opens Meta / Instagram Business OAuth in a centered popup window (1-click flow like Canva).
 */
export async function connectInstagramPluginPopup(): Promise<{
  ok: boolean;
  username?: string;
  error?: string;
  needsServerConfig?: boolean;
  callbackUrl?: string;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/marketing-config?action=instagram_auth_url', {
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.url) {
    return {
      ok: false,
      needsServerConfig: data?.configured === false,
      callbackUrl: data?.callbackUrl,
      error:
        data?.error ||
        'Configure META_APP_ID e META_APP_SECRET na Vercel para habilitar o login em 1 clique do Instagram.',
    };
  }

  return await new Promise((resolve) => {
    const width = 560;
    const height = 720;
    const left = Math.max(0, Math.round((window.screen.width - width) / 2));
    const top = Math.max(0, Math.round((window.screen.height - height) / 2));
    const popup = window.open(
      data.url,
      'odontoadmin_instagram_oauth',
      `width=${width},height=${height},left=${left},top=${top},noopener=false`
    );

    if (!popup) {
      resolve({
        ok: false,
        error:
          'O navegador bloqueou o popup de login do Instagram. Permita popups para este site e tente novamente.',
      });
      return;
    }

    let settled = false;
    const finish = (result: { ok: boolean; username?: string; error?: string }) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', onMessage);
      clearInterval(pollTimer);
      clearTimeout(timeoutTimer);
      resolve(result);
    };

    const onMessage = (evt: MessageEvent) => {
      if (evt.data?.type === 'ODONTO_INSTAGRAM_AUTH') {
        finish({
          ok: Boolean(evt.data.ok),
          username: evt.data.username || undefined,
          error: evt.data.ok
            ? undefined
            : evt.data.message || 'Falha ao conectar Instagram Business.',
        });
      }
    };

    window.addEventListener('message', onMessage);

    const pollTimer = window.setInterval(async () => {
      if (popup.closed) {
        try {
          const checkRes = await fetch('/api/marketing-config', { headers });
          const checkData = await checkRes.json().catch(() => null);
          const ig = checkData?.providers?.instagramMeta;
          if (ig?.ready) {
            finish({ ok: true, username: ig.username || undefined });
            return;
          }
        } catch {
          // ignore
        }
        finish({ ok: false, error: 'Janela de autorização do Instagram fechada.' });
      }
    }, 900);

    const timeoutTimer = window.setTimeout(() => {
      finish({ ok: false, error: 'Tempo esgotado na autenticação com o Instagram.' });
    }, 3 * 60 * 1000);
  });
}

export async function disconnectInstagramPlugin(): Promise<void> {
  const headers = await getAuthHeaders();
  await fetch('/api/marketing-config', {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'disconnect_instagram' }),
  });
}

