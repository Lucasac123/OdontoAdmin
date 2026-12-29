import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  Instagram,
  Link2,
  Loader2,
  RefreshCw,
  Unlink,
} from 'lucide-react';
import { auth } from '../../../firebase';
import {
  connectInstagramPluginPopup,
  disconnectInstagramPlugin,
} from '../../../services/studioPluginsService';

interface StudioConnectionsViewProps {
  onConnectionsUpdated?: (status: { instagramReady: boolean }) => void;
}

interface InstagramDiagnostics {
  ready: boolean;
  source: 'app' | 'vercel' | 'missing';
  instagramAccountId: string;
  facebookPageId: string;
  username: string;
  accessTokenMasked: string;
  oauthConfigured?: boolean;
  oauthCallbackUrl?: string;
}

export const StudioConnectionsView: React.FC<StudioConnectionsViewProps> = ({
  onConnectionsUpdated,
}) => {
  const [loading, setLoading] = useState(true);
  const [igDiag, setIgDiag] = useState<InstagramDiagnostics | null>(null);
  const [showManual, setShowManual] = useState(false);
  const [showSecrets, setShowSecrets] = useState(false);
  const [copiedCallback, setCopiedCallback] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const [igAccountId, setIgAccountId] = useState('');
  const [fbPageId, setFbPageId] = useState('');
  const [igToken, setIgToken] = useState('');

  const [connectingOAuth, setConnectingOAuth] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [savingManual, setSavingManual] = useState(false);
  const [testingManual, setTestingManual] = useState(false);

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

      const ig = data.providers.instagramMeta as InstagramDiagnostics;
      setIgDiag(ig);
      setIgAccountId(ig?.instagramAccountId || '');
      setFbPageId(ig?.facebookPageId || '');
      onConnectionsUpdated?.({ instagramReady: Boolean(ig?.ready) });
    } finally {
      setLoading(false);
    }
  }, [onConnectionsUpdated]);

  useEffect(() => {
    void fetchDiagnostics();
  }, [fetchDiagnostics]);

  const handleConnectOAuth = async () => {
    setConnectingOAuth(true);
    setFeedback(null);
    try {
      const res = await connectInstagramPluginPopup();
      if (res.ok) {
        setFeedback({
          type: 'success',
          text: `Instagram Business conectado${res.username ? ` (@${res.username})` : ''}! Publicação direta e agendamento automático prontos.`,
        });
        await fetchDiagnostics();
      } else {
        setFeedback({
          type: 'error',
          text: res.error || 'Não foi possível conectar o Instagram.',
        });
      }
    } finally {
      setConnectingOAuth(false);
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    setFeedback(null);
    try {
      await disconnectInstagramPlugin();
      setIgAccountId('');
      setFbPageId('');
      setIgToken('');
      setFeedback({
        type: 'info',
        text: 'Conta Instagram Business desconectada.',
      });
      await fetchDiagnostics();
    } finally {
      setDisconnecting(false);
    }
  };

  const handleSaveManual = async () => {
    setSavingManual(true);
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
          instagramMeta: {
            instagramAccountId: igAccountId,
            facebookPageId: fbPageId,
            ...(igToken.trim() ? { accessToken: igToken.trim() } : {}),
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Falha ao salvar credenciais');
      }

      setIgToken('');
      setFeedback({
        type: 'success',
        text: data.message || 'Credenciais salvas com criptografia.',
      });
      await fetchDiagnostics();
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Erro ao salvar credenciais.',
      });
    } finally {
      setSavingManual(false);
    }
  };

  const handleTest = async () => {
    setTestingManual(true);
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
          provider: 'instagram',
          credentials: {
            instagramAccountId: igAccountId,
            accessToken: igToken,
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Falha ao testar conexão');
      }
      setFeedback({
        type: data.connected === false ? 'info' : 'success',
        text: data.message || 'Perfil Instagram validado!',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Erro ao testar conexão.',
      });
    } finally {
      setTestingManual(false);
    }
  };

  const inputClass =
    'w-full h-9 px-3 bg-bg border border-border-subtle rounded-lg text-xs text-text-primary placeholder:text-text-muted outline-none focus:border-accent';

  return (
    <div className="space-y-4 max-w-2xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-text-secondary">
          Conecte sua conta Instagram Business em 1 clique para publicar e agendar posts direto do Estúdio.
        </p>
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

      {/* Instagram Business 1-Click OAuth Card */}
      <section className="bg-surface border border-border-subtle rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#E1306C] text-white flex items-center justify-center shrink-0">
              <Instagram className="w-5 h-5" strokeWidth={1.8} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-text-primary">
                  Instagram Business
                </h3>
                {igDiag?.ready ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {igDiag.username ? `@${igDiag.username}` : 'Conectado'}
                  </span>
                ) : (
                  <span className="text-[11px] text-text-muted">Desconectado</span>
                )}
              </div>
              <p className="text-xs text-text-secondary mt-0.5">
                Publicação automática de posts, carrosséis e Reels com conta Profissional vinculada à Página do Facebook.
              </p>
            </div>
          </div>
        </div>

        {/* 1-Click Connect / Disconnect Action Bar */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          {igDiag?.ready ? (
            <>
              <button
                type="button"
                disabled={testingManual}
                onClick={() => void handleTest()}
                className="h-9 px-3.5 rounded-xl text-xs font-medium bg-bg hover:bg-surface-raised border border-border-subtle text-text-primary inline-flex items-center gap-1.5 cursor-pointer"
              >
                {testingManual && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Testar conexão
              </button>
              <button
                type="button"
                disabled={connectingOAuth}
                onClick={() => void handleConnectOAuth()}
                className="h-9 px-3.5 rounded-xl text-xs font-medium bg-bg hover:bg-surface-raised border border-border-subtle text-text-primary inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Reconectar conta
              </button>
              <button
                type="button"
                disabled={disconnecting}
                onClick={() => void handleDisconnect()}
                className="h-9 px-3.5 rounded-xl text-xs font-medium bg-bg hover:bg-red-500/10 border border-border-subtle hover:border-red-500/30 text-text-secondary hover:text-red-600 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {disconnecting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Unlink className="w-3.5 h-3.5" />
                )}
                Desconectar
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={connectingOAuth}
              onClick={() => void handleConnectOAuth()}
              className="h-10 px-4 rounded-xl text-xs font-semibold bg-[#E1306C] hover:bg-[#c9265d] text-white inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer shadow-xs"
            >
              {connectingOAuth ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Abrindo login da Meta...
                </>
              ) : (
                <>
                  <Link2 className="w-4 h-4" />
                  Conectar Instagram em 1 clique
                </>
              )}
            </button>
          )}
        </div>

        {/* Setup note if META_APP_ID / META_APP_SECRET aren't configured on Vercel yet */}
        {igDiag && igDiag.oauthConfigured === false && !igDiag.ready && (
          <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3.5 space-y-2 text-[11px] text-text-secondary">
            <p className="font-semibold text-text-primary">
              Configuração única do servidor para login 1-clique (Meta for Developers):
            </p>
            <p>
              Adicione <code className="px-1 py-0.5 rounded bg-bg font-mono">META_APP_ID</code> e{' '}
              <code className="px-1 py-0.5 rounded bg-bg font-mono">META_APP_SECRET</code> na Vercel e cadastre esta URL de redirecionamento OAuth no app da Meta:
            </p>
            {igDiag.oauthCallbackUrl && (
              <div className="flex items-center gap-2 bg-bg border border-border-subtle rounded-lg px-2.5 py-1.5">
                <code className="text-[10px] text-text-primary truncate flex-1 font-mono">
                  {igDiag.oauthCallbackUrl}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(igDiag.oauthCallbackUrl || '');
                    setCopiedCallback(true);
                    setTimeout(() => setCopiedCallback(false), 2000);
                  }}
                  className="inline-flex items-center gap-1 text-[10px] font-semibold text-accent hover:underline shrink-0 cursor-pointer"
                >
                  {copiedCallback ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {copiedCallback ? 'Copiada' : 'Copiar'}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Collapsible Manual Fallback */}
        <div className="pt-2 border-t border-border-subtle">
          <button
            type="button"
            onClick={() => setShowManual((v) => !v)}
            className="w-full flex items-center justify-between text-xs text-text-muted hover:text-text-primary cursor-pointer"
          >
            <span>Configuração manual avançada (ID + Token permanente)</span>
            {showManual ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </button>

          {showManual && (
            <div className="mt-3 space-y-3">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowSecrets((s) => !s)}
                  className="text-[11px] text-text-secondary hover:text-text-primary inline-flex items-center gap-1 cursor-pointer"
                >
                  {showSecrets ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  {showSecrets ? 'Ocultar token' : 'Mostrar token'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-text-secondary mb-1">
                    Instagram Business Account ID
                  </label>
                  <input
                    type="text"
                    value={igAccountId}
                    onChange={(e) => setIgAccountId(e.target.value)}
                    placeholder="Ex: 17841400..."
                    className={`${inputClass} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-text-secondary mb-1">
                    Facebook Page ID (opcional)
                  </label>
                  <input
                    type="text"
                    value={fbPageId}
                    onChange={(e) => setFbPageId(e.target.value)}
                    placeholder="ID da página vinculada"
                    className={`${inputClass} font-mono`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-text-secondary mb-1">
                  Meta Graph Access Token
                </label>
                <input
                  type={showSecrets ? 'text' : 'password'}
                  value={igToken}
                  onChange={(e) => setIgToken(e.target.value)}
                  placeholder={
                    igDiag?.accessTokenMasked
                      ? `Token salvo (${igDiag.accessTokenMasked})`
                      : 'Cole o token permanente da Meta'
                  }
                  className={inputClass}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={savingManual}
                  onClick={() => void handleSaveManual()}
                  className="h-9 px-3.5 rounded-lg text-xs font-medium bg-accent hover:bg-accent-hover text-white disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {savingManual && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Salvar manualmente
                </button>
                <button
                  type="button"
                  disabled={testingManual}
                  onClick={() => void handleTest()}
                  className="h-9 px-3.5 rounded-lg text-xs font-medium bg-bg hover:bg-surface-raised border border-border-subtle text-text-primary disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {testingManual && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Testar perfil
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
