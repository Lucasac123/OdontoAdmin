import React from 'react';
import { Loader2 } from 'lucide-react';
import { Logo } from './Logo';

export const LoadingScreen = () => {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-bg px-4">
      <div className="flex flex-col items-center gap-4">
        <Logo className="flex-col !gap-3" />
        <div className="flex items-center gap-2 text-xs text-text-muted">
          <Loader2 className="w-4 h-4 animate-spin text-accent" strokeWidth={1.5} />
          <span>Carregando ambiente clínico</span>
        </div>
      </div>
    </div>
  );
};
