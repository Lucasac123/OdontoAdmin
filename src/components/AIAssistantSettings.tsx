import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Settings,
  Sparkles,
  Globe,
  AlignLeft,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Cpu,
  Zap,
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
  const [editingProvider, setEditingProvider] = useState<PreferredProvider>('gemini');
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
      tag: 'Multimodal + Web',
      placeholder: 'AIzaSy... (Opcional se configurado no servidor)',
      value: customApiKey,
      setValue: setCustomApiKey,
      note: 'Suporta texto, radiografias, fotos, PDFs e Pesquisa Google em tempo real.',
    },
    {
      id: 'groq' as const,
      name: 'Groq Cloud (Llama 3.3)',
      tag: 'Ultra-rápido',
      placeholder: 'gsk_...',
      value: groqApiKey,
      setValue: setGroqApiKey,
      note: 'Consultas de texto em altíssima velocidade com Llama 3.3 70B.',
    },
    {
      id: 'openai' as const,
      name: 'OpenAI (GPT-4o mini)',
      tag: 'Texto + Visão',
      placeholder: 'sk-...',
      value: openaiApiKey,
      setValue: setOpenaiApiKey,
      note: 'Roteia consultas de texto e imagens via API da OpenAI.',
    },
    {
      id: 'deepseek' as const,
      name: 'DeepSeek',
      tag: 'Raciocínio',
      placeholder: 'sk-...',
      value: deepseekApiKey,
      setValue: setDeepseekApiKey,
      note: 'Modelos DeepSeek Chat para consultas clínicas em texto.',
    },
    {
      id: 'anthropic' as const,
      name: 'Anthropic (Claude 3.5)',
      tag: 'Claude',
      placeholder: 'sk-ant-...',
      value: anthropicApiKey,
      setValue: setAnthropicApiKey,
      note: 'Streaming nativo via Claude 3.5 Haiku para texto e imagens.',
    },
  ];

  const currentProvider = providers.find((p) => p.id === editingProvider) || providers[0];

  const hasAnyReadyProvider =
    Boolean(serverGeminiConfigured) ||
    Boolean(customApiKey.trim()) ||
    Boolean(groqApiKey.trim()) ||
    Boolean(openaiApiKey.trim()) ||
    Boolean(deepseekApiKey.trim()) ||
    Boolean(anthropicApiKey.trim());

  const handleTestConnection = async () => {
    setTestStatus({ state: 'testing' });
    const start = performance.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);

    try {
      const apiKeys: Record<string, string> = {
        gemini: customApiKey || 'default',
        geminiModel: selectedModel || 'gemini-2.5-flash',
        groq: groqApiKey,
        openai: openaiApiKey,
        deepseek: deepseekApiKey,
        anthropic: anthropicApiKey,
      };

      const priority: string[] = [];
      if (preferredProvider !== 'gemini' && apiKeys[preferredProvider]?.trim()) {
        priority.push(preferredProvider);
      }
      priority.push('gemini');

      const stream = generateContentRouterStream(
        priority,
        apiKeys,
        [{ role: 'user', parts: [{ text: 'Responda apenas: OK' }] }],
        'Você é um teste de conectividade. Responda apenas OK.',
        controller.signal,
        { maxOutputTokens: 16, temperature: 0 }
      );

      let received = '';
      let activeModel = selectedModel;
      for await (const chunk of stream) {
        if (chunk.meta?.modelUsed) activeModel = chunk.meta.modelUsed;
        if (chunk.text) received += chunk.text;
      }

      const latencyMs = Math.round(performance.now() - start);
      if (received.trim()) {
        setTestStatus({
          state: 'success',
          message: `Conectado com sucesso (${activeModel})`,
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
        message: err?.message || 'Falha ao testar conexão com a IA.',
      });
    } finally {
      clearTimeout(timer);
    }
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
                {/* Real Server Status & Connectivity Tester */}
                <div
                  className={`p-3.5 rounded-xl border flex flex-col gap-2.5 ${
                    hasAnyReadyProvider
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200/80 dark:border-emerald-800/60'
                      : 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-200/80 dark:border-amber-800/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <div
                        className={`w-2.5 h-2.5 rounded-full mt-1 shrink-0 ${
                          hasAnyReadyProvider ? 'bg-emerald-500' : 'bg-amber-500'
                        }`}
                      />
                      <div className="space-y-0.5 text-left">
                        <p
                          className={`text-xs font-bold ${
                            hasAnyReadyProvider
                              ? 'text-emerald-950 dark:text-emerald-200'
                              : 'text-amber-950 dark:text-amber-200'
                          }`}
                        >
                          {serverGeminiConfigured === true
                            ? 'Servidor Vercel + Gemini Ativo'
                            : serverGeminiConfigured === false && !hasAnyReadyProvider
                              ? 'Chave de API Necessária'
                              : hasAnyReadyProvider
                                ? 'Chave Própria Configurada'
                                : 'Verificando Servidor...'}
                        </p>
                        <p
                          className={`text-[11px] leading-relaxed ${
                            hasAnyReadyProvider
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : 'text-amber-800 dark:text-amber-300'
                          }`}
                        >
                          {serverGeminiConfigured === true
                            ? 'A variável GEMINI_API_KEY está ativa no servidor. Chaves pessoais são opcionais.'
                            : serverGeminiConfigured === false
                              ? 'O servidor não possui GEMINI_API_KEY configurada. Insira uma chave abaixo ou configure no Vercel.'
                              : 'Pronto para testar a conexão com a IA.'}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleTestConnection}
                      disabled={testStatus.state === 'testing'}
                      className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-[11px] font-bold text-zinc-700 dark:text-zinc-200 hover:border-indigo-400 transition-colors shrink-0 flex items-center gap-1.5 cursor-pointer disabled:opacity-60 shadow-xs"
                    >
                      {testStatus.state === 'testing' ? (
                        <>
                          <Loader2 className="w-3 h-3 animate-spin text-indigo-500" />
                          <span>Testando...</span>
                        </>
                      ) : (
                        <>
                          <Zap className="w-3 h-3 text-indigo-500" />
                          <span>Testar</span>
                        </>
                      )}
                    </button>
                  </div>

                  {testStatus.state === 'success' && (
                    <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 pt-2 border-t border-emerald-200/60 dark:border-emerald-800/50">
                      <span className="flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        {testStatus.message}
                      </span>
                      <span className="font-mono text-[10px] opacity-80">{testStatus.latencyMs}ms</span>
                    </div>
                  )}

                  {testStatus.state === 'error' && (
                    <div className="flex items-start gap-1.5 text-[11px] font-medium text-rose-700 dark:text-rose-300 pt-2 border-t border-rose-200/60 dark:border-rose-800/50">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{testStatus.message}</span>
                    </div>
                  )}
                </div>

                {/* Section: Preferred Provider & Gemini Model */}
                <div className="space-y-2.5">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-400 dark:text-zinc-500 flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5 text-indigo-500" />
                    Provedor & Modelo Gemini
                  </span>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 block">
                        Provedor Preferido
                      </label>
                      <select
                        value={preferredProvider}
                        onChange={(e) => setPreferredProvider(e.target.value as PreferredProvider)}
                        className="w-full px-3 py-2 text-xs rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-zinc-800 dark:text-zinc-200 cursor-pointer font-medium"
                      >
                        <option value="gemini">Google Gemini (Padrão)</option>
                        <option value="groq" disabled={!groqApiKey.trim()}>
                          Groq {groqApiKey.trim() ? '✓' : '(sem chave)'}
                        </option>
                        <option value="openai" disabled={!openaiApiKey.trim()}>
                          OpenAI {openaiApiKey.trim() ? '✓' : '(sem chave)'}
                        </option>
                        <option value="deepseek" disabled={!deepseekApiKey.trim()}>
                          DeepSeek {deepseekApiKey.trim() ? '✓' : '(sem chave)'}
                        </option>
                        <option value="anthropic" disabled={!anthropicApiKey.trim()}>
                          Anthropic {anthropicApiKey.trim() ? '✓' : '(sem chave)'}
                        </option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 block">
                        Modelo Gemini
                      </label>
                      <select
                        value={selectedModel}
                        onChange={(e) => setSelectedModel(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-zinc-800 dark:text-zinc-200 cursor-pointer font-medium"
                      >
                        {models.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} ({m.badge})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                {/* Section: Response Length */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-400 dark:text-zinc-500 flex items-center gap-1.5">
                      <AlignLeft className="w-3.5 h-3.5 text-indigo-500" />
                      Extensão das Respostas
                    </span>
                    <span className="text-[10px] font-mono text-zinc-400">
                      {responseLength === 'curta'
                        ? 'Objetiva'
                        : responseLength === 'longa'
                          ? 'Detalhada'
                          : 'Equilibrada'}
                    </span>
                  </div>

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

                {/* Section: API Keys */}
                <div className="space-y-2.5">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-400 dark:text-zinc-500 flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-indigo-500" />
                    Chaves de API
                  </span>

                  <div className="bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200/80 dark:border-zinc-800 rounded-xl p-3.5 space-y-3">
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold text-zinc-600 dark:text-zinc-400 block">
                        Configurar Chave para:
                      </label>
                      <select
                        value={editingProvider}
                        onChange={(e) => setEditingProvider(e.target.value as PreferredProvider)}
                        className="w-full px-3 py-2 text-xs rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-zinc-800 dark:text-zinc-200 cursor-pointer font-medium"
                      >
                        {providers.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.tag}) {p.value.trim() ? '✓ Configurada' : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-zinc-200/70 dark:border-zinc-800">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-bold text-zinc-600 dark:text-zinc-400">
                          Chave {currentProvider.name}:
                        </label>
                        {currentProvider.value && (
                          <button
                            type="button"
                            onClick={() => currentProvider.setValue?.('')}
                            className="text-[10px] text-rose-500 hover:underline font-semibold cursor-pointer"
                          >
                            Limpar
                          </button>
                        )}
                      </div>
                      <div className="relative">
                        <input
                          type={showKey ? 'text' : 'password'}
                          value={currentProvider.value}
                          onChange={(e) => currentProvider.setValue?.(e.target.value)}
                          placeholder={currentProvider.placeholder}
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
                      <p className="text-[10px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                        {currentProvider.note}
                      </p>
                    </div>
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
                    </button>
                  </div>
                </div>
              </div>

              {/* Footnote */}
              <div className="px-5 py-3 border-t border-zinc-100 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/50 text-center">
                <p className="text-[10px] text-zinc-400 dark:text-zinc-500 font-medium">
                  As chaves pessoais ficam salvas apenas localmente neste dispositivo.
                </p>
              </div>
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  );
};
