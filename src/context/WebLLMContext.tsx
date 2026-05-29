import React, { createContext, useContext, useState, ReactNode, useCallback, useRef, useEffect } from 'react';
import { webLlmService } from '../services/webLlm';

interface WebLLMContextType {
  localModelStatus: 'not_installed' | 'downloading' | 'ready';
  downloadProgress: number;
  downloadText: string;
  downloadError: string | null;
  isModalOpen: boolean;
  downloadAndInitGemma: () => Promise<void>;
  requireModel: (callback: () => void) => void;
  closeModal: () => void;
  isHardwareCompatible: boolean | null;
  hardwareReason: string | null;
}

const WebLLMContext = createContext<WebLLMContextType | undefined>(undefined);

export const WebLLMProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [localModelStatus, setLocalModelStatus] = useState<'not_installed' | 'downloading' | 'ready'>(
    () => webLlmService.isReady() ? 'ready' : 'not_installed'
  );
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloadText, setDownloadText] = useState('');
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isHardwareCompatible, setIsHardwareCompatible] = useState<boolean | null>(null);
  const [hardwareReason, setHardwareReason] = useState<string | null>(null);
  const pendingActionRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const checkCompat = async () => {
      const hw = await webLlmService.checkHardwareCompatibility();
      setIsHardwareCompatible(hw.compatible);
      setHardwareReason(hw.reason || null);
    };
    checkCompat();
  }, []);

  const downloadAndInitGemma = useCallback(async () => {
    if (localModelStatus === 'downloading') return; // Prevent double-click
    setLocalModelStatus('downloading');
    setDownloadProgress(0);
    setDownloadText('Iniciando...');
    setDownloadError(null);
    
    try {
      webLlmService.setInitProgressCallback((report) => {
        setDownloadProgress(Math.round(report.progress * 100));
        setDownloadText(report.text || 'Processando modelo...');
      });
      
      await webLlmService.initializeEngine();
      setLocalModelStatus('ready');
      setIsModalOpen(false);
      
      // Execute pending action if any
      if (pendingActionRef.current) {
        const action = pendingActionRef.current;
        pendingActionRef.current = null;
        action();
      }
    } catch (err: any) {
      console.error("Gemma engine load failed:", err);
      setLocalModelStatus('not_installed');
      setDownloadError(err.message || "Erro desconhecido ao carregar modelo.");
    }
  }, [localModelStatus]);

  const requireModel = useCallback(async (callback: () => void) => {
    const hw = await webLlmService.checkHardwareCompatibility();
    if (!hw.compatible) {
      // Hardware doesn't support WebGPU, so the service will fallback to cloud API
      callback();
      return;
    }

    if (webLlmService.isReady()) {
      callback();
    } else {
      pendingActionRef.current = callback;
      setIsModalOpen(true);
    }
  }, []);

  const closeModal = useCallback(() => {
    setIsModalOpen(false);
    if (localModelStatus !== 'downloading') {
      pendingActionRef.current = null;
    }
  }, [localModelStatus]);

  return (
    <WebLLMContext.Provider
      value={{
        localModelStatus,
        downloadProgress,
        downloadText,
        downloadError,
        isModalOpen,
        downloadAndInitGemma,
        requireModel,
        closeModal,
        isHardwareCompatible,
        hardwareReason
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
