import React from 'react';
import { useTheme } from '../context/ThemeContext';

export const Logo: React.FC<{ className?: string; iconOnly?: boolean }> = ({
  className = '',
  iconOnly = false,
}) => {
  const isVertical = className.includes('flex-col');
  const { customLogo, customLogoDark, resolvedTheme, brandAppName } = useTheme();

  const effectiveLogo =
    resolvedTheme === 'dark' ? customLogoDark || customLogo : customLogo;
  const trimmedBrandName = brandAppName.trim();

  return (
    <div className={`flex items-center ${iconOnly ? '' : 'gap-2.5'} ${className}`}>
      <div
        className={`w-10 h-10 rounded-xl border border-accent/20 flex items-center justify-center overflow-hidden shrink-0 shadow-xs ${
          effectiveLogo ? 'bg-surface' : 'brand-gradient-bg'
        }`}
      >
        <img
          src={effectiveLogo || '/icon-192.png'}
          alt={trimmedBrandName || 'OdontoAdmin'}
          className={`w-full h-full ${
            effectiveLogo
              ? 'object-contain p-0.5'
              : 'object-cover mix-blend-luminosity opacity-95 brightness-110 grayscale contrast-125'
          }`}
        />
      </div>
      {!iconOnly && (
        <div className={`flex flex-col min-w-0 ${isVertical ? 'items-center' : ''}`}>
          {trimmedBrandName ? (
            <span
              className={`${
                isVertical ? 'text-2xl' : 'text-base'
              } font-display font-semibold tracking-tight text-text-primary leading-tight truncate`}
            >
              {trimmedBrandName}
            </span>
          ) : (
            <span
              className={`${
                isVertical ? 'text-2xl' : 'text-lg'
              } font-display font-semibold tracking-tight text-text-primary leading-tight`}
            >
              Odonto<span className="brand-gradient-text">Admin</span>
            </span>
          )}
          <span className="text-xs font-normal text-text-muted leading-tight">
            Gestão clínica
          </span>
        </div>
      )}
    </div>
  );
};
