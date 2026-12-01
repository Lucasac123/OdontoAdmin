import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Settings,
  Sparkles,
  AlignLeft,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Cpu,
  Zap,
  KeyRound,
} from 'lucide-react';
import { AIModelOption } from '../data/aiPresets';
import { generateContentRouterStream } from '../services/aiRouter';

export type ResponseLength = 'curta' | 'media' | 'longa';
export type PreferredProvider = 'gemini' | 'groq' | 'openai' | 'deepseek' | 'anthropic';

interface AIAssistantSettingsProps {
  isOpen: boolean;
  onClose: () => void;
  selectedModel: string;
  setSelectedModel: (model: string) => void;
  preferredProvider: PreferredProvider;
  setPreferredProvider: (provider: PreferredProvider) => void;
  serverGeminiConfigured: boolean | null;
  responseLength?: ResponseLength;
  setResponseLength?: (len: ResponseLength) => void;
  customApiKey?: string;
  setCustomApiKey?: (key: string) => void;
  groqApiKey?: string;
  setGroqApiKey?: (key: string) => void;
  openaiApiKey?: string;
  setOpenaiApiKey?: (key: string) => void;
  anthropicApiKey?: string;
  setAnthropicApiKey?: (key: string) => void;
  deepseekApiKey?: string;
  setDeepseekApiKey?: (key: string) => void;
  actionPermission: 'ask' | 'direct';
  setActionPermission: (perm: 'ask' | 'direct') => void;
  models: AIModelOption[];
}

export const AIAssistantSettings: React.FC<AIAssistantSettingsProps> = ({
  isOpen,
  onClose,
  selectedModel,
  setSelectedModel,
  preferredProvider,
  setPreferredProvider,
  serverGeminiConfigured,
  responseLength = 'media',
  setResponseLength,
  actionPermission,
  setActionPermission,
  customApiKey = '',
  setCustomApiKey,
  groqApiKey = '',
  setGroqApiKey,
  openaiApiKey = '',
  setOpenaiApiKey,
  anthropicApiKey = '',
  setAnthropicApiKey,
  deepseekApiKey = '',
  setDeepseekApiKey,
  models,
}) => {
  const [showGeminiKeyInput, setShowGeminiKeyInput] = useState<boolean>(() =>
    Boolean(customApiKey.trim())
  );
  const [showKey, setShowKey] = useState(false);
  const [testStatus, setTestStatus] = useState<{
    state: 'idle' | 'testing' | 'success' | 'error';
    message?: string;
    latencyMs?: number;
  }>({ state: 'idle' });

  const providers = [
    {
      id: 'gemini' as const,
      name: 'Google Gemini',
      placeholder: 'AIzaSy...',
      value: customApiKey,
      setValue: setCustomApiKey,
    },
    {
      id: 'openai' as const,
      name: 'OpenAI',
      placeholder: 'sk-...',
      value: openaiApiKey,
      setValue: setOpenaiApiKey,
    },
    {
      id: 'anthropic' as const,
      name: 'Anthropic',
      placeholder: 'sk-ant-...',
      value: anthropicApiKey,
      setValue: setAnthropicApiKey,
    },
    {
      id: 'groq' as const,
      name: 'Groq',
      placeholder: 'gsk_...',
      value: groqApiKey,
      setValue: setGroqApiKey,
    },
    {
      id: 'deepseek' as const,
      name: 'DeepSeek',
      placeholder: 'sk-...',
      value: deepseekApiKey,
      setValue: setDeepseekApiKey,
    },
  ];

  const activeProvider = providers.find((p) => p.id === preferredProvider) || providers[0];

  useEffect(() => {
    if (isOpen) {
      setShowGeminiKeyInput(Boolean(customApiKey.trim()) || serverGeminiConfigured === false);
      setShowKey(false);
      setTestStatus({ state: 'idle' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && serverGeminiConfigured === false) {
      setShowGeminiKeyInput(true);
    }
  }, [isOpen, serverGeminiConfigured]);

  useEffect(() => {
    setTestStatus({ state: 'idle' });
  }, [preferredProvider, activeProvider.value]);

  const hasAnyReadyProvider =
    Boolean(serverGeminiConfigured) ||
    Boolean(customApiKey.trim()) ||
    Boolean(groqApiKey.trim()) ||
    Boolean(openaiApiKey.trim()) ||
    Boolean(deepseekApiKey.trim()) ||
    Boolean(anthropicApiKey.trim());

  const handleTestKey = async () => {
    const trimmedKey = activeProvider.value.trim();
    if (!trimmedKey) return;

    setTestStatus({ state: 'testing' });
    const start = performance.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);

    try {
      if (preferredProvider === 'gemini') {
        localStorage.setItem('odontoadmin_custom_gemini_api_key', trimmedKey);
      }

      const apiKeys: Record<string, string> = {
        gemini: customApiKey.trim(),
        geminiModel: selectedModel || 'gemini-2.5-flash',
        groq: groqApiKey.trim(),
        openai: openaiApiKey.trim(),
        deepseek: deepseekApiKey.trim(),
        anthropic: anthropicApiKey.trim(),
      };

      const priority: string[] = [preferredProvider];

      const stream = generateContentRouterStream(
        priority,
        apiKeys,
        [{ role: 'user', parts: [{ text: 'Responda apenas: OK' }] }],
        'Você é um teste de conectividade. Responda apenas OK.',
        controller.signal,
        { temperature: 0 }
      );

      let received = '';
      let usedServerFallback = false;
      for await (const chunk of stream) {
        if (chunk.meta?.usedServerFallback) usedServerFallback = true;
        if (chunk.text) received += chunk.text;
      }

      const latencyMs = Math.round(performance.now() - start);
      if (preferredProvider === 'gemini' && usedServerFallback) {
        setTestStatus({
          state: 'error',
          message: 'Chave inválida. Verifique a chave informada.',
        });
      } else if (received.trim()) {
        setTestStatus({
          state: 'success',
          message: 'Chave válida',
          latencyMs,
        });
      } else {
        setTestStatus({
          state: 'error',
          message: 'Resposta vazia recebida do servidor.',
        });
      }
    } catch (err: any) {
      setTestStatus({
        state: 'error',
        message: err?.message || 'Falha ao testar a chave informada.',
      });
    } finally {
      clearTimeout(timer);
    }
  };

  const isGeminiKeyOpen =
    showGeminiKeyInput || Boolean(customApiKey.trim()) || serverGeminiConfigured === false;

  const renderTestFeedback = () => {
    if (testStatus.state === 'success') {
      return (
        <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 pt-1">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            {testStatus.message}
          </span>
          <span className="font-mono text-[10px] opacity-80">{testStatus.latencyMs}ms</span>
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

  const renderKeyActions = (canHideWhenEmpty: boolean) => {
    const hasValue = Boolean(activeProvider.value.trim());
    return (
      <div className="flex items-center gap-2">
        {hasValue && (
          <>
            <button
              type="button"
              onClick={handleTestKey}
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
              onClick={() => activeProvider.setValue?.('')}
              className="text-[10px] text-rose-500 hover:underline font-semibold cursor-pointer"
            >
              Limpar
            </button>
          </>
        )}
        {!hasValue && canHideWhenEmpty && (
          <button
            type="button"
            onClick={() => setShowGeminiKeyInput(false)}
            className="text-[10px] text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300 hover:underline font-semibold cursor-pointer"
          >
            Ocultar
          </button>
        )}
      </div>
    );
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
                  <span className="text-sm font-extrabold text-zinc-900 dark:text-zinc-100">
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
                {/* Compact warning only when neither server nor local key is available */}
                {serverGeminiConfigured === false && !hasAnyReadyProvider && (
                  <div className="p-3 rounded-xl border bg-amber-50/70 dark:bg-amber-950/20 border-amber-200/80 dark:border-amber-800/60 flex items-start gap-2 text-[11px] text-amber-800 dark:text-amber-200 leading-relaxed">
                    <AlertCircle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                    <span>
                      Nenhuma chave de IA configurada. Insira uma chave abaixo para ativar o assistente.
                    </span>
                  </div>
                )}

                {/* Unified Section: AI Provider, Model & Key */}
                <div className="space-y-3">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-400 dark:text-zinc-500 flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5 text-indigo-500" />
                    Provedor de IA
                  </span>

                  <div
                    className={`grid gap-2.5 ${
                      preferredProvider === 'gemini' ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
                    }`}
                  >
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 block">
                        Provedor
                      </label>
                      <select
                        value={preferredProvider}
                        onChange={(e) => setPreferredProvider(e.target.value as PreferredProvider)}
                        className="w-full px-3 py-2 text-xs rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-zinc-800 dark:text-zinc-200 cursor-pointer font-medium"
                      >
                        {providers.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    {preferredProvider === 'gemini' && (
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 block">
                          Modelo
                        </label>
                        <select
                          value={selectedModel}
                          onChange={(e) => setSelectedModel(e.target.value)}
                          className="w-full px-3 py-2 text-xs rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-zinc-800 dark:text-zinc-200 cursor-pointer font-medium"
                        >
                          {models.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  {preferredProvider === 'gemini' ? (
                    !isGeminiKeyOpen ? (
                      <button
                        type="button"
                        onClick={() => setShowGeminiKeyInput(true)}
                        className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-500 hover:text-indigo-600 dark:text-zinc-400 dark:hover:text-indigo-400 transition-colors cursor-pointer"
                      >
                        <KeyRound className="w-3 h-3" />
                        <span>Usar chave própria</span>
                      </button>
                    ) : (
                      <div className="bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200/80 dark:border-zinc-800 rounded-xl p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[11px] font-bold text-zinc-600 dark:text-zinc-400">
                            Chave própria (Gemini)
                          </label>
                          {renderKeyActions(serverGeminiConfigured !== false)}
                        </div>
                        <div className="relative">
                          <input
                            type={showKey ? 'text' : 'password'}
                            value={customApiKey}
                            onChange={(e) => setCustomApiKey?.(e.target.value)}
                            placeholder={activeProvider.placeholder}
                            className="w-full pl-3 pr-9 py-2 text-xs rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-zinc-800 dark:text-zinc-200 font-mono"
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
                        {renderTestFeedback()}
                      </div>
                    )
                  ) : (
                    <div className="bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200/80 dark:border-zinc-800 rounded-xl p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-[11px] font-bold text-zinc-600 dark:text-zinc-400">
                          Chave de API
                        </label>
                        {renderKeyActions(false)}
                      </div>
                      <div className="relative">
                        <input
                          type={showKey ? 'text' : 'password'}
                          value={activeProvider.value}
                          onChange={(e) => activeProvider.setValue?.(e.target.value)}
                          placeholder={activeProvider.placeholder}
                          className="w-full pl-3 pr-9 py-2 text-xs rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-zinc-800 dark:text-zinc-200 font-mono"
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
                      {renderTestFeedback() ||
                        (!activeProvider.value.trim() && (
                          <p className="text-[10px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                            Insira sua chave para ativar {activeProvider.name}. Sem ela, o Gemini padrão continuará sendo usado.
                          </p>
                        ))}
                    </div>
                  )}
                </div>

                {/* Section: Response Length */}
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
                          className={`py-2 px-1.5 rounded-lg text-center transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-white dark:bg-zinc-800 text-indigo-600 dark:text-indigo-400 font-extrabold shadow-xs border border-zinc-200/80 dark:border-zinc-700'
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

                {/* Section: Clinical Automation */}
                <div className="space-y-2">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-400 dark:text-zinc-500">
                    Automação de Prontuários
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setActionPermission('ask')}
                      className={`p-3 text-center border rounded-xl transition-all cursor-pointer ${
                        actionPermission === 'ask'
                          ? 'bg-indigo-50 dark:bg-indigo-500/10 border-indigo-500 text-indigo-600 dark:text-indigo-400 shadow-xs font-bold'
                          : 'bg-zinc-50 dark:bg-zinc-950/40 border-zinc-200 dark:border-zinc-800 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5 mx-auto mb-1 text-indigo-500" />
                      <span className="text-[11px] block font-bold">Confirmar ações</span>
                      <span className="text-[10px] opacity-75 block mt-0.5 font-medium">Pede aprovação</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActionPermission('direct')}
                      className={`p-3 text-center border rounded-xl transition-all cursor-pointer ${
                        actionPermission === 'direct'
                          ? 'bg-indigo-50 dark:bg-indigo-500/10 border-indigo-500 text-indigo-600 dark:text-indigo-400 shadow-xs font-bold'
                          : 'bg-zinc-50 dark:bg-zinc-950/40 border-zinc-200 dark:border-zinc-800 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5 mx-auto mb-1 text-zinc-400" />
                      <span className="text-[11px] block font-bold">Agir Direto</span>
                      <span className="text-[10px] opacity-75 block mt-0.5 font-medium">Aplica na hora</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Footnote */}
              <div className="px-5 py-3 border-t border-zinc-100 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/50 text-center">
                <p className="text-[10px] text-zinc-400 dark:text-zinc-500 font-medium">
                  Chaves pessoais ficam salvas apenas neste dispositivo.
                </p>
              </div>
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  );
};
