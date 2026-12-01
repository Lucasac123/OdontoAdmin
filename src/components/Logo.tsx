import React from 'react';
import { useTheme } from '../context/ThemeContext';

export const Logo: React.FC<{ className?: string; iconOnly?: boolean }> = ({ className = '', iconOnly = false }) => {
  const isVertical = className.includes('flex-col');
  const { customLogo } = useTheme();

  return (
    <div className={`flex items-center ${iconOnly ? '' : 'gap-2.5'} ${className}`}>
      <div className="w-9 h-9 rounded-xl bg-surface-raised border border-border-subtle flex items-center justify-center overflow-hidden shrink-0">
        <img
          src={customLogo || '/icon-192.png'}
          alt="OdontoAdmin"
          className="w-full h-full object-cover"
        />
      </div>
      {!iconOnly && (
        <div className={`flex flex-col ${isVertical ? 'items-center' : ''}`}>
          <span className={`${isVertical ? 'text-2xl' : 'text-lg'} font-display font-semibold tracking-tight text-text-primary leading-tight`}>
            Odonto<span className="text-accent">Admin</span>
          </span>
          <span className="text-xs font-normal text-text-muted leading-tight">
            Gestão clínica
          </span>
        </div>
      )}
    </div>
  );
};
