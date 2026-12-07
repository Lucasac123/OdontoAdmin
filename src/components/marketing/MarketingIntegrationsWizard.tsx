import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  QrCode,
  RefreshCw,
  Save,
  Server,
  ShieldCheck,
  Wand2,
  Webhook,
} from 'lucide-react';
import { auth } from '../../firebase';
import { WhatsAppProviderType } from '../../types';

export interface MarketingConfigDiagnostics {
  serverChecklist: {
    gemini: { ready: boolean; envVars: string[]; source?: string | null; backend?: string | null; description: string };
    firebaseAdmin: { ready: boolean; envVars: string[]; description: string };
    blobStorage: { ready: boolean; envVars: string[]; description: string };
    cronSecret: { ready: boolean; envVars: string[]; description: string };
    webhookSecret: { ready: boolean; envVars: string[]; description: string };
    verifyToken: { ready: boolean; envVars: string[]; description: string };
    encryptionKey: { ready: boolean; envVars: string[]; description: string };
  };
  providers: {
    evolution: {
      ready: boolean;
      source: 'app' | 'vercel' | 'missing';
      apiUrl: string;
      instance: string;
      apiKeyMasked: string;
    };
    metaWhatsApp: {
      ready: boolean;
      source: 'app' | 'vercel' | 'missing';
      phoneNumberId: string;
      accessTokenMasked: string;
      verifyTokenMasked: string;
    };
    zapi: {
      ready: boolean;
      source: 'app' | 'vercel' | 'missing';
      instanceId: string;
      tokenMasked: string;
      clientTokenMasked: string;
    };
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
    geminiVoice: {
      ready: boolean;
      voiceId: string;
      displayName: string;
      createdAt: string;
    };
  };
  webhookSecretMasked: string;
  webhookSecretSource: 'app' | 'vercel' | 'missing';
  webhookUrls: {
    evolution: string;
    meta: string;
    zapi: string;
  };
  cronUrl: string;
  missingVercelEnvTemplate: string;
}

interface MarketingIntegrationsWizardProps {
  userId: string;
  activeProvider: WhatsAppProviderType;
  enabled: boolean;
  webhookSecretDraft: string;
  onChangeProvider: (provider: WhatsAppProviderType) => void;
  onToggleEnabled: (enabled: boolean) => void;
  onChangeWebhookSecret: (secret: string) => void;
  onHealthUpdate?: (health: {
    firestoreAdminReady: boolean;
    geminiReady: boolean;
    blobReady: boolean;
    evolutionReady: boolean;
    metaReady: boolean;
    zapiReady: boolean;
    instagramReady: boolean;
    fishAudioReady: boolean;
    cronSecretConfigured: boolean;
  }) => void;
}

const PROVIDER_CARDS: {
  id: WhatsAppProviderType;
  title: string;
  badge: string;
  summary: string;
}[] = [
  {
    id: 'evolution',
    title: 'Evolution API (QR Code)',
    badge: 'Recomendado · Grátis',
    summary:
      'Conecta o WhatsApp Business da clínica por QR Code e registra o webhook em 1 clique',
  },
  {
    id: 'meta',
    title: 'Meta Cloud API (Oficial)',
    badge: 'Oficial · Sem VPS',
    summary:
      'API oficial da Meta conectada na Vercel com 1.000 respostas mensais gratuitas na janela de 24h',
  },
  {
    id: 'zapi',
    title: 'Z-API (Avançado)',
    badge: 'Opcional',
    summary:
      'Integração gerenciada brasileira com suporte a Instance ID, Token e Client-Token',
  },
];

function SourceBadge({ source }: { source: 'app' | 'vercel' | 'missing' }) {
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
    <span className="text-xs text-amber-600 dark:text-amber-400">
      Configuração pendente
    </span>
  );
}

export const MarketingIntegrationsWizard: React.FC<
  MarketingIntegrationsWizardProps
> = ({
  activeProvider,
  enabled,
  webhookSecretDraft,
  onChangeProvider,
  onToggleEnabled,
  onChangeWebhookSecret,
  onHealthUpdate,
}) => {
  const [loading, setLoading] = useState(true);
  const [diag, setDiag] = useState<MarketingConfigDiagnostics | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Evolution inputs
  const [evoUrl, setEvoUrl] = useState('');
  const [evoInstance, setEvoInstance] = useState('');
  const [evoKey, setEvoKey] = useState('');

  // Meta WhatsApp inputs
  const [metaPhoneId, setMetaPhoneId] = useState('');
  const [metaToken, setMetaToken] = useState('');
  const [metaVerifyToken, setMetaVerifyToken] = useState('');

  // Z-API inputs
  const [zapiId, setZapiId] = useState('');
  const [zapiToken, setZapiToken] = useState('');
  const [zapiClientToken, setZapiClientToken] = useState('');

  // Server checklist & secrets visibility (collapsed by default)
  const [showVercelChecklist, setShowVercelChecklist] = useState(false);
  const [showSecrets, setShowSecrets] = useState(false);

  // Action states
  const [savingTarget, setSavingTarget] = useState<string | null>(null);
  const [testingTarget, setTestingTarget] = useState<string | null>(null);
  const [registeringWebhook, setRegisteringWebhook] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [qrCodeBase64, setQrCodeBase64] = useState<string | null>(null);
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const getToken = async () => {
    await auth.authStateReady().catch(() => {});
    return auth.currentUser?.getIdToken() || null;
  };

  const fetchDiagnostics = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const idToken = await getToken();
      if (!idToken) {
        setLoading(false);
        return;
      }
      const res = await fetch('/api/marketing-config', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(
          data?.error || 'Não foi possível consultar o diagnóstico de marketing'
        );
      }

      setDiag(data as MarketingConfigDiagnostics);
      setEvoUrl(data.providers.evolution.apiUrl || '');
      setEvoInstance(data.providers.evolution.instance || '');
      setMetaPhoneId(data.providers.metaWhatsApp.phoneNumberId || '');
      setZapiId(data.providers.zapi.instanceId || '');

      onHealthUpdate?.({
        firestoreAdminReady: Boolean(data.serverChecklist.firebaseAdmin.ready),
        geminiReady: Boolean(data.serverChecklist.gemini.ready),
        blobReady: Boolean(data.serverChecklist.blobStorage.ready),
        evolutionReady: Boolean(data.providers.evolution.ready),
        metaReady: Boolean(data.providers.metaWhatsApp.ready),
        zapiReady: Boolean(data.providers.zapi.ready),
        instagramReady: Boolean(data.providers.instagramMeta.ready),
        fishAudioReady: Boolean(data.providers.fishAudio.ready),
        cronSecretConfigured: Boolean(data.serverChecklist.cronSecret.ready),
      });
    } catch (err: any) {
      setLoadError(
        err?.message || 'Erro ao carregar status das integrações'
      );
    } finally {
      setLoading(false);
    }
  }, [onHealthUpdate]);

  useEffect(() => {
    void fetchDiagnostics();
  }, [fetchDiagnostics]);

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleGenerateSecret = async () => {
    try {
      const idToken = await getToken();
      if (!idToken) return;
      const res = await fetch('/api/marketing-config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ action: 'generate_secret' }),
      });
      const data = await res.json().catch(() => ({}));
      if (data?.secret) {
        onChangeWebhookSecret(data.secret);
        setFeedback({
          type: 'info',
          text: 'Novo segredo gerado. Salve as credenciais para aplicá-lo',
        });
      }
    } catch {
      // ignore
    }
  };

  const saveProviderCreds = async (
    target: string,
    payload: Record<string, any>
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
          ...(webhookSecretDraft.trim()
            ? { webhookSecret: webhookSecretDraft.trim() }
            : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Falha ao salvar credenciais');
      }

      setEvoKey('');
      setMetaToken('');
      setMetaVerifyToken('');
      setZapiToken('');
      setZapiClientToken('');

      setFeedback({
        type: 'success',
        text: data.message || 'Credenciais salvas e criptografadas',
      });
      await fetchDiagnostics();
      return true;
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Erro ao salvar credenciais',
      });
      return false;
    } finally {
      setSavingTarget(null);
    }
  };

  const testProviderConnection = async (
    provider: 'evolution' | 'meta' | 'zapi',
    credentials: Record<string, string>
  ) => {
    setTestingTarget(provider);
    setFeedback(null);
    setQrCodeBase64(null);
    setPairingCode(null);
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

      if (data.qrBase64) setQrCodeBase64(data.qrBase64);
      if (data.pairingCode) setPairingCode(data.pairingCode);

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

  const handleRegisterEvolutionWebhook = async () => {
    setRegisteringWebhook(true);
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
          action: 'register_evolution_webhook',
          apiUrl: evoUrl,
          apiKey: evoKey,
          instance: evoInstance,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        throw new Error(
          data?.error || 'Não foi possível registrar o webhook automaticamente'
        );
      }
      setFeedback({
        type: 'success',
        text: data.message || 'Webhook configurado automaticamente',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Erro ao configurar webhook',
      });
    } finally {
      setRegisteringWebhook(false);
    }
  };

  const activeWebhookUrl =
    diag?.webhookUrls?.[activeProvider] ||
    diag?.webhookUrls?.evolution ||
    '';

  const checklistItems = diag
    ? [
        { key: 'gemini', label: 'IA Gemini', ...diag.serverChecklist.gemini },
        {
          key: 'firebaseAdmin',
          label: 'Agenda e banco seguro (Firebase Admin)',
          ...diag.serverChecklist.firebaseAdmin,
        },
        {
          key: 'blobStorage',
          label: 'Vercel Blob (mídias do Estúdio)',
          ...diag.serverChecklist.blobStorage,
        },
        {
          key: 'cronSecret',
          label: 'Cron Secret (lembretes e posts)',
          ...diag.serverChecklist.cronSecret,
        },
        {
          key: 'webhookSecret',
          label: 'Webhook Secret',
          ...diag.serverChecklist.webhookSecret,
        },
        {
          key: 'verifyToken',
          label: 'Verify Token Meta',
          ...diag.serverChecklist.verifyToken,
        },
        {
          key: 'encryptionKey',
          label: 'Chave de criptografia AES-256',
          ...diag.serverChecklist.encryptionKey,
        },
      ]
    : [];

  const pendingServerCount = checklistItems.filter((i) => !i.ready).length;
  const inputClass =
    'w-full h-9 px-3 bg-surface border border-border-subtle rounded-lg text-xs text-text-primary outline-none focus:border-accent';

  return (
    <div className="space-y-5">
      {/* WhatsApp Connection + In-app Encrypted Credentials */}
      <section className="bg-surface p-5 rounded-xl border border-border-subtle space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h3 className="text-sm font-medium text-text-primary flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-text-muted" strokeWidth={1.5} />
              Provedor de WhatsApp e webhooks
            </h3>
            <p className="text-xs text-text-secondary mt-0.5">
              Salve as chaves criptografadas no app ou use variáveis de ambiente na Vercel
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void fetchDiagnostics()}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-border-subtle text-text-secondary hover:text-text-primary transition-colors cursor-pointer"
              title="Recarregar diagnóstico"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
                strokeWidth={1.5}
              />
            </button>
            <label className="inline-flex items-center gap-2 cursor-pointer select-none shrink-0">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => onToggleEnabled(e.target.checked)}
                className="w-4 h-4 rounded accent-accent border-border-subtle"
              />
              <span className="text-xs font-medium text-text-primary whitespace-nowrap">
                Ativar atendente
              </span>
            </label>
          </div>
        </div>

        {loadError && (
          <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 text-xs text-amber-700 dark:text-amber-300">
            {loadError}
          </div>
        )}

        {/* Provider Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {PROVIDER_CARDS.map((card) => {
            const selected = activeProvider === card.id;
            const status =
              card.id === 'evolution'
                ? diag?.providers.evolution
                : card.id === 'meta'
                  ? diag?.providers.metaWhatsApp
                  : diag?.providers.zapi;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => onChangeProvider(card.id)}
                className={`text-left p-3.5 rounded-lg border transition-colors cursor-pointer ${
                  selected
                    ? 'border-accent bg-accent/6'
                    : 'border-border-subtle bg-bg/50 hover:bg-surface-raised'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-text-primary">
                    {card.title}
                  </p>
                  {status?.ready && (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" strokeWidth={1.5} />
                  )}
                </div>
                <p className="text-[11px] font-medium text-accent mt-1">
                  {card.badge}
                </p>
                <p className="text-[11px] text-text-secondary mt-1 leading-relaxed">
                  {card.summary}
                </p>
              </button>
            );
          })}
        </div>

        {/* Active Provider Credentials Form */}
        <div className="p-4 rounded-lg bg-bg border border-border-subtle space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="text-xs font-medium text-text-primary">
                Credenciais ·{' '}
                {PROVIDER_CARDS.find((c) => c.id === activeProvider)?.title}
              </span>
              {diag && (
                <SourceBadge
                  source={
                    activeProvider === 'evolution'
                      ? diag.providers.evolution.source
                      : activeProvider === 'meta'
                        ? diag.providers.metaWhatsApp.source
                        : diag.providers.zapi.source
                  }
                />
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowSecrets((s) => !s)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary hover:text-text-primary cursor-pointer"
            >
              {showSecrets ? (
                <EyeOff className="w-3.5 h-3.5" strokeWidth={1.5} />
              ) : (
                <Eye className="w-3.5 h-3.5" strokeWidth={1.5} />
              )}
              {showSecrets ? 'Ocultar chaves' : 'Mostrar chaves'}
            </button>
          </div>

          {activeProvider === 'evolution' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-text-secondary mb-1">
                    URL da Evolution API
                  </label>
                  <input
                    type="url"
                    value={evoUrl}
                    onChange={(e) => setEvoUrl(e.target.value)}
                    placeholder="https://sua-evolution.onrender.com"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs text-text-secondary mb-1">
                    Nome da instância
                  </label>
                  <input
                    type="text"
                    value={evoInstance}
                    onChange={(e) => setEvoInstance(e.target.value)}
                    placeholder="clinica-principal"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs text-text-secondary mb-1">
                    API Key{' '}
                    {diag?.providers.evolution.apiKeyMasked && (
                      <span className="font-mono text-emerald-600 dark:text-emerald-400">
                        ({diag.providers.evolution.apiKeyMasked})
                      </span>
                    )}
                  </label>
                  <input
                    type={showSecrets ? 'text' : 'password'}
                    value={evoKey}
                    onChange={(e) => setEvoKey(e.target.value)}
                    placeholder={
                      diag?.providers.evolution.apiKeyMasked
                        ? 'Manter atual ou colar nova'
                        : 'Cole a API Key global'
                    }
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={savingTarget === 'evolution'}
                  onClick={() =>
                    void saveProviderCreds('evolution', {
                      evolution: {
                        apiUrl: evoUrl,
                        instance: evoInstance,
                        ...(evoKey.trim() ? { apiKey: evoKey.trim() } : {}),
                      },
                    })
                  }
                  className="h-9 px-3.5 rounded-lg text-xs font-medium bg-accent hover:bg-accent-hover text-white disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {savingTarget === 'evolution' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                  ) : (
                    <Save className="w-3.5 h-3.5" strokeWidth={1.5} />
                  )}
                  Salvar no app
                </button>
                <button
                  type="button"
                  disabled={testingTarget === 'evolution'}
                  onClick={() =>
                    void testProviderConnection('evolution', {
                      apiUrl: evoUrl,
                      instance: evoInstance,
                      apiKey: evoKey,
                    })
                  }
                  className="h-9 px-3.5 rounded-lg text-xs font-medium bg-surface hover:bg-surface-raised text-text-primary border border-border-subtle inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {testingTarget === 'evolution' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                  ) : (
                    <QrCode className="w-3.5 h-3.5 text-text-muted" strokeWidth={1.5} />
                  )}
                  Testar / Gerar QR Code
                </button>
                <button
                  type="button"
                  disabled={registeringWebhook}
                  onClick={() => void handleRegisterEvolutionWebhook()}
                  className="h-9 px-3.5 rounded-lg text-xs font-medium bg-surface hover:bg-surface-raised text-text-primary border border-border-subtle inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {registeringWebhook ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                  ) : (
                    <Webhook className="w-3.5 h-3.5 text-text-muted" strokeWidth={1.5} />
                  )}
                  Configurar webhook (1 clique)
                </button>
              </div>

              {(qrCodeBase64 || pairingCode) && (
                <div className="p-4 rounded-lg bg-surface border border-accent/30 flex flex-col sm:flex-row items-center gap-4">
                  {qrCodeBase64 && (
                    <img
                      src={
                        qrCodeBase64.startsWith('data:')
                          ? qrCodeBase64
                          : `data:image/png;base64,${qrCodeBase64}`
                      }
                      alt="QR Code WhatsApp Evolution API"
                      className="w-40 h-40 rounded-lg border border-border-subtle bg-white p-2 object-contain"
                    />
                  )}
                  <div className="space-y-1.5 text-xs text-text-secondary">
                    <p className="font-medium text-text-primary">
                      Escaneie no WhatsApp Business da clínica
                    </p>
                    <p>
                      Abra o WhatsApp no celular → Dispositivos conectados → Conectar dispositivo
                    </p>
                    {pairingCode && (
                      <p className="font-mono font-medium text-accent text-sm tabular-nums">
                        Código de pareamento: {pairingCode}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeProvider === 'meta' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-text-secondary mb-1">
                    Phone Number ID
                  </label>
                  <input
                    type="text"
                    value={metaPhoneId}
                    onChange={(e) => setMetaPhoneId(e.target.value)}
                    placeholder="Ex: 109876543210987"
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs text-text-secondary mb-1">
                    Access Token{' '}
                    {diag?.providers.metaWhatsApp.accessTokenMasked && (
                      <span className="font-mono text-emerald-600 dark:text-emerald-400">
                        ({diag.providers.metaWhatsApp.accessTokenMasked})
                      </span>
                    )}
                  </label>
                  <input
                    type={showSecrets ? 'text' : 'password'}
                    value={metaToken}
                    onChange={(e) => setMetaToken(e.target.value)}
                    placeholder="Token permanente do System User"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs text-text-secondary mb-1">
                    Verify Token{' '}
                    {diag?.providers.metaWhatsApp.verifyTokenMasked && (
                      <span className="font-mono text-emerald-600 dark:text-emerald-400">
                        ({diag.providers.metaWhatsApp.verifyTokenMasked})
                      </span>
                    )}
                  </label>
                  <input
                    type={showSecrets ? 'text' : 'password'}
                    value={metaVerifyToken}
                    onChange={(e) => setMetaVerifyToken(e.target.value)}
                    placeholder="Opcional (ou usa o da Vercel)"
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={savingTarget === 'meta'}
                  onClick={() =>
                    void saveProviderCreds('meta', {
                      metaWhatsApp: {
                        phoneNumberId: metaPhoneId,
                        ...(metaToken.trim()
                          ? { accessToken: metaToken.trim() }
                          : {}),
                        ...(metaVerifyToken.trim()
                          ? { verifyToken: metaVerifyToken.trim() }
                          : {}),
                      },
                    })
                  }
                  className="h-9 px-3.5 rounded-lg text-xs font-medium bg-accent hover:bg-accent-hover text-white disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {savingTarget === 'meta' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                  ) : (
                    <Save className="w-3.5 h-3.5" strokeWidth={1.5} />
                  )}
                  Salvar no app
                </button>
                <button
                  type="button"
                  disabled={testingTarget === 'meta'}
                  onClick={() =>
                    void testProviderConnection('meta', {
                      phoneNumberId: metaPhoneId,
                      accessToken: metaToken,
                    })
                  }
                  className="h-9 px-3.5 rounded-lg text-xs font-medium bg-surface hover:bg-surface-raised text-text-primary border border-border-subtle inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {testingTarget === 'meta' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5 text-text-muted" strokeWidth={1.5} />
                  )}
                  Validar número Meta
                </button>
              </div>
            </div>
          )}

          {activeProvider === 'zapi' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-text-secondary mb-1">
                    Instance ID
                  </label>
                  <input
                    type="text"
                    value={zapiId}
                    onChange={(e) => setZapiId(e.target.value)}
                    placeholder="ID da instância Z-API"
                    className={`${inputClass} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs text-text-secondary mb-1">
                    Token{' '}
                    {diag?.providers.zapi.tokenMasked && (
                      <span className="font-mono text-emerald-600 dark:text-emerald-400">
                        ({diag.providers.zapi.tokenMasked})
                      </span>
                    )}
                  </label>
                  <input
                    type={showSecrets ? 'text' : 'password'}
                    value={zapiToken}
                    onChange={(e) => setZapiToken(e.target.value)}
                    placeholder="Token da instância"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs text-text-secondary mb-1">
                    Client-Token (segurança)
                  </label>
                  <input
                    type={showSecrets ? 'text' : 'password'}
                    value={zapiClientToken}
                    onChange={(e) => setZapiClientToken(e.target.value)}
                    placeholder="Opcional"
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={savingTarget === 'zapi'}
                  onClick={() =>
                    void saveProviderCreds('zapi', {
                      zapi: {
                        instanceId: zapiId,
                        ...(zapiToken.trim()
                          ? { token: zapiToken.trim() }
                          : {}),
                        ...(zapiClientToken.trim()
                          ? { clientToken: zapiClientToken.trim() }
                          : {}),
                      },
                    })
                  }
                  className="h-9 px-3.5 rounded-lg text-xs font-medium bg-accent hover:bg-accent-hover text-white disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {savingTarget === 'zapi' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                  ) : (
                    <Save className="w-3.5 h-3.5" strokeWidth={1.5} />
                  )}
                  Salvar no app
                </button>
                <button
                  type="button"
                  disabled={testingTarget === 'zapi'}
                  onClick={() =>
                    void testProviderConnection('zapi', {
                      instanceId: zapiId,
                      token: zapiToken,
                      clientToken: zapiClientToken,
                    })
                  }
                  className="h-9 px-3.5 rounded-lg text-xs font-medium bg-surface hover:bg-surface-raised text-text-primary border border-border-subtle inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {testingTarget === 'zapi' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5 text-text-muted" strokeWidth={1.5} />
                  )}
                  Testar Z-API
                </button>
              </div>
            </div>
          )}

          {/* Webhook URL + Secret Generator */}
          <div className="pt-3 border-t border-border-subtle space-y-3">
            <div>
              <label className="block text-xs text-text-secondary mb-1">
                URL do webhook ({activeProvider.toUpperCase()})
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  readOnly
                  value={activeWebhookUrl}
                  className="flex-1 h-9 px-3 bg-surface border border-border-subtle rounded-lg text-xs font-mono tabular-nums text-text-primary outline-none"
                />
                <button
                  type="button"
                  onClick={() => void copyText('webhook', activeWebhookUrl)}
                  className="h-9 px-3 rounded-lg text-xs font-medium bg-surface hover:bg-surface-raised text-text-primary border border-border-subtle inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  {copiedKey === 'webhook' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-500" strokeWidth={1.5} />
                      Copiado
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-text-muted" strokeWidth={1.5} />
                      Copiar
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
              <div className="flex-1">
                <label className="block text-xs text-text-secondary mb-1">
                  Segredo do webhook / cron{' '}
                  {diag?.webhookSecretMasked && (
                    <span className="font-mono text-emerald-600 dark:text-emerald-400">
                      (Ativo: {diag.webhookSecretMasked})
                    </span>
                  )}
                </label>
                <input
                  type="text"
                  value={webhookSecretDraft}
                  onChange={(e) => onChangeWebhookSecret(e.target.value)}
                  placeholder="Opcional — usa o segredo automático da Vercel"
                  className={inputClass}
                />
              </div>
              <button
                type="button"
                onClick={() => void handleGenerateSecret()}
                className="h-9 px-3 rounded-lg text-xs font-medium bg-surface hover:bg-surface-raised text-text-primary border border-border-subtle inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <Wand2 className="w-3.5 h-3.5 text-text-muted" strokeWidth={1.5} />
                Gerar segredo forte
              </button>
            </div>
          </div>

          {feedback && (
            <div
              className={`p-3 rounded-lg text-xs font-medium border ${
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
        </div>
      </section>

      {/* Collapsible Vercel Infrastructure Diagnostics */}
      <section className="bg-surface p-5 rounded-xl border border-border-subtle space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Server className="w-4 h-4 text-text-muted shrink-0" strokeWidth={1.5} />
            <div>
              <h3 className="text-sm font-medium text-text-primary">
                Diagnóstico da infraestrutura (Vercel)
              </h3>
              <p className="text-xs text-text-secondary">
                {pendingServerCount === 0
                  ? 'Infraestrutura pronta'
                  : `${pendingServerCount} variável(is) pendente(s) na Vercel`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {diag?.missingVercelEnvTemplate && (
              <button
                type="button"
                onClick={() =>
                  void copyText('env-pack', diag.missingVercelEnvTemplate)
                }
                className="h-8 px-3 rounded-lg text-xs font-medium bg-bg text-text-primary border border-border-subtle hover:bg-surface-raised inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copiedKey === 'env-pack' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-500" strokeWidth={1.5} />
                    Copiado
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-text-muted" strokeWidth={1.5} />
                    Copiar .env pendente
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowVercelChecklist((s) => !s)}
              className="h-8 px-3 rounded-lg text-xs font-medium border border-border-subtle text-text-secondary hover:text-text-primary inline-flex items-center gap-1 cursor-pointer"
            >
              {showVercelChecklist ? (
                <>
                  Ocultar
                  <ChevronUp className="w-3.5 h-3.5" strokeWidth={1.5} />
                </>
              ) : (
                <>
                  Ver checklist
                  <ChevronDown className="w-3.5 h-3.5" strokeWidth={1.5} />
                </>
              )}
            </button>
          </div>
        </div>

        {showVercelChecklist && (
          <div className="divide-y divide-border-subtle border-t border-border-subtle pt-2">
            {checklistItems.map((item) => (
              <div
                key={item.key}
                className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        item.ready ? 'bg-emerald-500' : 'bg-amber-500'
                      }`}
                    />
                    <span className="font-medium text-text-primary">
                      {item.label}
                    </span>
                    <code className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-bg border border-border-subtle text-text-secondary">
                      {item.envVars.join(', ')}
                    </code>
                  </div>
                  <p className="text-[11px] text-text-secondary mt-0.5 pl-4">
                    {item.description}
                  </p>
                </div>
                <span
                  className={`text-xs font-medium shrink-0 ${
                    item.ready
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {item.ready ? 'Pronto' : 'Adicionar na Vercel'}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
