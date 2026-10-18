import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Settings, Sparkles, Folder, Globe, AlignLeft } from 'lucide-react';

interface AIModel {
  id: string;
  name: string;
  fullName: string;
  description: string;
}

export type ResponseLength = 'curta' | 'media' | 'longa';

interface AIAssistantSettingsProps {
  isOpen: boolean;
  onClose: () => void;
  selectedModel: string;
  setSelectedModel: (model: string) => void;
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
  useGroqForText?: boolean;
  setUseGroqForText?: (enabled: boolean) => void;
  isHybridMode?: boolean;
  setIsHybridMode?: (enabled: boolean) => void;
  isDriveConnected?: boolean;
  setIsDriveConnected?: (connected: boolean) => void;
  driveLink?: string;
  setDriveLink?: (link: string) => void;
  driveMode?: 'both' | 'custom_only';
  setDriveMode?: (mode: 'both' | 'custom_only') => void;
  actionPermission: 'ask' | 'direct';
  setActionPermission: (perm: 'ask' | 'direct') => void;
  models: AIModel[];
}

export const AIAssistantSettings: React.FC<AIAssistantSettingsProps> = ({
  isOpen,
  onClose,
  responseLength = 'media',
  setResponseLength,
  isDriveConnected,
  setIsDriveConnected,
  driveLink,
  setDriveLink,
  driveMode,
  setDriveMode,
  actionPermission,
  setActionPermission,
  customApiKey,
  setCustomApiKey,
  groqApiKey,
  setGroqApiKey,
  openaiApiKey,
  setOpenaiApiKey,
  anthropicApiKey,
  setAnthropicApiKey,
  deepseekApiKey,
  setDeepseekApiKey
}) => {
  const [selectedProvider, setSelectedProvider] = useState<'gemini' | 'groq' | 'openai' | 'deepseek' | 'anthropic'>('gemini');

  const providers = [
    {
      id: 'gemini' as const,
      name: 'Google Gemini',
      tag: 'Integrado',
      placeholder: 'AIzaSy... (Opcional - servidor já ativo)',
      value: customApiKey || '',
      setValue: setCustomApiKey,
      note: 'O Gemini já funciona diretamente pelo servidor. Chave opcional apenas para cotas próprias.'
    },
    {
      id: 'groq' as const,
      name: 'Groq Cloud',
      tag: 'Ultra-rápido',
      placeholder: 'gsk_...',
      value: groqApiKey || '',
      setValue: setGroqApiKey,
      note: 'Acelera fluxos de texto com Llama 3 e Mixtral em altíssima velocidade.'
    },
    {
      id: 'openai' as const,
      name: 'OpenAI (ChatGPT)',
      tag: 'GPT-4o',
      placeholder: 'sk-...',
      value: openaiApiKey || '',
      setValue: setOpenaiApiKey,
      note: 'Roteia consultas de texto pelos modelos GPT da OpenAI.'
    },
    {
      id: 'deepseek' as const,
      name: 'DeepSeek',
      tag: 'Raciocínio',
      placeholder: 'sk-...',
      value: deepseekApiKey || '',
      setValue: setDeepseekApiKey,
      note: 'Roteamento via modelos DeepSeek Chat e Raciocínio.'
    },
    {
      id: 'anthropic' as const,
      name: 'Anthropic (Claude)',
      tag: 'Claude 3.5',
      placeholder: 'sk-ant-...',
      value: anthropicApiKey || '',
      setValue: setAnthropicApiKey,
      note: 'Roteamento de mensagens via Claude 3.5 Sonnet / Haiku.'
    }
  ];

  const currentProvider = providers.find(p => p.id === selectedProvider) || providers[0];

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.4 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/60 z-50 pointer-events-auto backdrop-blur-sm"
            onClick={onClose}
          />

          {/* Centered Minimalist Dialog */}
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 pointer-events-none">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              transition={{ type: 'spring', damping: 25, stiffness: 350 }}
              className="w-full max-w-sm bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-2xl rounded-2xl flex flex-col overflow-hidden pointer-events-auto"
            >
              {/* Header */}
              <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-100 dark:border-zinc-800 shrink-0">
                <div className="flex items-center gap-2">
                  <Settings className="w-4 h-4 text-indigo-500 animate-[spin_10s_linear_infinite]" />
                  <span className="text-sm font-extrabold text-zinc-900 dark:text-zinc-150">Ajustes da IA</span>
                </div>
                <button
                  onClick={onClose}
                  className="p-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg text-zinc-400 hover:text-zinc-600 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-5 overflow-y-auto max-h-[70vh] hide-scrollbar">

                {/* Status Notice: Plug-and-play autonomous IA */}
                <div className="p-3 bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-800/60 rounded-xl flex items-start gap-2.5">
                  <div className="w-2 h-2 rounded-full bg-emerald-500 mt-1 shrink-0" />
                  <div className="space-y-0.5 text-left">
                    <p className="text-xs font-semibold text-emerald-950 dark:text-emerald-200">
                      Assistente Pronto & Autônomo
                    </p>
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-300 leading-relaxed">
                      O OdontoAdmin conecta o Gemini diretamente pelo servidor com alternância de modelo inteligente. Nenhuma chave é obrigatória para usar.
                    </p>
                  </div>
                </div>

                {/* Section: Response Length (Curta, Média, Longa) */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-400 dark:text-zinc-500 flex items-center gap-1.5">
                      <AlignLeft className="w-3.5 h-3.5 text-indigo-400" />
                      Extensão das Respostas
                    </span>
                    <span className="text-[10px] font-mono text-zinc-400">
                      {responseLength === 'curta' ? 'Objetiva' : responseLength === 'longa' ? 'Detalhada' : 'Padrão'}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 p-1 bg-zinc-100 dark:bg-zinc-950/60 rounded-xl border border-zinc-200/60 dark:border-zinc-800">
                    {(['curta', 'media', 'longa'] as const).map((len) => {
                      const isSelected = (responseLength || 'media') === len;
                      const labels: Record<string, { title: string; desc: string }> = {
                        curta: { title: 'Curta', desc: 'Direta e sucinta' },
                        media: { title: 'Média', desc: 'Equilibrada' },
                        longa: { title: 'Longa', desc: 'Aprofundada' }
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
                          <span className="text-[9px] opacity-75 block mt-0.5 truncate">{labels[len].desc}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Section: Cloud AI Routing with Single Input & Dropdown */}
                <div className="space-y-2.5">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-400 dark:text-zinc-500 flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-indigo-400" />
                    Chave de API (Opcional)
                  </span>
                  
                  <div className="bg-zinc-50/50 dark:bg-zinc-950/20 border border-zinc-200/60 dark:border-zinc-800 rounded-xl p-3 space-y-3">
                    {/* Provider Selector Dropdown */}
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400 block">
                        Selecionar Provedor:
                      </label>
                      <select
                        value={selectedProvider}
                        onChange={(e) => setSelectedProvider(e.target.value as any)}
                        className="w-full px-3 py-2 text-xs rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 focus:outline-none focus:ring-1 focus:ring-indigo-500 text-zinc-800 dark:text-zinc-200 cursor-pointer font-medium"
                      >
                        {providers.map(p => (
                          <option key={p.id} value={p.id}>
                            {p.name} {p.value ? '✓ (Chave configurada)' : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Single Input Box for the Selected Provider */}
                    <div className="space-y-1.5 pt-1 border-t border-zinc-100 dark:border-zinc-800/80">
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400">
                          Chave do {currentProvider.name}:
                        </label>
                        {currentProvider.value && (
                          <button
                            type="button"
                            onClick={() => currentProvider.setValue?.('')}
                            className="text-[9px] text-red-500 hover:underline cursor-pointer"
                          >
                            Limpar chave
                          </button>
                        )}
                      </div>
                      <input
                        type="password"
                        value={currentProvider.value}
                        onChange={(e) => currentProvider.setValue?.(e.target.value)}
                        placeholder={currentProvider.placeholder}
                        className="w-full px-3 py-1.5 text-xs rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-955 focus:outline-none focus:ring-1 focus:ring-indigo-500 text-zinc-800 dark:text-zinc-200 font-mono"
                      />
                      <p className="text-[10px] text-zinc-400 dark:text-zinc-500 leading-tight">
                        {currentProvider.note}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Section: Google Drive Virtual Library */}
                <div className="space-y-2.5">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-400 dark:text-zinc-500 flex items-center gap-1.5">
                    <Folder className="w-3.5 h-3.5 text-indigo-400" />
                    Biblioteca Virtual (Google Drive)
                  </span>
                  
                  <div className="bg-zinc-50/50 dark:bg-zinc-950/20 border border-zinc-200/60 dark:border-zinc-800 rounded-xl p-3 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex-1 pr-3">
                        <p className="text-xs font-bold text-zinc-800 dark:text-zinc-200">Sincronizar Acervo</p>
                        <p className="text-[10px] text-zinc-400 dark:text-zinc-500 leading-tight">Alimenta as respostas com os PDFs científicos, artigos e guidelines desta pasta.</p>
                      </div>
                      <button
                        onClick={() => setIsDriveConnected?.(!isDriveConnected)}
                        className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                          isDriveConnected ? 'bg-indigo-600' : 'bg-zinc-200 dark:bg-zinc-800'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                            isDriveConnected ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {isDriveConnected && (
                      <div className="border-t border-zinc-100 dark:border-zinc-800/80 pt-2.5 space-y-1.5">
                        <label className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400 block">Link da Pasta Compartilhada:</label>
                        <input
                          type="text"
                          value={driveLink || ''}
                          onChange={(e) => setDriveLink?.(e.target.value)}
                          placeholder="Cole o link de compartilhamento da pasta..."
                          className="w-full px-3 py-1.5 text-xs rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-955 focus:outline-none focus:ring-1 focus:ring-indigo-500 text-zinc-800 dark:text-zinc-200"
                        />
                        {driveLink && driveLink !== 'https://drive.google.com/drive/folders/1lH29GkJ8SEX8MSE93KqektbeOAdyGRJK?usp=drive_link' && (
                          <div className="space-y-1 pt-1.5">
                            <span className="text-[9px] font-bold text-zinc-500 dark:text-zinc-400 block">Escopo de Referência da IA:</span>
                            <div className="grid grid-cols-2 gap-1.5">
                              <button
                                onClick={() => setDriveMode?.('both')}
                                className={`px-2 py-1 border rounded-lg text-[9px] font-bold transition-all text-center cursor-pointer ${
                                  driveMode === 'both'
                                    ? 'bg-indigo-50/50 border-indigo-500 text-indigo-600 dark:bg-indigo-500/10 dark:border-indigo-500/40 dark:text-indigo-400'
                                    : 'border-zinc-200 text-zinc-500 dark:border-zinc-850 hover:bg-zinc-50 dark:hover:bg-zinc-800 dark:text-zinc-400'
                                }`}
                              >
                                Biblioteca + Meu Drive
                              </button>
                              <button
                                onClick={() => setDriveMode?.('custom_only')}
                                className={`px-2 py-1 border rounded-lg text-[9px] font-bold transition-all text-center cursor-pointer ${
                                  driveMode === 'custom_only'
                                    ? 'bg-indigo-50/50 border-indigo-500 text-indigo-600 dark:bg-indigo-500/10 dark:border-indigo-500/40 dark:text-indigo-400'
                                    : 'border-zinc-200 text-zinc-500 dark:border-zinc-850 hover:bg-zinc-50 dark:hover:bg-zinc-800 dark:text-zinc-400'
                                }`}
                              >
                                Apenas Meu Drive
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Section 2: Clinical Auto-Generation */}
                <div className="space-y-2">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-400 dark:text-zinc-500">
                    Automação de Prontuários
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => setActionPermission('ask')}
                      className={`p-3 text-center border rounded-xl transition-all cursor-pointer ${
                        actionPermission === 'ask'
                          ? 'bg-indigo-50/40 dark:bg-indigo-500/5 border-indigo-500 text-indigo-600 dark:text-indigo-400 shadow-sm font-bold'
                          : 'bg-zinc-50/50 dark:bg-zinc-950/20 border-zinc-200/60 dark:border-zinc-800 text-zinc-500 hover:bg-zinc-50'
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5 mx-auto mb-1 text-indigo-400" />
                      <span className="text-[11px] block font-bold">Confirmar ações</span>
                    </button>

                    <button
                      onClick={() => setActionPermission('direct')}
                      className={`p-3 text-center border rounded-xl transition-all cursor-pointer ${
                        actionPermission === 'direct'
                          ? 'bg-indigo-50/40 dark:bg-indigo-500/5 border-indigo-500 text-indigo-600 dark:text-indigo-400 shadow-sm font-bold'
                          : 'bg-zinc-50/50 dark:bg-zinc-950/20 border-zinc-200/60 dark:border-zinc-800 text-zinc-500 hover:bg-zinc-50'
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5 mx-auto mb-1 text-zinc-400" />
                      <span className="text-[11px] block font-bold">Agir Direto</span>
                    </button>
                  </div>
                </div>

              </div>

              {/* Minimalist Footnote */}
              <div className="px-5 py-3 border-t border-zinc-100 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-950/30 text-center">
                <p className="text-[9px] text-zinc-400 dark:text-zinc-500 font-medium">
                  Prontuários e fichas são atualizados com consentimento clínico.
                </p>
              </div>
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  );
};
