import React, { useState } from 'react';
import {
  Calendar,
  Check,
  Copy,
  ExternalLink,
  Instagram,
  Link2,
  Loader2,
  Palette,
  Plug,
  Power,
  Unlink,
  X,
} from 'lucide-react';
import {
  CanvaPluginStatus,
  connectCanvaPluginPopup,
  connectInstagramPluginPopup,
  disconnectCanvaPlugin,
  disconnectInstagramPlugin,
} from '../../../services/studioPluginsService';
import {
  STUDIO_PLUGINS_CATALOG,
  StudioPluginId,
} from '../../../utils/studioPluginsUtils';

interface StudioPluginsModalProps {
  open: boolean;
  onClose: () => void;
  enabledPlugins: StudioPluginId[];
  onTogglePluginEnabled: (id: StudioPluginId) => void;
  canvaStatus: CanvaPluginStatus | null;
  onRefreshCanvaStatus: () => Promise<void>;
  instagramConnected: boolean;
  onInstagramStatusChanged?: (connected: boolean) => void;
  onGoToIntegrations: () => void;
}

export const StudioPluginsModal: React.FC<StudioPluginsModalProps> = ({
  open,
  onClose,
  enabledPlugins,
  onTogglePluginEnabled,
  canvaStatus,
  onRefreshCanvaStatus,
  instagramConnected,
  onInstagramStatusChanged,
  onGoToIntegrations,
}) => {
  const [connectingCanva, setConnectingCanva] = useState(false);
  const [disconnectingCanva, setDisconnectingCanva] = useState(false);
  const [connectingIg, setConnectingIg] = useState(false);
  const [disconnectingIg, setDisconnectingIg] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [copiedCallback, setCopiedCallback] = useState(false);

  if (!open) return null;

  const handleConnectCanva = async () => {
    setConnectingCanva(true);
    setStatusMessage(null);
    try {
      const res = await connectCanvaPluginPopup();
      if (res.ok) {
        await onRefreshCanvaStatus();
        setStatusMessage({
          type: 'success',
          text: `Plugin Canva conectado${res.displayName ? ` (${res.displayName})` : ''}! Digite @canva no Estúdio para criar direto no Canva.`,
        });
      } else {
        setStatusMessage({
          type: 'error',
          text: res.error || 'Não foi possível conectar sua conta Canva.',
        });
      }
    } finally {
      setConnectingCanva(false);
    }
  };

  const handleDisconnectCanva = async () => {
    setDisconnectingCanva(true);
    setStatusMessage(null);
    try {
      await disconnectCanvaPlugin();
      await onRefreshCanvaStatus();
      setStatusMessage({
        type: 'info',
        text: 'Conta Canva desconectada deste usuário.',
      });
    } finally {
      setDisconnectingCanva(false);
    }
  };

  const handleConnectInstagram = async () => {
    setConnectingIg(true);
    setStatusMessage(null);
    try {
      const res = await connectInstagramPluginPopup();
      if (res.ok) {
        onInstagramStatusChanged?.(true);
        setStatusMessage({
          type: 'success',
          text: `Instagram Business conectado${res.username ? ` (@${res.username})` : ''}! Publicação automática ativada.`,
        });
      } else {
        setStatusMessage({
          type: 'error',
          text: res.error || 'Não foi possível conectar sua conta Instagram.',
        });
      }
    } finally {
      setConnectingIg(false);
    }
  };

  const handleDisconnectInstagram = async () => {
    setDisconnectingIg(true);
    setStatusMessage(null);
    try {
      await disconnectInstagramPlugin();
      onInstagramStatusChanged?.(false);
      setStatusMessage({
        type: 'info',
        text: 'Conta Instagram Business desconectada.',
      });
    } finally {
      setDisconnectingIg(false);
    }
  };

  const renderIcon = (id: StudioPluginId) => {
    if (id === 'canva') return <Palette className="w-5 h-5 text-white" />;
    if (id === 'instagram') return <Instagram className="w-5 h-5 text-white" />;
    return <Calendar className="w-5 h-5 text-white" />;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Plugins do Estúdio de Marketing"
    >
      <div className="w-full max-w-2xl rounded-2xl bg-white border border-stone-200 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-stone-900 text-white flex items-center justify-center">
              <Plug className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-stone-900">
                Plugins do Estúdio
              </h2>
              <p className="text-xs text-stone-500">
                Conecte extensões oficiais e mencione com <code className="px-1 py-0.5 rounded bg-stone-100 font-semibold text-stone-800">@canva</code> no seu pedido
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-stone-400 hover:text-stone-700 hover:bg-stone-100 transition-colors cursor-pointer"
            aria-label="Fechar janela de plugins"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-4">
          {statusMessage && (
            <div
              className={`rounded-xl px-3.5 py-2.5 text-xs border ${
                statusMessage.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : statusMessage.type === 'error'
                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                    : 'bg-stone-50 border-stone-200 text-stone-700'
              }`}
            >
              {statusMessage.text}
            </div>
          )}

          {STUDIO_PLUGINS_CATALOG.map((plugin) => {
            const isEnabled = enabledPlugins.includes(plugin.id);
            const isCanva = plugin.id === 'canva';
            const isIg = plugin.id === 'instagram';
            const connected = isCanva
              ? Boolean(canvaStatus?.connected)
              : isIg
                ? instagramConnected
                : true;

            return (
              <div
                key={plugin.id}
                className="rounded-2xl border border-stone-200 bg-stone-50/50 p-4 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-xs"
                      style={{ backgroundColor: plugin.accentColor }}
                    >
                      {renderIcon(plugin.id)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-stone-900">
                          {plugin.name}
                        </h3>
                        <code className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-white border border-stone-200 text-stone-700">
                          {plugin.mention}
                        </code>
                        {connected ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 px-2 py-0.5 text-[11px] font-semibold">
                            <Check className="w-3 h-3" />
                            {isCanva && canvaStatus?.displayName
                              ? `Conectado · ${canvaStatus.displayName}`
                              : 'Conectado'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full bg-stone-200/80 text-stone-600 px-2 py-0.5 text-[11px] font-semibold">
                            Desconectado
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-stone-600 mt-1 leading-relaxed">
                        {plugin.longDescription}
                      </p>
                    </div>
                  </div>

                  {/* Enable / Disable Toggle */}
                  <button
                    type="button"
                    onClick={() => onTogglePluginEnabled(plugin.id)}
                    className={`self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors shrink-0 cursor-pointer ${
                      isEnabled
                        ? 'bg-stone-900 text-white border-stone-900'
                        : 'bg-white text-stone-500 border-stone-200 hover:border-stone-300'
                    }`}
                  >
                    <Power className="w-3.5 h-3.5" />
                    {isEnabled ? 'Ativo' : 'Pausado'}
                  </button>
                </div>

                {/* Capabilities pills */}
                <div className="flex flex-wrap gap-1.5">
                  {plugin.capabilities.map((cap) => (
                    <span
                      key={cap}
                      className="rounded-lg bg-white border border-stone-200 px-2 py-1 text-[11px] text-stone-600"
                    >
                      {cap}
                    </span>
                  ))}
                </div>

                {/* Plugin-specific connection bar */}
                {isCanva && (
                  <div className="pt-2 border-t border-stone-200/80 space-y-2.5">
                    {canvaStatus && !canvaStatus.configured && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-900 space-y-1.5">
                        <p className="font-semibold">
                          Configuração única do servidor (Canva Developer Portal):
                        </p>
                        <p>
                          Crie um app grátis em{' '}
                          <a
                            href="https://www.canva.com/developers"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline font-semibold inline-flex items-center gap-0.5"
                          >
                            canva.com/developers <ExternalLink className="w-3 h-3" />
                          </a>
                          , ative <strong>Canva MCP</strong>, salve{' '}
                          <code>CANVA_CLIENT_ID</code> e <code>CANVA_CLIENT_SECRET</code> nas
                          variáveis da Vercel e cadastre esta URL de callback:
                        </p>
                        <div className="flex items-center gap-1.5 bg-white border border-amber-200 rounded-lg px-2.5 py-1.5">
                          <code className="text-[10px] text-stone-700 truncate flex-1">
                            {canvaStatus.callbackUrl}
                          </code>
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard.writeText(canvaStatus.callbackUrl);
                              setCopiedCallback(true);
                              setTimeout(() => setCopiedCallback(false), 2000);
                            }}
                            className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-900 hover:underline shrink-0 cursor-pointer"
                          >
                            {copiedCallback ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                            {copiedCallback ? 'Copiada' : 'Copiar'}
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-stone-500">
                        {connected
                          ? 'Pronto! Sempre que você digitar @canva ou pedir "faça no Canva", a IA usará sua conta.'
                          : 'Cada dentista conecta sua própria conta Canva (Free, Pro ou Enterprise).'}
                      </span>
                      {connected ? (
                        <button
                          type="button"
                          onClick={handleDisconnectCanva}
                          disabled={disconnectingCanva}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white hover:border-rose-300 hover:text-rose-600 px-3 py-1.5 text-xs font-semibold text-stone-700 transition-colors cursor-pointer"
                        >
                          {disconnectingCanva ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Unlink className="w-3.5 h-3.5" />
                          )}
                          Desconectar Canva
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleConnectCanva}
                          disabled={connectingCanva}
                          className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white shadow-xs transition-opacity hover:opacity-95 disabled:opacity-60 cursor-pointer"
                          style={{ backgroundColor: plugin.accentColor }}
                        >
                          {connectingCanva ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              Abrindo Canva...
                            </>
                          ) : (
                            <>
                              <Link2 className="w-3.5 h-3.5" />
                              Conectar Canva
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {isIg && (
                  <div className="pt-2 border-t border-stone-200/80 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-stone-500">
                      {instagramConnected
                        ? 'Conta Instagram Business pronta para publicação direta e agendada.'
                        : 'Conecte sua conta Instagram Business em 1 clique para publicar automaticamente.'}
                    </span>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {instagramConnected ? (
                        <button
                          type="button"
                          onClick={handleDisconnectInstagram}
                          disabled={disconnectingIg}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white hover:border-rose-300 hover:text-rose-600 px-3 py-1.5 text-xs font-semibold text-stone-700 transition-colors cursor-pointer"
                        >
                          {disconnectingIg ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Unlink className="w-3.5 h-3.5" />
                          )}
                          Desconectar
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={handleConnectInstagram}
                            disabled={connectingIg}
                            className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white shadow-xs transition-opacity hover:opacity-95 disabled:opacity-60 cursor-pointer"
                            style={{ backgroundColor: plugin.accentColor }}
                          >
                            {connectingIg ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                Abrindo Meta...
                              </>
                            ) : (
                              <>
                                <Link2 className="w-3.5 h-3.5" />
                                Conectar Instagram
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onGoToIntegrations();
                            }}
                            className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-white hover:bg-stone-100 text-stone-700 px-3 py-2 text-xs font-medium cursor-pointer"
                          >
                            Opções
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
