import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Settings, BrainCircuit, Sparkles, Key, Cpu, Download, ExternalLink, Folder } from 'lucide-react';

interface AIModel {
  id: string;
  name: string;
  fullName: string;
  description: string;
}

interface AIAssistantSettingsProps {
  isOpen: boolean;
  onClose: () => void;
  selectedModel: string;
  setSelectedModel: (model: string) => void;
  customApiKey?: string;
  setCustomApiKey?: (key: string) => void;
  isHybridMode?: boolean;
  setIsHybridMode?: (enabled: boolean) => void;
  localModelStatus?: string;
  downloadProgress?: number;
  downloadText?: string;
  downloadAndInitGemma?: () => void;
  isDriveConnected?: boolean;
  setIsDriveConnected?: (connected: boolean) => void;
  driveLink?: string;
  setDriveLink?: (link: string) => void;
  actionPermission: 'ask' | 'direct';
  setActionPermission: (perm: 'ask' | 'direct') => void;
  models: AIModel[];
}

export const AIAssistantSettings: React.FC<AIAssistantSettingsProps> = ({
  isOpen,
  onClose,
  selectedModel,
  setSelectedModel,
  customApiKey,
  setCustomApiKey,
  isHybridMode,
  setIsHybridMode,
  localModelStatus,
  downloadProgress,
  downloadText,
  downloadAndInitGemma,
  isDriveConnected,
  setIsDriveConnected,
  driveLink,
  setDriveLink,
  actionPermission,
  setActionPermission,
  models
}) => {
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
                  className="p-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg text-zinc-400 hover:text-zinc-600 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Content */}
              <div className="p-5 space-y-5 overflow-y-auto max-h-[70vh] hide-scrollbar">
                
                {/* Section: Gemini API Key */}
                <div className="space-y-2">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-400 dark:text-zinc-500 flex items-center gap-1.5">
                    <Key className="w-3.5 h-3.5 text-indigo-400" />
                    Chave de API do Gemini (Opcional)
                  </span>
                  <div className="space-y-1">
                    <div className="flex gap-2">
                      <input
                        type="password"
                        value={customApiKey || ''}
                        onChange={(e) => setCustomApiKey?.(e.target.value)}
                        placeholder="Cole sua chave API do Gemini..."
                        className="flex-1 min-w-0 px-3 py-1.5 text-xs rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 focus:outline-none focus:ring-1 focus:ring-indigo-500 text-zinc-800 dark:text-zinc-200"
                      />
                      <a
                        href="https://aistudio.google.com/app/apikey"
                        target="_blank"
                        rel="noreferrer"
                        className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 border border-indigo-200/50 dark:border-indigo-900/30 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shrink-0 select-none active:scale-95 cursor-pointer decoration-none"
                        title="Pegar uma Chave de API nova"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Obter Chave
                      </a>
                    </div>
                    <p className="text-[9px] text-zinc-400 dark:text-zinc-500">
                      Adicione uma chave própria para contornar limites globais de requisições.
                    </p>
                  </div>
                </div>

                {/* Section: Local AI (Gemma) */}
                <div className="space-y-2.5">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-400 dark:text-zinc-500 flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5 text-indigo-400" />
                    Utilizar IA Local (Gemma-2-2B)
                  </span>
                  
                  <div className="bg-zinc-50/50 dark:bg-zinc-950/20 border border-zinc-200/60 dark:border-zinc-800 rounded-xl p-3 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex-1 pr-3">
                        <p className="text-xs font-bold text-zinc-800 dark:text-zinc-200">Modo Híbrido / Local</p>
                        <p className="text-[10px] text-zinc-400 dark:text-zinc-500 leading-tight">Executa o processamento diretamente no seu navegador, 100% offline e seguro.</p>
                      </div>
                      <button
                        onClick={() => setIsHybridMode?.(!isHybridMode)}
                        className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                          isHybridMode ? 'bg-indigo-600' : 'bg-zinc-200 dark:bg-zinc-800'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                            isHybridMode ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Download interface */}
                    <div className="border-t border-zinc-100 dark:border-zinc-800/80 pt-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400">
                          Status da IA Local:
                        </span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-300">
                          {localModelStatus === 'ready' ? 'Ativo / Pronto' : 
                           localModelStatus === 'downloading' ? 'Baixando...' : 
                           localModelStatus === 'not_installed' ? 'Erro WebGPU' : 
                           'Não Instalado'}
                        </span>
                      </div>

                      {downloadProgress !== undefined && downloadProgress > 0 && downloadProgress < 100 && (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[10px] text-zinc-400">
                            <span className="truncate max-w-[150px]">{downloadText || 'Baixando...'}</span>
                            <span className="font-bold">{Math.round(downloadProgress)}%</span>
                          </div>
                          <div className="w-full h-1.5 bg-zinc-200 dark:bg-zinc-800 rounded-full overflow-hidden">
                            <div 
                              className="h-full bg-indigo-500 transition-all duration-300" 
                              style={{ width: `${downloadProgress}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {localModelStatus !== 'ready' && (
                        <button
                          onClick={downloadAndInitGemma}
                          disabled={localModelStatus === 'downloading'}
                          className="w-full py-1.5 bg-indigo-50 hover:bg-indigo-100/60 transition-all border border-indigo-200/50 dark:bg-indigo-950/20 dark:hover:bg-indigo-900/10 dark:border-indigo-900/30 text-indigo-650 dark:text-indigo-400 rounded-lg text-[10px] font-extrabold flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer"
                        >
                          <Download className="w-3 h-3" />
                          {localModelStatus === 'downloading' ? 'Baixando Gemma...' : 'Baixar e Ativar Gemma Local (2.6GB)'}
                        </button>
                      )}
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
                          className="w-full px-3 py-1.5 text-xs rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 focus:outline-none focus:ring-1 focus:ring-indigo-500 text-zinc-800 dark:text-zinc-200"
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* Section 1: Clinical Model */}
                <div className="space-y-2">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-400 dark:text-zinc-500">
                    Modelo de Inteligência
                  </span>
                  <div className="space-y-1.5">
                    {models.map((model) => {
                      const isSelected = selectedModel === model.id;
                      return (
                        <button
                          key={model.id}
                          onClick={() => setSelectedModel(model.id)}
                          className={`w-full text-left p-3 rounded-xl border transition-all flex items-start gap-3 cursor-pointer ${
                            isSelected
                              ? 'bg-indigo-50/40 dark:bg-indigo-500/5 border-indigo-500/80 shadow-sm'
                              : 'bg-zinc-50/50 dark:bg-zinc-950/20 border-zinc-200/60 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800/40'
                          }`}
                        >
                          <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                            isSelected
                              ? 'bg-indigo-600 text-white'
                              : 'bg-zinc-200/65 dark:bg-zinc-800 text-zinc-500'
                          }`}>
                            <BrainCircuit className="w-3.5 h-3.5" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className={`text-xs font-bold leading-none mt-1 ${
                              isSelected ? 'text-indigo-600 dark:text-indigo-400' : 'text-zinc-800 dark:text-zinc-200'
                            }`}>
                              {model.fullName}
                            </p>
                          </div>
                        </button>
                      );
                    })}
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
