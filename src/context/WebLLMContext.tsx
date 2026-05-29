import React, { createContext, useContext, useState, ReactNode, useCallback } from 'react';
import { gemma4E2BService } from '../services/gemma4E2B';
import { webLlmService } from '../services/webLlm';

interface WebLLMContextType {
  localModelStatus: 'not_installed' | 'downloading' | 'ready';
  downloadProgress: number;
  downloadText: string;
  isModalOpen: boolean;
  downloadAndInitGemma: () => Promise<void>;
  requireModel: (callback: () => void) => void;
  closeModal: () => void;
}

const WebLLMContext = createContext<WebLLMContextType | undefined>(undefined);

export const WebLLMProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [localModelStatus, setLocalModelStatus] = useState<'not_installed' | 'downloading' | 'ready'>('not_installed');
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloadText, setDownloadText] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);

  const downloadAndInitGemma = useCallback(async () => {
    setLocalModelStatus('downloading');
    setDownloadProgress(0);
    setDownloadText('Iniciando...');
    
    try {
      webLlmService.setInitProgressCallback((report) => {
        setDownloadProgress(Math.round(report.progress * 100));
        setDownloadText(report.text || 'Processando modelo...');
      });
      
      await gemma4E2BService.initializeEngine();
      setLocalModelStatus('ready');
      
      // Se tivermos uma ação pendente, executá-la
      if (pendingAction) {
        pendingAction();
        setPendingAction(null);
      }
      
      // Podemos fechar a modal quando pronto
      setIsModalOpen(false);
    } catch (err) {
      console.error("Gemma engine load failed:", err);
      setLocalModelStatus('not_installed');
    }
  }, [pendingAction]);

  const requireModel = useCallback((callback: () => void) => {
    if (localModelStatus === 'ready') {
      callback();
    } else {
      setPendingAction(() => callback);
      setIsModalOpen(true);
    }
  }, [localModelStatus]);

  const closeModal = useCallback(() => {
    setIsModalOpen(false);
    // Nós mantemos a ação pendente caso o download esteja acontecendo e termine depois?
    // Ou cancelamos a ação se ele fechar a modal e não estava baixando?
    if (localModelStatus !== 'downloading') {
      setPendingAction(null);
    }
  }, [localModelStatus]);

  return (
    <WebLLMContext.Provider
      value={{
        localModelStatus,
        downloadProgress,
        downloadText,
        isModalOpen,
        downloadAndInitGemma,
        requireModel,
        closeModal
      }}
    >
      {children}
    </WebLLMContext.Provider>
  );
};

export const useWebLLM = () => {
  const context = useContext(WebLLMContext);
  if (!context) {
    throw new Error('useWebLLM must be used within a WebLLMProvider');
  }
  return context;
};
