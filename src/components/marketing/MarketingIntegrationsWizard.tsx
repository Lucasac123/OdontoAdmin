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
  Instagram,
  KeyRound,
  Loader2,
  Mic,
  QrCode,
  RefreshCw,
  Save,
  Server,
  ShieldCheck,
  Sparkles,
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
      'Conecta o WhatsApp Business da clínica por QR Code e configura o webhook automaticamente em 1 clique.',
  },
  {
    id: 'meta',
    title: 'Meta Cloud API (Oficial)',
    badge: 'Oficial · Sem VPS',
    summary:
      'API oficial da Meta conectada direto na Vercel com 1.000 respostas/mês gratuitas na janela de 24h.',
  },
  {
    id: 'zapi',
    title: 'Z-API (Avançado)',
    badge: 'Opcional',
    summary:
      'Integração gerenciada brasileira com suporte direto a Instance ID, Token e Client-Token.',
  },
];

function SourceBadge({ source }: { source: 'app' | 'vercel' | 'missing' }) {
  if (source === 'app') {
    return (
      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
        Salvo no App (Criptografado)
      </span>
    );
  }
  if (source === 'vercel') {
    return (
      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-sky-500/15 text-sky-600 dark:text-sky-400 border border-sky-500/20">
        Ativo via Vercel Env
      </span>
    );
  }
  return (
    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/20">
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

  // Instagram Business (Estúdio)
  const [showSocialPanel, setShowSocialPanel] = useState(false);
  const [igAccountId, setIgAccountId] = useState('');
  const [fbPageId, setFbPageId] = useState('');
  const [igToken, setIgToken] = useState('');

  // Fish Audio (Voz Clonada)
  const [showFishPanel, setShowFishPanel] = useState(false);
  const [fishKey, setFishKey] = useState('');
  const [fishVoiceId, setFishVoiceId] = useState('');
  const [fishVoiceModels, setFishVoiceModels] = useState<
    { id: string; title: string }[]
  >([]);

  // Server checklist & secrets visibility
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
          data?.error || 'Não foi possível consultar o diagnóstico de marketing.'
        );
      }

      setDiag(data as MarketingConfigDiagnostics);
      setEvoUrl(data.providers.evolution.apiUrl || '');
      setEvoInstance(data.providers.evolution.instance || '');
      setMetaPhoneId(data.providers.metaWhatsApp.phoneNumberId || '');
      setZapiId(data.providers.zapi.instanceId || '');
      setIgAccountId(data.providers.instagramMeta.instagramAccountId || '');
      setFbPageId(data.providers.instagramMeta.facebookPageId || '');
      setFishVoiceId(data.providers.fishAudio.voiceId || '');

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
        err?.message || 'Erro ao carregar status das integrações.'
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
          text: 'Novo segredo gerado! Clique em "Salvar credenciais" ou salve a configuração para aplicá-lo.',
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
      if (!idToken) throw new Error('Faça login novamente.');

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
        throw new Error(data?.error || 'Falha ao salvar credenciais.');
      }

      setEvoKey('');
      setMetaToken('');
      setMetaVerifyToken('');
      setZapiToken('');
      setZapiClientToken('');
      setIgToken('');
      setFishKey('');

      setFeedback({
        type: 'success',
        text: data.message || 'Credenciais salvas e criptografadas!',
      });
      await fetchDiagnostics();
      return true;
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Erro ao salvar credenciais.',
      });
      return false;
    } finally {
      setSavingTarget(null);
    }
  };

  const testProviderConnection = async (
    provider: 'evolution' | 'meta' | 'zapi' | 'instagram' | 'fish_audio',
    credentials: Record<string, string>
  ) => {
    setTestingTarget(provider);
    setFeedback(null);
    setQrCodeBase64(null);
    setPairingCode(null);
    try {
      const idToken = await getToken();
      if (!idToken) throw new Error('Faça login novamente.');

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
        throw new Error(data?.error || 'Falha ao testar conexão.');
      }

      if (data.qrBase64) setQrCodeBase64(data.qrBase64);
      if (data.pairingCode) setPairingCode(data.pairingCode);
      if (Array.isArray(data.models)) {
        setFishVoiceModels(data.models);
        if (data.models.length > 0 && !fishVoiceId) {
          setFishVoiceId(data.models[0].id);
        }
      }

      setFeedback({
        type: data.connected === false ? 'info' : 'success',
        text: data.message || 'Conexão testada com sucesso!',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Erro ao testar conexão.',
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
      if (!idToken) throw new Error('Faça login novamente.');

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
          data?.error || 'Não foi possível registrar o webhook automaticamente.'
        );
      }
      setFeedback({
        type: 'success',
        text: data.message || 'Webhook configurado automaticamente!',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Erro ao configurar webhook.',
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
          label: 'Agenda & Banco Seguro (Firebase Admin)',
          ...diag.serverChecklist.firebaseAdmin,
        },
        {
          key: 'blobStorage',
          label: 'Vercel Blob (Mídias do Estúdio)',
          ...diag.serverChecklist.blobStorage,
        },
        {
          key: 'cronSecret',
          label: 'Cron Secret (Lembretes & Posts)',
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
          label: 'Chave de Criptografia AES-256',
          ...diag.serverChecklist.encryptionKey,
        },
      ]
    : [];

  const pendingServerCount = checklistItems.filter((i) => !i.ready).length;

  return (
    <div className="space-y-5">
      {/* STEP 01: WHATSAPP CONNECTION + IN-APP CREDENTIALS */}
      <div className="bg-surface p-6 rounded-2xl border border-border-subtle space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-bold text-text-primary flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-accent" />
              01. Central de Chaves, WhatsApp e Webhooks
            </h3>
            <p className="text-xs text-text-secondary mt-0.5">
              Configure direto aqui (salvo criptografado no servidor) ou use variáveis de ambiente na Vercel.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void fetchDiagnostics()}
              className="p-2 rounded-lg border border-border-subtle text-text-secondary hover:text-text-primary transition-colors cursor-pointer"
              title="Recarregar diagnóstico"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
              />
            </button>
            <label className="inline-flex items-center gap-2 cursor-pointer select-none shrink-0">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => onToggleEnabled(e.target.checked)}
                className="w-4 h-4 rounded text-accent border-border-subtle"
              />
              <span className="text-xs font-semibold text-text-primary whitespace-nowrap">
                Ativar Atendente
              </span>
            </label>
          </div>
        </div>

        {loadError && (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-700 dark:text-amber-300">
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
                className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                  selected
                    ? 'border-accent bg-accent/5'
                    : 'border-border-subtle bg-bg/50 hover:border-accent/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-text-primary">
                    {card.title}
                  </p>
                  {status?.ready && (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  )}
                </div>
                <p className="text-[11px] font-semibold text-accent mt-1">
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
        <div className="p-4 rounded-xl bg-bg/70 border border-border-subtle space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-text-primary">
                Credenciais —{' '}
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
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-text-secondary hover:text-text-primary cursor-pointer"
            >
              {showSecrets ? (
                <EyeOff className="w-3.5 h-3.5" />
              ) : (
                <Eye className="w-3.5 h-3.5" />
              )}
              {showSecrets ? 'Ocultar campos' : 'Mostrar campos'}
            </button>
          </div>

          {activeProvider === 'evolution' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-text-secondary mb-1">
                    URL da Evolution API
                  </label>
                  <input
                    type="url"
                    value={evoUrl}
                    onChange={(e) => setEvoUrl(e.target.value)}
                    placeholder="https://sua-evolution.onrender.com"
                    className="w-full px-3 py-2 bg-surface border border-border-subtle rounded-xl text-xs text-text-primary outline-none focus:border-accent"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-text-secondary mb-1">
                    Nome da Instância
                  </label>
                  <input
                    type="text"
                    value={evoInstance}
                    onChange={(e) => setEvoInstance(e.target.value)}
                    placeholder="clinica-principal"
                    className="w-full px-3 py-2 bg-surface border border-border-subtle rounded-xl text-xs text-text-primary outline-none focus:border-accent"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-text-secondary mb-1">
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
                    className="w-full px-3 py-2 bg-surface border border-border-subtle rounded-xl text-xs text-text-primary outline-none focus:border-accent"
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
                  className="px-3.5 py-2 rounded-xl text-xs font-bold bg-accent hover:bg-accent-hover text-white disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {savingTarget === 'evolution' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  Salvar no App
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
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-surface hover:bg-accent/10 text-text-primary border border-border-subtle inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {testingTarget === 'evolution' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <QrCode className="w-3.5 h-3.5 text-accent" />
                  )}
                  Testar / Gerar QR Code
                </button>
                <button
                  type="button"
                  disabled={registeringWebhook}
                  onClick={() => void handleRegisterEvolutionWebhook()}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-600/10 hover:bg-emerald-600/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {registeringWebhook ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Webhook className="w-3.5 h-3.5" />
                  )}
                  Configurar Webhook (1 clique)
                </button>
              </div>

              {(qrCodeBase64 || pairingCode) && (
                <div className="p-4 rounded-xl bg-surface border border-accent/30 flex flex-col sm:flex-row items-center gap-4">
                  {qrCodeBase64 && (
                    <img
                      src={
                        qrCodeBase64.startsWith('data:')
                          ? qrCodeBase64
                          : `data:image/png;base64,${qrCodeBase64}`
                      }
                      alt="QR Code WhatsApp Evolution API"
                      className="w-40 h-40 rounded-xl border border-border-subtle bg-white p-2 object-contain"
                    />
                  )}
                  <div className="space-y-1.5 text-xs text-text-secondary">
                    <p className="font-bold text-text-primary">
                      Escaneie no WhatsApp Business da clínica
                    </p>
                    <p>
                      Abra o WhatsApp no celular → Dispositivos conectados →
                      Conectar dispositivo.
                    </p>
                    {pairingCode && (
                      <p className="font-mono font-bold text-accent text-sm">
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
                  <label className="block text-[11px] font-semibold text-text-secondary mb-1">
                    Phone Number ID
                  </label>
                  <input
                    type="text"
                    value={metaPhoneId}
                    onChange={(e) => setMetaPhoneId(e.target.value)}
                    placeholder="Ex: 109876543210987"
                    className="w-full px-3 py-2 bg-surface border border-border-subtle rounded-xl text-xs text-text-primary outline-none focus:border-accent"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-text-secondary mb-1">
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
                    className="w-full px-3 py-2 bg-surface border border-border-subtle rounded-xl text-xs text-text-primary outline-none focus:border-accent"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-text-secondary mb-1">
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
                    className="w-full px-3 py-2 bg-surface border border-border-subtle rounded-xl text-xs text-text-primary outline-none focus:border-accent"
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
                  className="px-3.5 py-2 rounded-xl text-xs font-bold bg-accent hover:bg-accent-hover text-white disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {savingTarget === 'meta' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  Salvar no App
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
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-surface hover:bg-accent/10 text-text-primary border border-border-subtle inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {testingTarget === 'meta' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5 text-accent" />
                  )}
                  Validar Número Meta
                </button>
              </div>
            </div>
          )}

          {activeProvider === 'zapi' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-text-secondary mb-1">
                    Instance ID
                  </label>
                  <input
                    type="text"
                    value={zapiId}
                    onChange={(e) => setZapiId(e.target.value)}
                    placeholder="ID da instância Z-API"
                    className="w-full px-3 py-2 bg-surface border border-border-subtle rounded-xl text-xs text-text-primary outline-none focus:border-accent"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-text-secondary mb-1">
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
                    className="w-full px-3 py-2 bg-surface border border-border-subtle rounded-xl text-xs text-text-primary outline-none focus:border-accent"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-text-secondary mb-1">
                    Client-Token (segurança)
                  </label>
                  <input
                    type={showSecrets ? 'text' : 'password'}
                    value={zapiClientToken}
                    onChange={(e) => setZapiClientToken(e.target.value)}
                    placeholder="Opcional"
                    className="w-full px-3 py-2 bg-surface border border-border-subtle rounded-xl text-xs text-text-primary outline-none focus:border-accent"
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
                  className="px-3.5 py-2 rounded-xl text-xs font-bold bg-accent hover:bg-accent-hover text-white disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {savingTarget === 'zapi' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  Salvar no App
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
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-surface hover:bg-accent/10 text-text-primary border border-border-subtle inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {testingTarget === 'zapi' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5 text-accent" />
                  )}
                  Testar Z-API
                </button>
              </div>
            </div>
          )}

          {/* Webhook URL + Secret Generator */}
          <div className="pt-3 border-t border-border-subtle space-y-3">
            <div>
              <label className="block text-[11px] font-semibold text-text-secondary mb-1">
                URL do Webhook desta clínica ({activeProvider.toUpperCase()})
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  readOnly
                  value={activeWebhookUrl}
                  className="flex-1 px-3 py-2 bg-surface border border-border-subtle rounded-xl text-[11px] font-mono tabular-nums text-text-primary outline-none"
                />
                <button
                  type="button"
                  onClick={() => void copyText('webhook', activeWebhookUrl)}
                  className="px-3 py-2 rounded-xl text-xs font-semibold bg-surface hover:bg-accent/10 text-text-primary border border-border-subtle inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  {copiedKey === 'webhook' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                      Copiado
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copiar
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
              <div className="flex-1">
                <label className="block text-[11px] font-semibold text-text-secondary mb-1">
                  Segredo do Webhook / Cron{' '}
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
                  className="w-full px-3 py-2 bg-surface border border-border-subtle rounded-xl text-xs text-text-primary outline-none focus:border-accent"
                />
              </div>
              <button
                type="button"
                onClick={() => void handleGenerateSecret()}
                className="px-3 py-2 rounded-xl text-xs font-semibold bg-surface hover:bg-accent/10 text-accent border border-border-subtle inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <Wand2 className="w-3.5 h-3.5" />
                Gerar segredo forte
              </button>
            </div>
          </div>

          {feedback && (
            <div
              className={`p-3 rounded-xl text-xs font-medium border ${
                feedback.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                  : feedback.type === 'error'
                    ? 'bg-red-500/10 border-red-500/25 text-red-700 dark:text-red-300'
                    : 'bg-accent/10 border-accent/25 text-text-primary'
              }`}
            >
              {feedback.text}
            </div>
          )}
        </div>

        {/* Optional Studio Integrations: Instagram Business & Fish Audio */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Instagram / Meta Graph API Card */}
          <div className="p-4 rounded-xl bg-bg/60 border border-border-subtle space-y-3">
            <button
              type="button"
              onClick={() => setShowSocialPanel((s) => !s)}
              className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Instagram className="w-4 h-4 text-pink-500 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-text-primary truncate">
                    Instagram Business (Estúdio)
                  </p>
                  <p className="text-[11px] text-text-secondary truncate">
                    {diag?.providers.instagramMeta.ready
                      ? `Conectado${
                          diag.providers.instagramMeta.username
                            ? ` · @${diag.providers.instagramMeta.username}`
                            : ''
                        }`
                      : 'Opcional · publique direto pelo Estúdio'}
                  </p>
                </div>
              </div>
              {showSocialPanel ? (
                <ChevronUp className="w-4 h-4 text-text-muted shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-text-muted shrink-0" />
              )}
            </button>

            {showSocialPanel && (
              <div className="pt-2 border-t border-border-subtle space-y-2.5">
                {diag && (
                  <SourceBadge source={diag.providers.instagramMeta.source} />
                )}
                <input
                  type="text"
                  value={igAccountId}
                  onChange={(e) => setIgAccountId(e.target.value)}
                  placeholder="Instagram Business Account ID (ex: 1784...)"
                  className="w-full px-3 py-1.5 bg-surface border border-border-subtle rounded-lg text-xs text-text-primary outline-none focus:border-accent"
                />
                <input
                  type="text"
                  value={fbPageId}
                  onChange={(e) => setFbPageId(e.target.value)}
                  placeholder="Facebook Page ID (opcional)"
                  className="w-full px-3 py-1.5 bg-surface border border-border-subtle rounded-lg text-xs text-text-primary outline-none focus:border-accent"
                />
                <input
                  type={showSecrets ? 'text' : 'password'}
                  value={igToken}
                  onChange={(e) => setIgToken(e.target.value)}
                  placeholder={
                    diag?.providers.instagramMeta.accessTokenMasked
                      ? `Token salvo (${diag.providers.instagramMeta.accessTokenMasked})`
                      : 'Meta Graph Access Token'
                  }
                  className="w-full px-3 py-1.5 bg-surface border border-border-subtle rounded-lg text-xs text-text-primary outline-none focus:border-accent"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={savingTarget === 'instagram'}
                    onClick={() =>
                      void saveProviderCreds('instagram', {
                        instagramMeta: {
                          instagramAccountId: igAccountId,
                          facebookPageId: fbPageId,
                          ...(igToken.trim()
                            ? { accessToken: igToken.trim() }
                            : {}),
                        },
                      })
                    }
                    className="px-3 py-1.5 rounded-lg text-xs font-bold bg-accent text-white hover:bg-accent-hover cursor-pointer"
                  >
                    Salvar Instagram
                  </button>
                  <button
                    type="button"
                    disabled={testingTarget === 'instagram'}
                    onClick={() =>
                      void testProviderConnection('instagram', {
                        instagramAccountId: igAccountId,
                        accessToken: igToken,
                      })
                    }
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-surface border border-border-subtle text-text-primary hover:bg-accent/10 cursor-pointer"
                  >
                    Testar @perfil
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Fish Audio Voice Cloning Card */}
          <div className="p-4 rounded-xl bg-bg/60 border border-border-subtle space-y-3">
            <button
              type="button"
              onClick={() => setShowFishPanel((s) => !s)}
              className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Mic className="w-4 h-4 text-accent shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-text-primary truncate">
                    Fish Audio · Voz Clonada (Opcional)
                  </p>
                  <p className="text-[11px] text-text-secondary truncate">
                    {diag?.providers.fishAudio.ready
                      ? 'Fish Audio conectado (além da Voz Gemini nativa)'
                      : 'Opcional · Gemini Voice Replication já funciona grátis'}
                  </p>
                </div>
              </div>
              {showFishPanel ? (
                <ChevronUp className="w-4 h-4 text-text-muted shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-text-muted shrink-0" />
              )}
            </button>

            {showFishPanel && (
              <div className="pt-2 border-t border-border-subtle space-y-2.5">
                {diag && (
                  <SourceBadge source={diag.providers.fishAudio.source} />
                )}
                <input
                  type={showSecrets ? 'text' : 'password'}
                  value={fishKey}
                  onChange={(e) => setFishKey(e.target.value)}
                  placeholder={
                    diag?.providers.fishAudio.apiKeyMasked
                      ? `Chave salva (${diag.providers.fishAudio.apiKeyMasked})`
                      : 'FISH_AUDIO_API_KEY'
                  }
                  className="w-full px-3 py-1.5 bg-surface border border-border-subtle rounded-lg text-xs text-text-primary outline-none focus:border-accent"
                />
                <input
                  type="text"
                  value={fishVoiceId}
                  onChange={(e) => setFishVoiceId(e.target.value)}
                  placeholder="Reference / Voice ID (ex: 7f92...)"
                  className="w-full px-3 py-1.5 bg-surface border border-border-subtle rounded-lg text-xs text-text-primary outline-none focus:border-accent"
                />
                {fishVoiceModels.length > 0 && (
                  <select
                    value={fishVoiceId}
                    onChange={(e) => setFishVoiceId(e.target.value)}
                    className="w-full px-3 py-1.5 bg-surface border border-border-subtle rounded-lg text-xs text-text-primary"
                  >
                    {fishVoiceModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.title} ({m.id.slice(0, 8)}…)
                      </option>
                    ))}
                  </select>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={savingTarget === 'fish_audio'}
                    onClick={() =>
                      void saveProviderCreds('fish_audio', {
                        fishAudio: {
                          ...(fishKey.trim()
                            ? { apiKey: fishKey.trim() }
                            : {}),
                          voiceId: fishVoiceId,
                          voiceName:
                            fishVoiceModels.find((m) => m.id === fishVoiceId)
                              ?.title || '',
                        },
                      })
                    }
                    className="px-3 py-1.5 rounded-lg text-xs font-bold bg-accent text-white hover:bg-accent-hover cursor-pointer"
                  >
                    Salvar Fish Audio
                  </button>
                  <button
                    type="button"
                    disabled={testingTarget === 'fish_audio'}
                    onClick={() =>
                      void testProviderConnection('fish_audio', {
                        apiKey: fishKey,
                        voiceId: fishVoiceId,
                      })
                    }
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-surface border border-border-subtle text-text-primary hover:bg-accent/10 cursor-pointer"
                  >
                    Listar Vozes & Testar
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* STEP 02: GRANULAR VERCEL SERVER DIAGNOSTICS */}
      <div className="bg-surface p-6 rounded-2xl border border-border-subtle space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-text-primary flex items-center gap-2">
              <Server className="w-4 h-4 text-accent" />
              02. Diagnóstico da Infraestrutura (Vercel)
            </h3>
            <p className="text-xs text-text-secondary mt-0.5">
              {pendingServerCount === 0
                ? 'Todas as chaves de infraestrutura da Vercel estão ativas!'
                : `${pendingServerCount} item(ns) pendente(s) nas variáveis de ambiente da Vercel.`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {diag?.missingVercelEnvTemplate && (
              <button
                type="button"
                onClick={() =>
                  void copyText('env-pack', diag.missingVercelEnvTemplate)
                }
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-accent/10 text-accent border border-accent/20 hover:bg-accent/20 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copiedKey === 'env-pack' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                    Pacote copiado
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    Copiar pacote .env pendente
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowVercelChecklist((s) => !s)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-border-subtle text-text-secondary hover:text-text-primary cursor-pointer"
            >
              {showVercelChecklist ? 'Ocultar detalhes' : 'Ver checklist'}
            </button>
          </div>
        </div>

        {/* Summary row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {checklistItems.slice(0, 4).map((item) => (
            <div
              key={item.key}
              className="p-3 rounded-xl bg-bg/60 border border-border-subtle"
            >
              <p className="text-[11px] font-medium text-text-muted truncate">
                {item.label}
              </p>
              <p
                className={`text-xs font-semibold mt-1 flex items-center gap-1.5 ${
                  item.ready
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {item.ready ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                )}
                {item.ready ? 'Ativa' : 'Pendente'}
              </p>
            </div>
          ))}
        </div>

        {showVercelChecklist && (
          <div className="space-y-2 pt-2 border-t border-border-subtle">
            {checklistItems.map((item) => (
              <div
                key={item.key}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-bg/50 border border-border-subtle text-xs"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        item.ready ? 'bg-emerald-500' : 'bg-amber-500'
                      }`}
                    />
                    <span className="font-bold text-text-primary">
                      {item.label}
                    </span>
                    <code className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-surface border border-border-subtle text-text-secondary">
                      {item.envVars.join(', ')}
                    </code>
                  </div>
                  <p className="text-[11px] text-text-secondary mt-0.5 pl-4">
                    {item.description}
                  </p>
                </div>
                <span
                  className={`text-[11px] font-bold shrink-0 ${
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
      </div>
    </div>
  );
};
