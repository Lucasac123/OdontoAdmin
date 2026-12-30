import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Instagram,
  Link2,
  Loader2,
  LogOut,
  MessageCircle,
  QrCode,
  RefreshCw,
  Settings2,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { auth } from '../../firebase';

interface MetaStatusPayload {
  configured: boolean;
  connected: boolean;
  instagramConnected: boolean;
  whatsappConnected: boolean;
  instagramUsername?: string | null;
  pageName?: string | null;
  whatsappNumber?: string | null;
  whatsappPhoneId?: string | null;
  whatsappVerifiedName?: string | null;
  whatsappWebhookSubscribed?: boolean;
  globalWebhookUrl?: string;
  verifyTokenReady?: boolean;
  callbackUrl?: string;
}

interface QuickChannelConnectCardProps {
  userId: string;
  botEnabled: boolean;
  remindersEnabled: boolean;
  onToggleBotEnabled: (enabled: boolean) => void;
  onToggleRemindersEnabled: (enabled: boolean) => void;
  onConnectedChannel?: (channel: 'whatsapp_qr' | 'meta') => void;
  onStatusLoaded?: (status: {
    metaReady: boolean;
    evolutionReady: boolean;
    zapiReady: boolean;
    firestoreAdminReady: boolean;
  }) => void;
}

export const QuickChannelConnectCard: React.FC<QuickChannelConnectCardProps> = ({
  userId,
  botEnabled,
  remindersEnabled,
  onToggleBotEnabled,
  onToggleRemindersEnabled,
  onConnectedChannel,
  onStatusLoaded,
}) => {
  // WhatsApp QR Code state
  const [qrLoading, setQrLoading] = useState(false);
  const [qrCodeImage, setQrCodeImage] = useState<string | null>(null);
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [waConnected, setWaConnected] = useState(false);
  const [waStateLabel, setWaStateLabel] = useState<string>('Não conectado');
  const [waError, setWaError] = useState<string | null>(null);
  const [showCustomEvolution, setShowCustomEvolution] = useState(false);
  const [customEvolutionUrl, setCustomEvolutionUrl] = useState('');
  const [customEvolutionKey, setCustomEvolutionKey] = useState('');
  const [customInstanceName, setCustomInstanceName] = useState(() =>
    userId ? `odonto-${userId.slice(0, 8)}` : 'odontoadmin'
  );
  const qrPollRef = useRef<number | null>(null);

  // Meta (WhatsApp Business Oficial + Instagram Direct) 1-click OAuth state
  const [metaStatus, setMetaStatus] = useState<MetaStatusPayload | null>(null);
  const [metaLoading, setMetaLoading] = useState(true);
  const [metaAuthBusy, setMetaAuthBusy] = useState(false);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [metaSuccessNote, setMetaSuccessNote] = useState<string | null>(null);
  const [showMetaWebhookGuide, setShowMetaWebhookGuide] = useState(false);
  const [copiedWebhookUrl, setCopiedWebhookUrl] = useState(false);
  const metaPopupPollRef = useRef<number | null>(null);
  const onStatusLoadedRef = useRef(onStatusLoaded);
  useEffect(() => {
    onStatusLoadedRef.current = onStatusLoaded;
  }, [onStatusLoaded]);

  const getAuthToken = useCallback(async (): Promise<string | null> => {
    await auth.authStateReady().catch(() => {});
    return (await auth.currentUser?.getIdToken()) || null;
  }, []);

  const loadMetaStatus = useCallback(async () => {
    try {
      const idToken = await getAuthToken();
      if (!idToken) {
        setMetaLoading(false);
        return;
      }
      const res = await fetch('/api/marketing-config', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      if (!data?.ok) return;

      const ig = data.providers?.instagramMeta;
      const metaWa = data.providers?.metaWhatsApp;
      const evo = data.providers?.evolution;
      const zapi = data.providers?.zapi;

      if (evo?.apiUrl && !customEvolutionUrl) {
        setCustomEvolutionUrl(evo.apiUrl);
      }
      if (evo?.instance) {
        setCustomInstanceName(evo.instance);
      }

      const instagramConnected = Boolean(ig?.ready);
      const whatsappConnected = Boolean(metaWa?.ready);
      setMetaStatus({
        configured: Boolean(ig?.oauthConfigured),
        connected: instagramConnected || whatsappConnected,
        instagramConnected,
        whatsappConnected,
        instagramUsername: ig?.username || null,
        pageName: ig?.facebookPageId ? `Página #${ig.facebookPageId}` : null,
        whatsappNumber: whatsappConnected
          ? metaWa.displayPhoneNumber || metaWa.phoneNumberId || 'Cloud API ativa'
          : null,
        whatsappPhoneId: metaWa?.phoneNumberId || null,
        whatsappVerifiedName: metaWa?.verifiedName || metaWa?.wabaName || null,
        whatsappWebhookSubscribed: Boolean(metaWa?.webhookSubscribed),
        globalWebhookUrl:
          data.webhookUrls?.metaGlobal || `${window.location.origin}/api/whatsapp-webhook`,
        verifyTokenReady: Boolean(data.serverChecklist?.verifyToken?.ready),
        callbackUrl: ig?.oauthCallbackUrl,
      });

      onStatusLoadedRef.current?.({
        metaReady: whatsappConnected,
        evolutionReady: Boolean(evo?.ready),
        zapiReady: Boolean(zapi?.ready),
        firestoreAdminReady: Boolean(data.serverChecklist?.firebaseAdmin?.ready),
      });

      if (evo?.ready) {
        const statusRes = await fetch('/api/whatsapp-qr', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            action: 'status',
            dentistId: userId,
            instanceName: evo.instance || customInstanceName,
          }),
        }).catch(() => null);
        const statusJson = statusRes ? await statusRes.json().catch(() => ({})) : {};
        if (statusJson?.connected) {
          setWaConnected(true);
          setWaStateLabel('Conectado e pronto para responder');
        }
      }
    } catch {
      // Ignore network errors on initial check
    } finally {
      setMetaLoading(false);
    }
  }, [customEvolutionUrl, customInstanceName, getAuthToken, userId]);

  useEffect(() => {
    void loadMetaStatus();
  }, [loadMetaStatus]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === 'ODONTO_INSTAGRAM_AUTH') {
        setMetaAuthBusy(false);
        if (event.data?.ok) {
          setMetaError(null);
          setMetaSuccessNote(
            event.data?.message || 'Conta Meta conectada com sucesso!'
          );
          void loadMetaStatus();
          onConnectedChannel?.('meta');
        } else {
          setMetaSuccessNote(null);
          setMetaError(
            event.data?.message || 'Não foi possível concluir o login com a Meta.'
          );
        }
      } else if (event.data?.type === 'OAUTH_AUTH_SUCCESS' && event.data?.provider === 'meta') {
        setMetaAuthBusy(false);
        setMetaError(null);
        setMetaSuccessNote('Conta Meta conectada com sucesso!');
        void loadMetaStatus();
        onConnectedChannel?.('meta');
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR' && event.data?.provider === 'meta') {
        setMetaAuthBusy(false);
        setMetaSuccessNote(null);
        setMetaError(event.data?.message || 'Não foi possível concluir o login com a Meta.');
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      if (qrPollRef.current) window.clearInterval(qrPollRef.current);
      if (metaPopupPollRef.current) window.clearInterval(metaPopupPollRef.current);
    };
  }, [loadMetaStatus, onConnectedChannel]);

  const stopQrPolling = () => {
    if (qrPollRef.current) {
      window.clearInterval(qrPollRef.current);
      qrPollRef.current = null;
    }
  };

  const checkWhatsAppStatus = useCallback(async () => {
    try {
      const idToken = await getAuthToken();
      if (!idToken) return;
      const res = await fetch('/api/whatsapp-qr', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          action: 'status',
          dentistId: userId,
          instanceName: customInstanceName,
          evolutionBaseUrl: customEvolutionUrl || undefined,
          evolutionApiKey: customEvolutionKey || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data?.connected) {
        setWaConnected(true);
        setQrCodeImage(null);
        setPairingCode(null);
        setWaStateLabel('Conectado e pronto para responder');
        stopQrPolling();
        onConnectedChannel?.('whatsapp_qr');
        if (!botEnabled) {
          onToggleBotEnabled(true);
        }
      } else if (data?.state) {
        setWaStateLabel(`Aguardando leitura (${data.state})`);
      }
    } catch {
      // Non-fatal during polling
    }
  }, [
    botEnabled,
    customEvolutionKey,
    customEvolutionUrl,
    customInstanceName,
    getAuthToken,
    onConnectedChannel,
    onToggleBotEnabled,
    userId,
  ]);

  const handleGenerateQrCode = async () => {
    setQrLoading(true);
    setWaError(null);
    stopQrPolling();
    try {
      const idToken = await getAuthToken();
      if (!idToken) {
        setWaError('Sessão expirada. Faça login novamente para gerar o QR Code.');
        return;
      }
      const res = await fetch('/api/whatsapp-qr', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          action: 'qr',
          dentistId: userId,
          instanceName: customInstanceName,
          evolutionBaseUrl: customEvolutionUrl || undefined,
          evolutionApiKey: customEvolutionKey || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data?.needsServerConfig) {
          setShowCustomEvolution(true);
        }
        setWaError(data?.error || 'Não foi possível gerar o QR Code agora.');
        return;
      }

      if (data.connected) {
        setWaConnected(true);
        setQrCodeImage(null);
        setPairingCode(null);
        setWaStateLabel('Conectado e pronto para responder');
        onConnectedChannel?.('whatsapp_qr');
        return;
      }

      setQrCodeImage(data.qrCode || null);
      setPairingCode(data.pairingCode || null);
      setWaStateLabel('Escaneie o QR Code no WhatsApp do celular');

      qrPollRef.current = window.setInterval(() => {
        void checkWhatsAppStatus();
      }, 3500);
    } catch {
      setWaError('Erro de conexão ao gerar o QR Code do WhatsApp.');
    } finally {
      setQrLoading(false);
    }
  };

  const handleDisconnectQr = async () => {
    stopQrPolling();
    setQrLoading(true);
    try {
      const idToken = await getAuthToken();
      if (idToken) {
        await fetch('/api/whatsapp-qr', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            action: 'disconnect',
            dentistId: userId,
            instanceName: customInstanceName,
            evolutionBaseUrl: customEvolutionUrl || undefined,
            evolutionApiKey: customEvolutionKey || undefined,
          }),
        });
      }
    } finally {
      setWaConnected(false);
      setQrCodeImage(null);
      setPairingCode(null);
      setWaStateLabel('Desconectado');
      setQrLoading(false);
    }
  };

  const handleConnectMeta = async () => {
    setMetaAuthBusy(true);
    setMetaError(null);
    setMetaSuccessNote(null);
    try {
      const idToken = await getAuthToken();
      if (!idToken) {
        setMetaError('Sessão expirada. Faça login novamente para conectar.');
        setMetaAuthBusy(false);
        return;
      }
      const res = await fetch('/api/marketing-config?action=instagram_auth_url', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        setMetaError(
          data.error ||
            'Login com Instagram/Meta requer META_APP_ID e META_APP_SECRET configurados na Vercel.'
        );
        setMetaAuthBusy(false);
        return;
      }

      const popup = window.open(
        data.url,
        'odontoadmin_meta_oauth',
        'width=620,height=740,menubar=no,toolbar=no'
      );
      if (!popup) {
        setMetaError('Pop-up bloqueado pelo navegador. Permita pop-ups para continuar o login.');
        setMetaAuthBusy(false);
        return;
      }

      if (metaPopupPollRef.current) window.clearInterval(metaPopupPollRef.current);
      metaPopupPollRef.current = window.setInterval(() => {
        if (popup.closed) {
          if (metaPopupPollRef.current) {
            window.clearInterval(metaPopupPollRef.current);
            metaPopupPollRef.current = null;
          }
          setMetaAuthBusy(false);
          void loadMetaStatus();
        }
      }, 700);
    } catch {
      setMetaError('Não foi possível iniciar o login com Instagram / Meta.');
      setMetaAuthBusy(false);
    }
  };

  const handleDisconnectMeta = async () => {
    const idToken = await getAuthToken();
    if (!idToken) return;
    setMetaSuccessNote(null);
    await fetch('/api/marketing-config', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ action: 'disconnect_meta_all' }),
    });
    await loadMetaStatus();
  };

  const handleCopyGlobalWebhook = () => {
    const targetUrl =
      metaStatus?.globalWebhookUrl ||
      `${window.location.origin}/api/whatsapp-webhook`;
    void navigator.clipboard?.writeText(targetUrl);
    setCopiedWebhookUrl(true);
    window.setTimeout(() => setCopiedWebhookUrl(false), 2000);
  };

  return (
    <section className="space-y-4">
      {/* Auto-Responder Quick Master Switches */}
      <div className="bg-surface border border-border-subtle rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-accent shrink-0" strokeWidth={1.75} />
            <h3 className="text-sm font-semibold text-text-primary">
              Conexão rápida da IA Atendente
            </h3>
          </div>
          <p className="text-xs text-text-secondary">
            Conecte seu WhatsApp Business oficial e Instagram Direct em 1 clique com a Meta para atender pacientes e enviar lembretes automaticamente.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-text-primary cursor-pointer select-none">
            <input
              type="checkbox"
              checked={botEnabled}
              onChange={(e) => onToggleBotEnabled(e.target.checked)}
              className="w-4 h-4 rounded accent-accent cursor-pointer"
            />
            <span>Responder clientes com IA</span>
          </label>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-text-primary cursor-pointer select-none">
            <input
              type="checkbox"
              checked={remindersEnabled}
              onChange={(e) => onToggleRemindersEnabled(e.target.checked)}
              className="w-4 h-4 rounded accent-accent cursor-pointer"
            />
            <span>Lembretes automáticos</span>
          </label>
        </div>
      </div>

      {/* 2-Column Direct Connection Cards (Meta Official Primary + Evolution QR Alternative) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* CARD 1 (PRIMARY): 1-Click Official Meta (WhatsApp Business Cloud API + Instagram Direct) */}
        <div className="bg-surface border border-accent/35 rounded-xl p-5 flex flex-col justify-between gap-4 shadow-2xs">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-accent/12 text-accent flex items-center justify-center shrink-0">
                  <MessageCircle className="w-5 h-5" strokeWidth={1.75} />
                </div>
                <div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h4 className="text-sm font-semibold text-text-primary">
                      WhatsApp Oficial & Instagram Direct
                    </h4>
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-accent/12 text-accent">
                      Recomendado
                    </span>
                  </div>
                  <p className="text-[11px] text-text-secondary">
                    Conexão oficial Meta em 1 clique — sem servidor externo e sem copiar tokens.
                  </p>
                </div>
              </div>
              <span
                className={`text-[11px] font-medium whitespace-nowrap ${
                  metaStatus?.whatsappConnected
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : metaStatus?.instagramConnected
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-text-muted'
                }`}
              >
                {metaLoading
                  ? 'Verificando...'
                  : metaStatus?.whatsappConnected
                    ? 'Conectado'
                    : metaStatus?.instagramConnected
                      ? 'Só Instagram'
                      : 'Desconectado'}
              </span>
            </div>

            {metaStatus?.connected ? (
              <div className="p-3.5 rounded-xl border border-emerald-500/25 bg-emerald-500/8 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-800 dark:text-emerald-200">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    WhatsApp Business Oficial
                  </span>
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                      metaStatus.whatsappConnected
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {metaStatus.whatsappConnected
                      ? metaStatus.whatsappWebhookSubscribed
                        ? 'Webhook inscrito'
                        : 'Ativo'
                      : 'Atualizar permissões'}
                  </span>
                </div>

                {metaStatus.whatsappConnected ? (
                  <div className="pl-5 space-y-0.5">
                    <p className="text-text-primary font-mono tabular-nums font-medium">
                      {metaStatus.whatsappNumber}
                      {metaStatus.whatsappVerifiedName
                        ? ` · ${metaStatus.whatsappVerifiedName}`
                        : ''}
                    </p>
                    {metaStatus.whatsappPhoneId &&
                      metaStatus.whatsappNumber !== metaStatus.whatsappPhoneId && (
                        <p className="text-[10px] text-text-muted font-mono">
                          Phone ID: {metaStatus.whatsappPhoneId}
                        </p>
                      )}
                  </div>
                ) : (
                  <p className="pl-5 text-[11px] text-text-secondary">
                    Clique em <strong>Atualizar contas</strong> abaixo para puxar automaticamente o seu número do WhatsApp Business.
                  </p>
                )}

                <div className="pt-2 border-t border-emerald-500/20 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-text-primary">
                    <Instagram className="w-3.5 h-3.5 text-pink-600 dark:text-pink-400 shrink-0" />
                    {metaStatus.instagramUsername ? (
                      <span>
                        Instagram: <strong>@{metaStatus.instagramUsername}</strong>
                      </span>
                    ) : (
                      <span className="text-text-secondary">Instagram Direct não vinculado</span>
                    )}
                  </span>
                </div>
              </div>
            ) : (
              <p className="text-xs text-text-secondary leading-relaxed">
                Faça login com sua conta Meta Business para conectar automaticamente o <strong>WhatsApp Business Oficial (Cloud API)</strong> e o <strong>Instagram Direct</strong> da clínica — a IA recebe e responde pacientes grátis na janela de 24h.
              </p>
            )}

            {metaSuccessNote && (
              <p className="text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-lg px-3 py-2">
                {metaSuccessNote}
              </p>
            )}

            {metaError && (
              <p className="text-xs text-red-600 dark:text-red-400 bg-red-500/8 border border-red-500/20 rounded-lg px-3 py-2">
                {metaError}
              </p>
            )}

            {showMetaWebhookGuide && (
              <div className="p-3 rounded-xl border border-border-subtle bg-bg space-y-2 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-text-primary">
                    URL global do Webhook (cole 1 vez no painel Meta)
                  </span>
                  <span
                    className={`text-[10px] font-medium ${
                      metaStatus?.verifyTokenReady
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {metaStatus?.verifyTokenReady
                      ? 'Verify Token pronto'
                      : 'Verify Token pendente'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    readOnly
                    value={
                      metaStatus?.globalWebhookUrl ||
                      `${window.location.origin}/api/whatsapp-webhook`
                    }
                    className="flex-1 h-8 px-2.5 rounded-lg border border-border-subtle bg-surface text-[11px] font-mono text-text-primary outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleCopyGlobalWebhook}
                    className="h-8 px-2.5 rounded-lg border border-border-subtle bg-surface hover:bg-surface-raised text-xs font-medium text-text-primary inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    {copiedWebhookUrl ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>Copiado</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-text-muted" />
                        <span>Copiar</span>
                      </>
                    )}
                  </button>
                </div>
                <p className="text-text-secondary leading-relaxed">
                  No painel da Meta (<strong>WhatsApp → Configuração</strong>), cole essa URL, informe seu <code className="font-mono text-text-primary">WHATSAPP_VERIFY_TOKEN</code> e assine o campo <strong>messages</strong>. O OdontoAdmin roteia cada clínica automaticamente pelo <code className="font-mono text-text-primary">Phone Number ID</code>.
                </p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border-subtle">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleConnectMeta()}
                disabled={metaAuthBusy}
                className="h-9 px-4 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                {metaAuthBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : metaStatus?.connected ? (
                  <RefreshCw className="w-3.5 h-3.5" />
                ) : (
                  <Instagram className="w-4 h-4" />
                )}
                <span>
                  {metaStatus?.connected
                    ? 'Atualizar contas Meta'
                    : 'Entrar com WhatsApp / Meta'}
                </span>
              </button>

              {metaStatus?.connected && (
                <button
                  type="button"
                  onClick={() => void handleDisconnectMeta()}
                  className="h-9 px-3 rounded-lg border border-border-subtle bg-bg hover:bg-surface-raised text-xs font-medium text-text-secondary hover:text-text-primary inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Desconectar</span>
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowMetaWebhookGuide((v) => !v)}
              className="h-8 px-2.5 rounded-lg text-[11px] font-medium text-text-secondary hover:text-text-primary hover:bg-bg inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>Webhook Meta</span>
            </button>
          </div>
        </div>

        {/* CARD 2 (OPTIONAL ALTERNATIVE): WhatsApp QR Code (Evolution API) */}
        <div className="bg-surface border border-border-subtle rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <QrCode className="w-5 h-5" strokeWidth={1.75} />
                </div>
                <div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h4 className="text-sm font-semibold text-text-primary">
                      WhatsApp por QR Code
                    </h4>
                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-bg text-text-muted border border-border-subtle">
                      Alternativo
                    </span>
                  </div>
                  <p className="text-[11px] text-text-secondary">
                    Via Evolution API próprio (útil se preferir número pessoal/WhatsApp Web).
                  </p>
                </div>
              </div>
              <span
                className={`text-[11px] font-medium whitespace-nowrap ${
                  waConnected
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-text-muted'
                }`}
              >
                {waConnected ? 'Conectado' : 'Opcional'}
              </span>
            </div>

            {waConnected ? (
              <div className="p-3.5 rounded-xl border border-emerald-500/25 bg-emerald-500/8 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-emerald-800 dark:text-emerald-200">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{waStateLabel}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDisconnectQr()}
                  disabled={qrLoading}
                  className="h-8 px-2.5 rounded-lg border border-border-subtle bg-surface hover:bg-bg text-xs text-text-secondary inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Desconectar</span>
                </button>
              </div>
            ) : qrCodeImage ? (
              <div className="p-4 rounded-xl border border-border-subtle bg-bg flex flex-col items-center text-center gap-3">
                <img
                  src={qrCodeImage}
                  alt="QR Code do WhatsApp da clínica"
                  className="w-48 h-48 rounded-lg bg-white p-2 border border-border-subtle object-contain"
                />
                <div className="space-y-1">
                  <p className="text-xs font-medium text-text-primary flex items-center justify-center gap-1.5">
                    <Smartphone className="w-3.5 h-3.5 text-accent" />
                    Abra o WhatsApp → Aparelhos conectados → Conectar aparelho
                  </p>
                  {pairingCode && (
                    <p className="text-[11px] text-text-secondary">
                      Ou use o código de pareamento:{' '}
                      <strong className="font-mono text-text-primary">{pairingCode}</strong>
                    </p>
                  )}
                  <p className="text-[11px] text-text-muted">{waStateLabel}</p>
                </div>
              </div>
            ) : (
              <p className="text-xs text-text-secondary leading-relaxed">
                Caso você já tenha um servidor <strong>Evolution API</strong> rodando, informe os dados em <strong>Servidor QR</strong> e escaneie o QR Code como no WhatsApp Web.
              </p>
            )}

            {waError && (
              <p className="text-xs text-red-600 dark:text-red-400 bg-red-500/8 border border-red-500/20 rounded-lg px-3 py-2">
                {waError}
              </p>
            )}

            {showCustomEvolution && (
              <div className="p-3 rounded-xl border border-border-subtle bg-bg space-y-2.5">
                <p className="text-[11px] font-medium text-text-primary">
                  Servidor Evolution API (opcional)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="url"
                    value={customEvolutionUrl}
                    onChange={(e) => setCustomEvolutionUrl(e.target.value)}
                    placeholder="https://evolution.suaclinica.com"
                    className="h-8 px-2.5 rounded-lg border border-border-subtle bg-surface text-xs font-mono text-text-primary focus:border-accent focus:outline-none"
                  />
                  <input
                    type="password"
                    value={customEvolutionKey}
                    onChange={(e) => setCustomEvolutionKey(e.target.value)}
                    placeholder="API Key global da Evolution"
                    className="h-8 px-2.5 rounded-lg border border-border-subtle bg-surface text-xs font-mono text-text-primary focus:border-accent focus:outline-none"
                  />
                </div>
                <input
                  type="text"
                  value={customInstanceName}
                  onChange={(e) => setCustomInstanceName(e.target.value)}
                  placeholder="Nome da instância (ex: odonto-clinica)"
                  className="w-full h-8 px-2.5 rounded-lg border border-border-subtle bg-surface text-xs font-mono text-text-primary focus:border-accent focus:outline-none"
                />
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-border-subtle">
            <button
              type="button"
              onClick={() => void handleGenerateQrCode()}
              disabled={qrLoading}
              className="h-9 px-4 rounded-lg border border-emerald-600/40 bg-emerald-600/10 hover:bg-emerald-600 hover:text-white text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              {qrLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : qrCodeImage ? (
                <RefreshCw className="w-4 h-4" />
              ) : (
                <QrCode className="w-4 h-4" />
              )}
              <span>{qrCodeImage ? 'Atualizar QR Code' : 'Gerar QR Code'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowCustomEvolution((v) => !v)}
              className="h-8 px-2.5 rounded-lg text-[11px] font-medium text-text-secondary hover:text-text-primary hover:bg-bg inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>Servidor QR</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
