import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Download, X, Cpu, CheckCircle2 } from 'lucide-react';
import { useWebLLM } from '../context/WebLLMContext';

export const GemmaDownloadModal: React.FC = () => {
  const { isModalOpen, closeModal, downloadAndInitGemma, localModelStatus, downloadProgress, downloadText, downloadError, isHardwareCompatible } = useWebLLM();

  if (isHardwareCompatible === false) {
    return null;
  }

  return (
    <AnimatePresence>
      {isModalOpen && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.4 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/60 z-[100] pointer-events-auto backdrop-blur-sm"
            onClick={closeModal}
          />

          {/* Modal */}
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 pointer-events-none">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              transition={{ type: 'spring', damping: 25, stiffness: 350 }}
              className="w-full max-w-sm bg-surface border border-border-subtle shadow-2xl rounded-2xl flex flex-col overflow-hidden pointer-events-auto relative"
            >
              {/* Header */}
              <div className="flex items-center justify-between px-5 py-4 border-b border-border-subtle shrink-0">
                <div className="flex items-center gap-2 text-indigo-500">
                  <Cpu className="w-5 h-5" />
                  <span className="text-sm font-extrabold text-text-primary">Download Necessário</span>
                </div>
                <button
                  onClick={closeModal}
                  className="p-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg text-text-secondary transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Content */}
              <div className="p-5 space-y-4">
                <p className="text-xs text-text-secondary leading-relaxed">
                  Para utilizar este recurso, você precisa baixar o modelo de <b>Inteligência Artificial Local (Gemma 4 E2B)</b>.
                </p>
                <p className="text-[11px] text-text-tertiary">
                  O arquivo tem cerca de 2.6GB. O download ocorrerá em segundo plano e você poderá continuar usando o OdontoAdmin normalmente.
                </p>

                <div className="pt-2">
                  {localModelStatus === 'downloading' ? (
                    <div className="bg-zinc-50 dark:bg-zinc-900/50 p-4 rounded-xl border border-border-subtle space-y-3">
                      <div className="flex items-center justify-between text-xs text-text-secondary">
                        <span className="truncate max-w-[200px]">{downloadText || 'Baixando...'}</span>
                        <span className="font-bold">{Math.round(downloadProgress)}%</span>
                      </div>
                      <div className="w-full h-1.5 bg-zinc-200 dark:bg-zinc-800 rounded-full overflow-hidden">
                        <div 
                          className="h-full bg-indigo-500 transition-all duration-300" 
                          style={{ width: `${downloadProgress}%` }}
                        />
                      </div>
                      <p className="text-[10px] text-center text-text-tertiary">
                        Você pode fechar esta janela. O progresso continuará no topo da tela.
                      </p>
                    </div>
                  ) : localModelStatus === 'ready' ? (
                    <div className="flex flex-col items-center justify-center p-4 text-emerald-600 gap-2">
                      <CheckCircle2 className="w-8 h-8" />
                      <span className="text-sm font-bold">Download Concluído!</span>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {downloadError && (
                        <div className="bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-400 p-3 rounded-xl text-xs flex gap-2 items-start border border-red-100 dark:border-red-500/20">
                          <X className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>{downloadError}</span>
                        </div>
                      )}
                      <button
                        onClick={downloadAndInitGemma}
                        className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 transition-all text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 shadow-sm"
                      >
                        <Download className="w-4 h-4" />
                        Baixar Modelo Local (2.6GB)
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  );
};
