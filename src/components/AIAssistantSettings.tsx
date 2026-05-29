import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Settings, BrainCircuit, Sparkles, Cpu, Download, ExternalLink, Folder, Globe } from 'lucide-react';
import { useWebLLM } from '../context/WebLLMContext';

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
  groqApiKey?: string;
  setGroqApiKey?: (key: string) => void;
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
  setGroqApiKey
}) => {
  const { localModelStatus, downloadProgress, downloadText, downloadAndInitGemma, isHardwareCompatible, hardwareReason } = useWebLLM();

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
                
                {/* Section: Local AI (Gemma 4 E2B) */}
                <div className="space-y-2.5">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-400 dark:text-zinc-500 flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5 text-indigo-400" />
                    Inteligência Artificial Local (Gemma 4 E2B)
                  </span>
                  
                  {isHardwareCompatible === false ? (
                    <div className="bg-amber-50/50 dark:bg-amber-950/10 border border-amber-200 dark:border-amber-900/45 rounded-xl p-3 space-y-2.5 text-amber-900 dark:text-amber-200">
                      <div className="flex items-start gap-2">
                        <span className="text-sm shrink-0">⚠️</span>
                        <div>
                          <p className="text-xs font-bold font-sans">IA Gemma Local Indisponível</p>
                          <p className="text-[9.5px] font-mono leading-tight text-amber-700/90 dark:text-amber-300/85 mt-1 bg-amber-100/30 dark:bg-amber-950/20 px-1.5 py-1 rounded-md border border-amber-200/40">
                            {hardwareReason || "Seu navegador ou dispositivo não possui suporte ativo à tecnologia WebGPU de aceleração gráfica."}
                          </p>
                        </div>
                      </div>

                      <div className="text-[10px] leading-relaxed text-zinc-550 dark:text-zinc-400 space-y-1.5 pt-1.5 border-t border-amber-200/30 dark:border-amber-900/20">
                        <p>
                          <strong className="text-zinc-800 dark:text-zinc-200">Por que não é possível usar?</strong><br />
                          O Gemma Local executa as operações diretamente sobre o processador gráfico (GPU) do seu aparelho usando a recente API <strong className="text-zinc-700 dark:text-zinc-300">WebGPU</strong>. Navegadores antigos ou sem aceleração de hardware ativada (e navegadores como Firefox e Safari legacy) não suportam essa tecnologia.
                        </p>
                        <p>
                          <strong className="text-zinc-800 dark:text-zinc-200">Como tentar ativar?</strong><br />
                          Utilize o <strong className="text-zinc-700 dark:text-zinc-300">Google Chrome</strong> ou <strong className="text-zinc-700 dark:text-zinc-300">Microsoft Edge</strong> atualizados, garanta que a <i>aceleração de hardware</i> está ligada nas configurações de sistema do navegador, ou ative os recursos experimentais em <code className="bg-zinc-100 dark:bg-zinc-800 text-[9px] px-1 rounded">chrome://flags</code> pesquisando por WebGPU.
                        </p>
                        <p className="pt-1 text-emerald-650 dark:text-emerald-400 font-bold bg-emerald-50/20 dark:bg-emerald-950/10 px-2 py-1 rounded border border-emerald-500/10">
                          ✓ Nenhum recurso será perdido! Como contingência, o OdontoAdmin já redirecionou automaticamente todas as análises para a Nuvem de alta performance (via Groq/Gemini).
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="bg-zinc-50/50 dark:bg-zinc-950/20 border border-zinc-200/60 dark:border-zinc-800 rounded-xl p-3 space-y-3">
                      <div className="flex-1">
                        <p className="text-xs font-bold text-zinc-800 dark:text-zinc-200">Gemma-4-E2B-it (Local)</p>
                        <p className="text-[10px] text-zinc-400 dark:text-zinc-500 leading-tight mt-1">
                          Toda a IA do OdontoAdmin está configurada para rodar exclusivamente no seu dispositivo via WebGPU, garantindo total privacidade e processamento offline.
                        </p>
                      </div>

                      {/* Download interface */}
                      <div className="border-t border-zinc-100 dark:border-zinc-800/80 pt-2.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400">
                            Status do Motor Local:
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
                  )}
                </div>

                {/* Section: Cloud AI Routing */}
                <div className="space-y-2.5">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-400 dark:text-zinc-500 flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-indigo-400" />
                    Chaves de API & Roteamento (Nuvem)
                  </span>
                  
                  <div className="bg-zinc-50/50 dark:bg-zinc-950/20 border border-zinc-200/60 dark:border-zinc-800 rounded-xl p-3 space-y-4">
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400 block flex items-center justify-between">
                        <span>Google Gemini API Key:</span>
                        <span className="text-[8px] bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 px-1.5 rounded uppercase font-extrabold font-sans">Apenas Imagens</span>
                      </label>
                      <input
                        type="password"
                        value={customApiKey || ''}
                        onChange={(e) => setCustomApiKey?.(e.target.value)}
                        placeholder="AIzaSy..."
                        className="w-full px-3 py-1.5 text-xs rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-955 focus:outline-none focus:ring-1 focus:ring-indigo-500 text-zinc-800 dark:text-zinc-200"
                      />
                    </div>
                    
                    <div className="space-y-1.5 pt-2 border-t border-zinc-100 dark:border-zinc-800/80">
                      <label className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400 block flex items-center justify-between">
                        <span>Groq API Key:</span>
                        <span className="text-[8px] bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 px-1.5 rounded uppercase font-extrabold font-sans">Ativo para Texto & Áudio</span>
                      </label>
                      <input
                        type="password"
                        value={groqApiKey || ''}
                        onChange={e => setGroqApiKey?.(e.target.value)}
                        placeholder="Chave integrada ativa (vazio)"
                        className="w-full px-3 py-1.5 text-xs rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-955 focus:outline-none focus:ring-1 focus:ring-indigo-500 text-zinc-800 dark:text-zinc-200"
                      />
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
