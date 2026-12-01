import React, { createContext, useContext, useState, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { waitForPrintResources } from '../utils/printUtils';

export interface PrintJob {
  content: React.ReactNode;
  orientation?: 'portrait' | 'landscape';
  marginMm?: number;
  documentTitle?: string;
  onAfterPrint?: () => void;
}

interface PrintContextType {
  printDocument: (job: PrintJob) => Promise<void>;
  isPrinting: boolean;
}

const PrintContext = createContext<PrintContextType | undefined>(undefined);

export const PrintProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeJob, setActiveJob] = useState<PrintJob | null>(null);
  const [isPrinting, setIsPrinting] = useState(false);
  const portalRef = useRef<HTMLDivElement | null>(null);
  const isPrintingRef = useRef(false);

  const printDocument = useCallback(async (job: PrintJob) => {
    if (isPrintingRef.current) return;
    isPrintingRef.current = true;
    setIsPrinting(true);
    setActiveJob(job);

    const orientation = job.orientation || 'portrait';
    const marginMm = job.marginMm ?? (orientation === 'landscape' ? 10 : 12);

    const wasDarkMode = document.documentElement.classList.contains('dark');
    if (wasDarkMode) {
      document.documentElement.classList.remove('dark');
    }

    const previousTitle = document.title;
    if (job.documentTitle) {
      document.title = job.documentTitle;
    }

    const existingStyle = document.getElementById('odonto-dynamic-page-style');
    if (existingStyle) existingStyle.remove();

    const styleEl = document.createElement('style');
    styleEl.id = 'odonto-dynamic-page-style';
    styleEl.textContent = `
      @page {
        size: A4 ${orientation} !important;
        margin: ${marginMm}mm !important;
      }
    `;
    document.head.appendChild(styleEl);
    document.body.classList.add('is-portal-printing');

    // Wait two animation frames so React flushes the portal DOM
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    );
    await waitForPrintResources(portalRef.current);

    let cleanedUp = false;
    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      window.removeEventListener('afterprint', cleanup);
      document.body.classList.remove('is-portal-printing');
      const dynStyle = document.getElementById('odonto-dynamic-page-style');
      if (dynStyle) dynStyle.remove();
      if (wasDarkMode) {
        document.documentElement.classList.add('dark');
      }
      if (job.documentTitle) {
        document.title = previousTitle;
      }
      setActiveJob(null);
      setIsPrinting(false);
      isPrintingRef.current = false;
      job.onAfterPrint?.();
    };

    window.addEventListener('afterprint', cleanup, { once: true });

    try {
      window.print();
    } finally {
      // Fallback cleanup in environments where afterprint does not fire reliably
      setTimeout(cleanup, 600);
    }
  }, []);

  return (
    <PrintContext.Provider value={{ printDocument, isPrinting }}>
      {children}
      {typeof document !== 'undefined' &&
        createPortal(
          <div id="odonto-print-portal" ref={portalRef}>
            {activeJob?.content}
          </div>,
          document.body
        )}
    </PrintContext.Provider>
  );
};

export function usePrint(): PrintContextType {
  const ctx = useContext(PrintContext);
  if (!ctx) {
    throw new Error('usePrint must be used inside a PrintProvider');
  }
  return ctx;
}
