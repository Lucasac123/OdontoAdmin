import React, { useContext } from 'react';
import { ThemeContext } from '../../context/ThemeContext';

interface PrintSheetProps {
  children: React.ReactNode;
  landscape?: boolean;
  twoUp?: boolean;
  className?: string;
}

export const PrintSheet: React.FC<PrintSheetProps> = ({
  children,
  landscape = false,
  twoUp = false,
  className = '',
}) => {
  const themeContext = useContext(ThemeContext);
  const watermarkLogo = themeContext?.customLogo || themeContext?.customLogoHorizontal || null;
  const showWatermark = Boolean(themeContext?.pdfWatermarkEnabled && watermarkLogo);

  const modeClass = twoUp
    ? 'is-two-up-landscape'
    : landscape
    ? 'is-landscape'
    : '';

  return (
    <div className={`print-doc-page relative ${modeClass} ${className}`.trim()}>
      {showWatermark && watermarkLogo && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden z-0"
        >
          <img
            src={watermarkLogo}
            alt=""
            className="w-64 h-64 object-contain opacity-[0.045] select-none"
          />
        </div>
      )}
      <div className="relative z-10 flex flex-col flex-1">{children}</div>
    </div>
  );
};
