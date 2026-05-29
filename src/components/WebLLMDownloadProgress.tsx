import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Cpu, CheckCircle2 } from 'lucide-react';
import { useWebLLM } from '../context/WebLLMContext';

export const WebLLMDownloadProgress: React.FC = () => {
  const { localModelStatus, downloadProgress, downloadText, requireModel, isHardwareCompatible } = useWebLLM();
  const [showCheck, setShowCheck] = useState(false);

  useEffect(() => {
    if (localModelStatus === 'ready') {
      setShowCheck(true);
      const timer = setTimeout(() => setShowCheck(false), 5000); // Hide check after 5 seconds
      return () => clearTimeout(timer);
    }
  }, [localModelStatus]);

  if (isHardwareCompatible === false) {
    return null;
  }

  if (localModelStatus !== 'downloading' && !showCheck) {
    return null;
  }

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, x: 20 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: 20 }}
        className="flex items-center gap-3 bg-surface border border-border-subtle shadow-sm px-3 py-1.5 rounded-full mr-2 hidden sm:flex cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
        onClick={() => {
          if (localModelStatus === 'downloading') {
            // Se clicar na barra de progresso, abre a modal de novo pra ver detalhes
            requireModel(() => {});
          }
        }}
      >
        {localModelStatus === 'downloading' ? (
          <>
            <Cpu className="w-4 h-4 text-indigo-500 animate-pulse shrink-0" />
            <div className="flex flex-col w-32">
              <div className="flex items-center justify-between text-[9px] text-text-secondary font-medium mb-0.5">
                <span className="truncate flex-1 max-w-[80px]">{downloadText || 'Baixando IA...'}</span>
                <span>{Math.round(downloadProgress)}%</span>
              </div>
              <div className="w-full h-1 bg-zinc-200 dark:bg-zinc-800 rounded-full overflow-hidden">
                <div 
                  className="h-full bg-indigo-500 transition-all duration-300" 
                  style={{ width: `${downloadProgress}%` }}
                />
              </div>
            </div>
          </>
        ) : (
          <>
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
            <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold pr-1">IA Pronta!</span>
          </>
        )}
      </motion.div>
    </AnimatePresence>
  );
};
