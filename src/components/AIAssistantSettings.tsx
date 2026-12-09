import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Settings,
  ShieldCheck,
  AlignLeft,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Cpu,
  Zap,
  KeyRound,
  Globe,
  Sparkles,
} from 'lucide-react';
import { AIModelOption } from '../data/aiPresets';
import { generateContentRouterStream } from '../services/aiRouter';
import {
  AUTO_MODEL_ID,
  resolveStoredGeminiModel,
  resolveTierForStoredMode,
} from '../utils/aiModelOrchestrator';
import {
  type UniversalProviderId,
  detectProviderFromApiKey,
  getProviderDisplayName,
  identifyProviderLive,
  normalizeCustomApiBaseUrl,
} from '../utils/universalModelCatalog';

export type ResponseLength = 'curta' | 'media' | 'longa';
export type AIKeyMode = 'native' | 'custom';
export type PreferredProvider = UniversalProviderId;

interface AIAssistantSettingsProps {
  isOpen: boolean;
  onClose: () => void;
  selectedModel: string;
  setSelectedModel: (model: string) => void;
  keyMode: AIKeyMode;
  setKeyMode: (mode: AIKeyMode) => void;
  universalApiKey: string;
  setUniversalApiKey: (key: string) => void;
  detectedProvider: UniversalProviderId;
  setDetectedProvider: (provider: UniversalProviderId) => void;
  customBaseUrl: string;
  setCustomBaseUrl: (url: string) => void;
  serverGeminiConfigured: boolean | null;
  responseLength?: ResponseLength;
  setResponseLength?: (len: ResponseLength) => void;
  actionPermission: 'ask' | 'direct';
  setActionPermission: (perm: 'ask' | 'direct') => void;
  models: AIModelOption[];
}

export const AIAssistantSettings: React.FC<AIAssistantSettingsProps> = ({
  isOpen,
  onClose,
  selectedModel,
  setSelectedModel,
  keyMode,
  setKeyMode,
  universalApiKey,
  setUniversalApiKey,
  detectedProvider,
  setDetectedProvider,
  customBaseUrl,
  setCustomBaseUrl,
  serverGeminiConfigured,
  responseLength = 'media',
  setResponseLength,
  actionPermission,
  setActionPermission,
  models,
}) => {
  const [showKey, setShowKey] = useState(false);
  const [showCustomEndpoint, setShowCustomEndpoint] = useState<boolean>(() =>
    Boolean(customBaseUrl.trim())
  );
  const [isDetectingProvider, setIsDetectingProvider] = useState(false);
  const [testStatus, setTestStatus] = useState<{
    state: 'idle' | 'testing' | 'success' | 'error';
    message?: string;
    latencyMs?: number;
  }>({ state: 'idle' });

  const trimmedKey = universalApiKey.trim();
  const trimmedBaseUrl = customBaseUrl.trim();
  const instantDetection = detectProviderFromApiKey(trimmedKey, trimmedBaseUrl);
  const activeCustomProviderId =
    instantDetection.confidence === 'high' ? instantDetection.providerId : detectedProvider;
  const activeCustomProviderName = trimmedKey || trimmedBaseUrl
    ? getProviderDisplayName(activeCustomProviderId, trimmedBaseUrl)
    : '';
  const needsEndpointInput =
    showCustomEndpoint ||
    Boolean(trimmedBaseUrl) ||
    (Boolean(trimmedKey) &&
      instantDetection.confidence === 'unknown' &&
      activeCustomProviderId === 'custom');

  // Sync instant provider identification whenever the user pastes or edits the API key
  useEffect(() => {
    if (!trimmedKey && !trimmedBaseUrl) {
      setDetectedProvider('custom');
      return;
    }

    const syncResult = detectProviderFromApiKey(trimmedKey, trimmedBaseUrl);
    if (syncResult.confidence === 'high') {
      setDetectedProvider(syncResult.providerId);
      setIsDetectingProvider(false);
      return;
    }

    if (!syncResult.needsProbe) {
      setDetectedProvider(syncResult.providerId);
      setIsDetectingProvider(false);
      return;
    }

    let cancelled = false;
    setIsDetectingProvider(true);
    const timer = setTimeout(async () => {
      try {
        const probed = await identifyProviderLive(trimmedKey, trimmedBaseUrl);
        if (!cancelled) {
          setDetectedProvider(probed.providerId);
        }
      } finally {
        if (!cancelled) {
          setIsDetectingProvider(false);
        }
      }
    }, 450);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmedKey, trimmedBaseUrl, setDetectedProvider]);

  useEffect(() => {
    if (isOpen) {
      setShowKey(false);
      setShowCustomEndpoint(Boolean(customBaseUrl.trim()));
      setTestStatus({ state: 'idle' });
      if (serverGeminiConfigured === false && !universalApiKey.trim()) {
        setKeyMode('custom');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    setTestStatus({ state: 'idle' });
  }, [keyMode, universalApiKey, customBaseUrl]);

  const hasReadyCustomProvider =
    Boolean(trimmedKey) || (Boolean(trimmedBaseUrl) && normalizeCustomApiBaseUrl(trimmedBaseUrl).valid);

  const handleTestConnection = async () => {
    if (keyMode === 'custom' && !hasReadyCustomProvider) return;

    setTestStatus({ state: 'testing' });
    const start = performance.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 18000);
    const prevKeyMode = localStorage.getItem('odontoadmin_ai_key_mode');
    const prevCustomGeminiKey = localStorage.getItem('odontoadmin_custom_gemini_api_key');

    try {
      let targetProvider: UniversalProviderId = 'gemini';

      if (keyMode === 'custom') {
        if (trimmedBaseUrl) {
          const urlCheck = normalizeCustomApiBaseUrl(trimmedBaseUrl);
          if (!urlCheck.valid) {
            setTestStatus({
              state: 'error',
              message: urlCheck.error || 'URL da API inválida.',
            });
            return;
          }
          targetProvider = 'custom';
        } else {
          const identified = await identifyProviderLive(trimmedKey);
          targetProvider = identified.providerId;
          setDetectedProvider(targetProvider);

          if (targetProvider === 'custom' && !trimmedBaseUrl) {
            setShowCustomEndpoint(true);
            setTestStatus({
              state: 'error',
              message:
                'Provedor não identificado automaticamente pelo formato da chave. Informe a URL base da API abaixo.',
            });
            return;
          }
        }
      }

      if (keyMode === 'native') {
        localStorage.setItem('odontoadmin_ai_key_mode', 'native');
        localStorage.removeItem('odontoadmin_custom_gemini_api_key');
      } else if (targetProvider === 'gemini') {
        localStorage.setItem('odontoadmin_ai_key_mode', 'custom');
        localStorage.setItem('odontoadmin_custom_gemini_api_key', trimmedKey);
      } else {
        localStorage.setItem('odontoadmin_ai_key_mode', 'custom');
        localStorage.removeItem('odontoadmin_custom_gemini_api_key');
      }

      const testTier =
        selectedModel === AUTO_MODEL_ID
          ? 'lite'
          : resolveTierForStoredMode(selectedModel, 'lite');

      const apiKeys: Record<string, string> = {
        gemini: keyMode === 'custom' && targetProvider === 'gemini' ? trimmedKey : '',
        geminiModel: resolveStoredGeminiModel(selectedModel, 'connectivity_test'),
        ...(keyMode === 'custom' && targetProvider !== 'gemini'
          ? { [targetProvider]: trimmedKey }
          : {}),
        ...(trimmedBaseUrl ? { customBaseUrl: trimmedBaseUrl } : {}),
      };

      const stream = generateContentRouterStream(
        [targetProvider],
        apiKeys,
        [{ role: 'user', parts: [{ text: 'Responda apenas: OK' }] }],
        'Você é um teste de conectividade. Responda apenas OK.',
        controller.signal,
        { temperature: 0, modelTier: testTier }
      );

      let received = '';
      let usedServerFallback = false;
      let modelUsed = '';
      for await (const chunk of stream) {
        if (chunk.meta?.usedServerFallback) usedServerFallback = true;
        if (chunk.meta?.modelUsed) modelUsed = chunk.meta.modelUsed;
        if (chunk.text) received += chunk.text;
      }

      const latencyMs = Math.round(performance.now() - start);
      if (keyMode === 'custom' && targetProvider === 'gemini' && usedServerFallback) {
        setTestStatus({
          state: 'error',
          message:
            'Chave personalizada inválida (o servidor respondeu no fallback). Verifique a chave ou volte para Grátis do servidor.',
        });
      } else if (received.trim()) {
        const providerLabel =
          keyMode === 'native'
            ? 'Grátis do servidor'
            : getProviderDisplayName(targetProvider, trimmedBaseUrl);
        setTestStatus({
          state: 'success',
          message: `${providerLabel} conectado${modelUsed ? ` (${modelUsed})` : ''}`,
          latencyMs,
        });
      } else {
        setTestStatus({
          state: 'error',
          message: 'Resposta vazia recebida da API.',
        });
      }
    } catch (err: any) {
      setTestStatus({
        state: 'error',
        message: err?.message || 'Falha ao testar a conexão com a IA.',
      });
    } finally {
      if (prevKeyMode !== null) {
        localStorage.setItem('odontoadmin_ai_key_mode', prevKeyMode);
      }
      if (prevCustomGeminiKey !== null) {
        localStorage.setItem('odontoadmin_custom_gemini_api_key', prevCustomGeminiKey);
      }
      clearTimeout(timer);
    }
  };

  const renderTestFeedback = () => {
    if (testStatus.state === 'success') {
      return (
        <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 pt-1 gap-2">
          <span className="flex items-center gap-1.5 min-w-0 truncate">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{testStatus.message}</span>
          </span>
          <span className="font-mono tabular-nums text-[10px] opacity-80 shrink-0">
            {testStatus.latencyMs}ms
          </span>
        </div>
      );
    }
    if (testStatus.state === 'error') {
      return (
        <div className="flex items-start gap-1.5 text-[11px] font-medium text-rose-600 dark:text-rose-400 pt-1">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{testStatus.message}</span>
        </div>
      );
    }
    return null;
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.45 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/60 z-50 pointer-events-auto backdrop-blur-sm"
            onClick={onClose}
          />

          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 pointer-events-none">
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              transition={{ type: 'spring', damping: 26, stiffness: 320 }}
              className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-2xl rounded-2xl flex flex-col overflow-hidden pointer-events-auto"
            >
              {/* Header */}
              <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-100 dark:border-zinc-800 shrink-0">
                <div className="flex items-center gap-2">
                  <Settings className="w-4 h-4 text-indigo-500" />
                  <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Ajustes da IA Assistente
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  className="p-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 transition-colors cursor-pointer"
                  aria-label="Fechar configurações"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-5 overflow-y-auto max-h-[75vh] hide-scrollbar">
                {/* Compact warning only when neither server nor custom key is available */}
                {serverGeminiConfigured === false && !hasReadyCustomProvider && (
                  <div className="p-3 rounded-xl border bg-amber-50/70 dark:bg-amber-950/20 border-amber-200/80 dark:border-amber-800/60 flex items-start gap-2 text-[11px] text-amber-800 dark:text-amber-200 leading-relaxed">
                    <AlertCircle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                    <span>
                      Nenhum provedor gratuito configurado no servidor. Selecione <strong>Minha chave</strong> e insira sua chave de API para ativar o assistente.
                    </span>
                  </div>
                )}

                {/* Section 1: Native vs Custom Switch */}
                <div className="space-y-3">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-400 dark:text-zinc-500 flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-indigo-500" />
                    Conexão da IA
                  </span>

                  <div className="grid grid-cols-2 gap-1.5 p-1 bg-zinc-100 dark:bg-zinc-950 rounded-xl border border-zinc-200/80 dark:border-zinc-800">
                    <button
                      type="button"
                      onClick={() => setKeyMode('native')}
                      className={`py-2 px-3 rounded-lg text-center transition-colors cursor-pointer ${
                        keyMode === 'native'
                          ? 'bg-white dark:bg-zinc-800 text-indigo-600 dark:text-indigo-400 font-semibold shadow-xs border border-zinc-200/80 dark:border-zinc-700'
                          : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 font-medium'
                      }`}
                    >
                      <span className="text-xs block leading-tight">Grátis do servidor</span>
                      <span className="text-[10px] opacity-75 block mt-0.5">Gemini · Mistral · OpenRouter · OpenCode</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setKeyMode('custom')}
                      className={`py-2 px-3 rounded-lg text-center transition-colors cursor-pointer ${
                        keyMode === 'custom'
                          ? 'bg-white dark:bg-zinc-800 text-indigo-600 dark:text-indigo-400 font-semibold shadow-xs border border-zinc-200/80 dark:border-zinc-700'
                          : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 font-medium'
                      }`}
                    >
                      <span className="text-xs block leading-tight">Minha chave</span>
                      <span className="text-[10px] opacity-75 block mt-0.5">Sua própria chave de API</span>
                    </button>
                  </div>

                  {keyMode === 'native' ? (
                    <div className="bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200/80 dark:border-zinc-800 rounded-xl p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                          100% gratuito: usa as cotas grátis do servidor (Gemini, Mistral, OpenRouter :free e OpenCode), sem chave sua.
                        </span>
                        {serverGeminiConfigured && (
                          <button
                            type="button"
                            onClick={handleTestConnection}
                            disabled={testStatus.state === 'testing'}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[10px] font-bold text-zinc-700 dark:text-zinc-200 hover:border-indigo-400 transition-colors cursor-pointer disabled:opacity-60 shrink-0"
                          >
                            {testStatus.state === 'testing' ? (
                              <>
                                <Loader2 className="w-2.5 h-2.5 animate-spin text-indigo-500" />
                                <span>Testando...</span>
                              </>
                            ) : (
                              <>
                                <Zap className="w-2.5 h-2.5 text-indigo-500" />
                                <span>Testar</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                      {renderTestFeedback()}
                    </div>
                  ) : (
                    <div className="bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200/80 dark:border-zinc-800 rounded-xl p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-[11px] font-bold text-zinc-600 dark:text-zinc-400">
                          Chave de API
                        </label>
                        <div className="flex items-center gap-2">
                          {hasReadyCustomProvider && (
                            <>
                              <button
                                type="button"
                                onClick={handleTestConnection}
                                disabled={testStatus.state === 'testing'}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[10px] font-bold text-zinc-700 dark:text-zinc-200 hover:border-indigo-400 transition-colors cursor-pointer disabled:opacity-60"
                              >
                                {testStatus.state === 'testing' ? (
                                  <>
                                    <Loader2 className="w-2.5 h-2.5 animate-spin text-indigo-500" />
                                    <span>Testando...</span>
                                  </>
                                ) : (
                                  <>
                                    <Zap className="w-2.5 h-2.5 text-indigo-500" />
                                    <span>Testar</span>
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setUniversalApiKey('');
                                  setCustomBaseUrl('');
                                  setShowCustomEndpoint(false);
                                }}
                                className="text-[10px] text-rose-500 hover:underline font-semibold cursor-pointer"
                              >
                                Limpar
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="relative">
                        <input
                          type={showKey ? 'text' : 'password'}
                          value={universalApiKey}
                          onChange={(e) => setUniversalApiKey(e.target.value)}
                          placeholder="Cole sua chave de API (qualquer provedor)"
                          className="w-full pl-3 pr-9 py-2 text-xs rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-zinc-800 dark:text-zinc-200 font-mono tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => setShowKey((prev) => !prev)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer"
                          aria-label={showKey ? 'Ocultar chave' : 'Mostrar chave'}
                        >
                          {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>

                      {/* Provider automatically identified AFTER API key is entered */}
                      {(trimmedKey || trimmedBaseUrl) && (
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <div className="flex items-center gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-300 min-w-0">
                            {isDetectingProvider ? (
                              <>
                                <Loader2 className="w-3 h-3 animate-spin text-indigo-500 shrink-0" />
                                <span>Identificando provedor...</span>
                              </>
                            ) : activeCustomProviderName && activeCustomProviderId !== 'custom' ? (
                              <>
                                <Sparkles className="w-3 h-3 text-indigo-500 shrink-0" />
                                <span className="truncate">
                                  Provedor identificado:{' '}
                                  <strong className="text-zinc-900 dark:text-zinc-100">
                                    {activeCustomProviderName}
                                  </strong>
                                </span>
                              </>
                            ) : trimmedBaseUrl ? (
                              <>
                                <Globe className="w-3 h-3 text-indigo-500 shrink-0" />
                                <span className="truncate">
                                  Provedor:{' '}
                                  <strong className="text-zinc-900 dark:text-zinc-100">
                                    {activeCustomProviderName}
                                  </strong>
                                </span>
                              </>
                            ) : (
                              <span className="text-amber-700 dark:text-amber-300">
                                Provedor personalizado — informe a URL da API abaixo.
                              </span>
                            )}
                          </div>

                          {!needsEndpointInput && (
                            <button
                              type="button"
                              onClick={() => setShowCustomEndpoint(true)}
                              className="text-[10px] text-zinc-500 hover:text-indigo-600 dark:hover:text-indigo-400 font-semibold shrink-0 cursor-pointer"
                            >
                              URL própria
                            </button>
                          )}
                        </div>
                      )}

                      {needsEndpointInput && (
                        <div className="space-y-1 pt-1">
                          <div className="flex items-center justify-between">
                            <label className="text-[10px] font-semibold text-zinc-500 dark:text-zinc-400">
                              URL base da API (compatível com OpenAI)
                            </label>
                            {!trimmedBaseUrl && activeCustomProviderId !== 'custom' && (
                              <button
                                type="button"
                                onClick={() => setShowCustomEndpoint(false)}
                                className="text-[10px] text-zinc-400 hover:text-zinc-600 cursor-pointer"
                              >
                                Ocultar
                              </button>
                            )}
                          </div>
                          <input
                            type="url"
                            value={customBaseUrl}
                            onChange={(e) => setCustomBaseUrl(e.target.value)}
                            placeholder="https://api.exemplo.com/v1"
                            className="w-full px-3 py-1.5 text-xs rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-zinc-800 dark:text-zinc-200 font-mono"
                          />
                        </div>
                      )}

                      {renderTestFeedback()}
                    </div>
                  )}
                </div>

                {/* Section 2: Universal Token-Usage Mode */}
                <div className="space-y-2">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-400 dark:text-zinc-500 flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5 text-indigo-500" />
                    Nível de pensamento (somente modelos gratuitos)
                  </span>

                  <select
                    value={selectedModel}
                    onChange={(e) => setSelectedModel(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-zinc-800 dark:text-zinc-200 cursor-pointer font-medium"
                  >
                    {models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} — {m.badge}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    {models.find((m) => m.id === selectedModel)?.description ||
                      models[0]?.description}
                  </p>
                </div>

                {/* Section 3: Response Length */}
                <div className="space-y-2">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-400 dark:text-zinc-500 flex items-center gap-1.5">
                    <AlignLeft className="w-3.5 h-3.5 text-indigo-500" />
                    Extensão das Respostas
                  </span>

                  <div className="grid grid-cols-3 gap-1.5 p-1 bg-zinc-100 dark:bg-zinc-950 rounded-xl border border-zinc-200/80 dark:border-zinc-800">
                    {(['curta', 'media', 'longa'] as const).map((len) => {
                      const isSelected = (responseLength || 'media') === len;
                      const labels: Record<string, { title: string; desc: string }> = {
                        curta: { title: 'Curta', desc: 'Direta' },
                        media: { title: 'Média', desc: 'Equilibrada' },
                        longa: { title: 'Longa', desc: 'Aprofundada' },
                      };
                      return (
                        <button
                          key={len}
                          type="button"
                          onClick={() => setResponseLength?.(len)}
                          className={`py-2 px-1.5 rounded-lg text-center transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-white dark:bg-zinc-800 text-indigo-600 dark:text-indigo-400 font-semibold shadow-xs border border-zinc-200/80 dark:border-zinc-700'
                              : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 hover:bg-zinc-200/40 dark:hover:bg-zinc-900 font-medium'
                          }`}
                        >
                          <span className="text-xs block leading-tight">{labels[len].title}</span>
                          <span className="text-[10px] opacity-75 block mt-0.5">{labels[len].desc}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Section 4: Clinical Automation */}
                <div className="space-y-2">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-400 dark:text-zinc-500">
                    Automação de Prontuários
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setActionPermission('ask')}
                      className={`p-3 text-center border rounded-xl transition-colors cursor-pointer ${
                        actionPermission === 'ask'
                          ? 'bg-accent/10 border-accent text-accent font-semibold'
                          : 'bg-surface-raised/50 border-border-subtle text-text-secondary hover:bg-surface-raised'
                      }`}
                    >
                      <ShieldCheck className="w-4 h-4 mx-auto mb-1 text-accent" strokeWidth={1.5} />
                      <span className="text-xs block font-medium">Confirmar ações</span>
                      <span className="text-[11px] opacity-75 block mt-0.5">Pede aprovação</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActionPermission('direct')}
                      className={`p-3 text-center border rounded-xl transition-colors cursor-pointer ${
                        actionPermission === 'direct'
                          ? 'bg-accent/10 border-accent text-accent font-semibold'
                          : 'bg-surface-raised/50 border-border-subtle text-text-secondary hover:bg-surface-raised'
                      }`}
                    >
                      <Zap className="w-4 h-4 mx-auto mb-1 text-text-muted" strokeWidth={1.5} />
                      <span className="text-xs block font-medium">Agir direto</span>
                      <span className="text-[11px] opacity-75 block mt-0.5">Aplica na hora</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Footnote */}
              <div className="px-5 py-3 border-t border-zinc-100 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/50 text-center">
                <p className="text-[10px] text-zinc-400 dark:text-zinc-500 font-medium">
                  Chaves personalizadas ficam salvas apenas neste dispositivo.
                </p>
              </div>
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  );
};
