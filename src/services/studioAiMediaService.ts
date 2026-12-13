import { auth } from '../firebase';
import { StudioFormat } from '../types/marketingStudio';

async function getAuthHeaders(): Promise<Record<string, string>> {
  await auth.authStateReady().catch(() => {});
  const idToken = await auth.currentUser?.getIdToken().catch(() => null);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (idToken) {
    headers['Authorization'] = `Bearer ${idToken}`;
  }
  return headers;
}

/**
 * Publica um projeto do Estúdio no Instagram. Chama /api/social-publish (mantido),
 * usado pela publicação/agendamento pelo calendário editorial.
 */
export async function publishStudioProjectToInstagram({
  projectId,
  format,
  mediaUrls,
  caption,
}: {
  projectId?: string;
  format: StudioFormat;
  mediaUrls: string[];
  caption: string;
}): Promise<{ instagramMediaId: string; publishedAt: string; username?: string }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/social-publish', {
    method: 'POST',
    headers,
    body: JSON.stringify({ projectId, format, mediaUrls, caption }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || 'Erro ao publicar no Instagram.');
  }
  return {
    instagramMediaId: data.instagramMediaId,
    publishedAt: data.publishedAt,
    username: data.username,
  };
}
