import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Instagram,
  Loader2,
  Mic,
  RefreshCw,
} from 'lucide-react';
import { auth } from '../../../firebase';

interface StudioConnectionsViewProps {
  onConnectionsUpdated?: (status: {
    instagramReady: boolean;
    fishAudioReady: boolean;
  }) => void;
}

interface StudioDiagnosticsSlice {
  instagramMeta: {
    ready: boolean;
    source: 'app' | 'vercel' | 'missing';
    instagramAccountId: string;
    facebookPageId: string;
    username: string;
    accessTokenMasked: string;
  };
  fishAudio: {
    ready: boolean;
    source: 'app' | 'vercel' | 'missing';
    voiceId: string;
    voiceName: string;
    apiKeyMasked: string;
  };
}

function StatusLabel({ source }: { source: 'app' | 'vercel' | 'missing' }) {
  if (source === 'app') {
    return (
      <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
        Salvo no app
      </span>
    );
  }
  if (source === 'vercel') {
    return (
      <span className="text-xs font-medium text-text-secondary">
        Ativo via Vercel Env
      </span>
    );
  }
  return (
    <span className="text-xs text-text-muted">
      Configuração pendente
    </span>
  );
}

export const StudioConnectionsView: React.FC<StudioConnectionsViewProps> = ({
  onConnectionsUpdated,
}) => {
  const [loading, setLoading] = useState(true);
  const [diag, setDiag] = useState<StudioDiagnosticsSlice | null>(null);
  const [showSecrets, setShowSecrets] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const [igAccountId, setIgAccountId] = useState('');
  const [fbPageId, setFbPageId] = useState('');
  const [igToken, setIgToken] = useState('');

  const [fishKey, setFishKey] = useState('');
  const [fishVoiceId, setFishVoiceId] = useState('');
  const [fishVoiceModels, setFishVoiceModels] = useState<
    { id: string; title: string }[]
  >([]);

  const [savingTarget, setSavingTarget] = useState<'instagram' | 'fish_audio' | null>(null);
  const [testingTarget, setTestingTarget] = useState<'instagram' | 'fish_audio' | null>(null);

  const getToken = async () => {
    await auth.authStateReady().catch(() => {});
    return auth.currentUser?.getIdToken() || null;
  };

  const fetchDiagnostics = useCallback(async () => {
    setLoading(true);
    try {
      const idToken = await getToken();
      if (!idToken) return;
      const res = await fetch('/api/marketing-config', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || !data?.providers) return;

      const ig = data.providers.instagramMeta;
      const fish = data.providers.fishAudio;
      setDiag({ instagramMeta: ig, fishAudio: fish });
      setIgAccountId(ig?.instagramAccountId || '');
      setFbPageId(ig?.facebookPageId || '');
      setFishVoiceId(fish?.voiceId || '');

      onConnectionsUpdated?.({
        instagramReady: Boolean(ig?.ready),
        fishAudioReady: Boolean(fish?.ready),
      });
    } finally {
      setLoading(false);
    }
  }, [onConnectionsUpdated]);

  useEffect(() => {
    void fetchDiagnostics();
  }, [fetchDiagnostics]);

  const handleSave = async (
    target: 'instagram' | 'fish_audio',
    payload: Record<string, unknown>
  ) => {
    setSavingTarget(target);
    setFeedback(null);
    try {
      const idToken = await getToken();
      if (!idToken) throw new Error('Faça login novamente');

      const res = await fetch('/api/marketing-config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          action: 'save',
          ...payload,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Falha ao salvar credenciais');
      }

      setIgToken('');
      setFishKey('');
      setFeedback({
        type: 'success',
        text: data.message || 'Credenciais salvas com criptografia',
      });
      await fetchDiagnostics();
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Erro ao salvar credenciais',
      });
    } finally {
      setSavingTarget(null);
    }
  };

  const handleTest = async (
    provider: 'instagram' | 'fish_audio',
    credentials: Record<string, string>
  ) => {
    setTestingTarget(provider);
    setFeedback(null);
    try {
      const idToken = await getToken();
      if (!idToken) throw new Error('Faça login novamente');

      const res = await fetch('/api/marketing-config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          action: 'test_provider',
          provider,
          credentials,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Falha ao testar conexão');
      }

      if (Array.isArray(data.models)) {
        setFishVoiceModels(data.models);
        if (data.models.length > 0 && !fishVoiceId) {
          setFishVoiceId(data.models[0].id);
        }
      }

      setFeedback({
        type: data.connected === false ? 'info' : 'success',
        text: data.message || 'Conexão validada',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Erro ao testar conexão',
      });
    } finally {
      setTestingTarget(null);
    }
  };

  const inputClass =
    'w-full h-9 px-3 bg-bg border border-border-subtle rounded-lg text-xs text-text-primary placeholder:text-text-muted outline-none focus:border-accent';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-text-secondary">
          Integrações opcionais usadas no Estúdio para publicar direto no Instagram e sintetizar narrações via Fish Audio
        </p>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSecrets((s) => !s)}
            className="h-8 px-2.5 rounded-lg border border-border-subtle bg-surface text-xs text-text-secondary hover:text-text-primary inline-flex items-center gap-1.5 cursor-pointer"
          >
            {showSecrets ? (
              <EyeOff className="w-3.5 h-3.5" strokeWidth={1.5} />
            ) : (
              <Eye className="w-3.5 h-3.5" strokeWidth={1.5} />
            )}
            {showSecrets ? 'Ocultar chaves' : 'Mostrar chaves'}
          </button>
          <button
            type="button"
            onClick={() => void fetchDiagnostics()}
            className="h-8 w-8 rounded-lg border border-border-subtle bg-surface text-text-secondary hover:text-text-primary inline-flex items-center justify-center cursor-pointer"
            title="Atualizar status"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
              strokeWidth={1.5}
            />
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-3.5 py-2.5 rounded-lg text-xs font-medium border ${
            feedback.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-700 dark:text-emerald-300'
              : feedback.type === 'error'
                ? 'bg-red-500/10 border-red-500/20 text-red-700 dark:text-red-300'
                : 'bg-surface border-border-subtle text-text-primary'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Instagram Business */}
        <section className="bg-surface border border-border-subtle rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-bg border border-border-subtle flex items-center justify-center shrink-0">
                <Instagram className="w-4 h-4 text-text-secondary" strokeWidth={1.5} />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-medium text-text-primary truncate">
                  Instagram Business
                </h3>
                <p className="text-xs text-text-secondary truncate">
                  {diag?.instagramMeta.ready
                    ? diag.instagramMeta.username
                      ? `Conectado · @${diag.instagramMeta.username}`
                      : 'Conectado via Meta Graph API'
                    : 'Publicação direta de posts e Reels'}
                </p>
              </div>
            </div>
            {diag && (
              <div className="flex items-center gap-1.5 shrink-0">
                {diag.instagramMeta.ready && (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" strokeWidth={1.5} />
                )}
                <StatusLabel source={diag.instagramMeta.source} />
              </div>
            )}
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs text-text-secondary mb-1">
                Instagram Business Account ID
              </label>
              <input
                type="text"
                value={igAccountId}
                onChange={(e) => setIgAccountId(e.target.value)}
                placeholder="Ex: 17841400..."
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>

            <div>
              <label className="block text-xs text-text-secondary mb-1">
                Facebook Page ID (opcional)
              </label>
              <input
                type="text"
                value={fbPageId}
                onChange={(e) => setFbPageId(e.target.value)}
                placeholder="ID da página vinculada"
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>

            <div>
              <label className="block text-xs text-text-secondary mb-1">
                Meta Graph Access Token
              </label>
              <input
                type={showSecrets ? 'text' : 'password'}
                value={igToken}
                onChange={(e) => setIgToken(e.target.value)}
                placeholder={
                  diag?.instagramMeta.accessTokenMasked
                    ? `Token salvo (${diag.instagramMeta.accessTokenMasked})`
                    : 'Cole o token permanente da Meta'
                }
                className={inputClass}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={savingTarget === 'instagram'}
              onClick={() =>
                void handleSave('instagram', {
                  instagramMeta: {
                    instagramAccountId: igAccountId,
                    facebookPageId: fbPageId,
                    ...(igToken.trim() ? { accessToken: igToken.trim() } : {}),
                  },
                })
              }
              className="h-9 px-3.5 rounded-lg text-xs font-medium bg-accent hover:bg-accent-hover text-white disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              {savingTarget === 'instagram' && (
                <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
              )}
              Salvar Instagram
            </button>
            <button
              type="button"
              disabled={testingTarget === 'instagram'}
              onClick={() =>
                void handleTest('instagram', {
                  instagramAccountId: igAccountId,
                  accessToken: igToken,
                })
              }
              className="h-9 px-3.5 rounded-lg text-xs font-medium bg-bg hover:bg-surface-raised border border-border-subtle text-text-primary disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              {testingTarget === 'instagram' && (
                <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
              )}
              Testar perfil
            </button>
          </div>
        </section>

        {/* Fish Audio */}
        <section className="bg-surface border border-border-subtle rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-bg border border-border-subtle flex items-center justify-center shrink-0">
                <Mic className="w-4 h-4 text-text-secondary" strokeWidth={1.5} />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-medium text-text-primary truncate">
                  Fish Audio (voz alternativa)
                </h3>
                <p className="text-xs text-text-secondary truncate">
                  Opcional · a clonagem nativa Gemini já funciona sem chave extra
                </p>
              </div>
            </div>
            {diag && (
              <div className="flex items-center gap-1.5 shrink-0">
                {diag.fishAudio.ready && (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" strokeWidth={1.5} />
                )}
                <StatusLabel source={diag.fishAudio.source} />
              </div>
            )}
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs text-text-secondary mb-1">
                API Key
              </label>
              <input
                type={showSecrets ? 'text' : 'password'}
                value={fishKey}
                onChange={(e) => setFishKey(e.target.value)}
                placeholder={
                  diag?.fishAudio.apiKeyMasked
                    ? `Chave salva (${diag.fishAudio.apiKeyMasked})`
                    : 'FISH_AUDIO_API_KEY'
                }
                className={inputClass}
              />
            </div>

            <div>
              <label className="block text-xs text-text-secondary mb-1">
                Reference / Voice ID
              </label>
              <input
                type="text"
                value={fishVoiceId}
                onChange={(e) => setFishVoiceId(e.target.value)}
                placeholder="Ex: 7f92..."
                className={`${inputClass} font-mono`}
              />
            </div>

            {fishVoiceModels.length > 0 && (
              <div>
                <label className="block text-xs text-text-secondary mb-1">
                  Vozes disponíveis
                </label>
                <select
                  value={fishVoiceId}
                  onChange={(e) => setFishVoiceId(e.target.value)}
                  className={inputClass}
                >
                  {fishVoiceModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title} ({m.id.slice(0, 8)}…)
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={savingTarget === 'fish_audio'}
              onClick={() =>
                void handleSave('fish_audio', {
                  fishAudio: {
                    ...(fishKey.trim() ? { apiKey: fishKey.trim() } : {}),
                    voiceId: fishVoiceId,
                    voiceName:
                      fishVoiceModels.find((m) => m.id === fishVoiceId)?.title ||
                      '',
                  },
                })
              }
              className="h-9 px-3.5 rounded-lg text-xs font-medium bg-accent hover:bg-accent-hover text-white disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              {savingTarget === 'fish_audio' && (
                <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
              )}
              Salvar Fish Audio
            </button>
            <button
              type="button"
              disabled={testingTarget === 'fish_audio'}
              onClick={() =>
                void handleTest('fish_audio', {
                  apiKey: fishKey,
                  voiceId: fishVoiceId,
                })
              }
              className="h-9 px-3.5 rounded-lg text-xs font-medium bg-bg hover:bg-surface-raised border border-border-subtle text-text-primary disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              {testingTarget === 'fish_audio' && (
                <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
              )}
              Listar vozes e testar
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
